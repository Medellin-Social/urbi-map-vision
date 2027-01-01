"""Afiliado — atribución de referidos (modelo link viral).

El afiliado comparte `medellinsocial.com/CODIGO` (el viejo `?ref=CODIGO` sigue funcionando).
Cuando un usuario NUEVO se registra trayendo ese código → fila en public.afiliado_referido
(estado 'pendiente'). Cuando ese usuario PAGA algo → la fila pasa a 'pagado' y queda con su
monto y su comisión en USD (50% del primer pago, 10% de los siguientes; ver referido_comun),
'por_pagar' hasta que la consola la liquide.

Sin dependencias de routers (lo importan el router afiliados + los call-sites de
pago) → módulo hoja, sin riesgo de import circular.
"""
import json
import logging
import secrets
from typing import Optional

import asyncpg
import bcrypt

from api.db import get_pool
from api.services import referido_comun, referido_detalle

logger = logging.getLogger(__name__)

# ponytail: ventana de 30 días — atribuye signups recientes vía el link, no un
# usuario viejo que clickea un link hoy. Subir/bajar si el ciclo de venta lo pide.
_ATRIB_DIAS = 30


class CodigoTomado(Exception):
    """El código de referido que el afiliado pidió ya lo usa otro afiliado."""


def _random_hash() -> str:
    """Password inutilizable: la cuenta del afiliado es passwordless (entra por
    magic-link). Misma forma que crea el flujo magic-link en auth.py."""
    return bcrypt.hashpw(secrets.token_urlsafe(32).encode(), bcrypt.gensalt()).decode()


async def _codigo_de_usuario(conn, usuario_id: int) -> Optional[str]:
    return await conn.fetchval(
        "SELECT codigo_referido FROM public.afiliados WHERE usuario_id = $1", usuario_id
    )


async def crear_afiliado_con_codigo(conn, usuario_id: int, codigo: str) -> str:
    """Crea la fila afiliado con el código que eligió el afiliado. Idempotente: si ya
    es afiliado conserva su código (ignora el pedido). Levanta CodigoTomado si otro
    afiliado O un embajador ya usa ese código (el resolver de /atribuir mira primero a
    los afiliados: un código repetido le quitaría sus referidos al embajador)."""
    existente = await _codigo_de_usuario(conn, usuario_id)
    if existente:
        return existente
    codigo = codigo.strip().lower()
    if referido_comun.codigo_reservado(codigo):
        raise CodigoTomado(codigo)   # taparía una página del sitio: medellinsocial.com/<codigo>
    dueno = await conn.fetchval(
        "SELECT usuario_id FROM public.afiliados WHERE lower(codigo_referido) = $1", codigo
    )
    if dueno is not None and dueno != usuario_id:
        raise CodigoTomado(codigo)
    if await conn.fetchval("SELECT 1 FROM public.embajadores WHERE lower(codigo) = $1", codigo):
        raise CodigoTomado(codigo)
    try:
        return await conn.fetchval(
            "INSERT INTO public.afiliados (usuario_id, codigo_referido) "
            "VALUES ($1, $2) RETURNING codigo_referido",
            usuario_id, codigo,
        )
    except asyncpg.UniqueViolationError:
        # Carrera: o este usuario ya quedó afiliado, o alguien tomó el código en paralelo.
        existente = await _codigo_de_usuario(conn, usuario_id)
        if existente:
            return existente
        raise CodigoTomado(codigo)


async def registrar_afiliado(conn, nombre: str, email: str, telefono: Optional[str], codigo: str) -> dict:
    """Crea/encuentra la cuenta usuario (passwordless, verificada, community_affiliate)
    y su fila afiliado con el código elegido. Devuelve {usuario_id, codigo, nuevo}.
    Levanta CodigoTomado si el código ya es de otro afiliado.

    Seguro aunque aplicar sea público: la fila nace con password aleatorio y nadie
    puede loguearse sin probar el inbox (magic-link) — mismo patrón que magic-link."""
    email = email.strip().lower()
    uid = await conn.fetchval("SELECT id FROM usuarios WHERE lower(email) = $1", email)
    nuevo = uid is None
    if uid is None:
        uid = await conn.fetchval(
            "INSERT INTO usuarios (email, password_hash, nombre, telefono, "
            "origen_registro, email_verificado, customer_type) "
            "VALUES ($1, $2, $3, $4, 'afiliado', TRUE, 'community_affiliate') RETURNING id",
            email, _random_hash(), nombre, telefono,
        )
    else:
        # Usuario ya existente que aplica → marca el tipo solo si no tenía otro.
        await conn.execute(
            "UPDATE usuarios SET customer_type = COALESCE(customer_type, 'community_affiliate') "
            "WHERE id = $1",
            uid,
        )
    codigo_final = await crear_afiliado_con_codigo(conn, uid, codigo)
    return {"usuario_id": uid, "codigo": codigo_final, "nuevo": nuevo}


async def atribuir_referido(conn, codigo: str, referido_usuario_id: int,
                            manual: bool = False, meta: Optional[dict] = None) -> dict:
    """Registra la atribución (estado 'pendiente'). Devuelve {attributed, reason}.
    Guardas: código activo, no auto-referido, sin atribución previa. La guarda de
    'cuenta reciente' SOLO aplica al camino pasivo (?ref link): cuando el usuario
    escribe el código a propósito en un form de pago (manual=True) se salta — ahí
    la intención es explícita sin importar la edad de la cuenta.
    `meta` = UTM/origen del enlace (se limpia con referido_comun.limpiar_meta).
    Idempotente (UNIQUE referido_usuario_id)."""
    af = await conn.fetchrow(
        "SELECT id, usuario_id FROM public.afiliados "
        "WHERE lower(codigo_referido) = lower($1) AND activo",
        codigo,
    )
    if not af:
        return {"attributed": False, "reason": "codigo_invalido"}
    if af["usuario_id"] == referido_usuario_id:
        return {"attributed": False, "reason": "auto_referido"}
    if not manual:
        reciente = await conn.fetchval(
            "SELECT created_at > NOW() - make_interval(days => $2) "
            "FROM usuarios WHERE id = $1",
            referido_usuario_id, _ATRIB_DIAS,
        )
        if not reciente:
            return {"attributed": False, "reason": "cuenta_no_reciente"}
    # Un referido tiene UN solo referidor entre afiliados Y embajadores (ver embajador_service.atribuir_directo).
    if await conn.fetchval(
            "SELECT 1 FROM public.embajador_comision "
            "WHERE referido_usuario_id = $1 AND origen = 'directo' AND es_atribucion",
            referido_usuario_id):
        return {"attributed": False, "reason": "ya_atribuido"}
    meta_limpia = referido_comun.limpiar_meta(meta)
    ref_id = await conn.fetchval(
        "INSERT INTO public.afiliado_referido (afiliado_id, referido_usuario_id, estado, es_atribucion, "
        "atribucion_meta) VALUES ($1, $2, 'pendiente', TRUE, $3::jsonb) "
        "ON CONFLICT (referido_usuario_id) WHERE es_atribucion DO NOTHING RETURNING id",
        af["id"], referido_usuario_id, json.dumps(meta_limpia) if meta_limpia else None,
    )
    if ref_id is None:
        return {"attributed": False, "reason": "ya_atribuido"}
    await conn.execute(
        "UPDATE public.afiliados SET total_referidos = total_referidos + 1 WHERE id = $1",
        af["id"],
    )
    return {"attributed": True, "reason": "ok", "referido_id": ref_id}


async def confirmar_pago_usuario(usuario_id: int, producto_tipo: str,
                                 producto_ref: Optional[str] = None,
                                 pago_ref: Optional[str] = None,
                                 monto_usd: Optional[float] = None) -> None:
    """Acredita al afiliado que refirió a `usuario_id` por UN pago.
    Primer pago → la atribución pasa a 'pagado' (comisión de primer pago, 50%). Pagos siguientes
    (renovación, otra compra) → fila nueva 'pagado' (recurrente, 10%). Idempotente por pago_ref
    (sin id de pago: el producto, así re-editar un destacado no re-acredita).
    `monto_usd` = lo que pagó el referido; si no se conoce la comisión queda NULL ('falta monto')
    y el equipo la completa en la consola. NUNCA levanta — no rompe el flujo de pago."""
    try:
        pool = get_pool()
        ref = pago_ref or f"{producto_tipo}:{producto_ref or ''}"
        async with pool.acquire() as conn:
            async with conn.transaction():
                atrib = await conn.fetchrow(
                    "SELECT id, afiliado_id, estado FROM public.afiliado_referido "
                    "WHERE referido_usuario_id = $1 AND es_atribucion FOR UPDATE",
                    usuario_id)
                if not atrib:
                    return
                if await conn.fetchval(
                        "SELECT 1 FROM public.afiliado_referido WHERE afiliado_id = $1 AND pago_ref = $2",
                        atrib["afiliado_id"], ref):
                    return  # este pago ya se acreditó (reintento del webhook)
                if atrib["estado"] == "pendiente":
                    pct, comision = referido_comun.calcular("afiliado", "primero", monto_usd)
                    await conn.execute(
                        "UPDATE public.afiliado_referido SET estado = 'pagado', producto_tipo = $2, "
                        "producto_ref = $3, pago_ref = $4, monto_usd = $5, comision_pct = $6, "
                        "comision_usd = $7, pago_tipo = 'primero', liquidacion = 'por_pagar', "
                        "updated_at = NOW() WHERE id = $1",
                        atrib["id"], producto_tipo, producto_ref, ref, monto_usd, pct, comision)
                else:
                    pct, comision = referido_comun.calcular("afiliado", "recurrente", monto_usd)
                    await conn.execute(
                        "INSERT INTO public.afiliado_referido "
                        "(afiliado_id, referido_usuario_id, producto_tipo, producto_ref, pago_ref, estado, "
                        "monto_usd, comision_pct, comision_usd, pago_tipo, liquidacion) "
                        "VALUES ($1, $2, $3, $4, $5, 'pagado', $6, $7, $8, 'recurrente', 'por_pagar')",
                        atrib["afiliado_id"], usuario_id, producto_tipo, producto_ref, ref,
                        monto_usd, pct, comision)
    except Exception as e:
        logger.warning("confirmar_pago_usuario(%s) falló: %s", usuario_id, e)


async def confirmar_pago_agente(agent_id: str, producto_tipo: str,
                                producto_ref: Optional[str] = None,
                                pago_ref: Optional[str] = None,
                                monto_usd: Optional[float] = None) -> None:
    """Variante para pagos que llegan con agent_id (slot realtor) → resuelve usuario."""
    try:
        pool = get_pool()
        uid = await pool.fetchval("SELECT usuario_id FROM agent WHERE id = $1", agent_id)
        if uid:
            await confirmar_pago_usuario(uid, producto_tipo, producto_ref, pago_ref, monto_usd)
    except Exception as e:
        logger.warning("confirmar_pago_agente(%s) falló: %s", agent_id, e)


def _mask_email(email: str) -> str:
    try:
        user, dom = email.split("@", 1)
        return f"{user[0]}***@{dom}"
    except Exception:
        return "***"


async def panel_afiliado(conn, usuario_id: int) -> Optional[dict]:
    """Datos del dashboard del afiliado. None si el usuario no es afiliado."""
    af = await conn.fetchrow(
        "SELECT id, codigo_referido, activo, created_at FROM public.afiliados WHERE usuario_id = $1",
        usuario_id,
    )
    if not af:
        return None
    refs = await conn.fetch(
        "SELECT r.estado, r.producto_tipo, r.producto_ref, r.created_at, r.es_atribucion, "
        "r.monto_usd, r.comision_pct, r.comision_usd, r.pago_tipo, r.liquidacion, "
        "r.referido_usuario_id, r.reembolsado_at, u.nombre, u.email, u.created_at AS usuario_desde "
        "FROM public.afiliado_referido r JOIN usuarios u ON u.id = r.referido_usuario_id "
        "WHERE r.afiliado_id = $1 ORDER BY r.created_at DESC LIMIT 200",
        af["id"],
    )
    detalle = await referido_detalle.detalle_referidos(conn, [
        {"usuario_id": r["referido_usuario_id"], "producto_tipo": r["producto_tipo"],
         "producto_ref": r["producto_ref"], "usuario_desde": r["usuario_desde"]} for r in refs])
    # total/pendientes/pagados cuentan PERSONAS; `pagos` cuenta pagos (renovaciones incluidas). Se cuenta sobre TODO
    # el libro: la lista de abajo muestra solo las últimas 200 filas y con volumen subcontaría.
    cuenta = referido_detalle.contar_personas(await conn.fetch(
        "SELECT created_at, estado, es_atribucion, referido_usuario_id, liquidacion, pago_tipo, reembolsado_at "
        "FROM public.afiliado_referido WHERE afiliado_id = $1", af["id"]))
    return {
        "codigo": af["codigo_referido"],
        "esquema": referido_comun.esquema_publico("afiliado"),
        "ganancias": await referido_comun.ganancias(conn, "afiliado", af["id"]),
        "activo": af["activo"],
        "afiliado_desde": af["created_at"].isoformat() if af["created_at"] else None,
        "total": cuenta["total"],
        "pendientes": cuenta["pendientes"],
        "pagados": cuenta["pagados"],
        "pagos": cuenta["pagos"],
        "conversion_pct": cuenta["conversion_pct"],
        "por_mes": cuenta["por_mes"],
        # Los pagos que ya le hicimos (lotes), el más reciente primero. `pagos` de arriba es un conteo.
        "pagos_hechos": await referido_comun.pagos_hechos(conn, "afiliado", af["id"]),
        "referidos": [
            {
                "nombre": r["nombre"] or _mask_email(r["email"] or ""),
                "estado": r["estado"],
                "producto": r["producto_tipo"],
                "fecha": r["created_at"].isoformat() if r["created_at"] else None,
                "es_atribucion": bool(r["es_atribucion"]),
                "pago_tipo": r["pago_tipo"],
                "liquidacion": r["liquidacion"],
                "reembolsado": r["reembolsado_at"] is not None,
                "monto_usd": float(r["monto_usd"]) if r["monto_usd"] is not None else None,
                "comision_pct": float(r["comision_pct"]) if r["comision_pct"] is not None else None,
                "comision_usd": float(r["comision_usd"]) if r["comision_usd"] is not None else None,
                **d,
            }
            for r, d in zip(refs, detalle)
        ],
    }
