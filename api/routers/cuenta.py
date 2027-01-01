"""Resumen de la cuenta: qué tiene activo el usuario, qué le falta y qué resultados le da.

Una sola lectura para /perfil y para la sección Cuenta del dashboard del realtor. Todo sale
de tablas que ya existen; aquí no se escribe nada ni se decide ningún beneficio (eso lo hacen
agent_program_service, realtor_preferido, listing_featured_service y planes_pago_service).
"""
from __future__ import annotations

import json
import os

from fastapi import APIRouter, Depends, HTTPException

from api.db import get_pool
from api.dependencies import get_current_user
from api.routers.realtor import _VISTAS_JOIN, _agent_del_usuario
from api.services.aplicaciones_service import estado_solicitud
from api.services.listing_featured_service import _nombre_zona

router = APIRouter()

# Portal donde GHL entrega el curso de certificación (el acceso llega por correo).
CURSO_URL_DEFECTO = "https://nk32ttnzanbsrtiz0lws.app.clientclub.net"

# Dos grupos que nunca se mezclan: con $3 = true, los que lleva como agente ($1, puede ser NULL); con
# $3 = false, los que publicó como dueño ($2) y no lleva él mismo como agente.
_MIOS = ("l.deleted_at IS NULL AND CASE WHEN $3::boolean THEN l.agent_id = $1::uuid "
         "ELSE l.owner_id IN (SELECT id FROM owner WHERE usuario_id = $2) "
         "AND ($1::uuid IS NULL OR l.agent_id IS DISTINCT FROM $1::uuid) END")

_RESULTADOS_SQL = f"""
    WITH mios AS (SELECT l.id, l.slug, l.estado::text AS estado FROM listing l WHERE {_MIOS})
    SELECT
      (SELECT count(*) FROM mios) AS total,
      (SELECT count(*) FROM mios WHERE estado = 'publicado') AS publicados,
      (SELECT count(*) FROM listing l WHERE $3::boolean AND l.deleted_at IS NULL AND l.agent_id = $1::uuid
         AND l.estado::text = 'publicado') AS publicados_agente,
      (SELECT count(*) FROM mios l JOIN public.user_events e ON {_VISTAS_JOIN}
         WHERE e.created_at > NOW() - INTERVAL '30 days') AS vistas_30d,
      (SELECT count(*) FROM mios l JOIN public.user_events e ON {_VISTAS_JOIN}
         WHERE e.created_at > NOW() - INTERVAL '60 days'
           AND e.created_at <= NOW() - INTERVAL '30 days') AS vistas_previas,
      (SELECT count(DISTINCT f.usuario_id) FROM mios l JOIN raw.favoritos_listings f ON f.url IN (l.id::text, l.slug)
         WHERE f.created_at > NOW() - INTERVAL '30 days') AS guardados_30d,
      (SELECT count(*) FROM mios l JOIN visita_solicitud v ON v.listing_url IN (l.id::text, l.slug)
         WHERE v.created_at > NOW() - INTERVAL '30 days') AS visitas_30d,
      (SELECT count(*) FROM agent_contact_click c
         WHERE $3::boolean AND c.agent_id = $1::uuid AND c.created_at > NOW() - INTERVAL '30 days') AS contactos_30d
"""

_MEJOR_SQL = f"""
    SELECT l.id::text AS id, l.tipo_inmueble::text AS tipo_inmueble, l.barrio,
           ('x'||substr(md5(l.id::text),1,8))::bit(32)::int AS map_id, count(*) AS vistas_30d
    FROM listing l JOIN public.user_events e ON {_VISTAS_JOIN}
    WHERE {_MIOS} AND l.estado::text = 'publicado' AND e.created_at > NOW() - INTERVAL '30 days'
    GROUP BY l.id ORDER BY count(*) DESC, l.id LIMIT 1
"""

_DESTACADOS_SQL = f"""
    SELECT l.id::text AS id, l.tipo_inmueble::text AS tipo_inmueble, l.barrio,
           l.destacado_nivel::text AS nivel, l.destacado_zona_codigo AS zona,
           l.destacado_tipo::text AS tipo, l.destacado_fecha_fin AS fecha_fin,
           (l.estado::text = 'publicado') AS publicado
    FROM listing l
    WHERE {_MIOS} AND l.destacado
      AND (l.destacado_fecha_fin IS NULL OR l.destacado_fecha_fin >= CURRENT_DATE)
    ORDER BY l.destacado_fecha_fin NULLS LAST LIMIT 20
"""

_NEGOCIOS_SQL = """
    SELECT t.id, t.nombre, t.activo, t.categoria, t.en_descubre,
           (t.rechazado_at IS NOT NULL) AS rechazado, t.motivo_rechazo,
           COALESCE((SELECT json_agg(json_build_object('tipo', x.tipo, 'cantidad', x.n, 'fecha_fin', x.fin)
                                     ORDER BY x.orden, x.fin NULLS LAST)
              FROM (SELECT p.tipo::text AS tipo, count(*) AS n, sn.fecha_fin AS fin,
                           CASE p.tipo::text WHEN 'featured' THEN 0 WHEN 'hotspot' THEN 1 ELSE 2 END AS orden
                    FROM suscripciones_negocio sn JOIN planes_negocio p ON p.id = sn.plan_id
                    WHERE sn.tienda_id = t.id AND sn.estado = 'activo'
                      AND p.tipo::text IN ('featured', 'hotspot', 'deal')
                      AND (sn.fecha_fin IS NULL OR sn.fecha_fin >= (now() AT TIME ZONE 'America/Bogota')::date)
                    GROUP BY p.tipo, sn.fecha_fin) x), '[]'::json) AS planes,
           (SELECT count(*) FROM public.user_events e WHERE e.entity_type = 'negocio'
              AND e.entity_id = t.id::text AND e.event_type = 'impression'
              AND e.created_at > NOW() - INTERVAL '30 days') AS impresiones_30d,
           (SELECT count(*) FROM public.user_events e WHERE e.entity_type = 'negocio'
              AND e.entity_id = t.id::text AND e.event_type IN ('negocio_wa_click','negocio_tel_click','negocio_maps_click','negocio_web_click')
              AND e.created_at > NOW() - INTERVAL '30 days') AS clics_30d
    FROM public.tiendas t
    WHERE t.subido_por = $1
    ORDER BY EXISTS (SELECT 1 FROM suscripciones_negocio sn WHERE sn.tienda_id = t.id AND sn.estado = 'activo'
                       AND (sn.fecha_fin IS NULL OR sn.fecha_fin >= (now() AT TIME ZONE 'America/Bogota')::date)) DESC, t.created_at DESC LIMIT 20
"""


def _iso(d):
    return d.isoformat() if d else None


async def _agente(conn, agent_id) -> dict:
    a = await conn.fetchrow(
        "SELECT id::text, slug, estado::text AS estado, foto_url, bio, telefono, cert_cuota_pagada_at, "
        "COALESCE(certificado, false) AS certificado, "
        "CASE WHEN listing_member_hasta >= CURRENT_DATE THEN listing_member_hasta END AS listing_member_hasta "
        "FROM agent WHERE id = $1", agent_id)
    c = await conn.fetchrow(
        "SELECT examen_estado::text AS examen_estado, revision_estado::text AS revision_estado "
        "FROM agent_certificacion WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 1", agent_id)
    zonas = await conn.fetch(
        "SELECT zona_nivel::text AS nivel, zona_codigo, fecha_fin FROM realtor_preferido_slot "
        "WHERE agent_id = $1 AND tipo = 'pago' AND estado = 'activo' "
        "AND (fecha_fin IS NULL OR fecha_fin >= CURRENT_DATE) ORDER BY fecha_fin NULLS LAST", agent_id)
    falta = [k for k, v in (("foto", a["foto_url"]), ("bio", a["bio"]), ("telefono", a["telefono"])) if not v]
    return {
        "id": a["id"], "slug": a["slug"], "estado": a["estado"],
        "perfil_falta": falta,
        "listing_member_hasta": _iso(a["listing_member_hasta"]),
        "certificacion": {
            "inscrito_at": _iso(a["cert_cuota_pagada_at"]),
            "certificado": a["certificado"],
            "examen_estado": c["examen_estado"] if c else None,
            "revision_estado": c["revision_estado"] if c else None,
            "curso_url": (os.getenv("CERT_CURSO_URL") or CURSO_URL_DEFECTO) if a["cert_cuota_pagada_at"] else None,
        },
        "zonas": [{"nivel": z["nivel"], "nombre": await _nombre_zona(conn, z["nivel"], z["zona_codigo"]),
                   "fecha_fin": _iso(z["fecha_fin"])} for z in zonas],
    }


async def _programa(conn, user: dict, tipo: str) -> dict | None:
    """Embajador o afiliado: su perfil si lo tiene; si no, la solicitud que aún espera respuesta."""
    if tipo == "embajador":
        fila = await conn.fetchrow(
            "SELECT e.activo, b.nombre AS barrio FROM public.embajadores e "
            "LEFT JOIN raw.barrios b ON b.id = e.barrio_id WHERE e.usuario_id = $1", user["id"])
    else:
        fila = await conn.fetchrow(
            "SELECT activo, NULL::text AS barrio FROM public.afiliados WHERE usuario_id = $1", user["id"])
    if fila:
        return {"estado": "activo" if fila["activo"] else "pausado", "barrio": fila["barrio"]}
    sol = await estado_solicitud(conn, user["email"], tipo) if user.get("email") else None
    return {"estado": "en_revision", "barrio": None} if sol and sol["estado"] in ("nuevo", "revisando") else None


async def _inmuebles(conn, agent_id, user_id: int, como_agente: bool) -> tuple[dict, list[dict]]:
    """Resultados y destacados de UN grupo (los que lleva como agente o los propios)."""
    args = (agent_id, user_id, como_agente)
    r = await conn.fetchrow(_RESULTADOS_SQL, *args)
    mejor = await conn.fetchrow(_MEJOR_SQL, *args)
    destacados = [
        {"id": d["id"], "tipo_inmueble": d["tipo_inmueble"], "barrio": d["barrio"], "nivel": d["nivel"],
         "zona": await _nombre_zona(conn, d["nivel"], d["zona"] or "") if d["nivel"] else None,
         "tipo": d["tipo"], "fecha_fin": _iso(d["fecha_fin"]), "publicado": d["publicado"]}
        for d in await conn.fetch(_DESTACADOS_SQL, *args)]
    return {**dict(r), "mejor": dict(mejor) if mejor else None}, destacados


@router.get("/resumen")
async def resumen(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    try:
        agent_id = (await _agent_del_usuario(user, pool, exigir_activo=False)).id
    except HTTPException as e:
        if e.status_code not in (403, 404):
            raise
        agent_id = None  # cuenta sin perfil de agente
    async with pool.acquire() as conn:
        agente = await _agente(conn, agent_id) if agent_id else None
        inmuebles, destacados = await _inmuebles(conn, agent_id, user["id"], True)
        propios, propios_destacados = await _inmuebles(conn, agent_id, user["id"], False)
        negocios = [{**dict(n), "planes": json.loads(n["planes"]) if isinstance(n["planes"], str) else n["planes"]}
                    for n in await conn.fetch(_NEGOCIOS_SQL, user["id"])]
        embajador = await _programa(conn, user, "embajador")
        afiliado = await _programa(conn, user, "afiliado")
    return {"agente": agente, "embajador": embajador, "afiliado": afiliado,
            "destacados": destacados, "negocios": negocios,
            # `inmuebles` y `destacados`: los que lleva como agente. `propietario`: los propios.
            "inmuebles": {**inmuebles, "como_dueno": propios["total"]},
            "propietario": {"inmuebles": propios, "destacados": propios_destacados}}
