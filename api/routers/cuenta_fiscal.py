"""Datos para recibir pagos de afiliados y embajadores (documento, dirección, cuenta).

La persona los llena una vez en su panel; sin ellos la consola no puede registrarle un pago. Al leerlos
devolvemos el documento y la cuenta enmascarados (solo los últimos 4); quien paga los ve completos desde la
consola, y cada consulta queda en el registro de auditoría.
"""
from fastapi import APIRouter, Depends, HTTPException, Request

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.services import referido_fiscal
from api.services.referido_fiscal import DatosFiscalesIn, FiscalError

router = APIRouter()


@router.get("/datos-fiscales")
@limiter.limit("60/minute")
async def leer_datos_fiscales(request: Request, user=Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        vista = await referido_fiscal.vista_panel(conn, user["id"])
    if vista is None:
        raise HTTPException(404, "Esta cuenta no es de afiliado ni de embajador.")
    return vista


@router.put("/datos-fiscales")
@limiter.limit("20/minute")
async def guardar_datos_fiscales(request: Request, body: DatosFiscalesIn, user=Depends(get_current_user),
                                 pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        try:
            await referido_fiscal.guardar(conn, user["id"], body)
        except FiscalError as e:
            raise HTTPException(e.status, str(e))
        return await referido_fiscal.vista_panel(conn, user["id"])
