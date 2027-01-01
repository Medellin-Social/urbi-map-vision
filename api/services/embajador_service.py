"""Embajador — atribución directa + override territorial.

Embajador = 1 por barrio EXCLUSIVO (first-come). Gana:
- directo:  alguien usa su código (igual que afiliado).
- override: cualquier venta barrio-scoped cerrada en su barrio (slot de barrio,
            negocio featured, evento destacado), la haya traído él o no.

Reusa la tabla viva `embajadores` (guía del barrio) y escribe la atribución en
`embajador_comision` (sin tocar el flujo afiliado). Cada fila guarda monto, % y comisión en USD
(50% del primer pago directo, 10% de los siguientes, 5% de override; ver referido_comun) y queda
'por_pagar' hasta que la consola la liquide.
"""
import json
import logging
from typing import Optional

import asyncpg

from api.db import get_pool
from api.services import referido_comun, referido_detalle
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
    if referido_comun.codigo_reservado(c):
        return False   # taparía una página del sitio: medellinsocial.com/<codigo>
    en_afi = await conn.fetchval("SELECT 1 FROM public.afiliados WHERE lower(codigo_referido) = $1", c)
    en_emb = await conn.fetchval("SELECT 1 FROM public.embajadores WHERE lower(codigo) = $1", c)
    return not (en_afi or en_emb)


async def registrar_embajador(conn, nombre: str, email: str, telefono: Optional[str],
                              barrio_id: int, codigo: str) -> dict:
    """Alta del embajador: si el barrio sigue libre, crea cuenta (passwordless, neighbourhood_ambassador)
    + embajador activo + código. Devuelve {usuario_id, codigo, nuevo}. Levanta BarrioTomado / CodigoTomado.

    Se llama SOLO al aprobar una solicitud (aplicaciones_service.aprobar_referidor): nadie queda de
    embajador al aplicar. Un embajador por barrio."""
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
        # verificado = TRUE: esta función corre al aprobar la solicitud, o sea que un humano ya lo revisó.
        # barrio_page.py exige `activo AND verificado` para mostrarlo en la página de su barrio.
        await conn.execute(
            "INSERT INTO public.embajadores (usuario_id, barrio_id, codigo, activo, verificado, comision_pct) "
            "VALUES ($1, $2, $3, TRUE, TRUE, 10.0)",
            uid, barrio_id, codigo,
        )
    except asyncpg.UniqueViolationError:
        # Carrera: barrio o código tomado entre el chequeo y el insert.
        if await conn.fetchval("SELECT 1 FROM public.embajadores WHERE barrio_id = $1 AND activo", barrio_id):
            raise BarrioTomado(barrio_id)
        raise CodigoTomado(codigo)
    return {"usuario_id": uid, "codigo": codigo, "nuevo": True}


async def atribuir_directo(conn, codigo: str, referido_usuario_id: int, manual: bool = False,
                           meta: Optional[dict] = None) -> dict:
    """Atribuye un referido DIRECTO al embajador dueño del código. Mismas guardas que afiliado.
    `meta` = UTM/origen del enlace (se limpia con referido_comun.limpiar_meta)."""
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
    # Un referido tiene UN solo referidor entre afiliados Y embajadores: si ya lo atribuyó un afiliado,
    # cada pago acreditaría a los dos (los índices únicos de cada tabla no se ven entre sí).
    if await conn.fetchval(
            "SELECT 1 FROM public.afiliado_referido WHERE referido_usuario_id = $1 AND es_atribucion",
            referido_usuario_id):
        return {"attributed": False, "reason": "ya_atribuido"}
    # Un referido se atribuye una sola vez, a un solo embajador (índice uq_embajador_comision_atribucion).
    meta_limpia = referido_comun.limpiar_meta(meta)
    try:
        rid = await conn.fetchval(
            "INSERT INTO public.embajador_comision "
            "(embajador_id, origen, referido_usuario_id, estado, es_atribucion, atribucion_meta) "
            "VALUES ($1, 'directo', $2, 'pendiente', TRUE, $3::jsonb) RETURNING id",
            emb["id"], referido_usuario_id, json.dumps(meta_limpia) if meta_limpia else None)
    except asyncpg.UniqueViolationError:
        return {"attributed": False, "reason": "ya_atribuido"}
    await conn.execute("UPDATE public.embajadores SET total_referidos = total_referidos + 1 WHERE id = $1", emb["id"])
    return {"attributed": True, "reason": "ok", "comision_id": rid}


def _ref_pago(producto_tipo: str, producto_ref: Optional[str], pago_ref: Optional[str]) -> str:
    """Clave de idempotencia de la comisión: el id del pago si existe; si no (destacar un
    evento/negocio desde admin), el producto — re-editar el destacado no re-acredita."""
    return pago_ref or f"{producto_tipo}:{producto_ref or ''}"


async def confirmar_pago_directo(usuario_id: int, producto_tipo: str, producto_ref: Optional[str] = None,
                                 pago_ref: Optional[str] = None, monto_usd: Optional[float] = None) -> None:
    """Acredita al embajador que refirió a `usuario_id` por UN pago.
    Primer pago → la atribución pasa a 'pagado' (primer pago, 50%) y guarda la fecha (`primer_pago_at`).
    Pagos siguientes (renovación, otra compra) → fila nueva 'pagado' (recurrente, 10%; 7,5% cuando ya
    pasaron 24 meses desde ese primer pago). Idempotente por pago_ref. Sin `monto_usd`
    la comisión queda NULL ('falta monto') hasta que el equipo la complete. Best-effort — nunca levanta."""
    try:
        pool = get_pool()
        ref = _ref_pago(producto_tipo, producto_ref, pago_ref)
        async with pool.acquire() as conn:
            async with conn.transaction():
                atrib = await conn.fetchrow(
                    f"SELECT id, embajador_id, estado, {referido_comun.meses_sql('primer_pago_at')} AS meses "
                    "FROM public.embajador_comision "
                    "WHERE referido_usuario_id = $1 AND origen = 'directo' AND es_atribucion FOR UPDATE",
                    usuario_id)
                if not atrib:
                    return
                if await conn.fetchval(
                        "SELECT 1 FROM public.embajador_comision "
                        "WHERE embajador_id = $1 AND origen = 'directo' AND pago_ref = $2",
                        atrib["embajador_id"], ref):
                    return  # este pago ya se acreditó (reintento del webhook)
                if atrib["estado"] == "pendiente":
                    pct, comision = referido_comun.calcular("embajador", "primero", monto_usd)
                    await conn.execute(
                        "UPDATE public.embajador_comision SET estado = 'pagado', producto_tipo = $2, "
                        "producto_ref = $3, pago_ref = $4, monto_usd = $5, comision_pct = $6, "
                        "comision_usd = $7, pago_tipo = 'primero', liquidacion = 'por_pagar', "
                        "primer_pago_at = COALESCE(primer_pago_at, NOW()), updated_at = NOW() WHERE id = $1",
                        atrib["id"], producto_tipo, producto_ref, ref, monto_usd, pct, comision)
                else:
                    pct, comision = referido_comun.calcular(
                        "embajador", "recurrente", monto_usd, atrib.get("meses"))
                    await conn.execute(
                        "INSERT INTO public.embajador_comision "
                        "(embajador_id, origen, referido_usuario_id, producto_tipo, producto_ref, pago_ref, estado, "
                        "monto_usd, comision_pct, comision_usd, pago_tipo, liquidacion) "
                        "VALUES ($1, 'directo', $2, $3, $4, $5, 'pagado', $6, $7, $8, 'recurrente', 'por_pagar')",
                        atrib["embajador_id"], usuario_id, producto_tipo, producto_ref, ref,
                        monto_usd, pct, comision)
    except Exception as e:
        logger.warning("embajador.confirmar_pago_directo(%s) falló: %s", usuario_id, e)


async def confirmar_pago_directo_agente(agent_id: str, producto_tipo: str, producto_ref: Optional[str] = None,
                                        pago_ref: Optional[str] = None, monto_usd: Optional[float] = None) -> None:
    try:
        pool = get_pool()
        uid = await pool.fetchval("SELECT usuario_id FROM agent WHERE id = $1", agent_id)
        if uid:
            await confirmar_pago_directo(uid, producto_tipo, producto_ref, pago_ref, monto_usd)
    except Exception as e:
        logger.warning("embajador.confirmar_pago_directo_agente(%s) falló: %s", agent_id, e)


async def confirmar_override(barrio_id: Optional[int], producto_tipo: str, producto_ref: str,
                             pago_ref: Optional[str] = None,
                             comprador_usuario_id: Optional[int] = None,
                             monto_usd: Optional[float] = None) -> None:
    """Override territorial (5%; 2,5% cuando ese negocio ya lleva 24 meses pagando en el barrio): credita al
    embajador ACTIVO del barrio por una venta cerrada ahí.
    NO acredita si el comprador es el propio embajador o su referido directo — esa venta ya
    paga como directo ("nunca ambos en la misma cuenta"). Idempotente por pago_ref.
    Se inserta ya 'pagado' (la venta ya ocurrió). Best-effort — nunca levanta."""
    if not barrio_id:
        return
    try:
        pool = get_pool()
        emb = await pool.fetchrow(
            "SELECT id, usuario_id FROM public.embajadores WHERE barrio_id = $1 AND activo", barrio_id)
        if not emb:
            return
        if comprador_usuario_id is not None:
            if comprador_usuario_id == emb["usuario_id"]:
                return
            if await pool.fetchval(
                    "SELECT 1 FROM public.embajador_comision WHERE embajador_id = $1 AND origen = 'directo' "
                    "AND es_atribucion AND referido_usuario_id = $2", emb["id"], comprador_usuario_id):
                return
        # Meses que lleva ESE negocio pagando en el barrio (desde su primer override). Sin comprador
        # conocido, o la primera vez, no hay historia: tarifa inicial.
        meses = None
        if comprador_usuario_id is not None:
            meses = await pool.fetchval(
                f"SELECT {referido_comun.meses_sql('MIN(created_at)')} FROM public.embajador_comision "
                "WHERE embajador_id = $1 AND origen = 'override' AND pago_tipo = 'override' "
                "AND cliente_usuario_id = $2", emb["id"], comprador_usuario_id)
        pct, comision = referido_comun.calcular("embajador", "override", monto_usd, meses)
        try:
            await pool.execute(
                "INSERT INTO public.embajador_comision "
                "(embajador_id, origen, producto_tipo, producto_ref, pago_ref, barrio_id, estado, "
                "monto_usd, comision_pct, comision_usd, pago_tipo, liquidacion, cliente_usuario_id) "
                "VALUES ($1, 'override', $2, $3, $4, $5, 'pagado', $6, $7, $8, 'override', 'por_pagar', $9)",
                emb["id"], producto_tipo, producto_ref, _ref_pago(producto_tipo, producto_ref, pago_ref), barrio_id,
                monto_usd, pct, comision, comprador_usuario_id)
        except asyncpg.UniqueViolationError:
            pass  # este pago ya se acreditó
    except Exception as e:
        logger.warning("embajador.confirmar_override(barrio=%s) falló: %s", barrio_id, e)


async def confirmar_override_agente(barrio_id: Optional[int], producto_tipo: str, producto_ref: str,
                                    pago_ref: Optional[str], agent_id: str,
                                    monto_usd: Optional[float] = None) -> None:
    """confirmar_override con el comprador identificado por su agent_id."""
    try:
        uid = await get_pool().fetchval("SELECT usuario_id FROM agent WHERE id = $1", agent_id)
    except Exception as e:
        logger.warning("embajador.confirmar_override_agente(%s) falló: %s", agent_id, e)
        return
    await confirmar_override(barrio_id, producto_tipo, producto_ref, pago_ref, uid, monto_usd)


def _mask_email(email: str) -> str:
    try:
        user, dom = email.split("@", 1)
        return f"{user[0]}***@{dom}"
    except Exception:
        return "***"


async def panel_embajador(conn, usuario_id: int) -> Optional[dict]:
    emb = await conn.fetchrow(
        "SELECT id, codigo, barrio_id, activo FROM public.embajadores WHERE usuario_id = $1",
        usuario_id)
    if not emb:
        return None
    directos = await conn.fetch(
        "SELECT c.estado, c.producto_tipo, c.producto_ref, c.created_at, c.es_atribucion, c.referido_usuario_id, "
        "c.monto_usd, c.comision_pct, c.comision_usd, c.pago_tipo, c.liquidacion, c.reembolsado_at, "
        "u.nombre, u.email, u.created_at AS usuario_desde "
        "FROM public.embajador_comision c LEFT JOIN usuarios u ON u.id = c.referido_usuario_id "
        "WHERE c.embajador_id = $1 AND c.origen = 'directo' ORDER BY c.created_at DESC LIMIT 200",
        emb["id"])
    det_directos = await referido_detalle.detalle_referidos(conn, [
        {"usuario_id": r["referido_usuario_id"], "producto_tipo": r["producto_tipo"],
         "producto_ref": r["producto_ref"], "usuario_desde": r["usuario_desde"]} for r in directos])
    overrides = await conn.fetch(
        "SELECT producto_tipo, producto_ref, created_at, comision_pct, comision_usd, liquidacion, pago_tipo, "
        "reembolsado_at FROM public.embajador_comision "
        "WHERE embajador_id = $1 AND origen = 'override' ORDER BY created_at DESC LIMIT 200",
        emb["id"])
    det_override = await referido_detalle.detalle_referidos(conn, [
        {"usuario_id": None, "producto_tipo": r["producto_tipo"], "producto_ref": r["producto_ref"]}
        for r in overrides])
    barrio_nombre = None
    if emb["barrio_id"] is not None:
        try:
            barrio_nombre = await conn.fetchval("SELECT nombre FROM raw.barrios WHERE id = $1", emb["barrio_id"])
        except Exception:
            pass
    # Los conteos salen de TODO el libro; las listas de abajo muestran solo las últimas 200 filas.
    cuenta = referido_detalle.contar_personas(await conn.fetch(
        "SELECT created_at, estado, es_atribucion, referido_usuario_id, liquidacion, pago_tipo, reembolsado_at "
        "FROM public.embajador_comision WHERE embajador_id = $1 AND origen = 'directo'", emb["id"]))
    # Ventas en su barrio: las reales (sin reembolsos ni anuladas).
    ventas_barrio = await conn.fetch(
        "SELECT created_at, liquidacion, pago_tipo, reembolsado_at FROM public.embajador_comision "
        "WHERE embajador_id = $1 AND origen = 'override'", emb["id"])
    ventas_barrio = [v for v in ventas_barrio if v["liquidacion"] != "anulada" and v["pago_tipo"] != "ajuste"
                     and v["reembolsado_at"] is None]
    return {
        "codigo": emb["codigo"],
        "barrio_id": emb["barrio_id"],
        "barrio_nombre": barrio_nombre,
        "esquema": referido_comun.esquema_publico("embajador"),
        "ganancias": await referido_comun.ganancias(conn, "embajador", emb["id"]),
        "activo": emb["activo"],
        # Los pagos que ya le hicimos (lotes), el más reciente primero.
        "pagos_hechos": await referido_comun.pagos_hechos(conn, "embajador", emb["id"]),
        "directos": {
            # total/pendientes/pagados cuentan PERSONAS; `pagos` cuenta pagos (renovaciones incluidas).
            "total": cuenta["total"],
            "pendientes": cuenta["pendientes"],
            "pagados": cuenta["pagados"],
            "pagos": cuenta["pagos"],
            "conversion_pct": cuenta["conversion_pct"],
            "por_mes": cuenta["por_mes"],
            "lista": [
                {"nombre": r["nombre"] or _mask_email(r["email"] or ""),
                 "estado": r["estado"], "producto": r["producto_tipo"],
                 "fecha": r["created_at"].isoformat() if r["created_at"] else None,
                 "es_atribucion": bool(r["es_atribucion"]),
                 "pago_tipo": r["pago_tipo"], "liquidacion": r["liquidacion"],
                 "reembolsado": r["reembolsado_at"] is not None,
                 "monto_usd": float(r["monto_usd"]) if r["monto_usd"] is not None else None,
                 "comision_pct": float(r["comision_pct"]) if r["comision_pct"] is not None else None,
                 "comision_usd": float(r["comision_usd"]) if r["comision_usd"] is not None else None, **d}
                for r, d in zip(directos, det_directos)
            ],
        },
        "override": {
            "total": len(ventas_barrio),
            "por_mes": referido_detalle.serie_mensual((v["created_at"], "pagado", False) for v in ventas_barrio),
            "lista": [
                # De un override no se muestra lo que pagó el vecino, solo la comisión que le toca al embajador.
                {"producto": r["producto_tipo"], "ref": r["producto_ref"],
                 "fecha": r["created_at"].isoformat() if r["created_at"] else None,
                 "liquidacion": r["liquidacion"], "pago_tipo": r["pago_tipo"],
                 "reembolsado": r["reembolsado_at"] is not None,
                 "comision_pct": float(r["comision_pct"]) if r["comision_pct"] is not None else None,
                 "comision_usd": float(r["comision_usd"]) if r["comision_usd"] is not None else None, **d}
                for r, d in zip(overrides, det_override)
            ],
        },
    }
