"""Comisiones de afiliados y embajadores (admin): qué se generó, completar montos y liquidar.

La consola ("Comisiones") lista cada venta acreditada a un referidor con su monto, % y comisión en
USD. Marcar como pagada es un REGISTRO: el pago real al afiliado/embajador se hace por fuera
(transferencia, etc.) y aquí queda anotado quién, cuándo y con qué nota. Todo queda en el audit log.
"""
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from api.db import get_pool
from api.limiter import limiter
from api.routers.admin import _audit, require_admin
from api.services import comisiones_service
from api.services.comisiones_service import ComisionError

router = APIRouter()


def _http(e: ComisionError) -> HTTPException:
    return HTTPException(status_code=e.status, detail=str(e))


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
    accion: Optional[str] = Field(None, pattern=r"^(pagar|anular|reabrir)$")
    nota: Optional[str] = Field(None, max_length=500)


@router.patch("/comisiones/{fuente}/{mov_id}")
@limiter.limit("60/minute")
async def actualizar_comision(
    request: Request, fuente: str, mov_id: int,
    body: ActualizarIn = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """Completa el monto de una venta, ajusta su %, la marca pagada, la anula o la reabre."""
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


class LiquidarIn(BaseModel):
    fuente: str = Field(pattern=r"^(afiliado|embajador)$")
    referidor_id: int
    nota: Optional[str] = Field(None, max_length=500)


@router.post("/comisiones/liquidar")
@limiter.limit("30/minute")
async def liquidar_comisiones(
    request: Request, body: LiquidarIn = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """Marca como pagadas todas las ventas por pagar de una persona que ya tienen comisión
    calculada. Las que siguen sin monto se dejan como están."""
    try:
        async with pool.acquire() as conn:
            res = await comisiones_service.liquidar_persona(
                conn, body.fuente, body.referidor_id, (body.nota or "").strip() or None)
    except ComisionError as e:
        raise _http(e)
    await _audit(pool, admin, "comision_liquidar", f"comision_{body.fuente}", str(body.referidor_id),
                 {**res, "nota": body.nota}, request)
    return res
