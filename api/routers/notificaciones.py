"""Campanita: avisos in-app del usuario logueado (realtor, propietario o suscriptor).

GET  /api/v1/notificaciones        → últimos 30 + cuántos sin leer
POST /api/v1/notificaciones/leidas → marca leídas (ids) o todas (todas=true)
"""
from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from api.db import get_pool
from api.dependencies import get_current_user
from api.services import notificaciones_service as svc

router = APIRouter()


class MarcarLeidasRequest(BaseModel):
    ids: Optional[list[uuid.UUID]] = Field(None, max_length=200)
    todas: bool = False


@router.get("")
async def mis_notificaciones(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    return await svc.listar(pool, int(user["id"]))


@router.post("/leidas")
async def marcar_leidas(req: MarcarLeidasRequest, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    if not req.todas and not req.ids:
        raise HTTPException(status_code=422, detail="Indica cuáles marcar o todas=true")
    ids = None if req.todas else [str(i) for i in req.ids or []]
    n = await svc.marcar_leidas(pool, int(user["id"]), ids)
    return {"marcadas": n}
