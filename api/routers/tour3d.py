"""Vista 3D por inmueble (patrocinio de comuna). Reglas en api/services/tour3d_service.py.

Realtor: estado (cupo + inmuebles), activar una incluida, checkout de una adicional,
confirmación simulada (solo dev), quitar. Las fotos por espacio se guardan desde el editor del
aviso (api/routers/realtor.py: PUT /realtor/listings/{id}/tour3d). La adicional se activa por webhook
(ghl_webhook: object_type "tour3d_extra").

NO usar `from __future__ import annotations` (ver listing_featured.py).
"""
import os
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from api.db import get_pool
from api.dependencies import get_current_user
from api.services import tour3d_service as svc
from api.utils import ghl_client

router = APIRouter()
CHECKOUT_VAR = "GHL_TOUR3D_CHECKOUT_URL"


def _simulacion_habilitada() -> bool:
    # Nunca en producción, aunque la variable quede encendida por error: regalaría vistas adicionales.
    if os.getenv("RAILWAY_ENVIRONMENT", "").strip().lower() in ("production", "prod"):
        return False
    return os.getenv("ENABLE_SIMULATED_PAYMENTS", "").lower() in ("1", "true", "yes")


def _modo_pago() -> str:
    if ghl_client.checkout_link(CHECKOUT_VAR, {}):
        return "ghl_stripe"
    return "simulado" if _simulacion_habilitada() else "no_disponible"


async def _agente_activo(user: dict, pool) -> str:
    # El mismo agente que resuelve el resto del dashboard (determinista si el usuario tiene >1 fila agent).
    from api.routers.realtor import _agent_del_usuario
    return str((await _agent_del_usuario(user, pool)).id)


class ListingIn(BaseModel):
    listing_id: str = Field(max_length=64)


def _uuid(v: str) -> str:
    try:
        return str(uuid.UUID(v))
    except ValueError:
        raise HTTPException(status_code=404, detail="Inmueble no encontrado")


@router.get("/estado")
async def estado(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    agent_id = await _agente_activo(user, pool)
    async with pool.acquire() as conn:
        r = await svc.estado(conn, agent_id)
    return {**r, "modo_pago": _modo_pago()}


@router.post("/activar")
async def activar(body: ListingIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Usa una de las vistas incluidas en este inmueble."""
    agent_id = await _agente_activo(user, pool)
    listing_id = _uuid(body.listing_id)
    try:
        async with pool.acquire() as conn:
            async with conn.transaction():
                return await svc.activar_incluida(conn, agent_id, listing_id)
    except svc.Tour3DError as e:
        raise HTTPException(status_code=409, detail=str(e))


@router.post("/checkout")
async def checkout(body: ListingIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Link de pago de una vista 3D adicional, o modo simulado si no hay link (dev)."""
    agent_id = await _agente_activo(user, pool)
    listing_id = _uuid(body.listing_id)
    async with pool.acquire() as conn:
        try:
            async with conn.transaction():
                await svc.validar_extra(conn, agent_id, listing_id)
        except svc.Tour3DError as e:
            raise HTTPException(status_code=409, detail=str(e))
        email = await conn.fetchval("SELECT email FROM agent WHERE id = $1", agent_id)
    base = {"listing_id": listing_id, "total_usd": svc.PRECIO_EXTRA_USD}
    # El workflow GHL "Pago aprobado" devuelve estos campos al webhook (object_type "tour3d_extra").
    link = ghl_client.checkout_link(CHECKOUT_VAR, {
        "email": email, "agent_email": email, "agent_id": agent_id, "listing_id": listing_id})
    if link:
        return {**base, "modo": "ghl_stripe", "checkout_url": link}
    if _modo_pago() == "simulado":
        return {**base, "modo": "simulado", "mensaje": "Pago simulado (entorno de pruebas)."}
    raise HTTPException(status_code=503, detail="El pago en línea de la vista 3D aún no está activo. "
                                                "Escríbenos y la activamos a mano.")


@router.post("/confirmar-simulado")
async def confirmar_simulado(body: ListingIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """DEV: simula el pago aprobado. Requiere ENABLE_SIMULATED_PAYMENTS y que NO haya link real."""
    if _modo_pago() != "simulado":
        raise HTTPException(status_code=403, detail="Confirmación simulada deshabilitada")
    agent_id = await _agente_activo(user, pool)
    try:
        return await svc.procesar_pago_extra(pool, agent_id, _uuid(body.listing_id), "simulado")
    except svc.Tour3DError as e:
        raise HTTPException(status_code=409, detail=str(e))


@router.post("/quitar")
async def quitar(body: ListingIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Oculta la vista 3D del aviso (no devuelve el cupo)."""
    agent_id = await _agente_activo(user, pool)
    try:
        async with pool.acquire() as conn:
            async with conn.transaction():
                return {"quitada": await svc.quitar(conn, agent_id, _uuid(body.listing_id))}
    except svc.Tour3DError as e:
        raise HTTPException(status_code=409, detail=str(e))
