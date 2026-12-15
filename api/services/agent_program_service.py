"""Programa de agentes: registro, certificación y representación de anuncios.

Fuente: docs/Medellin-Social-Programa-Inmobiliario-ES.md + decisiones 2026-11-29:
  - El registro es GRATIS: el realtor queda activo al verificar su correo.
  - Vincular anuncios es GRATIS e ILIMITADO (sin cupos ni cargo por anuncio).
  - Único cobro del programa: certificación, tarifa ÚNICA $99 (examen EASE +
    revisión de trayectoria). No hay planes mensuales.
  - Lo preferente de barrio/comuna se cobra aparte (realtor_preferido / /planes),
    fuera de este servicio.

Reglas duras (Parte 3 del doc):
  - Un pago NUNCA sustituye una evaluación pendiente o no aprobada:
    agent.certificado = examen aprobado AND revisión aprobada AND cuota $99 pagada.
  - El cobro solo se aplica desde el webhook (o el confirmador simulado en DEV),
    idempotente por pago_ref en agent_program_pago.
"""
from __future__ import annotations

import json
import logging
import uuid

logger = logging.getLogger(__name__)

PRODUCTOS: dict[str, dict] = {
    # GHL "Certified Agent" (2026-12-15): $99 de inscripción una vez + $9/mes. monto_usd = lo que se cobra
    # como inscripción; la mensualidad la cobra GHL y aquí NO se sincroniza (cancelar no quita la certificación).
    "cert_cuota": {"monto_usd": 99, "mensual_usd": 9, "nombre": "Certificación (inscripción + mensualidad)", "recurrente": True},
}


class ProgramError(Exception):
    """Error de negocio (mensaje apto para el usuario)."""


def validar_producto(producto: str, listing_url: str | None = None) -> None:
    if producto not in PRODUCTOS:
        raise ProgramError(f"Producto inválido: {producto}")


async def _evento(conn, representacion_id, accion: str, detalle: dict | None = None, actor: str | None = None):
    await conn.execute(
        "INSERT INTO listing_representacion_evento (representacion_id, accion, detalle, actor) "
        "VALUES ($1, $2, $3::jsonb, $4)",
        representacion_id, accion, json.dumps(detalle or {}), actor)


async def recalcular_certificado(conn, agent_id: str) -> bool:
    """Pone agent.certificado = cuota $99 pagada AND examen aprobado AND revisión
    aprobada (sin plan mensual: la certificación es un cobro único). Devuelve el valor."""
    val = await conn.fetchval(
        """UPDATE agent a SET certificado = (
                a.cert_cuota_pagada_at IS NOT NULL
                AND EXISTS (SELECT 1 FROM agent_certificacion c WHERE c.agent_id = a.id
                            AND c.examen_estado = 'aprobado' AND c.revision_estado = 'aprobado')
            ), updated_at = now()
            WHERE a.id = $1::uuid
            RETURNING certificado""",
        str(agent_id))
    return bool(val)


# ponytail: vincular anuncios es gratis e ilimitado, así que la "cobertura" ya no
# gobierna nada (el público muestra toda representación aprobada — ver listings.py).
# La columna listing_representacion.cobertura queda vestigial; no la leemos para nada.
async def recalcular_coberturas(conn, agent_id: str) -> dict:  # noqa: ARG001
    return {"cambios": 0}


async def procesar_pago(pool, agent_id: str, producto: str, pago_ref: str | None,
                        listing_url: str | None = None, payload: dict | None = None) -> dict:
    """Punto único de cobro aprobado (webhook GHL o simulado en DEV). Idempotente por
    pago_ref. Hoy el único producto cobrable es la certificación (cert_cuota: $99 de inscripción + $9/mes)."""
    validar_producto(producto, listing_url)
    ref = pago_ref or f"sim-{uuid.uuid4()}"
    async with pool.acquire() as conn:
        async with conn.transaction():
            # FOR UPDATE: dos pagos simultáneos del mismo agente no pueden contar ambos como inscripción.
            # Primer pago = inscripción ($99). Un pago posterior con otra referencia es la
            # mensualidad ($9) que GHL renueva: se registra con ese monto y no cambia la fecha.
            monto = PRODUCTOS[producto]["monto_usd"]
            if producto == "cert_cuota" and await conn.fetchval(
                    "SELECT cert_cuota_pagada_at IS NOT NULL FROM agent WHERE id = $1::uuid FOR UPDATE", str(agent_id)):
                monto = PRODUCTOS[producto].get("mensual_usd", monto)
            nuevo = await conn.fetchval(
                "INSERT INTO agent_program_pago (pago_ref, agent_id, producto, listing_url, monto_usd, payload) "
                "VALUES ($1, $2::uuid, $3, $4, $5, $6::jsonb) ON CONFLICT (pago_ref) DO NOTHING RETURNING 1",
                ref, str(agent_id), producto, listing_url, monto,
                json.dumps(payload or {}, default=str))
            if not nuevo:
                return {"accion": "duplicado", "pago_ref": ref}
            if producto == "cert_cuota":
                await conn.execute(
                    "UPDATE agent SET cert_cuota_pagada_at = COALESCE(cert_cuota_pagada_at, now()), "
                    "updated_at = now() WHERE id = $1::uuid", str(agent_id))
            cert = await recalcular_certificado(conn, agent_id)
            return {"accion": "aplicado", "producto": producto, "pago_ref": ref, "certificado": cert}


async def vencer_planes(conn) -> int:
    """Cron diario: recalcula el estado de certificado (idempotente). Ya no hay planes
    mensuales que vencer; se conserva como barrido de seguridad. Devuelve cuántos se revisaron."""
    ids = [str(r["id"]) for r in await conn.fetch("SELECT id FROM agent WHERE certificado")]
    for aid in ids:
        await recalcular_certificado(conn, aid)
    return len(ids)


async def mi_estado(conn, agent_id: str) -> dict:
    """Estado completo del agente para su panel (incluye datos privados de SU solicitud)."""
    a = await conn.fetchrow(
        """SELECT a.id::text, a.estado::text AS estado, a.registro_pagado_at, a.cert_cuota_pagada_at,
                   a.certificado, a.es_realtor_casa
            FROM agent a WHERE a.id = $1::uuid""", str(agent_id))
    if not a:
        raise ProgramError("Agente no encontrado")
    cert = await conn.fetchrow(
        "SELECT id::text, anios_experiencia, n_transacciones, descripcion, documentos, examen_evidencia_url, "
        "examen_estado, revision_estado, motivo, aprobado_at, created_at FROM agent_certificacion "
        "WHERE agent_id = $1::uuid ORDER BY created_at DESC LIMIT 1", str(agent_id))
    reps = await conn.fetch(
        "SELECT id::text, listing_url, estado, cobertura, motivo, created_at FROM listing_representacion "
        "WHERE agent_id = $1::uuid AND estado <> 'retirado' ORDER BY created_at DESC", str(agent_id))
    pref = await conn.fetch(
        "SELECT zona_nivel, zona_codigo, fecha_fin FROM realtor_preferido_slot WHERE agent_id = $1::uuid "
        "AND tipo = 'pago' AND estado = 'activo' AND (fecha_fin IS NULL OR fecha_fin >= CURRENT_DATE)",
        str(agent_id))
    d = dict(a)
    certd = dict(cert) if cert else None
    if certd and isinstance(certd.get("documentos"), str):
        try:
            certd["documentos"] = json.loads(certd["documentos"])
        except Exception:
            certd["documentos"] = []
    return {
        **d,
        # El registro es gratis: con la cuenta activa, el agente ya está registrado.
        "registrado": d["estado"] == "activo",
        "certificacion": certd,
        "representaciones": [dict(r) for r in reps],
        "preferente": [dict(r) for r in pref],
        "precios_usd": {k: v["monto_usd"] for k, v in PRODUCTOS.items()},
    }
