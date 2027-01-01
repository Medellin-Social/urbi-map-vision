"""Comisiones de afiliados y embajadores (admin): qué se generó, completar montos, pagar y reembolsar.

La consola ("Comisiones") lista cada venta acreditada a un referidor con su monto, % y comisión en
USD. Pagar es un REGISTRO con soporte: el dinero sale por fuera (transferencia, Nequi, PayPal…) y aquí
queda un lote con el monto, la TRM, el COP, la retención, la referencia y el comprobante. Un pago
equivocado se revierte (no se edita). Un reembolso del cliente corrige la comisión (se anula o se
descuenta del próximo pago). Todo queda en el audit log.
"""
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator

from api.db import get_pool
from api.limiter import limiter
from api.routers.admin import _audit, require_admin
from api.services import comisiones_service, referido_fiscal, referido_pagos
from api.services.comisiones_service import ComisionError
from api.services.referido_fiscal import FiscalError
from api.utils.urls import require_plain_text, require_safe_url

router = APIRouter()


def _http(e: Exception) -> HTTPException:
    return HTTPException(status_code=getattr(e, "status", 400), detail=str(e))


@router.get("/comisiones")
@limiter.limit("60/minute")
async def listar_comisiones(
    request: Request,
    estado: Optional[str] = Query(None, description="por_pagar | pagada | anulada | sin_monto"),
    tipo: Optional[str] = Query(None, description="afiliado | embajador"),
    admin: dict = Depends(require_admin),
    pool=Depends(get_pool),
):
    """{resumen, por_persona, items}. `resumen` y `por_persona` cuentan TODO lo generado; `items`
    respeta el filtro de estado."""
    try:
        async with pool.acquire() as conn:
            return await comisiones_service.listar(conn, estado=estado, tipo=tipo)
    except ComisionError as e:
        raise _http(e)


class ActualizarIn(BaseModel):
    # Lo que pagó el cliente (USD). Recalcula la comisión con el % guardado en la fila.
    monto_usd: Optional[float] = Field(None, gt=0, le=1_000_000)
    # Para ajustar el % de UNA venta (acuerdos puntuales); por defecto el del esquema.
    comision_pct: Optional[float] = Field(None, ge=0, le=100)
    # Pagar ya no se hace venta por venta: se registra un pago por persona (POST /comisiones/liquidar).
    accion: Optional[str] = Field(None, pattern=r"^(anular|reabrir)$")
    nota: Optional[str] = Field(None, max_length=500)


@router.patch("/comisiones/{fuente}/{mov_id}")
@limiter.limit("60/minute")
async def actualizar_comision(
    request: Request, fuente: str, mov_id: int,
    body: ActualizarIn = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """Completa el monto de una venta, ajusta su %, la anula o la reabre."""
    if body.monto_usd is None and body.comision_pct is None and body.accion is None and body.nota is None:
        raise HTTPException(status_code=422, detail="No hay nada que cambiar.")
    try:
        async with pool.acquire() as conn:
            fila = await comisiones_service.actualizar(
                conn, fuente, mov_id, monto_usd=body.monto_usd, comision_pct=body.comision_pct,
                accion=body.accion, nota=(body.nota or "").strip() or None)
    except ComisionError as e:
        raise _http(e)
    await _audit(pool, admin, f"comision_{body.accion or 'editar'}", f"comision_{fuente}", str(mov_id),
                 {"monto_usd": body.monto_usd, "comision_pct": body.comision_pct, "nota": body.nota,
                  "comision_usd": fila["comision_usd"], "liquidacion": fila["liquidacion"]}, request)
    return fila


# ── Pagar ──────────────────────────────────────────────────────────────────────
class PagoIn(BaseModel):
    fuente: str = Field(pattern=r"^(afiliado|embajador)$")
    referidor_id: int
    # Pesos por dólar. Vacío = la TRM vigente del sistema (si no hay una, se exige escribirla).
    trm_cop: Optional[float] = Field(None, gt=0)
    retencion_cop: float = Field(0, ge=0, le=10_000_000_000)
    referencia: Optional[str] = Field(None, max_length=120)
    comprobante_url: Optional[str] = Field(None, max_length=500)
    soporte_numero: Optional[str] = Field(None, max_length=60)
    nota: Optional[str] = Field(None, max_length=500)

    _v_ref = field_validator("referencia")(require_plain_text(120))
    _v_sop = field_validator("soporte_numero")(require_plain_text(60))
    _v_url = field_validator("comprobante_url")(require_safe_url)


def _limpio(v: Optional[str]) -> Optional[str]:
    return (v or "").strip() or None


@router.post("/comisiones/liquidar")
@limiter.limit("30/minute")
async def registrar_pago(
    request: Request, body: PagoIn = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """Registra el pago de todo lo que la persona tiene por pagar. Exige sus datos fiscales completos y un
    saldo que llegue al mínimo. Devuelve el lote creado."""
    try:
        async with pool.acquire() as conn:
            lote = await referido_pagos.registrar_pago(
                conn, body.fuente, body.referidor_id, admin_email=admin["email"], trm_cop=body.trm_cop,
                retencion_cop=body.retencion_cop, referencia=_limpio(body.referencia),
                comprobante_url=_limpio(body.comprobante_url), soporte_numero=_limpio(body.soporte_numero),
                nota=_limpio(body.nota))
    except ComisionError as e:
        raise _http(e)
    await _audit(pool, admin, "comision_pago", f"comision_{body.fuente}", str(body.referidor_id),
                 {"lote": lote["id"], "monto_usd": lote["monto_usd"], "trm_cop": lote["trm_cop"],
                  "neto_cop": lote["neto_cop"], "referencia": lote["referencia"]}, request)
    return lote


@router.get("/comisiones/lotes")
@limiter.limit("60/minute")
async def listar_lotes(
    request: Request,
    fuente: Optional[str] = Query(None, description="afiliado | embajador"),
    referidor_id: Optional[int] = Query(None),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """Pagos ya registrados (el más reciente primero)."""
    try:
        async with pool.acquire() as conn:
            return await referido_pagos.listar_lotes(conn, fuente, referidor_id)
    except ComisionError as e:
        raise _http(e)


class RevertirIn(BaseModel):
    motivo: str = Field(min_length=5, max_length=500)
    _v = field_validator("motivo")(require_plain_text(500, required=True))


@router.post("/comisiones/lotes/{lote_id}/revertir")
@limiter.limit("20/minute")
async def revertir_lote(
    request: Request, lote_id: int, body: RevertirIn = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """Un pago registrado por error vuelve a «por pagar». Exige motivo."""
    try:
        async with pool.acquire() as conn:
            res = await referido_pagos.revertir_lote(conn, lote_id, body.motivo, admin["email"])
    except ComisionError as e:
        raise _http(e)
    await _audit(pool, admin, "comision_pago_revertir", "referido_liquidacion", str(lote_id),
                 {"motivo": body.motivo, "ventas": res["ventas"]}, request)
    return res


# ── Reembolsos ─────────────────────────────────────────────────────────────────
class ReembolsoIn(BaseModel):
    pago_ref: str = Field(min_length=1, max_length=200)
    # Lo que se le devolvió al cliente, en USD. Vacío = todo el pago.
    monto_reembolso_usd: Optional[float] = Field(None, gt=0, le=1_000_000)
    motivo: str = Field(min_length=5, max_length=300)
    _v = field_validator("motivo")(require_plain_text(300, required=True))


@router.post("/comisiones/reembolsos")
@limiter.limit("20/minute")
async def reembolsar(
    request: Request, body: ReembolsoIn = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """El cliente recuperó su dinero: anula o descuenta las comisiones que salieron de ese pago."""
    try:
        async with pool.acquire() as conn:
            res = await referido_pagos.reembolsar_venta(
                conn, body.pago_ref, body.motivo, body.monto_reembolso_usd, origen_evento="consola")
    except ComisionError as e:
        raise _http(e)
    if res["filas"] == 0 and res["ya_reembolsadas"] == 0:
        raise HTTPException(status_code=404, detail="Ese pago no generó comisiones para nadie.")
    await _audit(pool, admin, "comision_reembolso", "comision_pago", body.pago_ref,
                 {**res, "motivo": body.motivo, "monto_reembolso_usd": body.monto_reembolso_usd}, request)
    return res


# ── Datos para pagar ───────────────────────────────────────────────────────────
async def _usuario_de(conn, fuente: str, referidor_id: int) -> int:
    _, per, _, _ = comisiones_service._fuente(fuente)
    uid = await conn.fetchval(f"SELECT usuario_id FROM {per} WHERE id = $1", referidor_id)
    if uid is None:
        raise ComisionError(404, "Persona no encontrada.")
    return uid


@router.get("/comisiones/persona/{fuente}/{referidor_id}/fiscal")
@limiter.limit("30/minute")
async def ver_datos_fiscales(
    request: Request, fuente: str, referidor_id: int,
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """Datos completos de la persona (documento, cuenta) para quien va a pagar. Queda en el audit log."""
    try:
        async with pool.acquire() as conn:
            datos = await referido_fiscal.vista_admin(conn, await _usuario_de(conn, fuente, referidor_id))
    except ComisionError as e:
        raise _http(e)
    await _audit(pool, admin, "comision_ver_fiscal", f"comision_{fuente}", str(referidor_id), None, request)
    return datos


@router.post("/comisiones/persona/{fuente}/{referidor_id}/fiscal/verificar")
@limiter.limit("30/minute")
async def verificar_datos_fiscales(
    request: Request, fuente: str, referidor_id: int,
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """El equipo revisó el documento y la cuenta de la persona."""
    try:
        async with pool.acquire() as conn:
            await referido_fiscal.verificar(conn, await _usuario_de(conn, fuente, referidor_id), admin["email"])
    except (ComisionError, FiscalError) as e:
        raise _http(e)
    await _audit(pool, admin, "comision_verificar_fiscal", f"comision_{fuente}", str(referidor_id), None, request)
    return {"ok": True}
