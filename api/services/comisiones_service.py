"""Comisiones de afiliados y embajadores: acreditar cada venta y liquidar lo ganado.

Dos mitades:

1. `acreditar_venta`: UN punto de entrada para todo pago que paga alguien (plan de negocio,
   certificación, destacado, patrocinio, vista 3D, suscripción, cupo de realtor...). Resuelve
   quién compró, y le acredita al afiliado/embajador que lo refirió y al embajador del barrio
   (override). Best-effort: nunca levanta ni rompe el flujo de pago, e idempotente por pago_ref.

2. El libro para la consola: listar lo generado, completar el monto de una venta que llegó sin
   valor y anular. El pago a la persona (lote), la reversión y los reembolsos viven en
   `referido_pagos`.

El esquema de porcentajes vive en `referido_comun` (50% primer pago, 10% recurrente, 5%
override); las filas guardan el % con que se calcularon.
"""
import logging
from typing import Optional

from api.db import get_pool
from api.services import afiliado_service, embajador_service, referido_comun, referido_fiscal

logger = logging.getLogger(__name__)


# ── 1. Acreditar una venta ─────────────────────────────────────────────────────
async def usd_desde_cop(monto_cop) -> Optional[float]:
    """COP → USD con la TRM vigente (public.trm). None si no hay monto."""
    try:
        if monto_cop is None or float(monto_cop) <= 0:
            return None
        from api.services.trm_service import get_trm
        rate, _ = await get_trm("USD")
        return round(float(monto_cop) / float(rate), 2) if rate else None
    except Exception as e:
        logger.warning("usd_desde_cop(%s) falló: %s", monto_cop, e)
        return None


async def _resolver_comprador(conn, usuario_id, agent_id, email, tienda_id, barrio_id):
    """Devuelve (usuario_id, barrio_id) del comprador a partir de lo que traiga el pago."""
    if usuario_id is None and agent_id:
        usuario_id = await conn.fetchval("SELECT usuario_id FROM agent WHERE id = $1", str(agent_id))
    if tienda_id:
        t = await conn.fetchrow("SELECT subido_por, barrio_id FROM tiendas WHERE id = $1", tienda_id)
        if t:
            if usuario_id is None:
                usuario_id = t["subido_por"]
            if barrio_id is None:
                barrio_id = t["barrio_id"]
    if usuario_id is None and email:
        usuario_id = await conn.fetchval(
            "SELECT id FROM usuarios WHERE lower(email) = lower($1)", str(email).strip())
    return usuario_id, barrio_id


async def acreditar_venta(producto_tipo: str, producto_ref: Optional[str] = None,
                          pago_ref: Optional[str] = None, monto_usd: Optional[float] = None, *,
                          usuario_id: Optional[int] = None, agent_id: Optional[str] = None,
                          email: Optional[str] = None, tienda_id=None,
                          barrio_id: Optional[int] = None) -> None:
    """Acredita un pago a quien corresponda:
    - afiliado que refirió al comprador (50% el primer pago, 10% los siguientes);
    - embajador que refirió al comprador (50% / 10%);
    - embajador del barrio donde ocurre la venta (override 5%), si es una venta de barrio y el
      comprador no es el propio embajador ni su referido directo.
    `monto_usd` es lo que pagó el cliente; si no se conoce, la comisión queda 'falta monto' y se
    completa en la consola. Pasa `barrio_id` solo si la venta es de un barrio concreto.
    Best-effort: nunca levanta."""
    try:
        pool = get_pool()
        async with pool.acquire() as conn:
            uid, bid = await _resolver_comprador(conn, usuario_id, agent_id, email, tienda_id, barrio_id)
        if monto_usd is not None:
            monto_usd = round(float(monto_usd), 2)
            if monto_usd <= 0:
                monto_usd = None
        if uid is not None:
            await afiliado_service.confirmar_pago_usuario(uid, producto_tipo, producto_ref, pago_ref, monto_usd)
            await embajador_service.confirmar_pago_directo(uid, producto_tipo, producto_ref, pago_ref, monto_usd)
        if bid:
            await embajador_service.confirmar_override(
                int(bid), producto_tipo, producto_ref or "", pago_ref, uid, monto_usd)
    except Exception as e:
        logger.warning("acreditar_venta(%s, %s) falló: %s", producto_tipo, pago_ref, e)


# ── 2. Libro para la consola ───────────────────────────────────────────────────
class ComisionError(Exception):
    def __init__(self, status: int, mensaje: str):
        super().__init__(mensaje)
        self.status = status


# fuente → (tabla de movimientos, tabla de la persona, columna que las une, columna del código)
_FUENTES = {
    "afiliado": ("public.afiliado_referido", "public.afiliados", "afiliado_id", "codigo_referido"),
    "embajador": ("public.embajador_comision", "public.embajadores", "embajador_id", "codigo"),
}
_ESTADOS = ("por_pagar", "pagada", "anulada")


def _f(v):
    return float(v) if v is not None else None


def _fuente(fuente: str):
    if fuente not in _FUENTES:
        raise ComisionError(422, "Tipo de referidor inválido.")
    return _FUENTES[fuente]


def _select_items(fuente: str) -> str:
    mov, per, col, cod = _FUENTES[fuente]
    origen = "m.origen" if fuente == "embajador" else "'directo'"
    return (
        f"SELECT '{fuente}'::text AS fuente, m.id, m.{col} AS referidor_id, "
        f"p.{cod} AS codigo, pu.nombre AS referidor_nombre, pu.email AS referidor_email, "
        f"{origen} AS origen, m.producto_tipo, m.producto_ref, m.pago_ref, m.pago_tipo, "
        f"m.monto_usd, m.comision_pct, m.comision_usd, m.liquidacion, m.liquidacion_nota, "
        f"m.liquidada_at, m.liquidacion_id, m.reembolsado_at, m.ajusta_id, "
        f"m.created_at, m.updated_at, ru.nombre AS cliente_nombre, ru.email AS cliente_email "
        f"FROM {mov} m JOIN {per} p ON p.id = m.{col} JOIN usuarios pu ON pu.id = p.usuario_id "
        f"LEFT JOIN usuarios ru ON ru.id = m.referido_usuario_id "
        f"WHERE m.liquidacion IS NOT NULL"
    )


def _iso(v):
    return v.isoformat() if v else None


def _item(r) -> dict:
    return {
        "fuente": r["fuente"], "id": r["id"], "referidor_id": r["referidor_id"], "codigo": r["codigo"],
        "referidor_nombre": r["referidor_nombre"], "referidor_email": r["referidor_email"],
        "origen": r["origen"], "producto_tipo": r["producto_tipo"], "producto_ref": r["producto_ref"],
        "pago_ref": r["pago_ref"], "pago_tipo": r["pago_tipo"], "monto_usd": _f(r["monto_usd"]),
        "comision_pct": _f(r["comision_pct"]), "comision_usd": _f(r["comision_usd"]),
        "liquidacion": r["liquidacion"], "nota": r["liquidacion_nota"],
        "liquidada_at": _iso(r["liquidada_at"]),
        "liquidacion_id": r["liquidacion_id"], "reembolsado_at": _iso(r["reembolsado_at"]),
        "ajusta_id": r["ajusta_id"],
        "fecha": _iso(r["created_at"]),
        "cliente": r["cliente_nombre"] or r["cliente_email"],
    }


async def listar(conn, estado: Optional[str] = None, tipo: Optional[str] = None,
                 limit: int = 500) -> dict:
    """{resumen, por_persona, items}. estado: por_pagar|pagada|anulada|sin_monto (sin_monto = por pagar
    sin comisión calculada). tipo: afiliado|embajador."""
    if estado is not None and estado not in _ESTADOS + ("sin_monto",):
        raise ComisionError(422, "Estado inválido.")
    if tipo is not None and tipo not in _FUENTES:
        raise ComisionError(422, "Tipo de referidor inválido.")
    fuentes = [tipo] if tipo else list(_FUENTES)
    rows = []
    for f in fuentes:
        rows += await conn.fetch(_select_items(f))
    items = [_item(r) for r in rows]

    # Resumen y pagos por persona, sobre TODO lo generado (no solo lo filtrado). Un reembolso ('ajuste')
    # resta del por pagar pero no cuenta como venta, y una venta reembolsada tampoco.
    def _suma(xs, estado_):
        return round(sum(i["comision_usd"] or 0 for i in xs if i["liquidacion"] == estado_), 2)

    def _es_venta(i):
        return i["liquidacion"] != "anulada" and i["pago_tipo"] != "ajuste" and not i["reembolsado_at"]

    resumen = {
        "por_pagar_usd": _suma(items, "por_pagar"),
        "pagado_usd": _suma(items, "pagada"),
        "anulado_usd": _suma(items, "anulada"),
        "sin_monto": sum(1 for i in items if i["liquidacion"] == "por_pagar" and i["comision_usd"] is None),
        "ventas": sum(1 for i in items if _es_venta(i)),
        "ventas_usd": round(sum(i["monto_usd"] or 0 for i in items if _es_venta(i)), 2),
        "minimo_pago_usd": referido_comun.PAGO_MINIMO_USD,
    }

    pagos = {}
    for f in fuentes:
        _, per, _, _ = _FUENTES[f]
        for r in await conn.fetch(f"SELECT id, usuario_id, pago_metodo, pago_detalle FROM {per}"):
            pagos[(f, r["id"])] = (r["pago_metodo"], r["pago_detalle"], r["usuario_id"])
    fiscales = {}
    usuarios = sorted({v[2] for v in pagos.values() if v[2] is not None})
    if usuarios:
        for r in await conn.fetch(
                "SELECT * FROM public.referido_datos_fiscales WHERE usuario_id = ANY($1::int[])", usuarios):
            fiscales[r["usuario_id"]] = r
    personas: dict = {}
    for i in items:
        k = (i["fuente"], i["referidor_id"])
        metodo, detalle, uid = pagos.get(k, (None, None, None))
        p = personas.setdefault(k, {
            "fuente": i["fuente"], "referidor_id": i["referidor_id"], "codigo": i["codigo"],
            "nombre": i["referidor_nombre"], "email": i["referidor_email"],
            "por_pagar_usd": 0.0, "pagado_usd": 0.0, "sin_monto": 0, "ventas_por_pagar": 0,
            "pago_metodo": metodo, "pago_detalle": detalle,
            "datos_fiscales": referido_fiscal.estado(fiscales.get(uid), metodo),
        })
        if i["liquidacion"] == "por_pagar":
            if i["pago_tipo"] != "ajuste":
                p["ventas_por_pagar"] += 1
            if i["comision_usd"] is None:
                p["sin_monto"] += 1
            else:
                p["por_pagar_usd"] = round(p["por_pagar_usd"] + i["comision_usd"], 2)
        elif i["liquidacion"] == "pagada":
            p["pagado_usd"] = round(p["pagado_usd"] + (i["comision_usd"] or 0), 2)
    por_persona = sorted(personas.values(), key=lambda p: (-p["por_pagar_usd"], -p["sin_monto"], p["nombre"] or ""))

    if estado == "sin_monto":
        items = [i for i in items if i["liquidacion"] == "por_pagar" and i["comision_usd"] is None]
    elif estado:
        items = [i for i in items if i["liquidacion"] == estado]
    items.sort(key=lambda i: i["fecha"] or "", reverse=True)
    return {"resumen": resumen, "por_persona": por_persona, "items": items[:max(1, min(limit, 2000))]}


async def actualizar(conn, fuente: str, mov_id: int, *, monto_usd: Optional[float] = None,
                     comision_pct: Optional[float] = None, accion: Optional[str] = None,
                     nota: Optional[str] = None) -> dict:
    """Edita una venta del libro. monto_usd/comision_pct recalculan la comisión; accion:
    'anular' o 'reabrir' (vuelve a por_pagar). Una venta pagada no se edita: primero se reabre, y solo
    se reabre si NO salió en un pago registrado (ese pago se revierte entero). Pagar se hace por
    persona, con «Registrar pago» (referido_pagos.registrar_pago), no venta por venta."""
    mov, _, _, _ = _fuente(fuente)
    if accion == "pagar":
        raise ComisionError(422, "Las comisiones se pagan por persona: usa «Registrar pago».")
    if accion is not None and accion not in ("anular", "reabrir"):
        raise ComisionError(422, "Acción inválida.")
    if monto_usd is not None and not (0 < float(monto_usd) <= 1_000_000):
        raise ComisionError(422, "El monto debe ser mayor que 0.")
    if comision_pct is not None and not (0 <= float(comision_pct) <= 100):
        raise ComisionError(422, "El porcentaje debe estar entre 0 y 100.")
    async with conn.transaction():
        m = await conn.fetchrow(
            f"SELECT id, liquidacion, liquidacion_id, reembolsado_at, monto_usd, comision_pct, comision_usd, "
            f"pago_tipo FROM {mov} WHERE id = $1 FOR UPDATE", mov_id)
        if not m or m["liquidacion"] is None:
            raise ComisionError(404, "Venta no encontrada.")
        editando = monto_usd is not None or comision_pct is not None
        if m["pago_tipo"] == "ajuste" and (editando or accion == "reabrir"):
            raise ComisionError(409, "Un reembolso no se edita. Si no lo vas a descontar, anúlalo.")
        if editando:
            if m["liquidacion"] == "pagada":
                raise ComisionError(409, "Esa venta ya está pagada: reabre el pago antes de cambiarla.")
            nuevo_monto = float(monto_usd) if monto_usd is not None else _f(m["monto_usd"])
            pct = float(comision_pct) if comision_pct is not None else _f(m["comision_pct"])
            if pct is None:
                pct = referido_comun.porcentaje(fuente, m["pago_tipo"] or "recurrente")
            comision = round(nuevo_monto * pct / 100.0, 2) if nuevo_monto is not None else None
            await conn.execute(
                f"UPDATE {mov} SET monto_usd = $2, comision_pct = $3, comision_usd = $4, updated_at = NOW() "
                "WHERE id = $1", mov_id, nuevo_monto, pct, comision)
        if accion == "anular":
            if m["liquidacion"] == "pagada":
                raise ComisionError(409, "Esa venta ya está pagada: reabre el pago antes de anularla.")
            await conn.execute(
                f"UPDATE {mov} SET liquidacion = 'anulada', liquidada_at = NULL, "
                "liquidacion_nota = COALESCE($2, liquidacion_nota), updated_at = NOW() WHERE id = $1",
                mov_id, nota)
        elif accion == "reabrir":
            if m["liquidacion_id"] is not None:
                raise ComisionError(
                    409, f"Esa venta salió en el pago #{m['liquidacion_id']}: reviértelo desde «Pagos hechos».")
            if m["reembolsado_at"] is not None:
                raise ComisionError(409, "Esa venta fue reembolsada: no se puede reabrir.")
            await conn.execute(
                f"UPDATE {mov} SET liquidacion = 'por_pagar', liquidada_at = NULL, "
                "liquidacion_nota = COALESCE($2, liquidacion_nota), updated_at = NOW() WHERE id = $1",
                mov_id, nota)
        elif nota is not None:
            await conn.execute(f"UPDATE {mov} SET liquidacion_nota = $2, updated_at = NOW() WHERE id = $1",
                               mov_id, nota)
        fila = await conn.fetchrow(_select_items(fuente) + " AND m.id = $1", mov_id)
    return _item(fila)
