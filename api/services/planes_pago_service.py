"""Pagos GHL de los planes de /planes (Listing Member, Hot Spot, Deal, Business Pro).

El checkout vive en GHL (link estático por plan, VITE_GHL_*_URL en el front). Tras el
pago, un workflow de GHL llama a POST /api/v1/webhook/ghl con object_type "plan" →
procesar_pago_plan(): registra el pago (idempotente por pago_ref en `ghl_pago`) y
activa el beneficio que existe en la app. Lo demás que promete el plan (CRM, IA,
website, WhatsApp) se entrega dentro de GHL.

Beneficio por plan:
  listing_member → agent.listing_member_hasta (+30 días × meses)
  hot_spot       → suscripción de negocio 'hotspot' + tiendas.plan='hotspot'
  business_pro   → suscripción de negocio 'featured' + tiendas.plan='featured' + badge
                   + tiendas.destacado en su comuna (sale en "Servicios destacados")
  deal           → suscripción de negocio 'deal' (habilita publicar 1 deal ligado a ella)

featured_realtor NO pasa por aquí: tiene su propio flujo (/realtor-preferido/checkout →
webhook object_type "realtor_slot").

vencer() lo corre el cron diario (scripts/run_realtor_slots.py).
"""
from __future__ import annotations

import json
from datetime import date, timedelta
from typing import Optional

PLANES_NEGOCIO = {"hot_spot": "hotspot", "business_pro": "featured", "deal": "deal"}
PLANES_AGENTE = {"listing_member"}
PRODUCTOS = set(PLANES_NEGOCIO) | PLANES_AGENTE
DIAS_POR_MES = 30


class PlanError(Exception):
    def __init__(self, msg: str, status: int = 422):
        super().__init__(msg)
        self.status = status


async def _registrar(conn, pago_ref: str, producto: str, email: Optional[str], meses: int) -> Optional[dict]:
    """Inserta el pago en el libro. Devuelve None si es nuevo, o el resultado previo si ya existía."""
    nuevo = await conn.fetchval(
        "INSERT INTO ghl_pago (pago_ref, object_type, producto, email, meses) "
        "VALUES ($1, 'plan', $2, $3, $4) ON CONFLICT (pago_ref) DO NOTHING RETURNING 1",
        pago_ref, producto, email or None, meses)
    if nuevo:
        return None
    prev = await conn.fetchval("SELECT resultado FROM ghl_pago WHERE pago_ref = $1", pago_ref)
    prev = json.loads(prev) if isinstance(prev, str) else (prev or {})
    return {**prev, "accion": "duplicado"}


async def _tienda_de(conn, tienda_id, email: Optional[str]) -> int:
    if tienda_id not in (None, ""):
        try:
            tid = int(tienda_id)
        except (TypeError, ValueError):
            raise PlanError("tienda_id inválido", 400)
        if not await conn.fetchval("SELECT 1 FROM tiendas WHERE id = $1", tid):
            raise PlanError("negocio no encontrado", 404)
        return tid
    if email:
        tid = await conn.fetchval(
            "SELECT t.id FROM tiendas t JOIN usuarios u ON u.id = t.subido_por "
            "WHERE lower(u.email) = $1 ORDER BY t.activo DESC NULLS LAST, t.created_at DESC LIMIT 1",
            email)
        if tid:
            return tid
    raise PlanError("negocio no encontrado para ese email (registrarlo en /negocios o mandar tienda_id)", 404)


async def _activar_negocio(conn, producto: str, tienda_id: int, meses: int) -> dict:
    tipo = PLANES_NEGOCIO[producto]
    plan = await conn.fetchrow(
        "SELECT id, precio_usd FROM planes_negocio WHERE tipo = $1 ORDER BY activo DESC, id LIMIT 1", tipo)
    if not plan:
        raise PlanError(f"plan de negocio '{tipo}' no existe en planes_negocio", 500)
    hoy = date.today()
    dias = DIAS_POR_MES * meses

    # Hot Spot / Business Pro son recurrentes → renovar extiende la suscripción vigente.
    # Deal es "por deal activo" → cada pago es un cupo nuevo.
    existente = None
    if tipo != "deal":
        existente = await conn.fetchrow(
            "SELECT id, fecha_fin FROM suscripciones_negocio WHERE tienda_id = $1 AND plan_id = $2 "
            "AND estado = 'activo' ORDER BY fecha_fin DESC NULLS LAST LIMIT 1", tienda_id, plan["id"])
    if existente:
        fin = max(existente["fecha_fin"] or hoy, hoy) + timedelta(days=dias)
        await conn.execute(
            "UPDATE suscripciones_negocio SET fecha_fin = $1, updated_at = NOW() WHERE id = $2", fin, existente["id"])
        sid, accion = existente["id"], "renovado"
    else:
        fin = hoy + timedelta(days=dias)
        sid = await conn.fetchval(
            "INSERT INTO suscripciones_negocio (tienda_id, plan_id, barrio_id, estado, precio_pagado_usd, "
            "fecha_inicio, fecha_fin, renovacion_automatica) "
            "SELECT $1, $2, barrio_id, 'activo', $3, $4, $5, $6 FROM tiendas WHERE id = $1 RETURNING id",
            tienda_id, plan["id"], plan["precio_usd"], hoy, fin, tipo != "deal")
        accion = "activado"

    if tipo == "featured":
        await conn.execute(
            "UPDATE tiendas SET plan = 'featured', featured_badge = TRUE, "
            "featured_desde = COALESCE(featured_desde, CURRENT_DATE), updated_at = NOW() WHERE id = $1", tienda_id)
        # Lo que el cliente ve: "Servicios destacados" + primero en la lista de SU comuna
        # (/local-business filtra por tiendas.destacado + alcance). Sin barrio → toda la ciudad.
        # No pisa un destacado que el admin ya haya configurado a mano.
        from api.routers.admin import _resolve_own_zona_codigo
        zona = await _resolve_own_zona_codigo(conn, "tiendas", tienda_id, "comuna")
        await conn.execute(
            "UPDATE tiendas SET destacado = TRUE, destacado_nivel = $2, destacado_zona_codigo = $3 "
            "WHERE id = $1 AND destacado IS NOT TRUE",
            tienda_id, "comuna" if zona else "ciudad", zona)
    elif tipo == "hotspot":
        # No bajar a un negocio que ya es featured.
        await conn.execute(
            "UPDATE tiendas SET plan = 'hotspot', updated_at = NOW() "
            "WHERE id = $1 AND COALESCE(plan, 'free') = 'free'", tienda_id)
    return {"accion": accion, "tienda_id": tienda_id, "suscripcion_id": sid, "fecha_fin": fin.isoformat()}


async def _activar_agente(conn, agent_id, email: Optional[str], meses: int) -> dict:
    if not agent_id and email:
        agent_id = await conn.fetchval(
            "SELECT id::text FROM agent WHERE lower(email) = $1 AND estado::text IN ('pendiente','activo') "
            "ORDER BY (estado::text = 'activo') DESC LIMIT 1", email)
    if not agent_id:
        raise PlanError("agente no encontrado (registrarse como agente antes de pagar Listing Member)", 404)
    fin = await conn.fetchval(
        "UPDATE agent SET listing_member_hasta = GREATEST(COALESCE(listing_member_hasta, CURRENT_DATE), CURRENT_DATE) "
        "+ $2::int WHERE id = $1::uuid RETURNING listing_member_hasta", str(agent_id), DIAS_POR_MES * meses)
    if fin is None:
        raise PlanError("agente no encontrado", 404)
    return {"accion": "activado", "agent_id": str(agent_id), "fecha_fin": fin.isoformat()}


async def procesar_pago_plan(pool, *, producto: str, pago_ref: str, email: Optional[str] = None,
                             agent_id: Optional[str] = None, tienda_id=None, meses: int = 1) -> dict:
    """Punto único donde un plan de /planes se activa tras pago verificado (webhook GHL).
    Idempotente por pago_ref. Todo en una transacción: si la activación falla, el pago
    NO queda registrado y el reenvío del webhook lo reintenta."""
    if producto not in PRODUCTOS:
        raise PlanError(f"producto desconocido: {producto!r}", 400)
    email = (email or "").strip().lower() or None
    async with pool.acquire() as conn:
        async with conn.transaction():
            previo = await _registrar(conn, pago_ref, producto, email, meses)
            if previo is not None:
                return previo
            if producto in PLANES_AGENTE:
                r = await _activar_agente(conn, agent_id, email, meses)
            else:
                r = await _activar_negocio(conn, producto, await _tienda_de(conn, tienda_id, email), meses)
            usuario_id = await conn.fetchval("SELECT id FROM usuarios WHERE lower(email) = $1", email) if email else None
            await conn.execute(
                "UPDATE ghl_pago SET resultado = $2::jsonb, usuario_id = $3, agent_id = $4::uuid, tienda_id = $5 "
                "WHERE pago_ref = $1",
                pago_ref, json.dumps(r), usuario_id, r.get("agent_id"), r.get("tienda_id"))
    return r


async def vencer(conn) -> dict:
    """Cron diario: vence suscripciones de negocio y devuelve las tiendas sin plan vigente a 'free'.
    Listing Member no necesita vencerse: vale mientras listing_member_hasta >= hoy."""
    vencidas = await conn.fetch(
        "UPDATE suscripciones_negocio SET estado = 'cancelado', updated_at = NOW() "
        "WHERE estado = 'activo' AND fecha_fin IS NOT NULL AND fecha_fin < CURRENT_DATE RETURNING id, tienda_id")
    # Deals ligados a una suscripción vencida dejan de mostrarse.
    deals = await conn.execute(
        "UPDATE deals SET activo = FALSE WHERE activo AND suscripcion_id = ANY($1::int[])",
        [r["id"] for r in vencidas])
    tiendas = {r["tienda_id"] for r in vencidas if r["tienda_id"]}
    bajadas = 0
    for tid in tiendas:
        vigente = await conn.fetchval(
            "SELECT p.tipo FROM suscripciones_negocio s JOIN planes_negocio p ON p.id = s.plan_id "
            "WHERE s.tienda_id = $1 AND s.estado = 'activo' AND p.tipo IN ('featured','hotspot') "
            "ORDER BY (p.tipo = 'featured') DESC LIMIT 1", tid)
        if vigente != "featured":
            # Se acabó Business Pro → deja de salir como destacado.
            await conn.execute(
                "UPDATE tiendas SET destacado = FALSE, destacado_nivel = NULL, destacado_zona_codigo = NULL "
                "WHERE id = $1 AND plan = 'featured'", tid)
        r = await conn.execute(
            "UPDATE tiendas SET plan = $2, featured_badge = ($2 = 'featured'), updated_at = NOW() "
            "WHERE id = $1 AND plan IS DISTINCT FROM $2", tid, vigente or "free")
        bajadas += int(r.split()[-1])
    return {"suscripciones": len(vencidas), "deals": int(deals.split()[-1]), "tiendas": bajadas}
