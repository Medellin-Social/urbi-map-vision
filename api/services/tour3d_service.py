"""Vista 3D por inmueble (beneficio del patrocinio de comuna).

Reglas (Talal, 2026-12-19):
  - Solo agencias con patrocinio de COMUNA vigente.
  - INCLUIDAS = 3 vistas por agencia. El realtor elige a qué inmuebles van, una por una.
  - Cada vista adicional cuesta PRECIO_EXTRA_USD y se activa con el pago aprobado.
  - Una vista = una generación: quitarla de un aviso (o borrar el aviso) no devuelve el cupo.
  - La vista es de la agencia que la asignó: si el aviso pasa a otra agencia, deja de mostrarse.
"""
from __future__ import annotations

import json
import os
import re
import unicodedata

from api.utils.plano import plano_visible

INCLUIDAS = 3
PRECIO_EXTRA_USD = 25
_REFS_RESERVADAS = ("simulado", "admin")

_SQL_PATROCINIO = """
SELECT EXISTS (
    SELECT 1 FROM sponsorship sp
    WHERE sp.agency_id = $1 AND sp.estado = 'activa' AND sp.zona_nivel = 'comuna'
      AND CURRENT_DATE BETWEEN sp.fecha_inicio AND sp.fecha_fin)
"""

# Un aviso "tiene vista" si su fila está activa, es de la agencia ACTUAL del aviso y esa agencia
# sigue patrocinando una comuna. Lo usan el editor de fotos (api/routers/realtor.py), el público
# (api/routers/listings.py repite la misma condición en su consulta) y scripts/tour3d_videos.py.
SQL_LISTING_CON_VISTA = """
SELECT EXISTS (
    SELECT 1 FROM listing_tour3d t3
    JOIN public.listing l ON l.id = t3.listing_id AND l.agency_id = t3.agency_id AND l.deleted_at IS NULL
         AND l.estado::text = 'publicado'
    JOIN sponsorship sp ON sp.agency_id = t3.agency_id AND sp.estado = 'activa' AND sp.zona_nivel = 'comuna'
         AND CURRENT_DATE BETWEEN sp.fecha_inicio AND sp.fecha_fin
    WHERE t3.listing_id = $1 AND t3.activa)
"""


class Tour3DError(Exception):
    """Regla de negocio incumplida (mensaje para el realtor)."""


def _dict(v) -> dict | None:
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            return None
    return v if isinstance(v, dict) else None


def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0


def _coord(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def plan_listo(c) -> bool:
    """El aviso tiene un plano DIBUJADO, confirmado y visible al público, con al menos un espacio
    (mismo criterio que readFloorPlan/planoPublico del front: sin eso la vista no se podría mostrar
    y se gastaría un cupo en nada)."""
    c = _dict(c)
    if not c or c.get("plano_url") or not plano_visible(c):
        return False
    fp = c.get("floorplan")
    if not isinstance(fp, dict) or fp.get("auto") is True or not _num(fp.get("W")) or not _num(fp.get("H")):
        return False
    niveles = fp.get("levels") if isinstance(fp.get("levels"), list) else [{"rooms": fp.get("rooms")}]
    return any(isinstance(n, dict) and isinstance(n.get("rooms"), list) and any(
        isinstance(r, dict) and _num(r.get("w")) and _num(r.get("h")) and _coord(r.get("x")) and _coord(r.get("y"))
        for r in n["rooms"]) for n in niveles)


_SIN_PUNTO = ("hall", "closet", "void", "stairs")   # mismos tipos que spotRooms() del front


_TIPOS = ("social", "serv", "alc", "wet", "hall", "closet", "study", "stairs", "garden", "void")
MAX_CLIPS_POR_VISTA = int(os.getenv("TOUR3D_MAX_CLIPS_POR_VISTA", "20"))   # tope de gasto por vista asignada
MAX_ESPACIOS = 16   # espacios con foto por vista: por debajo del tope de clips, deja reintentos


def _leer_rooms(arr) -> list[dict]:
    """Igual que readRooms() de src/lib/floorplan.ts: solo cuartos con x, y, w, h numéricos; tipo
    desconocido = social; nombre no texto = vacío; grupo = texto no vacío, recortado a 16."""
    out = []
    for r in arr if isinstance(arr, list) else []:
        if not isinstance(r, dict) or not all(_coord(r.get(k)) for k in ("x", "y", "w", "h")):
            continue
        g = r.get("g")
        out.append({"t": r.get("t") if r.get("t") in _TIPOS else "social",
                    "n": r["n"] if isinstance(r.get("n"), str) else "",
                    "w": r["w"], "h": r["h"],
                    # JS corta por unidades UTF-16: se comparan esos mismos bytes (un emoji partido sigue distinguiendo)
                    "g": g.encode("utf-16-le", "surrogatepass")[:32] if isinstance(g, str) and g else None})
    return out


def _niveles(c) -> list[list[dict]]:
    """Niveles como los lee readFloorPlan(): los vacíos se descartan (el siguiente pasa a ser el 1)."""
    c = _dict(c) or {}
    fp = c.get("floorplan") if isinstance(c.get("floorplan"), dict) else {}
    crudos = [n.get("rooms") if isinstance(n, dict) else None for n in fp["levels"]] if isinstance(fp.get("levels"), list) else [fp.get("rooms")]
    return [rooms for rooms in (_leer_rooms(x) for x in crudos) if rooms]


def _clave_base(r: dict) -> str:
    """Igual que roomKeys() de src/lib/floorplan3d.ts: nombre sin tildes, en minúsculas, con guiones."""
    n = unicodedata.normalize("NFD", r["n"])
    n = "".join(ch for ch in n if not ("\u0300" <= ch <= "\u036f")).lower()
    return re.sub(r"[^a-z0-9]+", "-", n).strip("-") or r["t"]


def claves_del_plano(c) -> set[str]:
    """Claves de los espacios que pueden llevar foto, tal como las calcula el front (readFloorPlan +
    levelKeys + spotRooms). El servidor solo acepta fotos para estas: una clave inventada, o la de
    un espacio que ya no está en el plano, no se guarda ni se le genera video."""
    out: set[str] = set()
    for li, rooms in enumerate(_niveles(c)):
        usadas = {"exterior", "plan"}
        claves = []
        for r in rooms:
            base = _clave_base(r)
            k, n = base, 2
            while k in usadas:
                k, n = f"{base}-{n}", n + 1
            usadas.add(k)
            claves.append(k if li == 0 else f"p{li + 1}--{k}")
        grupos: set[str] = set()
        for i in sorted(range(len(rooms)), key=lambda i: -(rooms[i]["w"] * rooms[i]["h"])):   # sort estable, como en JS
            r = rooms[i]
            if r["t"] in _SIN_PUNTO:
                continue
            if r["g"]:
                if r["g"] in grupos:
                    continue
                grupos.add(r["g"])
            out.add(claves[i])
    return out


def espacios_del_plano(c) -> int:
    """Cuántos espacios del plano guardado pueden llevar foto (tope de lo que acepta el editor)."""
    c = _dict(c) or {}
    fp = c.get("floorplan") if isinstance(c.get("floorplan"), dict) else {}
    niveles = fp.get("levels") if isinstance(fp.get("levels"), list) else [{"rooms": fp.get("rooms")}]
    return sum(1 for n in niveles if isinstance(n, dict) and isinstance(n.get("rooms"), list)
               for r in n["rooms"] if isinstance(r, dict) and r.get("t") not in _SIN_PUNTO)


async def _listing_del_agente(conn, listing_id, agent_id):
    """El aviso existe, es del agente y está publicado. FOR UPDATE: lo bloquea durante la transacción,
    así una reasignación del aviso o un segundo clic no se cuelan entre la validación y el cobro del cupo."""
    row = await conn.fetchrow(
        "SELECT id, agent_id, agency_id, estado::text AS estado, caracteristicas "
        "FROM public.listing WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", listing_id)
    if not row:
        raise Tour3DError("Inmueble no encontrado")
    if str(row["agent_id"]) != str(agent_id):
        raise Tour3DError("El inmueble no es tuyo")
    if row["estado"] != "publicado":
        raise Tour3DError("Solo los inmuebles publicados pueden tener vista 3D")
    return row


async def _validar(conn, agent_id, listing_id):
    """Devuelve (listing, fila_existente). Lanza si el aviso no puede tener vista 3D."""
    lst = await _listing_del_agente(conn, listing_id, agent_id)
    if not lst["agency_id"] or not await conn.fetchval(_SQL_PATROCINIO, lst["agency_id"]):
        raise Tour3DError("La vista 3D es un beneficio del patrocinio de comuna")
    if not plan_listo(lst["caracteristicas"]):
        raise Tour3DError("Primero dibuja, confirma y muestra el plano del inmueble")
    actual = await conn.fetchrow("SELECT tipo, activa, agency_id FROM listing_tour3d WHERE listing_id = $1", listing_id)
    if actual and str(actual["agency_id"]) != str(lst["agency_id"]):
        raise Tour3DError("La vista 3D de este inmueble es de otra agencia. Escríbenos para revisarla.")
    return lst, actual


async def usadas(conn, agency_id) -> int:
    return int(await conn.fetchval(
        "SELECT count(*) FROM listing_tour3d WHERE agency_id = $1 AND tipo = 'incluido'", agency_id) or 0)


async def _bloquear_cupo(conn, agency_id) -> int:
    """Serializa el cupo de la agencia y devuelve cuántas incluidas lleva."""
    await conn.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"tour3d:{agency_id}")
    return await usadas(conn, agency_id)


async def activar_incluida(conn, agent_id, listing_id) -> dict:
    """Asigna una de las vistas incluidas a este inmueble. Llamar DENTRO de una transacción."""
    lst, actual = await _validar(conn, agent_id, listing_id)
    if actual:
        if not actual["activa"]:   # ya se generó: volver a mostrarla no gasta cupo
            await conn.execute("UPDATE listing_tour3d SET activa = TRUE WHERE listing_id = $1", listing_id)
        return {"accion": "ya_activa", "tipo": actual["tipo"]}
    n = await _bloquear_cupo(conn, lst["agency_id"])
    if n >= INCLUIDAS:
        raise Tour3DError(f"Ya usaste tus {INCLUIDAS} vistas 3D incluidas. Cada vista adicional cuesta US${PRECIO_EXTRA_USD}.")
    await conn.execute(
        "INSERT INTO listing_tour3d (listing_id, agency_id, agent_id, tipo) VALUES ($1,$2,$3,'incluido')",
        listing_id, lst["agency_id"], agent_id)
    return {"accion": "activada", "tipo": "incluido", "disponibles": INCLUIDAS - n - 1}


async def validar_extra(conn, agent_id, listing_id):
    """¿Se le puede cobrar una vista adicional a este aviso? Llamar DENTRO de una transacción.
    No, si ya tiene vista o si a su agencia todavía le quedan incluidas (no se cobra lo que es gratis)."""
    lst, actual = await _validar(conn, agent_id, listing_id)
    if actual:
        raise Tour3DError("Este inmueble ya tiene vista 3D")
    if await _bloquear_cupo(conn, lst["agency_id"]) < INCLUIDAS:
        raise Tour3DError("Todavía tienes vistas 3D incluidas: úsalas antes de pagar una adicional")
    return lst


async def procesar_pago_extra(pool, agent_id, listing_id, pago_ref: str | None) -> dict:
    """Punto único del pago APROBADO de una vista adicional (webhook GHL o confirmador simulado).

    Toda orden real queda en listing_tour3d_pago (PK pago_ref): el reenvío del webhook, incluso
    simultáneo, devuelve 'duplicado'. Si la plata entró pero la vista no se puede dar (el aviso ya
    tiene una, venció el patrocinio…), NO se lanza: la orden queda 'sin_aplicar' con su motivo para
    reembolsarla, y se devuelve accion='sin_aplicar'."""
    real = bool(pago_ref) and pago_ref not in _REFS_RESERVADAS
    async with pool.acquire() as conn:
        async with conn.transaction():
            if real:
                nuevo = await conn.fetchval(
                    "INSERT INTO listing_tour3d_pago (pago_ref, listing_id, agent_id) VALUES ($1,$2,$3) "
                    "ON CONFLICT (pago_ref) DO NOTHING RETURNING 1", pago_ref, listing_id, agent_id)
                if not nuevo:
                    return {"accion": "duplicado"}
            try:
                lst = await validar_extra(conn, agent_id, listing_id)
            except Tour3DError as e:
                if not real:
                    raise
                await conn.execute(
                    "UPDATE listing_tour3d_pago SET estado = 'sin_aplicar', motivo = $2 WHERE pago_ref = $1",
                    pago_ref, str(e))
                return {"accion": "sin_aplicar", "motivo": str(e)}
            await conn.execute(
                "INSERT INTO listing_tour3d (listing_id, agency_id, agent_id, tipo, pago_ref) VALUES ($1,$2,$3,'extra',$4)",
                listing_id, lst["agency_id"], agent_id, pago_ref if real else None)
            if real:
                await conn.execute("UPDATE listing_tour3d_pago SET estado = 'aplicado' WHERE pago_ref = $1", pago_ref)
    return {"accion": "activada", "tipo": "extra"}


async def registrar_pago_sin_aplicar(pool, pago_ref: str, listing_id, motivo: str, detalle: str | None = None) -> bool:
    """Orden aprobada que ni siquiera se pudo asociar a un agente/aviso: queda en el libro para
    reembolsarla. True si es nueva, False si ya estaba (reintento del webhook)."""
    async with pool.acquire() as conn:
        return bool(await conn.fetchval(
            "INSERT INTO listing_tour3d_pago (pago_ref, listing_id, estado, motivo, detalle) "
            "VALUES ($1, $2, 'sin_aplicar', $3, $4) ON CONFLICT (pago_ref) DO NOTHING RETURNING 1",
            pago_ref, listing_id, motivo, (detalle or "")[:500] or None))


async def estado_pago(pool, pago_ref: str) -> str | None:
    """Estado en el libro de una orden ('aplicado', 'sin_aplicar'…) o None si no está."""
    async with pool.acquire() as conn:
        return await conn.fetchval("SELECT estado::text FROM listing_tour3d_pago WHERE pago_ref = $1", pago_ref)


async def quitar(conn, agent_id, listing_id) -> bool:
    """Oculta la vista del aviso. No devuelve el cupo. Llamar DENTRO de una transacción.
    Solo la de la agencia actual del aviso: un aviso transferido no apaga la vista de la agencia anterior."""
    lst = await _listing_del_agente(conn, listing_id, agent_id)
    r = await conn.execute(
        "UPDATE listing_tour3d SET activa = FALSE WHERE listing_id = $1 AND agency_id = $2 AND activa",
        listing_id, lst["agency_id"])
    return r.endswith("1")


async def estado(conn, agent_id) -> dict:
    """Lo que ve el realtor. El cupo es de la AGENCIA DE CADA AVISO (un agente puede publicar con
    más de una): cada fila dice qué se le puede ofrecer; el encabezado resume la agencia principal."""
    rows = await conn.fetch(
        "SELECT l.id::text AS id, l.titulo, l.caracteristicas, l.agency_id, "
        "       t.tipo, t.activa, (t.agency_id = l.agency_id) AS misma_agencia "
        "FROM public.listing l LEFT JOIN listing_tour3d t ON t.listing_id = l.id "
        "WHERE l.agent_id = $1 AND l.deleted_at IS NULL AND l.estado::text = 'publicado' "
        "ORDER BY l.published_at DESC NULLS LAST", agent_id)
    agencias: dict = {}
    for aid in {r["agency_id"] for r in rows if r["agency_id"]}:
        if await conn.fetchval(_SQL_PATROCINIO, aid):
            agencias[aid] = await usadas(conn, aid)
    # agencia principal = la patrocinadora con más avisos de este agente
    principal = max(agencias, key=lambda a: sum(1 for r in rows if r["agency_id"] == a), default=None)
    n = agencias.get(principal, 0)
    return {
        "habilitado": bool(agencias), "incluidas": INCLUIDAS, "usadas": n, "disponibles": max(0, INCLUIDAS - n),
        "precio_extra_usd": PRECIO_EXTRA_USD,
        "listings": [_fila_estado(r, agencias) for r in rows if r["agency_id"] in agencias],
    }


def _fila_estado(r, agencias: dict) -> dict:
    c = _dict(r["caracteristicas"]) or {}
    tiene = bool(r["tipo"]) and bool(r["misma_agencia"])
    listo = plan_listo(c)
    # qué se le puede ofrecer a ESTE aviso: 'incluida' | 'extra' | None
    oferta = None
    if not r["tipo"] and listo:
        oferta = "incluida" if agencias[r["agency_id"]] < INCLUIDAS else "extra"
    t = c.get("tour3d") if isinstance(c.get("tour3d"), dict) else {}
    rooms = [m for m in t["rooms"].values() if isinstance(m, dict)] if isinstance(t.get("rooms"), dict) else []
    return {"id": r["id"], "titulo": r["titulo"], "plan_listo": listo, "oferta": oferta,
            "tour3d": r["tipo"] if tiene else None, "activa": bool(r["activa"]) if tiene else False,
            "otra_agencia": bool(r["tipo"]) and not tiene,
            "con_foto": sum(1 for m in rooms if m.get("foto")), "con_video": sum(1 for m in rooms if m.get("video"))}
