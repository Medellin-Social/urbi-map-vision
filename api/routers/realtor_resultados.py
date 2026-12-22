"""Resultados del realtor (vista periódica): tendencia mes a mes, comparación con el
promedio de realtors, de dónde sale el puntaje y qué inmuebles rinden.

Complementa /realtor/desempeno (totales 90d) sin tocarlo. Todo es lectura; reusa
las mismas reglas de puntaje que el standing (api/routers/realtor.py).
"""
from __future__ import annotations

from statistics import mean

from fastapi import APIRouter, Depends

from api.db import get_pool
from api.dependencies import get_current_user
from api.routers.realtor import (
    _COMPLETITUD_BONUS, _CONTRIB_CAP, _MIS_URLS_CTE, _PUNTAJE_PESOS, _RANKING_MIN_ACTIVIDAD,
    _STANDING_COMPONENTS_SQL, _VISTAS_JOIN, _agent_del_usuario, _componente_velocidad,
)

router = APIRouter()

_MESES = 6

# Esqueleto de los últimos 6 meses (incluye el actual) para que no falten meses en cero.
_MESES_CTE = f"""
    meses AS (
        SELECT to_char(m, 'YYYY-MM') AS mes, m AS ini, m + INTERVAL '1 month' AS fin
        FROM generate_series(date_trunc('month', NOW()) - INTERVAL '{_MESES - 1} months',
                             date_trunc('month', NOW()), INTERVAL '1 month') AS m
    )
"""

_POR_MES_SQL = _MIS_URLS_CTE + "," + _MESES_CTE + f"""
    SELECT mm.mes,
      (SELECT count(*) FROM intake i
         WHERE i.agent_id = $1 AND i.created_at >= mm.ini AND i.created_at < mm.fin)          AS leads,
      (SELECT count(*) FROM intake i
         WHERE i.agent_id = $1 AND i.created_at >= mm.ini AND i.created_at < mm.fin
           AND (i.estado IN ('en_verificacion', 'aceptado') OR i.listing_id IS NOT NULL))     AS tomados,
      (SELECT count(*) FROM visita_solicitud v JOIN mis_urls u ON u.url = v.listing_url
         WHERE v.created_at >= mm.ini AND v.created_at < mm.fin)                              AS visitas_pedidas,
      (SELECT count(*) FROM visita_solicitud v JOIN mis_urls u ON u.url = v.listing_url
         WHERE v.created_at >= mm.ini AND v.created_at < mm.fin AND v.estado = 'realizada')   AS visitas_realizadas,
      (SELECT count(*) FROM visita_solicitud v JOIN mis_urls u ON u.url = v.listing_url
         WHERE v.created_at >= mm.ini AND v.created_at < mm.fin AND v.resultado = 'oferta')   AS ofertas,
      (SELECT percentile_cont(0.5) WITHIN GROUP (
                ORDER BY EXTRACT(EPOCH FROM (v.updated_at - v.created_at)) / 3600.0)
         FROM visita_solicitud v JOIN mis_urls u ON u.url = v.listing_url
         WHERE v.created_at >= mm.ini AND v.created_at < mm.fin AND v.estado <> 'pendiente') AS resp_horas,
      (SELECT count(*) FROM public.user_events e JOIN listing l ON {_VISTAS_JOIN}
         WHERE l.agent_id = $1 AND e.created_at >= mm.ini AND e.created_at < mm.fin)          AS vistas,
      (SELECT count(DISTINCT pe.matricula_inmobiliaria) FROM public.propiedad_evento pe
         WHERE pe.agent_id = $1 AND pe.tipo_evento = 'venta'
           AND pe.fecha >= mm.ini::date AND pe.fecha < mm.fin::date)                         AS cierres
    FROM meses mm
    ORDER BY mm.mes
"""

# Inmuebles publicados del realtor con su tracción de los últimos 30 días.
_LISTINGS_SQL = f"""
    SELECT l.id::text AS id,
           COALESCE(l.titulo, initcap(l.tipo_inmueble::text) || ' en ' || COALESCE(l.barrio, l.municipio, '')) AS titulo,
           l.precio::bigint AS precio, l.operacion::text AS operacion, l.barrio,
           (SELECT m.url FROM listing_media m WHERE m.listing_id = l.id AND m.url NOT LIKE 'https://placeholder.s3.amazonaws.com/%'
              ORDER BY m.es_portada DESC, m.orden ASC LIMIT 1) AS cover_url,
           GREATEST(0, (CURRENT_DATE - COALESCE(l.published_at, l.created_at)::date))::int AS dias_publicado,
           (SELECT count(*) FROM public.user_events e
              WHERE {_VISTAS_JOIN} AND e.created_at > NOW() - INTERVAL '30 days')::int        AS vistas_30d,
           (SELECT count(*) FROM raw.favoritos_listings f
              WHERE f.url IN (l.id::text, l.slug))::int                                       AS favoritos,
           (SELECT count(*) FROM visita_solicitud v
              WHERE v.listing_url IN (l.id::text, l.slug)
                AND v.created_at > NOW() - INTERVAL '30 days')::int                           AS visitas_30d
    FROM listing l
    WHERE l.agent_id = $1 AND l.estado = 'publicado' AND l.deleted_at IS NULL
    ORDER BY vistas_30d DESC, l.published_at DESC NULLS LAST
    LIMIT 12
"""


def _componentes(row) -> dict:
    """Puntos que aporta cada parte al puntaje (misma fórmula que _puntaje_standing)."""
    cierres = int(row["cierres"])
    completos = int(row.get("cierres_completos", 0) or 0)
    contrib = min(cierres, _CONTRIB_CAP) / _CONTRIB_CAP * 100.0
    contrib = min(100.0, contrib * (1 + _COMPLETITUD_BONUS * ((completos / cierres) if cierres else 0.0)))
    vel = _componente_velocidad(float(row["resp_med"]) if row["resp_med"] is not None else None)
    acep = float(row["aceptacion"] or 0) * 100.0
    return {
        "cierres":    {"puntos": round(_PUNTAJE_PESOS["contribucion"] * contrib, 1), "max": _PUNTAJE_PESOS["contribucion"] * 100},
        "velocidad":  {"puntos": round(_PUNTAJE_PESOS["velocidad"] * vel, 1),      "max": _PUNTAJE_PESOS["velocidad"] * 100},
        "aceptacion": {"puntos": round(_PUNTAJE_PESOS["aceptacion"] * acep, 1),    "max": _PUNTAJE_PESOS["aceptacion"] * 100},
    }


def _f(v):
    return float(v) if v is not None else None


@router.get("/resultados")
async def resultados(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    agent = await _agent_del_usuario(user, pool, exigir_activo=False)
    async with pool.acquire() as conn:
        meses = await conn.fetch(_POR_MES_SQL, agent.id, user.get("id"))
        listings = await conn.fetch(_LISTINGS_SQL, agent.id)
        standing = await conn.fetch(_STANDING_COMPONENTS_SQL)

    yo = next((r for r in standing if r["agent_id"] == str(agent.id)), None)
    # Promedio SOLO de otros realtors con actividad suficiente (no promediar ceros).
    otros = [r for r in standing if r["agent_id"] != str(agent.id) and int(r["actividad"]) >= _RANKING_MIN_ACTIVIDAD]

    def prom(key, scale=1.0):
        vals = [float(r[key]) * scale for r in otros if r[key] is not None]
        return round(mean(vals), 1) if len(vals) >= 2 else None

    def mio(key, scale=1.0):
        return round(float(yo[key]) * scale, 1) if yo is not None and yo[key] is not None else None

    return {
        "por_mes": [
            {
                "mes": m["mes"],
                "leads": int(m["leads"]), "tomados": int(m["tomados"]),
                "visitas_pedidas": int(m["visitas_pedidas"]), "visitas_realizadas": int(m["visitas_realizadas"]),
                "ofertas": int(m["ofertas"]), "vistas": int(m["vistas"]), "cierres": int(m["cierres"]),
                "resp_horas": round(float(m["resp_horas"]), 1) if m["resp_horas"] is not None else None,
            }
            for m in meses
        ],
        "vs_promedio": {
            "n_realtors": len(otros),
            "aceptacion_pct": {"yo": mio("aceptacion", 100), "promedio": prom("aceptacion", 100)},
            "respuesta_horas": {"yo": mio("resp_med"), "promedio": prom("resp_med")},
            "asistencia_pct": {"yo": mio("show_rate", 100), "promedio": prom("show_rate", 100)},
            "cierres_12m": {"yo": mio("cierres"), "promedio": prom("cierres")},
        },
        "puntaje": {
            "tiene": yo is not None and int(yo["actividad"]) >= _RANKING_MIN_ACTIVIDAD,
            "partes": _componentes(yo) if yo is not None else None,
        },
        "listings": [dict(r) for r in listings],
    }
