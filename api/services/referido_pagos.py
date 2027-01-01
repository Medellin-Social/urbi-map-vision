"""Pagos a afiliados y embajadores: lotes de pago, reversión y reembolsos.

- `registrar_pago`: deja UN lote por cada pago hecho a una persona. El dinero sale por fuera del
  sistema (transferencia, Nequi, PayPal…); aquí queda el soporte: monto en USD, TRM, COP, retención,
  referencia de la transferencia, comprobante, número de cuenta de cobro, quién lo registró y el método
  con que se le pagó en ese momento. Cada venta pagada queda ligada a su lote y ya no cambia de monto.
- `revertir_lote`: un pago registrado por error NO se edita: se revierte (con motivo) y sus ventas
  vuelven a «por pagar».
- `reembolsar_venta`: cuando un cliente pide que le devuelvan un pago, la comisión se corrige:
  si aún no se pagó, se anula; si ya se pagó (o el reembolso es parcial), se agrega una fila 'ajuste' con
  comisión NEGATIVA que se descuenta del próximo pago. Nada se borra ni se reescribe.

Los avisos a la persona son best-effort: un aviso que falla no deshace el pago.
"""
import logging
from typing import Optional

from api.services import comisiones_service, referido_comun, referido_fiscal
from api.services.comisiones_service import ComisionError, _FUENTES, _fuente
from api.services.notificaciones_service import notificar

logger = logging.getLogger(__name__)

_TRM_MIN, _TRM_MAX = 500.0, 20000.0


def _usd(n) -> str:
    return f"US${float(n):,.2f}"


def _lote(r, ventas_extra: Optional[dict] = None) -> dict:
    d = {
        "id": r["id"], "fuente": r["fuente"], "referidor_id": r["referidor_id"],
        "fecha": r["created_at"].isoformat() if r["created_at"] else None,
        "monto_usd": float(r["monto_usd"]), "trm_cop": float(r["trm_cop"]) if r["trm_cop"] is not None else None,
        "monto_cop": float(r["monto_cop"]) if r["monto_cop"] is not None else None,
        "retencion_cop": float(r["retencion_cop"] or 0),
        "neto_cop": float(r["neto_cop"]) if r["neto_cop"] is not None else None,
        "metodo": r["metodo"], "referencia": r["referencia"], "comprobante_url": r["comprobante_url"],
        "soporte_numero": r["soporte_numero"], "estado": r["estado"], "ventas": r["ventas"],
        "liquidado_por": r["liquidado_por"], "nota": r["nota"], "revertido_motivo": r["revertido_motivo"],
    }
    if ventas_extra:
        d.update(ventas_extra)
    return d


# ── Registrar un pago ──────────────────────────────────────────────────────────
async def registrar_pago(conn, fuente: str, referidor_id: int, *, admin_email: str,
                         trm_cop: Optional[float] = None, retencion_cop: float = 0.0,
                         referencia: Optional[str] = None, comprobante_url: Optional[str] = None,
                         soporte_numero: Optional[str] = None, nota: Optional[str] = None) -> dict:
    """Registra el pago de TODO lo que la persona tiene por pagar (ventas con comisión ya calculada).
    Exige datos fiscales completos y un saldo positivo que llegue al mínimo; si no, no toca nada."""
    mov, per, col, _ = _fuente(fuente)
    if retencion_cop is None or float(retencion_cop) < 0:
        raise ComisionError(422, "La retención no puede ser negativa.")
    if trm_cop is not None and not (_TRM_MIN <= float(trm_cop) <= _TRM_MAX):
        raise ComisionError(422, "La TRM no parece correcta (pesos por dólar).")
    lote = None
    async with conn.transaction():
        # Bloquea a la persona: dos pagos a la vez no toman las mismas ventas.
        p = await conn.fetchrow(
            f"SELECT id, usuario_id, pago_metodo, pago_detalle FROM {per} WHERE id = $1 FOR UPDATE", referidor_id)
        if not p:
            raise ComisionError(404, "Persona no encontrada.")
        fiscal = await referido_fiscal.leer(conn, p["usuario_id"])
        pendientes = referido_fiscal.faltan(fiscal, p["pago_metodo"])
        if pendientes:
            raise ComisionError(
                409, "Faltan los datos fiscales o de cobro de esta persona (" + ", ".join(pendientes) +
                "). Pídeselos antes de pagar: la comisión no se pierde, queda acumulada.")
        filas = await conn.fetch(
            f"SELECT id, comision_usd FROM {mov} WHERE {col} = $1 AND liquidacion = 'por_pagar' "
            "AND comision_usd IS NOT NULL AND liquidacion_id IS NULL ORDER BY id FOR UPDATE", referidor_id)
        sin_monto = int(await conn.fetchval(
            f"SELECT COUNT(*) FROM {mov} WHERE {col} = $1 AND liquidacion = 'por_pagar' "
            "AND comision_usd IS NULL", referidor_id) or 0)
        if not filas:
            raise ComisionError(409, "Esta persona no tiene comisiones por pagar.")
        total = round(sum(float(r["comision_usd"]) for r in filas), 2)
        if total <= 0:
            raise ComisionError(
                409, f"El saldo es {_usd(total)}: los reembolsos compensan lo que ganó. "
                     "Se descuenta de sus próximas comisiones.")
        minimo = referido_comun.PAGO_MINIMO_USD
        if total < minimo:
            raise ComisionError(
                409, f"Tiene {_usd(total)} por pagar, por debajo del mínimo de {_usd(minimo)}. Se acumula.")
        trm = float(trm_cop) if trm_cop is not None else None
        if trm is None:
            from api.services.trm_service import get_trm
            tasa, vigencia = await get_trm("USD")
            if vigencia is None:
                raise ComisionError(409, "No hay una TRM vigente en el sistema: escríbela a mano.")
            trm = float(tasa)
        monto_cop = round(total * trm, 2)
        retencion = round(float(retencion_cop), 2)
        if retencion > monto_cop:
            raise ComisionError(422, "La retención no puede ser mayor que el monto a pagar.")
        neto_cop = round(monto_cop - retencion, 2)
        lote = await conn.fetchrow(
            "INSERT INTO public.referido_liquidacion (fuente, referidor_id, usuario_id, monto_usd, trm_cop, "
            "monto_cop, retencion_cop, neto_cop, metodo, detalle_pago, referencia, comprobante_url, "
            "soporte_numero, ventas, liquidado_por, nota) "
            "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *",
            fuente, referidor_id, p["usuario_id"], total, trm, monto_cop, retencion, neto_cop,
            p["pago_metodo"], p["pago_detalle"], referencia, comprobante_url, soporte_numero, len(filas),
            admin_email, nota)
        await conn.execute(
            f"UPDATE {mov} SET liquidacion = 'pagada', liquidada_at = NOW(), liquidacion_id = $2, "
            "liquidacion_nota = COALESCE($3, liquidacion_nota), updated_at = NOW() WHERE id = ANY($1::int[])",
            [r["id"] for r in filas], lote["id"], nota)
    await notificar(
        conn, p["usuario_id"], "comision", "Te enviamos tu pago",
        f"Registramos un pago de {_usd(total)} por tus comisiones"
        + (f" (referencia {referencia})" if referencia else "") + ".",
        "/embajador/panel#ganancias" if fuente == "embajador" else "/afiliado/panel#ganancias",
        f"pago:{lote['id']}")
    return _lote(lote, {"sin_monto": sin_monto})


# ── Revertir un pago ───────────────────────────────────────────────────────────
async def revertir_lote(conn, lote_id: int, motivo: str, admin_email: str) -> dict:
    """Un pago registrado por error vuelve a «por pagar» (las ventas quedan libres otra vez)."""
    motivo = (motivo or "").strip()
    if len(motivo) < 5:
        raise ComisionError(422, "Escribe el motivo (mínimo 5 caracteres).")
    async with conn.transaction():
        lote = await conn.fetchrow("SELECT * FROM public.referido_liquidacion WHERE id = $1 FOR UPDATE", lote_id)
        if not lote:
            raise ComisionError(404, "Pago no encontrado.")
        if lote["estado"] != "pagada":
            raise ComisionError(409, "Ese pago ya estaba revertido.")
        mov, _, _, _ = _fuente(lote["fuente"])
        await conn.execute(
            "UPDATE public.referido_liquidacion SET estado = 'revertida', revertido_por = $2, "
            "revertido_at = NOW(), revertido_motivo = $3 WHERE id = $1", lote_id, admin_email, motivo)
        n = await conn.fetchval(
            f"WITH r AS (UPDATE {mov} SET liquidacion = 'por_pagar', liquidada_at = NULL, liquidacion_id = NULL, "
            "liquidacion_nota = $2, updated_at = NOW() WHERE liquidacion_id = $1 RETURNING id) "
            "SELECT COUNT(*) FROM r", lote_id, f"Pago #{lote_id} revertido: {motivo}"[:500])
    await notificar(
        conn, lote["usuario_id"], "comision", "Corregimos un pago",
        f"El pago de {_usd(lote['monto_usd'])} se registró por error y quedó sin efecto. Lo volvemos a gestionar.",
        "/embajador/panel#ganancias" if lote["fuente"] == "embajador" else "/afiliado/panel#ganancias",
        f"pago:{lote_id}:revertido")
    return {"id": lote_id, "estado": "revertida", "ventas": int(n or 0)}


# ── Consultas ──────────────────────────────────────────────────────────────────
async def listar_lotes(conn, fuente: Optional[str] = None, referidor_id: Optional[int] = None,
                       limit: int = 200) -> list[dict]:
    if fuente is not None and fuente not in _FUENTES:
        raise ComisionError(422, "Tipo de referidor inválido.")
    rows = await conn.fetch(
        "SELECT l.*, u.nombre AS persona_nombre, COALESCE(a.codigo_referido, e.codigo) AS persona_codigo "
        "FROM public.referido_liquidacion l JOIN public.usuarios u ON u.id = l.usuario_id "
        "LEFT JOIN public.afiliados a ON l.fuente = 'afiliado' AND a.id = l.referidor_id "
        "LEFT JOIN public.embajadores e ON l.fuente = 'embajador' AND e.id = l.referidor_id "
        "WHERE ($1::text IS NULL OR l.fuente = $1) AND ($2::int IS NULL OR l.referidor_id = $2) "
        "ORDER BY l.created_at DESC, l.id DESC LIMIT $3",
        fuente, referidor_id, max(1, min(limit, 500)))
    return [_lote(r, {"nombre": r["persona_nombre"], "codigo": r["persona_codigo"]}) for r in rows]


async def lotes_de_persona(conn, fuente: str, referidor_id: int, limit: int = 50) -> list[dict]:
    """Lo que ve la propia persona en su panel. La consulta vive en referido_comun (módulo hoja) porque la
    usan los servicios de afiliado y embajador, y este módulo los importa a ellos."""
    return await referido_comun.pagos_hechos(conn, fuente, referidor_id, limit)


# ── Reembolsos ─────────────────────────────────────────────────────────────────
_SEL_REEMBOLSO = (
    "SELECT id, {col} AS persona_id, {origen} AS origen, referido_usuario_id, producto_tipo, producto_ref, "
    "{barrio} AS barrio_id, monto_usd, comision_pct, comision_usd, liquidacion, reembolsado_at "
    "FROM {mov} WHERE pago_ref = $1 AND pago_tipo IS DISTINCT FROM 'ajuste' "
    "AND liquidacion IN ('por_pagar','pagada') ORDER BY id FOR UPDATE"
)


async def reembolsar_venta(conn, pago_ref: str, motivo: str, monto_reembolso_usd: Optional[float] = None,
                           origen_evento: str = "consola") -> dict:
    """El cliente recuperó su dinero: corrige TODAS las comisiones que salieron de ese pago (afiliado,
    embajador directo y override del barrio). `monto_reembolso_usd` = lo devuelto al cliente; vacío = todo.
    Devuelve {filas, anuladas, ajustes, total_descontado_usd, ya_reembolsadas}; `filas = 0` si ese pago no
    generó comisión (lo normal cuando nadie refirió al cliente) o ya estaba reembolsado por completo
    (`ya_reembolsadas > 0`): en ese caso no cambia nada."""
    pago_ref = (pago_ref or "").strip()
    motivo = (motivo or "").strip()
    if not pago_ref:
        raise ComisionError(422, "Falta el identificador del pago.")
    if len(motivo) < 5:
        raise ComisionError(422, "Escribe el motivo del reembolso (mínimo 5 caracteres).")
    if monto_reembolso_usd is not None and not (0 < float(monto_reembolso_usd) <= 1_000_000):
        raise ComisionError(422, "El monto reembolsado debe ser mayor que 0.")
    nota = f"Reembolso ({origen_evento}): {motivo}"[:500]
    res = {"filas": 0, "anuladas": 0, "ajustes": 0, "total_descontado_usd": 0.0, "ya_reembolsadas": 0}
    avisar: dict = {}   # usuario_id → (fuente, USD descontados)
    async with conn.transaction():
        for fuente, (mov, per, col, _) in _FUENTES.items():
            origen = "origen" if fuente == "embajador" else "'directo'"
            barrio = "barrio_id" if fuente == "embajador" else "NULL::int"
            filas = await conn.fetch(_SEL_REEMBOLSO.format(col=col, origen=origen, barrio=barrio, mov=mov), pago_ref)
            for f in filas:
                if f["reembolsado_at"] is not None:
                    res["ya_reembolsadas"] += 1
                    continue
                res["filas"] += 1
                monto = float(f["monto_usd"]) if f["monto_usd"] is not None else None
                ya = float(await conn.fetchval(
                    f"SELECT COALESCE(-SUM(monto_usd), 0) FROM {mov} WHERE ajusta_id = $1", f["id"]) or 0)
                if monto is None:
                    if monto_reembolso_usd is not None:
                        raise ComisionError(
                            409, "Una de las ventas de este pago no tiene monto registrado: complétalo antes de "
                                 "reembolsar una parte.")
                    restante = None
                else:
                    restante = round(monto - ya, 2)
                total = monto_reembolso_usd is None
                reembolso = restante if total else round(float(monto_reembolso_usd), 2)
                if not total and restante is not None and reembolso > restante + 0.005:
                    raise ComisionError(409, "El reembolso es mayor que lo que pagó el cliente.")
                completo = total or (restante is not None and reembolso >= restante - 0.005)
                # Reembolso total de una venta que aún no se pagó ni se ajustó: se anula y ya.
                if completo and f["liquidacion"] == "por_pagar" and ya == 0:
                    await conn.execute(
                        f"UPDATE {mov} SET liquidacion = 'anulada', liquidada_at = NULL, reembolsado_at = NOW(), "
                        "liquidacion_nota = $2, updated_at = NOW() WHERE id = $1", f["id"], nota)
                    res["anuladas"] += 1
                    res["total_descontado_usd"] += float(f["comision_usd"] or 0)
                    persona_desc = float(f["comision_usd"] or 0)
                elif reembolso is None or reembolso <= 0:
                    # Nada que descontar (p. ej. ya estaba todo devuelto): solo se marca.
                    await conn.execute(f"UPDATE {mov} SET reembolsado_at = NOW() WHERE id = $1", f["id"])
                    continue
                else:
                    pct = float(f["comision_pct"] or 0)
                    comision = -round(reembolso * pct / 100.0, 2)
                    n = int(await conn.fetchval(f"SELECT COUNT(*) FROM {mov} WHERE ajusta_id = $1", f["id"]) or 0) + 1
                    ref_ajuste = f"reembolso:{pago_ref}:{n}"
                    if fuente == "embajador":
                        await conn.execute(
                            "INSERT INTO public.embajador_comision (embajador_id, origen, referido_usuario_id, "
                            "producto_tipo, producto_ref, pago_ref, barrio_id, estado, monto_usd, comision_pct, "
                            "comision_usd, pago_tipo, liquidacion, liquidacion_nota, ajusta_id) "
                            "VALUES ($1,$2,$3,$4,$5,$6,$7,'pagado',$8,$9,$10,'ajuste','por_pagar',$11,$12)",
                            f["persona_id"], f["origen"], f["referido_usuario_id"], f["producto_tipo"],
                            f["producto_ref"], ref_ajuste, f["barrio_id"], -reembolso, pct, comision, nota, f["id"])
                    else:
                        await conn.execute(
                            "INSERT INTO public.afiliado_referido (afiliado_id, referido_usuario_id, producto_tipo, "
                            "producto_ref, pago_ref, estado, monto_usd, comision_pct, comision_usd, pago_tipo, "
                            "liquidacion, liquidacion_nota, ajusta_id) "
                            "VALUES ($1,$2,$3,$4,$5,'pagado',$6,$7,$8,'ajuste','por_pagar',$9,$10)",
                            f["persona_id"], f["referido_usuario_id"], f["producto_tipo"], f["producto_ref"],
                            ref_ajuste, -reembolso, pct, comision, nota, f["id"])
                    if completo:
                        await conn.execute(f"UPDATE {mov} SET reembolsado_at = NOW() WHERE id = $1", f["id"])
                    res["ajustes"] += 1
                    res["total_descontado_usd"] += -comision
                    persona_desc = -comision
                if persona_desc:
                    uid = await conn.fetchval(f"SELECT usuario_id FROM {per} WHERE id = $1", f["persona_id"])
                    if uid is not None:
                        _, acum = avisar.get(uid, (fuente, 0.0))
                        avisar[uid] = (fuente, acum + persona_desc)
    res["total_descontado_usd"] = round(res["total_descontado_usd"], 2)
    for uid, (fuente, usd) in avisar.items():
        await notificar(
            conn, uid, "comision", "Un cliente pidió reembolso",
            f"Se devolvió un pago de un referido tuyo. Tu comisión baja {_usd(usd)}; si ya te la pagamos, "
            "la descontamos de tu próximo pago.",
            "/embajador/panel#ganancias" if fuente == "embajador" else "/afiliado/panel#ganancias",
            f"reembolso:{pago_ref}:{uid}")
    return res
