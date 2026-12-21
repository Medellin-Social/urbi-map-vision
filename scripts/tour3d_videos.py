"""Clips de la vista 3D: convierte en video corto la foto que el realtor asignó a cada espacio.

Solo para los inmuebles con vista 3D ASIGNADA (listing_tour3d: 3 incluidas por agencia con
patrocinio de comuna + las adicionales pagadas; reglas en api/services/tour3d_service.py).
Un aviso sin vista asignada nunca genera clips, aunque tenga fotos guardadas.

Lee   listing.caracteristicas.tour3d.rooms[clave] = {foto, estado: 'pendiente'}
Hace  foto → clip de 5 s (solo se mueve la cámara) con el proveedor configurado
Sube  el .mp4 al bucket (api/utils/storage.py) y escribe {video, poster, estado: 'listo'}

CUESTA DINERO por clip. Por eso:
  - sin --apply es un simulacro: cuenta y lista lo pendiente, no llama al proveedor;
  - --max-clips (default 10) corta la corrida;
  - sin TOUR3D_FAL_KEY no hace nada.
No es (todavía) un job de cron: se corre a mano, igual que floorplan_backfill.py.

Uso:
  python3 scripts/tour3d_videos.py                      # simulacro
  python3 scripts/tour3d_videos.py --apply --max-clips 5
  python3 scripts/tour3d_videos.py --apply --listing <uuid>

Entorno:
  DATABASE_URL       Postgres
  TOUR3D_FAL_KEY     clave de fal.ai (cola REST)
  TOUR3D_FAL_MODEL   slug del modelo imagen→video (default abajo)
  S3_* / AWS_*       bucket donde quedan los clips
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

import asyncpg
import httpx

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

FAL_MODEL = os.getenv("TOUR3D_FAL_MODEL", "fal-ai/kling-video/v2.1/standard/image-to-video")
# Talal (2026-12-19): el clip debe MOSTRAR el resto del espacio, no acercarse a un detalle; y un
# cuarto vacío debe seguir vacío (al abrir el plano, el modelo tendía a inventar muebles).
PROMPT = (
    "Wide-angle real-estate walkthrough of this exact room. The camera slowly pulls back and pans, "
    "revealing more of the same room in the same materials and light. If the room is empty it stays "
    "empty: no furniture, objects, people or text are added, and nothing in the photo changes."
)
TIMEOUT_S = 600            # tope TOTAL por clip (cola + descarga): muy por debajo de RECLAMO_VENCE_S

PENDIENTES_SQL = """
SELECT l.id::text AS id, l.caracteristicas->'tour3d' AS tour3d, l.caracteristicas AS c
FROM listing l
WHERE l.deleted_at IS NULL AND l.estado::text = 'publicado'
  AND jsonb_typeof(l.caracteristicas->'tour3d'->'rooms') = 'object'
  AND ($1::text IS NULL OR l.id::text = $1)
  AND EXISTS (
      SELECT 1 FROM listing_tour3d t3
      JOIN sponsorship s ON s.agency_id = t3.agency_id AND s.estado = 'activa' AND s.zona_nivel = 'comuna'
           AND CURRENT_DATE BETWEEN s.fecha_inicio AND s.fecha_fin
      WHERE t3.listing_id = l.id AND t3.agency_id = l.agency_id AND t3.activa
        AND t3.clips < $2)          -- una vista que ya gastó su tope no ocupa la cola
ORDER BY l.updated_at DESC
"""


RECLAMO_VENCE_S = 30 * 60   # un clip "generando" hace más de esto se considera caído y se reintenta

# Reserva UN espacio justo antes de gastar: vuelve a comprobar, en una sola sentencia, que el aviso
# sigue con vista asignada y patrocinio, que la foto es la misma y sigue siendo del aviso, y que
# nadie más lo tomó (otra corrida simultánea). Si no devuelve fila, no se llama al proveedor.
RECLAMAR_SQL = """
UPDATE listing l SET caracteristicas = jsonb_set(
           l.caracteristicas, ARRAY['tour3d','rooms',$2::text],
           (l.caracteristicas->'tour3d'->'rooms'->$2::text) || jsonb_build_object('estado', 'generando', 'desde', $4::bigint, 'ficha', $6::text))
WHERE l.id::text = $1 AND l.deleted_at IS NULL AND l.estado::text = 'publicado'
  AND l.caracteristicas->'tour3d'->'rooms'->$2::text->>'foto' = $3
  AND l.caracteristicas->'tour3d'->'rooms'->$2::text->>'video' IS NULL
  AND (COALESCE(l.caracteristicas->'tour3d'->'rooms'->$2::text->>'estado', 'pendiente') = 'pendiente'
       OR (l.caracteristicas->'tour3d'->'rooms'->$2::text->>'estado' = 'generando'
           AND COALESCE((l.caracteristicas->'tour3d'->'rooms'->$2::text->>'desde')::bigint, 0) < $4::bigint - $5::bigint))
  AND EXISTS (SELECT 1 FROM listing_media m WHERE m.listing_id = l.id AND m.url = $3)
  AND EXISTS (
      SELECT 1 FROM listing_tour3d t3
      JOIN sponsorship s ON s.agency_id = t3.agency_id AND s.estado = 'activa' AND s.zona_nivel = 'comuna'
           AND CURRENT_DATE BETWEEN s.fecha_inicio AND s.fecha_fin
      WHERE t3.listing_id = l.id AND t3.agency_id = l.agency_id AND t3.activa)
RETURNING 1
"""


# El clip cuenta contra el tope de su vista (un realtor no puede pedir clips sin fin cambiando fotos).
CONTAR_SQL = """
UPDATE listing_tour3d SET clips = clips + 1
WHERE listing_id::text = $1 AND activa AND clips < $2 RETURNING clips
"""
# Solo quien reservó (misma ficha) escribe el resultado: una corrida vieja no pisa a una nueva.
TERMINAR_SQL = """
UPDATE listing SET caracteristicas = jsonb_set(
           caracteristicas, ARRAY['tour3d','rooms',$2::text],
           ((caracteristicas->'tour3d'->'rooms'->$2::text) - 'ficha' - 'desde') || $3::jsonb)
WHERE id::text = $1 AND caracteristicas->'tour3d'->'rooms'->$2::text->>'ficha' = $4
"""


class _NoAplica(Exception):
    pass


async def reservar(conn, lid: str, clave: str, foto: str) -> str | None:
    """Reserva un clip o devuelve None. Bloquea el aviso en una sentencia aparte y RECIÉN ENTONCES
    evalúa la reserva: así ve lo último confirmado (p. ej. que el realtor acaba de quitar la vista)."""
    import time
    import uuid
    ficha = uuid.uuid4().hex
    try:
        async with conn.transaction():
            c = await conn.fetchval("SELECT caracteristicas FROM listing WHERE id::text = $1 FOR UPDATE", lid)
            c = json.loads(c) if isinstance(c, str) else c
            # con el aviso ya bloqueado: el plano sigue visible y el espacio sigue en él (el realtor
            # pudo ocultarlo o borrar el cuarto mientras se generaba otro clip)
            if not plan_listo(c) or clave not in claves_del_plano(c):
                raise _NoAplica
            if not await conn.fetchval(RECLAMAR_SQL, lid, clave, foto, int(time.time()), RECLAMO_VENCE_S, ficha):
                raise _NoAplica
            if not await conn.fetchval(CONTAR_SQL, lid, MAX_CLIPS_POR_VISTA):
                raise _NoAplica          # tope de clips de esta vista: se deshace la reserva
    except _NoAplica:
        return None
    return ficha


from api.services.tour3d_service import MAX_CLIPS_POR_VISTA, claves_del_plano, plan_listo  # noqa: E402


def pendientes(tour3d: dict, ahora: float | None = None) -> list[tuple[str, str]]:
    """(clave, foto) de los espacios con foto https, sin video, no fallidos y que nadie está generando
    (un 'generando' de hace más de RECLAMO_VENCE_S se da por caído)."""
    import time
    ahora = time.time() if ahora is None else ahora
    rooms = tour3d.get("rooms") if isinstance(tour3d, dict) else None
    out = []
    for clave, m in (rooms or {}).items():
        if not (isinstance(m, dict) and isinstance(m.get("foto"), str) and m["foto"].startswith("https://")) or m.get("video"):
            continue
        est = m.get("estado") or "pendiente"
        desde = m.get("desde") if isinstance(m.get("desde"), (int, float)) else 0
        if est == "pendiente" or (est == "generando" and desde < ahora - RECLAMO_VENCE_S):
            out.append((clave, m["foto"]))
    return out


async def clip_fal(client: httpx.AsyncClient, key: str, foto: str) -> bytes:
    """Cola REST de fal.ai: encola, espera y devuelve los bytes del mp4."""
    h = {"Authorization": f"Key {key}"}
    r = await client.post(f"https://queue.fal.run/{FAL_MODEL}", headers=h,
                          json={"prompt": PROMPT, "image_url": foto, "duration": "5"})
    r.raise_for_status()
    job = r.json()
    limite = asyncio.get_running_loop().time() + TIMEOUT_S     # reloj real, no número de vueltas
    while True:
        await asyncio.sleep(5)
        if asyncio.get_running_loop().time() > limite:
            raise TimeoutError("fal: no terminó a tiempo")
        st = (await client.get(job["status_url"], headers=h)).json().get("status")
        if st == "COMPLETED":
            break
        if st not in ("IN_QUEUE", "IN_PROGRESS"):
            raise RuntimeError(f"fal: estado {st}")
    res = (await client.get(job["response_url"], headers=h)).json()
    url = (res.get("video") or {}).get("url")
    if not url:
        raise RuntimeError(f"fal: respuesta sin video ({str(res)[:200]})")
    v = await client.get(url, follow_redirects=True)
    v.raise_for_status()
    return v.content


async def _generar_y_subir(client: httpx.AsyncClient, key: str, foto: str, subir) -> str:
    return await subir(await clip_fal(client, key, foto))


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--apply", action="store_true", help="generar y guardar (sin esto: simulacro)")
    ap.add_argument("--max-clips", type=int, default=10)
    ap.add_argument("--listing", default=None, help="solo este listing (uuid)")
    args = ap.parse_args()

    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        rows = await conn.fetch(PENDIENTES_SQL, args.listing, MAX_CLIPS_POR_VISTA)
        cola: list[tuple[str, str, str]] = []
        for r in rows:
            t = r["tour3d"]
            t = json.loads(t) if isinstance(t, str) else t
            # Misma regla que el editor: plano dibujado y visible, y solo espacios que siguen en él
            # (no se paga un clip para una vista que el público no puede abrir).
            try:      # un aviso con el plano dañado no tumba la corrida de los demás
                c = r["c"]
                c = json.loads(c) if isinstance(c, str) else c
                if not plan_listo(c):
                    continue
                validas = claves_del_plano(c)
                cola += [(r["id"], clave, foto) for clave, foto in pendientes(t) if clave in validas]
            except Exception as e:
                print(f"  ERROR leyendo {r['id']}: {e!r}")
        print(f"{len(cola)} clip(s) pendiente(s) en {len({c[0] for c in cola})} aviso(s); tope de esta corrida: {args.max_clips}")
        for lid, clave, _ in cola[: args.max_clips]:
            print(f"  {lid}  {clave}")
        if not args.apply:
            print("Simulacro: no se llamó al proveedor. Usa --apply para generar.")
            return 0
        key = os.getenv("TOUR3D_FAL_KEY")
        if not key:
            print("Falta TOUR3D_FAL_KEY: no se genera nada.")
            return 1
        from api.utils import storage
        from api.utils.storage import upload_clip_mp4
        if not storage._BUCKET:   # sin bucket el clip pagado no tendría dónde quedar
            print("Falta el bucket (S3_*/AWS_*): no se genera nada.")
            return 1

        ok = 0
        async with httpx.AsyncClient(timeout=60) as client:
            reservados = 0
            for lid, clave, foto in cola:
                if reservados >= args.max_clips:      # el tope cuenta clips que SÍ se mandaron a generar
                    break
                try:
                    ficha = await reservar(conn, lid, clave, foto)
                except Exception as e:                # un aviso con problemas no tumba la corrida
                    print(f"  ERROR reservando {lid} {clave}: {e}")
                    continue
                if not ficha:
                    print(f"  salto {lid} {clave}: ya no aplica (sin vista, foto cambiada, en curso o tope de clips)")
                    continue
                reservados += 1
                try:
                    # tope de tiempo de TODO el clip (cola, descarga y subida): nunca sobrevive a su reserva
                    url = await asyncio.wait_for(_generar_y_subir(client, key, foto, upload_clip_mp4), TIMEOUT_S)
                    parche = {"video": url, "poster": foto, "estado": "listo"}
                    ok += 1
                except Exception as e:  # un clip malo no tumba la corrida; queda marcado
                    print(f"  ERROR {lid} {clave}: {e!r}")
                    parche = {"estado": "error"}
                try:
                    await conn.execute(TERMINAR_SQL, lid, clave, json.dumps(parche), ficha)
                except Exception as e:  # el clip queda 'generando' y la reserva vence sola
                    print(f"  ERROR guardando {lid} {clave}: {e}")
        print(f"Listo: {ok} clip(s) generados.")
        return 0
    finally:
        await conn.close()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
