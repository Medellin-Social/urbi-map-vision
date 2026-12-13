"""Compra de zonas patrocinadas por el realtor (self-serve).

Flujo: /disponibles (ver libres) → /checkout (crear pago) → pasarela → webhook
APROBADO → procesar_pago_zona (auto-asigna). Sin pasarela conectada, /checkout
devuelve modo 'simulado' y /confirmar-simulado completa el pago en dev.

⚠️ La zona SOLO se asigna tras pago verificado (webhook o confirmador dev), nunca
desde el redirect de éxito del front.
"""
from __future__ import annotations

import os

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.services.zona_productos import resumen_productos
from api.utils import ghl_client
from api.utils.ttl_cache import TTLCache
from api.services.zona_sponsor_service import (
    ZonaOcupadaError, get_or_create_agency, precio_para_nivel, precio_zona, procesar_pago_zona,
    zona_ocupada_por_otro,
)

router = APIRouter()


def _zona_checkout_vars(zona_nivel: str | None = None) -> list[str]:
    """Env vars de checkout GHL para zonas, por prioridad: la del nivel (funnel
    'choose-your-barrio' / 'choose-your-comuna') y la genérica como respaldo."""
    esp = [f"GHL_ZONA_CHECKOUT_URL_{zona_nivel.upper()}"] if zona_nivel in ("barrio", "comuna") else \
        ["GHL_ZONA_CHECKOUT_URL_BARRIO", "GHL_ZONA_CHECKOUT_URL_COMUNA"]
    return esp + ["GHL_ZONA_CHECKOUT_URL"]


def _zona_checkout_link(zona_nivel: str, params: dict) -> str | None:
    for var in _zona_checkout_vars(zona_nivel):
        url = ghl_client.checkout_link(var, params)
        if url:
            return url
    return None


def _gateway_configurado() -> bool:
    """Link de pago de GHL para zonas. El webhook GHL object_type "sponsorship" asigna la zona."""
    return any(os.getenv(v) for v in _zona_checkout_vars())


def _simulacion_habilitada() -> bool:
    # /confirmar-simulado asigna una zona de PAGO sin cobrar → atajo solo-dev.
    # Debe habilitarse explícitamente; NUNCA inferir "dev" de la ausencia de
    # una variable de pasarela (si faltara en prod, el atajo quedaría abierto).
    return os.getenv("ENABLE_SIMULATED_PAYMENTS", "").lower() in ("1", "true", "yes")


async def _agente_activo(user: dict, pool) -> str:
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT id, estado::text AS estado FROM agent WHERE usuario_id = $1", user.get("id"))
    if not row:
        raise HTTPException(status_code=403, detail="No eres agente")
    if row["estado"] != "activo":
        raise HTTPException(status_code=403, detail="Tu cuenta de agente no está activa")
    return str(row["id"])


# Precios por nivel: cambian solo con una migración o con el dbt semanal de niveles.
_productos_cache = TTLCache(ttl=300, maxsize=1)


@router.get("/productos")
@limiter.limit("60/minute")
async def productos(request: Request, pool=Depends(get_pool)):
    """Público (/planes y panel del realtor): los DOS productos de zona con su moneda y
    rango de precio mensual — patrocinio exclusivo (COP) y Realtor Preferido (tabla
    realtor_preferido_precio). Rango None = sin dato → el front dice "Consúltanos"."""
    cached = _productos_cache.get("v1")
    if cached is not None:
        return cached
    async with pool.acquire() as conn:
        out = await resumen_productos(conn)
    _productos_cache.set("v1", out)
    return out


@router.get("/disponibles")
async def zonas_disponibles(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Catálogo de zonas (Medellín) + cuáles están ocupadas (patrocinador activo)."""
    async with pool.acquire() as conn:
        comunas = await conn.fetch(
            "SELECT DISTINCT bc.cd_comuna, INITCAP(LOWER(b.comuna)) AS nombre, znp.nivel "
            "FROM analytics.barrios_cd bc JOIN raw.barrios b ON b.id = bc.barrio_id "
            "LEFT JOIN analytics.zonas_nivel_precio znp "
            "  ON znp.zona_nivel = 'comuna' AND znp.zona_codigo = bc.cd_comuna::text "
            "WHERE b.municipio ILIKE '%medellin%' AND bc.cd_comuna IS NOT NULL ORDER BY bc.cd_comuna"
        )
        barrios = await conn.fetch(
            "SELECT b.id, INITCAP(LOWER(b.nombre)) AS nombre, bc.cd_comuna, znp.nivel "
            "FROM raw.barrios b JOIN analytics.barrios_cd bc ON bc.barrio_id = b.id "
            "LEFT JOIN analytics.zonas_nivel_precio znp "
            "  ON znp.zona_nivel = 'barrio' AND znp.zona_codigo = b.id::text "
            "WHERE b.municipio ILIKE '%medellin%' AND bc.cd_comuna IS NOT NULL ORDER BY b.nombre"
        )
        ocup = await conn.fetch(
            "SELECT zona_nivel::text AS nivel, zona_codigo FROM sponsorship "
            "WHERE estado = 'activa' AND CURRENT_DATE BETWEEN fecha_inicio AND fecha_fin"
        )
    return {
        "comunas": [
            {"cd_comuna": r["cd_comuna"], "nombre": r["nombre"], "nivel": r["nivel"] or "C",
             "precio_mensual": precio_para_nivel("comuna", r["nivel"])}
            for r in comunas
        ],
        "barrios": [
            {"id": r["id"], "nombre": r["nombre"], "cd_comuna": r["cd_comuna"], "nivel": r["nivel"] or "C",
             "precio_mensual": precio_para_nivel("barrio", r["nivel"])}
            for r in barrios
        ],
        "ocupadas": {
            "comuna": [r["zona_codigo"] for r in ocup if r["nivel"] == "comuna"],
            "barrio": [r["zona_codigo"] for r in ocup if r["nivel"] == "barrio"],
        },
        "precios_por_nivel": {
            nivel: {"comuna": precio_para_nivel("comuna", nivel), "barrio": precio_para_nivel("barrio", nivel)}
            for nivel in ("A", "B", "C", "D")
        },
    }


class ZonaCheckout(BaseModel):
    zona_nivel: str
    zona_codigo: str
    meses: int = Field(default=1, ge=1, le=12)


@router.post("/checkout")
async def checkout(body: ZonaCheckout, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Inicia la compra de una zona. Devuelve checkout_url (pasarela) o modo simulado."""
    if body.zona_nivel not in ("comuna", "barrio"):
        raise HTTPException(status_code=400, detail="zona_nivel debe ser comuna o barrio")
    agent_id = await _agente_activo(user, pool)
    async with pool.acquire() as conn:
        agency_id = await get_or_create_agency(conn, agent_id)
        if await zona_ocupada_por_otro(conn, body.zona_nivel, body.zona_codigo, agency_id):
            raise HTTPException(status_code=409, detail="Esa zona ya tiene patrocinador")
        precio = await precio_zona(conn, body.zona_nivel, body.zona_codigo)
        email = await conn.fetchval("SELECT email FROM agent WHERE id = $1", agent_id)

    base = {"zona_nivel": body.zona_nivel, "zona_codigo": body.zona_codigo, "meses": body.meses,
            "precio_mensual": precio, "total": precio * body.meses}
    url = _zona_checkout_link(body.zona_nivel, {
        "email": email, "zona_nivel": body.zona_nivel, "zona_codigo": body.zona_codigo, "meses": body.meses})
    if url:
        # El workflow GHL "Pago aprobado" llama al webhook con object_type "sponsorship".
        return {**base, "modo": "ghl_stripe", "checkout_url": url}
    return {
        "modo": "simulado",
        "zona_nivel": body.zona_nivel, "zona_codigo": body.zona_codigo, "meses": body.meses,
        "precio_mensual": precio, "total": precio * body.meses,
        "mensaje": "Pasarela no conectada. Confirma con /zonas/confirmar-simulado (solo dev).",
    }


@router.post("/confirmar-simulado")
async def confirmar_simulado(body: ZonaCheckout, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """DEV: simula el webhook de pago aprobado → asigna la zona. Deshabilitado
    cuando hay pasarela real configurada (ahí manda el webhook)."""
    if _gateway_configurado() or not _simulacion_habilitada():
        raise HTTPException(status_code=403, detail="Confirmación simulada deshabilitada")
    agent_id = await _agente_activo(user, pool)
    try:
        sid = await procesar_pago_zona(pool, agent_id, body.zona_nivel, body.zona_codigo, body.meses)
    except ZonaOcupadaError:
        raise HTTPException(status_code=409, detail="Esa zona ya tiene patrocinador")
    return {"ok": True, "sponsorship_id": sid, "estado": "activa"}
