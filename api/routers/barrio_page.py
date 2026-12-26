"""Página de barrio (Ken, call 23-oct): todo lo "destacado" de UNA comuna en una llamada.

Orden de la página: embajador + artículo clave + historias → eventos → 2 realtors
destacados + listings → negocios 5★ con oferta → lo último del barrio. Eventos,
listings y negocios ya tienen endpoints propios; acá va solo lo que no existía:
embajador, historias (destacadas primero) y los 2 realtors que pagan la zona.

Zona = código de comuna: cd_comuna real (Medellín) o el pseudo-código 101-109 del
municipio — el mismo esquema que destacados (admin.py) y sponsorships.

«Propiedades destacadas» de la página de barrio, en este orden de prioridad:
  1. Inmuebles que alguien destacó (producto Featured Listing) con alcance a esta página: de este
     barrio, de su comuna o de toda la ciudad (nivel 'seccion').
  2. Si no hay ninguno: inmuebles de los agentes preferentes de la comuna.
  3. Si tampoco: inmuebles de los agentes preferentes del barrio.
  4. Si tampoco: inmuebles al azar de la zona.
`listings_origen` dice cuál de las cuatro se está mostrando (la página cambia el título y la etiqueta).
"""
import asyncio
import logging
import time
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from api.db import get_pool
from api.limiter import limiter
from api.routers.admin import _MUNICIPIO_A_PSEUDO_COMUNA
from api.routers.comunidad import _zona_comuna_de

logger = logging.getLogger(__name__)
router = APIRouter()


class EmbajadorOut(BaseModel):
    nombre: str
    foto_url: Optional[str]
    bio: Optional[str]
    video_url: Optional[str]
    post_id: Optional[int]


class PostCard(BaseModel):
    id: int
    titulo: str
    cuerpo: str
    imagen_url: Optional[str]
    enlace_url: Optional[str]
    autor_nombre: str
    created_at: Optional[datetime]
    destacado: bool


class RealtorCard(BaseModel):
    id: str
    nombre: str
    foto_url: Optional[str]
    bio: Optional[str]
    agencia_nombre: Optional[str]
    rating_promedio: Optional[float]
    n_resenas: int
    tier: Optional[str] = None


class ListingDestacadoCard(BaseModel):
    id: int
    foto_principal: Optional[str] = None
    precio_cop: Optional[int] = None
    habitaciones: Optional[int] = None
    barrio_nombre: Optional[str] = None
    barrio_display: Optional[str] = None
    tipo_operacion: Optional[str] = None
    tipo_inmueble: Optional[str] = None
    destacado_nivel: Optional[str] = None   # solo en los destacados de verdad; None en los de respaldo


class BarrioPageOut(BaseModel):
    embajador: Optional[EmbajadorOut]
    historias: list[PostCard]
    realtors: list[RealtorCard]
    listings_destacados: list[ListingDestacadoCard] = []
    # destacados | preferentes_comuna | preferentes_barrio | aleatorio | ninguno
    listings_origen: str = "ninguno"


# $1 = código de zona (cd_comuna o pseudo-comuna del municipio).
_EMBAJADOR_SQL = f"""
SELECT u.nombre, e.foto_url, e.bio, e.video_url, e.post_id
FROM public.embajadores e
JOIN public.usuarios u ON u.id = e.usuario_id
WHERE e.activo AND e.verificado AND {_zona_comuna_de("e.barrio_id")} = $1
ORDER BY e.created_at DESC
LIMIT 1
"""

# Destacado con el mismo alcance que eventos/tiendas (ciudad, o esta comuna).
_POST_DESTACADO = """(p.destacado AND (p.destacado_nivel IS NULL OR p.destacado_nivel = 'ciudad'
    OR (p.destacado_nivel = 'comuna' AND p.destacado_zona_codigo = $1)))"""

_HISTORIAS_SQL = f"""
SELECT p.id, p.titulo, p.cuerpo, p.imagen_url, p.enlace_url, p.autor_nombre, p.created_at,
       {_POST_DESTACADO} AS destacado
FROM public.comunidad_post p
WHERE p.estado = 'aprobado'
  AND ({_POST_DESTACADO} OR {_zona_comuna_de("p.barrio_id")} = $1
       OR ($2::text IS NOT NULL AND upper(p.municipio) = $2))
ORDER BY destacado DESC, p.created_at DESC NULLS LAST
LIMIT 8
"""

# Los 2 realtors que pagan la zona: un agente activo por agencia con sponsorship vigente.
_REALTORS_SQL = """
SELECT DISTINCT ON (s.agency_id)
       a.id::text, a.nombre, a.foto_url, a.bio, ag.nombre AS agencia_nombre,
       rev.rating_promedio, rev.n_resenas
FROM sponsorship s
JOIN agency ag ON ag.id = s.agency_id
JOIN agency_member am ON am.agency_id = s.agency_id
JOIN agent a ON a.id = am.agent_id AND a.estado = 'activo'
LEFT JOIN LATERAL (
    SELECT ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio, COUNT(*)::int AS n_resenas
    FROM agent_review WHERE agent_id = a.id
) rev ON true
WHERE s.estado = 'activa' AND CURRENT_DATE BETWEEN s.fecha_inicio AND s.fecha_fin
  AND s.zona_nivel = 'comuna' AND s.zona_codigo = $1
ORDER BY s.agency_id, s.fecha_inicio, a.created_at
LIMIT 2
"""


# Realtor Preferido: los 2 que "tocan" en la rotación fija de los slots de la comuna.
_PREFERIDOS_SQL = """
SELECT a.id::text, a.nombre, a.foto_url, a.bio, ag.nombre AS agencia_nombre,
       rev.rating_promedio, rev.n_resenas, a.tier
FROM agent a
LEFT JOIN LATERAL (SELECT ag2.nombre FROM agency_member am JOIN agency ag2 ON ag2.id = am.agency_id
                   WHERE am.agent_id = a.id LIMIT 1) ag ON true
LEFT JOIN LATERAL (
    SELECT ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio, COUNT(*)::int AS n_resenas
    FROM agent_review WHERE agent_id = a.id
) rev ON true
WHERE a.id = ANY($1::uuid[]) AND a.estado = 'activo'
"""


# Columnas y visibilidad comunes de las tarjetas de «Propiedades destacadas» (barrio).
# El id es el mismo md5(url) que /listings, así el enlace /listing/{id} abre el inmueble.
_TARJETA_COLS = """('x' || substr(md5(s.url), 1, 8))::bit(32)::int AS id,
       s.fotos[1]                         AS foto_principal,
       s.precio_cop::bigint               AS precio_cop,
       NULLIF(s.habitaciones, -1)         AS habitaciones,
       b.nombre                           AS barrio_nombre,
       INITCAP(LOWER(b.nombre))           AS barrio_display,
       s.tipo_operacion,
       s.tipo_inmueble"""
_TARJETA_VISIBLE = """(s.precio_cop >= 500000 OR (s.tipo_operacion = 'arriendo' AND s.precio_cop >= 150000))
  AND s.lat IS NOT NULL AND s.lon IS NOT NULL"""

# 1) Listings destacados que aplican a ESTA página. $1 = código de comuna de la página,
# $2 = barrio_id (texto) o NULL. Alcance del destacado:
#   'barrio'  → destacado_zona_codigo = barrio_id del barrio que se está viendo
#   'comuna'  → destacado_zona_codigo = código de comuna de la página
#   'seccion' → toda la ciudad (producto «Real Estate», $99): sale en cualquier barrio
# Mismo criterio de "vigente" que el cron vencer_destacados (fecha_fin NULL = gratis) y mismas
# reglas de visibilidad que el mapa (publicado + presente en staging.stg_listings_unificado).
_DESTACADOS_SQL = f"""
SELECT {_TARJETA_COLS},
       lo.destacado_nivel
FROM public.listing lo
JOIN staging.stg_listings_unificado s ON s.url = lo.id::text AND s.fuente = 'propio'
LEFT JOIN raw.barrios b ON b.id = s.barrio_id
WHERE lo.destacado
  AND lo.estado = 'publicado'
  AND (lo.destacado_fecha_fin IS NULL OR lo.destacado_fecha_fin >= CURRENT_DATE)
  AND (
        lo.destacado_nivel = 'seccion'
     OR (lo.destacado_nivel = 'comuna' AND lo.destacado_zona_codigo = $1)
     OR (lo.destacado_nivel = 'barrio' AND $2::text IS NOT NULL AND lo.destacado_zona_codigo = $2::text)
  )
  AND {_TARJETA_VISIBLE}
ORDER BY CASE lo.destacado_nivel WHEN 'seccion' THEN 0 WHEN 'comuna' THEN 1 ELSE 2 END, lo.id
LIMIT 60
"""

# Respaldo cuando NO hay destacados (pedido 26-dic-2026), en este orden:
#   2) listings de los agentes preferentes de la COMUNA   (slots 'comuna')
#   3) listings de los agentes preferentes del BARRIO     (slots 'barrio')
#   4) listings al azar de la zona (y de toda la ciudad si la zona no tiene ninguno)
# Los de agentes preferentes se limitan a inmuebles ubicados en la zona de la página ($2 = ids de
# barrio de esa comuna); $1 = agentes preferentes (uuid[]).
_PREFERENTES_SQL = f"""
SELECT {_TARJETA_COLS},
       NULL::text AS destacado_nivel
FROM public.listing lo
JOIN staging.stg_listings_unificado s ON s.url = lo.id::text AND s.fuente = 'propio'
LEFT JOIN raw.barrios b ON b.id = s.barrio_id
WHERE lo.agent_id = ANY($1::uuid[])
  AND lo.estado = 'publicado'
  AND s.barrio_id = ANY($2::int[])
  AND {_TARJETA_VISIBLE}
ORDER BY random()
LIMIT 60
"""

# Al azar: con foto, precio razonable y enlace vivo (mismas reglas de visibilidad que /listings).
# $1 = ids de barrio de la zona, o NULL para toda la ciudad.
_AZAR_SQL = f"""
SELECT {_TARJETA_COLS},
       NULL::text AS destacado_nivel
FROM staging.stg_listings_unificado s
LEFT JOIN raw.barrios b ON b.id = s.barrio_id
WHERE s.url IS NOT NULL
  AND s.fotos[1] IS NOT NULL
  AND ($1::int[] IS NULL OR s.barrio_id = ANY($1::int[]))
  AND {_TARJETA_VISIBLE}
  AND NOT (s.tipo_operacion = 'arriendo' AND s.precio_cop > 50000000)
  AND NOT (s.tipo_operacion = 'venta'    AND s.precio_cop > 50000000000)
  AND NOT EXISTS (SELECT 1 FROM public.listing_link_health _h WHERE _h.url = s.url AND _h.url_status = 'gone')
ORDER BY random()
LIMIT 24
"""

# Ids de los barrios de la zona (comuna real o pseudo-comuna del municipio).
_BARRIOS_ZONA_SQL = f"SELECT rb.id FROM raw.barrios rb WHERE {_zona_comuna_de('rb.id')} = $1"
MAX_DESTACADOS = 24


def _rotar(filas: list, ahora: Optional[float] = None) -> list:
    """Reparte la exposición: cada nivel rota por ventana de tiempo (sin escribir en DB), así no
    siempre salen primero los mismos si hay más destacados de los que caben en el carrusel."""
    from api.services.realtor_preferido_service import ROTACION_SEG
    if len(filas) < 2:
        return filas
    k = int((time.time() if ahora is None else ahora) // ROTACION_SEG) % len(filas)
    return filas[k:] + filas[:k]


def ordenar_destacados(filas: list, ahora: Optional[float] = None) -> list:
    """Ciudad primero (es el producto más caro), luego comuna, luego barrio; cada grupo rota."""
    grupos: dict[str, list] = {"seccion": [], "comuna": [], "barrio": []}
    for r in filas:
        grupos.setdefault(r["destacado_nivel"], []).append(r)
    out: list = []
    for nivel in ("seccion", "comuna", "barrio"):
        out.extend(_rotar(grupos.get(nivel, []), ahora))
    return out[:MAX_DESTACADOS]


async def _agentes_preferentes(pool, nivel: str, codigo: str) -> list:
    """Agentes con slot de Realtor Preferido vigente en (nivel, zona), en orden de posición."""
    from api.services.realtor_preferido_service import slots_activos
    async with pool.acquire() as conn:
        return [r["agent_id"] for r in await slots_activos(conn, nivel, codigo)]


async def listings_de_la_pagina(pool, zona: str, barrio_id: Optional[int]) -> tuple[str, list]:
    """(origen, tarjetas) de «Propiedades destacadas»: destacados → preferentes de comuna →
    preferentes de barrio → al azar. Solo se pasa al siguiente peldaño si el anterior está vacío."""
    barrio_txt = str(barrio_id) if barrio_id is not None else None
    destacados = [dict(r) for r in await pool.fetch(_DESTACADOS_SQL, zona, barrio_txt)]
    if destacados:
        return "destacados", ordenar_destacados(destacados)

    barrios = [r["id"] for r in await pool.fetch(_BARRIOS_ZONA_SQL, zona)]
    try:
        for origen, nivel, codigo in (("preferentes_comuna", "comuna", zona),
                                      ("preferentes_barrio", "barrio", barrio_txt)):
            if codigo is None or not barrios:
                continue
            agentes = await _agentes_preferentes(pool, nivel, codigo)
            if not agentes:
                continue
            filas = [dict(r) for r in await pool.fetch(_PREFERENTES_SQL, agentes, barrios)]
            if filas:
                return origen, filas[:MAX_DESTACADOS]
    except Exception:  # tablas de preferentes aún no migradas u otro fallo: seguir con el azar
        logger.exception("listings_preferentes")

    filas = [dict(r) for r in await pool.fetch(_AZAR_SQL, barrios or None)]
    if not filas and barrios:   # la zona no tiene ningún inmueble publicado: toda la ciudad
        filas = [dict(r) for r in await pool.fetch(_AZAR_SQL, None)]
    return ("aleatorio", filas[:MAX_DESTACADOS]) if filas else ("ninguno", [])


async def _preferidos_rotados(pool, zona: str, barrio_id: Optional[int] = None) -> list:
    """Hasta 2 realtors preferidos: slots del BARRIO primero, los de la comuna completan.
    Rotación por ventana de tiempo (sin escrituras → seguro detrás de caché). Vacío → fallback sponsorship."""
    from api.services.realtor_preferido_service import elegir_rotados, slots_activos
    async with pool.acquire() as conn:
        elegidos: list = []
        if barrio_id is not None:
            elegidos = elegir_rotados([r["agent_id"] for r in await slots_activos(conn, "barrio", str(barrio_id))], 2)
        if len(elegidos) < 2:
            com = [r["agent_id"] for r in await slots_activos(conn, "comuna", zona)]
            for a in elegir_rotados(com, 2):
                if len(elegidos) < 2 and a not in elegidos:
                    elegidos.append(a)
        if not elegidos:
            return []
        rows = {r["id"]: r for r in await conn.fetch(_PREFERIDOS_SQL, elegidos)}
    return [rows[str(a)] for a in elegidos if str(a) in rows]


@router.get("", response_model=BarrioPageOut)
@limiter.limit("60/minute")
async def get_barrio_page(
    request: Request,
    cd_comuna: Optional[int] = Query(None),
    municipio: Optional[str] = Query(None, max_length=120),
    barrio_id: Optional[int] = Query(None),
    pool=Depends(get_pool),
):
    muni = municipio.upper() if municipio else None
    zona = str(cd_comuna) if cd_comuna is not None else _MUNICIPIO_A_PSEUDO_COMUNA.get(muni or "")
    if zona is None:
        raise HTTPException(status_code=422, detail="cd_comuna o municipio del Valle requerido")
    try:
        emb, posts, realtors = await asyncio.gather(
            pool.fetchrow(_EMBAJADOR_SQL, zona),
            pool.fetch(_HISTORIAS_SQL, zona, muni),
            pool.fetch(_REALTORS_SQL, zona),
        )
    except Exception:
        logger.exception("Error inesperado")
        raise HTTPException(status_code=500, detail="Error interno del servidor")

    try:
        preferidos = await _preferidos_rotados(pool, zona, barrio_id)
    except Exception:  # tabla aún no migrada u otro fallo: no tumbar la página
        logger.exception("preferidos_rotados")
        preferidos = []
    if preferidos:
        realtors = preferidos

    try:
        origen, destacados = await listings_de_la_pagina(pool, zona, barrio_id)
    except Exception:  # un fallo aquí no debe tumbar la página del barrio
        logger.exception("listings_destacados")
        origen, destacados = "ninguno", []

    return BarrioPageOut(
        embajador=EmbajadorOut(**dict(emb)) if emb else None,
        historias=[PostCard(**dict(r)) for r in posts],
        realtors=[RealtorCard(**dict(r)) for r in realtors],
        listings_destacados=[ListingDestacadoCard(**r) for r in destacados],
        listings_origen=origen,
    )
