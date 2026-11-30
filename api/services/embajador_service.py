"""Embajador — atribución directa + override territorial.

Embajador = 1 por barrio EXCLUSIVO (first-come). Gana:
- directo:  alguien usa su código (igual que afiliado).
- override: cualquier venta barrio-scoped cerrada en su barrio (slot de barrio,
            negocio featured, evento destacado), la haya traído él o no.

Reusa la tabla viva `embajadores` (guía del barrio) y escribe la atribución en
`embajador_comision` (sin tocar el flujo afiliado). El $ queda diferido (GHL).
"""
import logging
from typing import Optional

import asyncpg

from api.db import get_pool
from api.services.afiliado_service import _random_hash  # cuenta passwordless (mismo patrón)

logger = logging.getLogger(__name__)

_ATRIB_DIAS = 30


class BarrioTomado(Exception):
    """El barrio ya tiene un embajador activo (first-come)."""


class CodigoTomado(Exception):
    """El código ya lo usa otro afiliado o embajador."""


async def _codigo_libre(conn, codigo: str) -> bool:
    """Único across afiliados + embajadores → el resolver de /atribuir no es ambiguo."""
    c = codigo.lower()
    en_afi = await conn.fetchval("SELECT 1 FROM public.afiliados WHERE lower(codigo_referido) = $1", c)
    en_emb = await conn.fetchval("SELECT 1 FROM public.embajadores WHERE lower(codigo) = $1", c)
    return not (en_afi or en_emb)


async def registrar_embajador(conn, nombre: str, email: str, telefono: Optional[str],
                              barrio_id: int, codigo: str) -> dict:
    """First-come: si el barrio está libre, crea cuenta (passwordless, neighbourhood_ambassador)
    + embajador activo + código. Devuelve {usuario_id, codigo, nuevo}.
    Levanta BarrioTomado / CodigoTomado."""
    if not barrio_id:
        raise ValueError("barrio_id requerido")
    if await conn.fetchval("SELECT 1 FROM public.embajadores WHERE barrio_id = $1 AND activo", barrio_id):
        raise BarrioTomado(barrio_id)
    codigo = codigo.strip().lower()
    if not await _codigo_libre(conn, codigo):
        raise CodigoTomado(codigo)

    email = email.strip().lower()
    uid = await conn.fetchval("SELECT id FROM usuarios WHERE lower(email) = $1", email)
    if uid is None:
        uid = await conn.fetchval(
            "INSERT INTO usuarios (email, password_hash, nombre, telefono, "
            "origen_registro, email_verificado, customer_type) "
            "VALUES ($1, $2, $3, $4, 'embajador', TRUE, 'neighbourhood_ambassador') RETURNING id",
            email, _random_hash(), nombre, telefono,
        )
    else:
        await conn.execute(
            "UPDATE usuarios SET customer_type = COALESCE(customer_type, 'neighbourhood_ambassador') WHERE id = $1",
            uid,
        )

    existente = await conn.fetchval("SELECT codigo FROM public.embajadores WHERE usuario_id = $1", uid)
    if existente:
        return {"usuario_id": uid, "codigo": existente, "nuevo": False}
    try:
        await conn.execute(
            "INSERT INTO public.embajadores (usuario_id, barrio_id, codigo, activo, comision_pct) "
            "VALUES ($1, $2, $3, TRUE, 10.0)",
            uid, barrio_id, codigo,
        )
    except asyncpg.UniqueViolationError:
        # Carrera: barrio o código tomado entre el chequeo y el insert.
        if await conn.fetchval("SELECT 1 FROM public.embajadores WHERE barrio_id = $1 AND activo", barrio_id):
            raise BarrioTomado(barrio_id)
        raise CodigoTomado(codigo)
    return {"usuario_id": uid, "codigo": codigo, "nuevo": True}


async def atribuir_directo(conn, codigo: str, referido_usuario_id: int, manual: bool = False) -> dict:
    """Atribuye un referido DIRECTO al embajador dueño del código. Mismas guardas que afiliado."""
    emb = await conn.fetchrow(
        "SELECT id, usuario_id FROM public.embajadores WHERE lower(codigo) = lower($1) AND activo", codigo)
    if not emb:
        return {"attributed": False, "reason": "codigo_invalido"}
    if emb["usuario_id"] == referido_usuario_id:
        return {"attributed": False, "reason": "auto_referido"}
    if not manual:
        reciente = await conn.fetchval(
            "SELECT created_at > NOW() - make_interval(days => $2) FROM usuarios WHERE id = $1",
            referido_usuario_id, _ATRIB_DIAS)
        if not reciente:
            return {"attributed": False, "reason": "cuenta_no_reciente"}
    try:
        rid = await conn.fetchval(
            "INSERT INTO public.embajador_comision (embajador_id, origen, referido_usuario_id, estado) "
            "VALUES ($1, 'directo', $2, 'pendiente') RETURNING id",
            emb["id"], referido_usuario_id)
    except asyncpg.UniqueViolationError:
        return {"attributed": False, "reason": "ya_atribuido"}
    await conn.execute("UPDATE public.embajadores SET total_referidos = total_referidos + 1 WHERE id = $1", emb["id"])
    return {"attributed": True, "reason": "ok", "comision_id": rid}


async def confirmar_pago_directo(usuario_id: int, producto_tipo: str, producto_ref: Optional[str] = None) -> None:
    """Flip a 'pagado' el referido DIRECTO del usuario (si fue referido por un embajador)."""
    try:
        pool = get_pool()
        await pool.execute(
            "UPDATE public.embajador_comision SET estado = 'pagado', producto_tipo = $2, "
            "producto_ref = $3, updated_at = NOW() "
            "WHERE referido_usuario_id = $1 AND origen = 'directo' AND estado = 'pendiente'",
            usuario_id, producto_tipo, producto_ref)
    except Exception as e:
        logger.warning("embajador.confirmar_pago_directo(%s) falló: %s", usuario_id, e)


async def confirmar_pago_directo_agente(agent_id: str, producto_tipo: str, producto_ref: Optional[str] = None) -> None:
    try:
        pool = get_pool()
        uid = await pool.fetchval("SELECT usuario_id FROM agent WHERE id = $1", agent_id)
        if uid:
            await confirmar_pago_directo(uid, producto_tipo, producto_ref)
    except Exception as e:
        logger.warning("embajador.confirmar_pago_directo_agente(%s) falló: %s", agent_id, e)


async def confirmar_override(barrio_id: Optional[int], producto_tipo: str, producto_ref: str) -> None:
    """Override territorial: credita al embajador ACTIVO del barrio por una venta cerrada ahí.
    Idempotente por (embajador, producto, ref). Se inserta ya 'pagado' (la venta ya ocurrió).
    Best-effort — nunca levanta."""
    if not barrio_id:
        return
    try:
        pool = get_pool()
        emb = await pool.fetchval("SELECT id FROM public.embajadores WHERE barrio_id = $1 AND activo", barrio_id)
        if not emb:
            return
        try:
            await pool.execute(
                "INSERT INTO public.embajador_comision "
                "(embajador_id, origen, producto_tipo, producto_ref, barrio_id, estado) "
                "VALUES ($1, 'override', $2, $3, $4, 'pagado')",
                emb, producto_tipo, producto_ref, barrio_id)
        except asyncpg.UniqueViolationError:
            pass  # ya creditado (mismo sale)
    except Exception as e:
        logger.warning("embajador.confirmar_override(barrio=%s) falló: %s", barrio_id, e)


def _mask_email(email: str) -> str:
    try:
        user, dom = email.split("@", 1)
        return f"{user[0]}***@{dom}"
    except Exception:
        return "***"


async def panel_embajador(conn, usuario_id: int) -> Optional[dict]:
    emb = await conn.fetchrow(
        "SELECT id, codigo, barrio_id, comision_pct, activo FROM public.embajadores WHERE usuario_id = $1",
        usuario_id)
    if not emb:
        return None
    directos = await conn.fetch(
        "SELECT c.estado, c.producto_tipo, c.created_at, u.nombre, u.email "
        "FROM public.embajador_comision c LEFT JOIN usuarios u ON u.id = c.referido_usuario_id "
        "WHERE c.embajador_id = $1 AND c.origen = 'directo' ORDER BY c.created_at DESC LIMIT 200",
        emb["id"])
    overrides = await conn.fetch(
        "SELECT producto_tipo, producto_ref, created_at FROM public.embajador_comision "
        "WHERE embajador_id = $1 AND origen = 'override' ORDER BY created_at DESC LIMIT 200",
        emb["id"])
    barrio_nombre = None
    if emb["barrio_id"] is not None:
        try:
            barrio_nombre = await conn.fetchval("SELECT nombre FROM raw.barrios WHERE id = $1", emb["barrio_id"])
        except Exception:
            pass
    return {
        "codigo": emb["codigo"],
        "barrio_id": emb["barrio_id"],
        "barrio_nombre": barrio_nombre,
        "comision_pct": float(emb["comision_pct"] or 0),
        "activo": emb["activo"],
        "directos": {
            "total": len(directos),
            "pendientes": sum(1 for r in directos if r["estado"] == "pendiente"),
            "pagados": sum(1 for r in directos if r["estado"] == "pagado"),
            "lista": [
                {"nombre": r["nombre"] or _mask_email(r["email"] or ""),
                 "estado": r["estado"], "producto": r["producto_tipo"],
                 "fecha": r["created_at"].isoformat() if r["created_at"] else None}
                for r in directos
            ],
        },
        "override": {
            "total": len(overrides),
            "lista": [
                {"producto": r["producto_tipo"], "ref": r["producto_ref"],
                 "fecha": r["created_at"].isoformat() if r["created_at"] else None}
                for r in overrides
            ],
        },
    }
