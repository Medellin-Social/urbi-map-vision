"""Ficha de un agente para el equipo: lo que declaró y su recorrido en la plataforma.

La consola decide aprobar o rechazar con esto. Antes cada pantalla (agentes, certificaciones,
vinculaciones) armaba su propio pedazo y ninguna mostraba el recorrido; aquí vive en un solo
lugar para que el equipo vea lo mismo vaya por donde vaya.
"""
from __future__ import annotations

import json
from typing import Any, Optional

# Perfil declarado + recorrido. Una fila por agente. Sin WHERE ni ORDER BY: los pone quien llama.
FICHA_SELECT = """
SELECT a.id::text AS id, a.email, a.nombre, a.telefono, a.estado::text AS estado, a.usuario_id, a.created_at,
       a.titulo, a.bio, a.foto_url, a.anios_experiencia, a.zonas_servicio, a.idiomas,
       a.especialidades, a.licencias, a.motivo_estado,
       (a.usuario_id IS NOT NULL) AS tiene_cuenta,
       u.email_verificado AS correo_verificado,
       u.created_at AS cuenta_creada, u.last_login AS ultimo_ingreso,
       ag.nombre AS agencia_nombre, ag.nit AS agencia_nit, ag.verificada AS agencia_verificada,
       a.certificado, a.cert_cuota_pagada_at, a.cert_plan, a.cert_plan_vence,
       (SELECT count(*) FROM listing l WHERE l.agent_id = a.id AND l.estado = 'publicado'
           AND l.deleted_at IS NULL) AS listings_publicados,
       (SELECT count(*) FROM listing l WHERE l.agent_id = a.id AND l.deleted_at IS NULL) AS listings_total,
       (SELECT count(*) FROM sponsorship s JOIN agency_member m ON m.agency_id = s.agency_id
         WHERE m.agent_id = a.id AND s.estado = 'activa' AND s.fecha_fin >= CURRENT_DATE) AS zonas_activas,
       (SELECT count(*) FROM listing_representacion r
         WHERE r.agent_id = a.id AND r.estado = 'aprobado') AS anuncios_vinculados
FROM agent a
LEFT JOIN usuarios u ON u.id = a.usuario_id
LEFT JOIN LATERAL (
    SELECT g.nombre, g.nit, g.verificada
    FROM agency_member m JOIN agency g ON g.id = m.agency_id
    WHERE m.agent_id = a.id AND g.tipo = 'agencia'
    LIMIT 1
) ag ON TRUE
"""


def normalizar(r: Any) -> dict:
    """Fila → dict listo para el front: licencias legibles y listas siempre listas."""
    d = dict(r)
    lic = d.get("licencias")
    if isinstance(lic, str):
        try:
            lic = json.loads(lic)
        except ValueError:
            lic = []
    d["licencias"] = [
        str(x if not isinstance(x, dict) else " · ".join(str(v) for v in x.values() if v))
        for x in (lic or [])
    ]
    for k in ("zonas_servicio", "idiomas", "especialidades"):
        d[k] = list(d.get(k) or [])
    return d


async def por_ids(conn: Any, agent_ids: list[str]) -> dict[str, dict]:
    """Fichas de varios agentes de una vez (certificaciones, vinculaciones)."""
    ids = sorted({str(i) for i in agent_ids if i})
    if not ids:
        return {}
    rows = await conn.fetch(FICHA_SELECT + " WHERE a.id = ANY($1::uuid[])", ids)
    return {r["id"]: normalizar(r) for r in rows}


def para_certificacion(ficha: Optional[dict]) -> Optional[dict]:
    """Lo que el equipo necesita ver al lado de una certificación, sin repetir lo que la cert ya trae."""
    if not ficha:
        return None
    campos = (
        "estado", "titulo", "bio", "foto_url", "licencias", "zonas_servicio", "idiomas", "especialidades",
        "agencia_nombre", "agencia_nit", "agencia_verificada", "tiene_cuenta", "correo_verificado",
        "cuenta_creada", "ultimo_ingreso", "listings_publicados", "listings_total", "zonas_activas",
        "anuncios_vinculados", "created_at",
    )
    return {k: ficha.get(k) for k in campos}
