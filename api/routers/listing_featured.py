"""Listing Featured: destacar un inmueble (barrio|comuna). Ver docs/LISTINGS_FEATURED.md.

Realtor: opciones por inmueble, canjear el gratis del preferente, checkout de pago,
confirmación simulada (solo dev), quitar. Admin: asignar/quitar manual, cobertura.
El featured de pago se activa por webhook (ghl_webhook: object_type "listing_featured").

NO usar `from __future__ import annotations`: con params tipados FastAPI no resuelve
el ForwardRef (ver memoria fastapi+slowapi body bug / realtor_preferido.py).
"""

import os
import uuid
from typing import Literal, Optional
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.routers.admin import require_admin
from api.utils import ghl_client
from api.services import listing_featured_service as svc
import logging

log = logging.getLogger(__name__)

router = APIRouter()
Nivel = Literal["barrio", "comuna"]


def _simulacion_habilitada() -> bool:
    return os.getenv("ENABLE_SIMULATED_PAYMENTS", "").lower() in ("1", "true", "yes")


async def _agente_activo(user: dict, pool) -> str:
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT id, estado::text AS estado FROM agent WHERE usuario_id = $1", user.get("id"))
    if not row:
        raise HTTPException(status_code=403, detail="No eres agente")
    if row["estado"] != "activo":
        raise HTTPException(status_code=403, detail="Tu cuenta de agente no está activa")
    return str(row["id"])


@router.get("/opciones")
async def opciones(listing_id: str = Query(max_length=64), user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Por cada nivel (barrio/comuna del inmueble): preferente, gratis disponible,
    cupo de pago restante y precio. + el destacado actual del listing."""
    agent_id = await _agente_activo(user, pool)
    async with pool.acquire() as conn:
        try:
            try:
                uuid.UUID(listing_id)
            except ValueError:
                raise HTTPException(status_code=404, detail="Listing no encontrado")
            return await svc.opciones(conn, agent_id, listing_id)
        except svc.FeaturedError as e:
            raise HTTPException(status_code=422, detail=str(e))


class RedeemIn(BaseModel):
    listing_id: str = Field(max_length=64)
    nivel: Nivel


@router.post("/redeem")
async def redeem(body: RedeemIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Canjea/mueve el crédito gratis del preferente a este inmueble."""
    agent_id = await _agente_activo(user, pool)
    try:
        async with pool.acquire() as conn:
            async with conn.transaction():
                r = await svc.redimir_gratis(conn, agent_id, body.listing_id, body.nivel)
    except svc.FeaturedError as e:
        raise HTTPException(status_code=409, detail=str(e))
    return r


class CheckoutIn(BaseModel):
    listing_id: str = Field(max_length=64)
    nivel: Nivel
    meses: int = Field(default=1, ge=1, le=12)


@router.post("/checkout")
async def checkout(body: CheckoutIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Link de pago (GHL/Stripe) para destacar el inmueble, o modo simulado si no hay link."""
    agent_id = await _agente_activo(user, pool)
    async with pool.acquire() as conn:
        try:
            opts = await svc.opciones(conn, agent_id, body.listing_id)
        except svc.FeaturedError as e:
            raise HTTPException(status_code=422, detail=str(e))
        info = opts["niveles"].get(body.nivel)
        if not info:
            raise HTTPException(status_code=422, detail="No se pudo ubicar el inmueble en esa zona")
        if info["cupo_pago_restante"] <= 0:
            raise HTTPException(status_code=409, detail="No quedan cupos de pago para destacados en esta zona")
        email = await conn.fetchval("SELECT email FROM agent WHERE id = $1", agent_id)
    base = {"listing_id": body.listing_id, "nivel": body.nivel, "zona_codigo": info["zona_codigo"],
            "zona_nombre": info["zona_nombre"], "meses": body.meses,
            "precio_mensual": info["precio_mensual"], "total": info["precio_mensual"] * body.meses}
    link = os.getenv("GHL_FEATURED_CHECKOUT_URL")
    if link:
        q = urlencode({"email": email, "listing_id": body.listing_id, "nivel": body.nivel, "meses": body.meses})
        return {**base, "modo": "ghl_stripe", "checkout_url": f"{link}{'&' if '?' in link else '?'}{q}"}
    return {**base, "modo": "simulado", "mensaje": "Link de pago no configurado (GHL_FEATURED_CHECKOUT_URL)."}


@router.post("/confirmar-simulado")
async def confirmar_simulado(body: CheckoutIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """DEV: simula el pago aprobado. Requiere ENABLE_SIMULATED_PAYMENTS y que NO haya link real."""
    if os.getenv("GHL_FEATURED_CHECKOUT_URL") or not _simulacion_habilitada():
        raise HTTPException(status_code=403, detail="Confirmación simulada deshabilitada")
    agent_id = await _agente_activo(user, pool)
    try:
        r = await svc.procesar_pago_featured(pool, agent_id, body.listing_id, body.nivel, body.meses, "simulado")
    except svc.FeaturedError as e:
        raise HTTPException(status_code=409, detail=str(e))
    return r


@router.delete("/{listing_id}")
async def quitar(listing_id: str, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    agent_id = await _agente_activo(user, pool)
    async with pool.acquire() as conn:
        owner = await conn.fetchval(
            "SELECT 1 FROM public.listing WHERE id = $1 AND agent_id = $2 AND deleted_at IS NULL", listing_id, agent_id)
        if not owner:
            raise HTTPException(status_code=404, detail="Inmueble no encontrado")
        ok = await svc.quitar(conn, listing_id)
    if not ok:
        raise HTTPException(status_code=404, detail="El inmueble no estaba destacado")
    return {"ok": True}


# ── Admin ─────────────────────────────────────────────────────────────────────
class AdminAsignarIn(BaseModel):
    agent_id: str
    listing_id: str = Field(max_length=64)
    nivel: Nivel
    tipo: Literal["pago", "gratis"] = "gratis"
    meses: int = Field(default=1, ge=1, le=12)


@router.post("/admin/asignar")
async def admin_asignar(body: AdminAsignarIn, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    try:
        if body.tipo == "gratis":
            async with pool.acquire() as conn:
                async with conn.transaction():
                    r = await svc.redimir_gratis(conn, body.agent_id, body.listing_id, body.nivel)
        else:
            r = await svc.procesar_pago_featured(pool, body.agent_id, body.listing_id, body.nivel, body.meses, "admin")
    except svc.FeaturedError as e:
        raise HTTPException(status_code=409, detail=str(e))
    return r


@router.get("/admin/cobertura")
async def admin_cobertura(admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    """Destacados activos por (nivel, zona): total, de pago, de gratis, y el cap."""
    rows = await pool.fetch(
        "SELECT l.destacado_nivel AS nivel, l.destacado_zona_codigo AS zona_codigo, "
        "       count(*) AS total, count(*) FILTER (WHERE l.destacado_tipo = 'pago') AS pago, "
        "       count(*) FILTER (WHERE l.destacado_tipo = 'gratis') AS gratis "
        "FROM public.listing l WHERE l.destacado AND l.destacado_nivel IS NOT NULL "
        "GROUP BY 1, 2 ORDER BY 1, 2")
    caps = {r["nivel"]: {"cap_total": r["cap_total"], "precio_mensual": float(r["precio_mensual"])}
            for r in await pool.fetch("SELECT nivel, cap_total, precio_mensual FROM listing_featured_cap")}
    return {"caps": caps, "zonas": [dict(r) for r in rows]}
