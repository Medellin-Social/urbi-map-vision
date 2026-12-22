"""Realtor Preferido: slots por zona (2 por barrio, 4 por comuna), rotación fija.

Público: precios, ocupación de una zona, próximo realtor de la rotación.
Realtor: checkout (link de pago Stripe en GHL) y confirmación simulada (solo dev).
Admin: asignar/liberar slots (incluye los 'gratis' del arranque) y ver cobertura.
El slot de pago se activa por webhook (ghl_webhook: object_type "realtor_slot").

NO usar `from __future__ import annotations`: con `@limiter.limit` + params tipados
(zona_nivel: Nivel) FastAPI no resuelve el ForwardRef y toda GET da 500. (Ver memoria
fastapi+slowapi body bug.)
"""

import os
from typing import Literal, Optional
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.routers.admin import _audit, require_admin
from api.utils import ghl_client
from api.services import realtor_preferido_service as svc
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


@router.get("/precios")
async def precios(pool=Depends(get_pool)):
    rows = await pool.fetch("SELECT zona_nivel, nivel, precio_mensual, cuota_activacion, es_ejemplo "
                            "FROM realtor_preferido_precio WHERE nivel IN ('A', 'B', 'C') ORDER BY 1, 2")
    return {"capacidad": svc.CAPACIDAD, "precios": [dict(r) for r in rows]}


@router.get("/zona")
@limiter.limit("60/minute")
async def zona(request: Request, zona_nivel: Nivel, zona_codigo: str = Query(max_length=40), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        activos = await svc.slots_activos(conn, zona_nivel, zona_codigo)
        precio = await svc.precio_slot(conn, zona_nivel, zona_codigo)
        nivel = await svc.nivel_zona(conn, zona_nivel, zona_codigo)
        if nivel and not await svc.zona_en_checkout(conn, zona_nivel, zona_codigo):
            nivel, precio = None, 0.0  # con precio, pero la página de pago aún no la lista
    cap = svc.CAPACIDAD[zona_nivel]
    pagos = sum(1 for r in activos if r["tipo"] == "pago")
    return {"zona_nivel": zona_nivel, "zona_codigo": zona_codigo, "nivel": nivel, "capacidad": cap,
            "ocupados": len(activos), "pagos": pagos, "libres": max(cap - len(activos), 0),
            "disponibles_para_pagar": max(cap - pagos, 0) if nivel else 0, "precio_mensual": precio}


@router.get("/siguiente")
@limiter.limit("120/minute")
async def siguiente(request: Request, zona_nivel: Nivel, zona_codigo: str = Query(max_length=40),
                    fallback: bool = True, pool=Depends(get_pool)):
    """Realtor que toca ahora en la rotación de la zona (avanza el puntero).
    Regla barrio→comuna (Ken): si el barrio no tiene preferidos, cae a su comuna.
    `fallback=false`: el mapa ya pide la comuna aparte (stack comuna+barrio) → sin
    caída, para no avanzar dos veces la rotación de la comuna ni duplicarla."""
    nivel_out = zona_nivel
    async with pool.acquire() as conn:
        async with conn.transaction():
            r = await svc.siguiente_realtor(conn, zona_nivel, zona_codigo)
            if r is None and fallback and zona_nivel == "barrio" and zona_codigo.isdigit():
                cd = await conn.fetchval(
                    "SELECT cd_comuna FROM analytics.barrios_cd WHERE barrio_id = $1", int(zona_codigo)
                )
                if cd:
                    r = await svc.siguiente_realtor(conn, "comuna", str(cd))
                    nivel_out = "comuna"
    return {"realtor": dict(r) if r else None, "nivel": nivel_out if r else None}


@router.get("/zona-realtors")
@limiter.limit("120/minute")
async def zona_realtors(request: Request, zona_nivel: Nivel, zona_codigo: str = Query(max_length=40), pool=Depends(get_pool)):
    """Todos los preferidos de la zona (solo lectura, NO avanza la rotación).
    El carrusel del mapa los va mostrando deslizando uno por uno cada pocos segundos."""
    async with pool.acquire() as conn:
        rows = await svc.realtors_de_zona(conn, zona_nivel, zona_codigo)
    return {"realtors": [dict(r) for r in rows]}


class CheckoutIn(BaseModel):
    zona_nivel: Nivel
    zona_codigo: str = Field(max_length=40)
    meses: int = Field(default=1, ge=1, le=1)  # GHL cobra mes a mes


def _slot_checkout_vars(zona_nivel: str) -> list[str]:
    """Env vars del link de pago del slot, por prioridad: la del nivel (funnel propio de barrio/comuna)
    y la genérica GHL_SLOT_CHECKOUT_URL como respaldo."""
    return [f"GHL_SLOT_CHECKOUT_URL_{zona_nivel.upper()}", "GHL_SLOT_CHECKOUT_URL"]


def _slot_checkout_link(zona_nivel: str, params: dict) -> Optional[str]:
    for var in _slot_checkout_vars(zona_nivel):
        url = ghl_client.checkout_link(var, params)
        if url:
            return url
    return None


def _slot_link_configurado() -> bool:
    return any((os.getenv(v) or "").strip() for v in _slot_checkout_vars("barrio") + _slot_checkout_vars("comuna"))


@router.post("/checkout")
async def checkout(body: CheckoutIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Devuelve el link de pago Stripe (orden form / payment link de GHL) con los datos del slot,
    o modo simulado si no hay link configurado."""
    agent_id = await _agente_activo(user, pool)
    async with pool.acquire() as conn:
        try:
            await svc.validar_zona(conn, body.zona_nivel, body.zona_codigo)
        except svc.SlotError as e:
            raise HTTPException(status_code=422, detail=str(e))
        # Ocupados (no solo activos): un agente suspendido conserva su cupo, y sin contarlo se cobraría uno que no existe.
        activos = await svc.slots_ocupados(conn, body.zona_nivel, body.zona_codigo)
        nivel = await svc.nivel_zona(conn, body.zona_nivel, body.zona_codigo)
        p = (await svc.precios_zona(conn)).get((body.zona_nivel, nivel))
        if not p or not await svc.zona_en_checkout(conn, body.zona_nivel, body.zona_codigo):
            raise HTTPException(status_code=409, detail="Esta zona todavía no está a la venta")
        email = await conn.fetchval("SELECT email FROM agent WHERE id = $1", agent_id)
    suyo = any(str(r["agent_id"]) == agent_id for r in activos)
    pagos = sum(1 for r in activos if r["tipo"] == "pago")
    if not suyo and pagos >= svc.CAPACIDAD[body.zona_nivel]:
        raise HTTPException(status_code=409, detail="No quedan slots de pago en esta zona")
    base = {"zona_nivel": body.zona_nivel, "zona_codigo": body.zona_codigo, "meses": body.meses,
            "precio_mensual": p["mensual"], "cuota_activacion": p["activacion"], "moneda": p["moneda"],
            "total": p["mensual"] + p["activacion"]}
    link = _slot_checkout_link(body.zona_nivel, {"email": email, "zona_nivel": body.zona_nivel,
                                                 "zona_codigo": body.zona_codigo, "meses": body.meses})
    if link:
        # El pago de GHL puede llegar sin la zona: sin esto guardado podría renovar otra. Si falla, no se cobra.
        async with pool.acquire() as conn:
            await svc.registrar_intencion_slot(conn, agent_id, body.zona_nivel, body.zona_codigo, body.meses)
        return {**base, "modo": "ghl_stripe", "checkout_url": link}
    return {**base, "modo": "simulado", "mensaje": "Link de pago no configurado (GHL_SLOT_CHECKOUT_URL)."}


@router.post("/confirmar-simulado")
async def confirmar_simulado(body: CheckoutIn, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """DEV: simula el pago aprobado. Requiere ENABLE_SIMULATED_PAYMENTS y que NO haya link real."""
    if _slot_link_configurado() or not _simulacion_habilitada():
        raise HTTPException(status_code=403, detail="Confirmación simulada deshabilitada")
    agent_id = await _agente_activo(user, pool)
    try:
        r = await svc.procesar_pago_slot(pool, agent_id, body.zona_nivel, body.zona_codigo, body.meses, "simulado")
    except svc.SlotError as e:
        raise HTTPException(status_code=409, detail=str(e))
    ghl_client.spawn(ghl_client.sync_agent_safe(agent_id))
    return r


class AsignarIn(BaseModel):
    agent_id: str
    zona_nivel: Nivel
    zona_codigo: str = Field(max_length=40)
    tipo: Literal["pago", "gratis"] = "gratis"
    meses: int = Field(default=1, ge=1, le=12)


@router.post("/admin/asignar")
async def admin_asignar(request: Request, body: AsignarIn, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    try:
        async with pool.acquire() as conn:
            async with conn.transaction():
                await svc.validar_zona(conn, body.zona_nivel, body.zona_codigo)
                r = await svc.asignar_slot(conn, body.agent_id, body.zona_nivel, body.zona_codigo,
                                           body.tipo, body.meses, "admin")
    except svc.SlotError as e:
        raise HTTPException(status_code=409, detail=str(e))
    await _audit(pool, admin, "asignar_slot", "realtor_preferido_slot", None,
                 {"agent_id": body.agent_id, "zona_nivel": body.zona_nivel, "zona_codigo": body.zona_codigo,
                  "tipo": body.tipo, "meses": body.meses}, request)
    ghl_client.spawn(ghl_client.sync_agent_safe(body.agent_id))
    return r


@router.delete("/admin/slot/{slot_id}")
async def admin_liberar(request: Request, slot_id: str, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        if not await svc.liberar_slot(conn, slot_id):
            raise HTTPException(status_code=404, detail="Slot activo no encontrado")
    await _audit(pool, admin, "liberar_slot", "realtor_preferido_slot", slot_id, None, request)
    return {"ok": True}


@router.get("/admin/cobertura")
async def admin_cobertura(nivel: Optional[Nivel] = None, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    """Zonas con slots + conteo; y barrios de Medellín sin ningún preferido (meta de lanzamiento)."""
    async with pool.acquire() as conn:
        await svc.vencer_slots(conn)
        zonas = await conn.fetch(
            "SELECT zona_nivel, zona_codigo, COUNT(*)::int AS ocupados, "
            "COUNT(*) FILTER (WHERE tipo='pago')::int AS pagos FROM realtor_preferido_slot "
            "WHERE estado='activo' AND ($1::text IS NULL OR zona_nivel=$1) GROUP BY 1,2 ORDER BY 1,2", nivel)
        try:
            sin = await conn.fetch(
                "SELECT b.id::text AS zona_codigo, INITCAP(LOWER(b.nombre)) AS nombre FROM raw.barrios b "
                "WHERE b.municipio ILIKE '%medellin%' AND NOT EXISTS (SELECT 1 FROM realtor_preferido_slot s "
                "WHERE s.zona_nivel='barrio' AND s.zona_codigo=b.id::text AND s.estado='activo') ORDER BY b.nombre")
            total = await conn.fetchval("SELECT COUNT(*) FROM raw.barrios WHERE municipio ILIKE '%medellin%'")
        except Exception:
            log.warning("admin_cobertura: excepción suprimida (best-effort)", exc_info=True)
            sin, total = [], 0
    return {"zonas": [dict(r) for r in zonas], "barrios_total": total,
            "barrios_sin_preferido": [dict(r) for r in sin]}


@router.get("/zonas")
@limiter.limit("30/minute")
async def zonas(request: Request, pool=Depends(get_pool)):
    """Selector de zona de la landing: barrios y comunas con nivel, precio y cupos de pago."""
    from api.routers.admin import _MUNICIPIO_A_PSEUDO_COMUNA
    async with pool.acquire() as conn:
        precios = await svc.precios_zona(conn)
        ocup = {(r["zona_nivel"], r["zona_codigo"]): r["pagos"] for r in await conn.fetch(
            "SELECT zona_nivel, zona_codigo, COUNT(*) FILTER (WHERE tipo='pago')::int AS pagos "
            "FROM realtor_preferido_slot WHERE estado='activo' AND (fecha_fin IS NULL OR fecha_fin >= CURRENT_DATE) GROUP BY 1,2")}
        barrios = await conn.fetch(
            "SELECT id::text AS codigo, INITCAP(LOWER(nombre)) AS nombre, comuna, municipio FROM raw.barrios "
            "WHERE municipio IS NOT NULL ORDER BY municipio, nombre")
        comunas = await conn.fetch(
            "SELECT DISTINCT bc.cd_comuna::text AS codigo, INITCAP(LOWER(b.comuna)) AS nombre "
            "FROM analytics.barrios_cd bc JOIN raw.barrios b ON b.id = bc.barrio_id "
            "WHERE b.municipio = 'MEDELLIN' AND bc.cd_comuna IS NOT NULL ORDER BY 1")

    def fila(nivel_z, codigo, nombre, categoria, municipio):
        p = precios.get((nivel_z, categoria))
        if not p:  # sin precio: no se ofrece
            return None
        cap = svc.CAPACIDAD[nivel_z]
        return {"zona_nivel": nivel_z, "zona_codigo": codigo, "nombre": nombre, "nivel": categoria,
                "precio_mensual": p["mensual"], "cuota_activacion": p["activacion"],
                "primer_pago": p["mensual"] + p["activacion"], "moneda": p["moneda"],
                "cupos": max(cap - ocup.get((nivel_z, codigo), 0), 0), "municipio": municipio}

    cat = svc.CATEGORIA_COMUNA
    out_c = [fila("comuna", r["codigo"], r["nombre"] or r["codigo"], cat.get(r["codigo"]), "MEDELLIN") for r in comunas if svc.comuna_en_checkout(r["codigo"])]
    out_c += [fila("comuna", cod, mun.title(), cat.get(cod), mun) for mun, cod in _MUNICIPIO_A_PSEUDO_COMUNA.items()
              if svc.comuna_en_checkout(cod)]
    out_b = [fila("barrio", r["codigo"], r["nombre"],
                  svc.categoria_barrio(r["nombre"], r["comuna"], r["municipio"]), r["municipio"]) for r in barrios
             if svc.barrio_en_checkout(r["nombre"], r["comuna"])]
    return {"barrios": [z for z in out_b if z], "comunas": [z for z in out_c if z], "capacidad": svc.CAPACIDAD}


class CasaIn(BaseModel):
    agent_id: str
    es_realtor_casa: bool = True


@router.post("/admin/casa")
async def admin_casa(request: Request, body: CasaIn, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    """Marca/desmarca al realtor de la casa que ocupa el preferido gratis de arranque (cron lo siembra)."""
    r = await pool.execute("UPDATE agent SET es_realtor_casa = $1 WHERE id = $2::uuid", body.es_realtor_casa, body.agent_id)
    if r.endswith(" 0"):
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    await _audit(pool, admin, "marcar_realtor_casa", "agent", body.agent_id, {"es_realtor_casa": body.es_realtor_casa}, request)
    ghl_client.spawn(ghl_client.sync_agent_safe(body.agent_id))
    return {"ok": True}


@router.get("/admin/pagos-huerfanos")
async def admin_pagos_huerfanos(estado: str = "pendiente", admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    """Pagos cobrados que no activaron slot (zona llena / agente no encontrado): reasignar o reembolsar."""
    rows = await pool.fetch(
        "SELECT pago_ref, agent_id, agent_email, zona_nivel, zona_codigo, meses, motivo, estado, nota, created_at "
        "FROM realtor_pago_huerfano WHERE estado = $1 ORDER BY created_at DESC LIMIT 200", estado)
    return {"pagos": [dict(r) for r in rows]}


class ResolverHuerfanoIn(BaseModel):
    nota: str = Field(default="", max_length=500)


@router.post("/admin/pagos-huerfanos/{pago_ref}/resolver")
async def admin_resolver_huerfano(request: Request, pago_ref: str, body: ResolverHuerfanoIn, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    r = await pool.execute(
        "UPDATE realtor_pago_huerfano SET estado='resuelto', nota=$2, resuelto_at=now() "
        "WHERE pago_ref=$1 AND estado='pendiente'", pago_ref, body.nota)
    if r.endswith(" 0"):
        raise HTTPException(status_code=404, detail="Pago pendiente no encontrado")
    await _audit(pool, admin, "resolver_pago_huerfano", "realtor_pago_huerfano", pago_ref, {"nota": body.nota}, request)
    return {"ok": True}
