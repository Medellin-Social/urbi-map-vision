"""Cron diario: avisos de la campanita que dependen del calendario (no de un evento).

Realtor:   visitas de hoy · destacado por vencer · zona patrocinada por vencer ·
           cupo de Realtor Preferido por vencer · plan (Listing Member) por vencer.
Suscriptor: un favorito bajó de precio (portales: raw.listings_precio_historial) ·
           un favorito se vendió (inmuebles de la plataforma cerrados como vendidos).

Idempotente: cada aviso lleva dedupe_key → re-correrlo el mismo día no duplica.
Corre en Dockerfile.cron (06:30 Bogotá). Escribe vía api.services.notificaciones_service.

  python scripts/notificaciones_tiempo.py            # escribe avisos
  python scripts/notificaciones_tiempo.py --dry-run  # consulta e imprime, no escribe
"""
from __future__ import annotations

import argparse
import asyncio
import os
import sys
from datetime import date, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv  # noqa: E402

load_dotenv()

from api.services import notificaciones_service as notif  # noqa: E402

DIAS_AVISO = int(os.getenv("NOTIF_DIAS_AVISO_VENCE", "3"))  # avisar N días antes de vencer

# Nombre legible de una zona (comuna o barrio) a partir de nivel+código en `z`.
_ZONA_NOMBRE = """
    CASE WHEN z.nivel = 'comuna' THEN
           (SELECT INITCAP(LOWER(b2.comuna)) FROM raw.barrios b2
            JOIN analytics.barrios_cd bc ON bc.barrio_id = b2.id
            WHERE bc.cd_comuna::text = z.codigo LIMIT 1)
         ELSE (SELECT INITCAP(LOWER(nombre)) FROM raw.barrios WHERE id::text = z.codigo)
    END
"""

SQL_VISITAS_HOY = """
SELECT v.agent_id, count(*)::int AS n,
       min(v.fecha_visita) AS primera
FROM visita_solicitud v
WHERE v.agent_id IS NOT NULL AND v.estado IN ('pendiente', 'confirmada')
  AND (v.fecha_visita AT TIME ZONE 'America/Bogota')::date = (now() AT TIME ZONE 'America/Bogota')::date
GROUP BY v.agent_id
"""

SQL_DESTACADO_VENCE = """
SELECT l.id::text AS listing_id, l.agent_id, COALESCE(l.titulo, 'Tu inmueble') AS titulo,
       l.destacado_fecha_fin AS fecha_fin
FROM listing l
WHERE l.destacado AND l.agent_id IS NOT NULL AND l.deleted_at IS NULL
  AND l.destacado_fecha_fin BETWEEN CURRENT_DATE AND CURRENT_DATE + $1::int
"""

SQL_ZONA_VENCE = f"""
SELECT sp.id::text AS ref, am.agent_id, sp.fecha_fin, ({_ZONA_NOMBRE}) AS zona
FROM sponsorship sp
JOIN agency_member am ON am.agency_id = sp.agency_id
CROSS JOIN LATERAL (SELECT sp.zona_nivel::text AS nivel, sp.zona_codigo AS codigo) z
WHERE sp.estado = 'activa' AND sp.fecha_fin BETWEEN CURRENT_DATE AND CURRENT_DATE + $1::int
"""

SQL_SLOT_VENCE = f"""
SELECT s.id::text AS ref, s.agent_id, s.fecha_fin, ({_ZONA_NOMBRE}) AS zona
FROM realtor_preferido_slot s
CROSS JOIN LATERAL (SELECT s.zona_nivel AS nivel, s.zona_codigo AS codigo) z
WHERE s.estado = 'activo' AND s.fecha_fin BETWEEN CURRENT_DATE AND CURRENT_DATE + $1::int
"""

SQL_PLAN_VENCE = """
SELECT a.id AS agent_id, a.listing_member_hasta AS fecha_fin
FROM agent a
WHERE a.listing_member_hasta BETWEEN CURRENT_DATE AND CURRENT_DATE + $1::int
"""

# Favoritos de portales que bajaron de precio en los últimos 2 días (el historial lo
# escribe el trigger raw.fn_track_precio_cambio al re-scrapear).
SQL_FAV_BAJA = """
SELECT DISTINCT ON (f.id) f.id AS fav_id, f.usuario_id, f.url,
       h.precio_anterior, h.precio_nuevo,
       ('x'||substr(md5(f.url),1,8))::bit(32)::int AS map_id
FROM raw.favoritos_listings f
JOIN raw.listings_precio_historial h ON h.listing_url = f.url
WHERE h.fecha_cambio >= CURRENT_DATE - 2 AND h.precio_nuevo < h.precio_anterior AND h.precio_anterior > 0
ORDER BY f.id, h.fecha_cambio DESC
"""

# Inmuebles de la plataforma cerrados como vendidos (realtor /cerrar o dueño "vendí").
SQL_FAV_VENDIDO = """
SELECT f.id AS fav_id, f.usuario_id, COALESCE(l.titulo, 'Un inmueble que guardaste') AS titulo
FROM raw.favoritos_listings f
JOIN listing l ON l.id::text = f.url
WHERE l.estado = 'cerrado' AND l.motivo_cierre = 'vendida' AND l.updated_at >= now() - interval '3 days'
"""


def _fecha(d) -> str:
    """Fecha corta en español llano: 15/12."""
    return d.strftime("%d/%m") if d else ""


def _hora(dt) -> str:
    """Hora de Bogotá (UTC-5, sin DST) — asyncpg entrega timestamptz en UTC."""
    if not dt:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone(timedelta(hours=-5))).strftime("%I:%M %p").lstrip("0").lower()


def _cop(v) -> str:
    return "$" + f"{int(float(v)):,}".replace(",", ".")


# Cada builder: fila → (destino, id, tipo, titulo, cuerpo, url, dedupe_key)
# destino ∈ {"agente", "usuario"}

def aviso_visitas_hoy(r, hoy: date):
    n = r["n"]
    titulo = "Hoy tienes 1 visita" if n == 1 else f"Hoy tienes {n} visitas"
    return ("agente", r["agent_id"], "visitas_hoy", titulo,
            f"La primera es a las {_hora(r['primera'])}. Revisa tu agenda.",
            notif.URL_AGENDA, f"visitas_hoy:{hoy.isoformat()}")


def aviso_destacado(r, _hoy: date):
    return ("agente", r["agent_id"], "vence_destacado", f"«{r['titulo']}» deja de estar destacado pronto",
            f"El destacado vence el {_fecha(r['fecha_fin'])}. Renuévalo para seguir arriba en el mapa.",
            notif.URL_MIS_LISTINGS, f"vence_destacado:{r['listing_id']}:{r['fecha_fin']}")


def aviso_zona(r, _hoy: date):
    zona = r["zona"] or "patrocinada"
    return ("agente", r["agent_id"], "vence_zona", f"Tu zona {zona} vence el {_fecha(r['fecha_fin'])}",
            "Renueva para seguir recibiendo los leads de la zona.",
            notif.URL_CUENTA, f"vence_zona:{r['ref']}:{r['fecha_fin']}")


def aviso_slot(r, _hoy: date):
    zona = r["zona"] or "tu zona"
    return ("agente", r["agent_id"], "vence_slot", f"Tu cupo de Realtor Preferido en {zona} vence pronto",
            f"Vence el {_fecha(r['fecha_fin'])}. Renuévalo para no perder tu puesto.",
            notif.URL_CUENTA, f"vence_slot:{r['ref']}:{r['fecha_fin']}")


def aviso_plan(r, _hoy: date):
    return ("agente", r["agent_id"], "vence_plan", f"Tu plan vence el {_fecha(r['fecha_fin'])}",
            "Renuévalo para que tus inmuebles sigan publicados.",
            notif.URL_CUENTA, f"vence_plan:{r['agent_id']}:{r['fecha_fin']}")


def aviso_fav_baja(r, _hoy: date):
    antes, ahora = float(r["precio_anterior"]), float(r["precio_nuevo"])
    pct = round((antes - ahora) / antes * 100)
    return ("usuario", r["usuario_id"], "favorito_baja", "Un favorito bajó de precio",
            f"Ahora cuesta {_cop(ahora)} ({pct}% menos).",
            f"/map?listing={r['map_id']}", f"favorito_baja:{r['url']}:{int(ahora)}")


def aviso_fav_vendido(r, _hoy: date):
    return ("usuario", r["usuario_id"], "favorito_vendido", f"Se vendió: {r['titulo']}",
            "Mira otros parecidos en el mapa.", notif.URL_PERFIL, f"favorito_vendido:{r['fav_id']}")


SECCIONES = [
    ("visitas_hoy", SQL_VISITAS_HOY, False, aviso_visitas_hoy),
    ("destacado", SQL_DESTACADO_VENCE, True, aviso_destacado),
    ("zona", SQL_ZONA_VENCE, True, aviso_zona),
    ("slot", SQL_SLOT_VENCE, True, aviso_slot),
    ("plan", SQL_PLAN_VENCE, True, aviso_plan),
    ("favorito_baja", SQL_FAV_BAJA, False, aviso_fav_baja),
    ("favorito_vendido", SQL_FAV_VENDIDO, False, aviso_fav_vendido),
]


async def escribir(conn, aviso) -> bool:
    destino, ident, tipo, titulo, cuerpo, url, clave = aviso
    fn = notif.notificar_agente if destino == "agente" else notif.notificar
    return await fn(conn, ident, tipo, titulo, cuerpo, url, clave)


async def run(dry_run: bool = False) -> dict:
    import asyncpg

    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    hoy = date.today()
    res: dict[str, int] = {}
    try:
        for nombre, sql, con_dias, builder in SECCIONES:
            try:
                rows = await (conn.fetch(sql, DIAS_AVISO) if con_dias else conn.fetch(sql))
            except Exception as e:  # una sección rota (tabla ausente en un env) no frena las demás
                print(f"[{nombre}] consulta falló: {e}")
                res[nombre] = -1
                continue
            nuevos = 0
            for r in rows:
                aviso = builder(r, hoy)
                if dry_run:
                    print(f"  [DRY] {nombre}: {aviso[0]}={aviso[1]} · {aviso[3]} · {aviso[6]}")
                elif await escribir(conn, aviso):
                    nuevos += 1
            res[nombre] = len(rows) if dry_run else nuevos
            print(f"[{nombre}] {len(rows)} candidatos, {res[nombre]} {'(dry)' if dry_run else 'nuevos'}")
    finally:
        await conn.close()
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    out = asyncio.run(run(dry_run=args.dry_run))
    # Una sección que falla (−1) hace salir != 0 → run_job lo alerta.
    sys.exit(1 if any(v < 0 for v in out.values()) else 0)
