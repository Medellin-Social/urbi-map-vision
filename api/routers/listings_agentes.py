"""Directorio público de agentes: /listings/agentes, /agentes/buscar, perfil,
reseñas, contacto y similares.

Extraído tal cual de api/routers/listings.py (dic 2026, refactor mecánico). Las rutas
se montan dentro del router de listings con include_router en el mismo punto donde
estaban, así que el orden de rutas (antes de /{listing_id}) no cambia.
"""
import json
import logging
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from api.db import get_pool
from api.dependencies import get_current_user, get_optional_user
from api.limiter import limiter
from api.routers._agente_tipos import (
    AGENTE_TIPOS, _agente_tipos_sql, _norm_agente_tipos, _parse_preferente, _preferente_zonas_sql,
)
from api.utils.like_escape import escape_like

logger = logging.getLogger("api.routers.listings")

router = APIRouter()


class AgenteDirectorio(BaseModel):
    id: str
    slug: Optional[str] = None
    nombre: str
    foto_url: Optional[str] = None
    telefono: str
    email: str
    zonas: list[str] = []
    agencia_nombre: Optional[str] = None
    agencia_verificada: bool = False
    rating_promedio: Optional[float] = None  # None = sin reseñas (nunca 0 falso)
    n_resenas: int = 0
    tipos: list[str] = []  # member|certified|preferred|casa — varios a la vez, calculados en vivo
    preferente: list[dict] = []  # [{nivel, nombre}] cupos pagados de Realtor Preferido


def _agente_directorio(r) -> "AgenteDirectorio":
    d = dict(r)
    d["preferente"] = _parse_preferente(d.pop("preferente_json", None))
    return AgenteDirectorio(**d)


# zonas = nombres de comuna/barrio con sponsorship VIGENTE (fecha activa hoy) del
# agente — mismo criterio que _LISTING_AGENTE_SQL. Solo comuna/barrio (municipio
# no tiene un caso de uso real todavía). agencia_verificada viene de agency.verificada
# (flag real que ya mantiene el sistema, no inventado). rating_promedio/n_resenas
# de agent_review — pre-agregados en su propio CTE porque unirlos crudo al de sp
# (otro 1-a-muchos) infla el array_agg de zonas por producto cartesiano.
# Zonas VIGENTES de cada agente = patrocinio exclusivo (modelo viejo, `sponsorship`)
# + cupos de Realtor Preferido (4/barrio, 8/comuna; pago o gratis). Mismo código
# de zona en ambos: barrio = raw.barrios.id, comuna = cd_comuna. `exclusivo` solo
# es true para sponsorship. CTE reutilizable: define `zonas_ag` y `sp` (con nombre).
_ZONAS_AGENTE_CTE = """
zonas_ag AS (
    SELECT am.agent_id, s.zona_nivel::text AS nivel, s.zona_codigo::text AS codigo, true AS exclusivo
    FROM sponsorship s
    JOIN agency_member am ON am.agency_id = s.agency_id
    WHERE s.estado = 'activa' AND CURRENT_DATE BETWEEN s.fecha_inicio AND s.fecha_fin
    UNION
    SELECT rps.agent_id, rps.zona_nivel, rps.zona_codigo, false
    FROM realtor_preferido_slot rps
    WHERE rps.estado = 'activo' AND (rps.fecha_fin IS NULL OR rps.fecha_fin >= CURRENT_DATE)
),
sp AS (
    SELECT z.agent_id, z.nivel, z.exclusivo,
           CASE z.nivel
             WHEN 'comuna' THEN (SELECT b.comuna FROM raw.barrios b
                                  JOIN analytics.barrios_cd bc ON bc.barrio_id = b.id
                                  WHERE bc.cd_comuna = z.codigo::int LIMIT 1)
             WHEN 'barrio' THEN (SELECT nombre FROM raw.barrios WHERE id = z.codigo::int)
             ELSE NULL
           END AS zona_nombre
    FROM zonas_ag z
)"""

_AGENTES_DIRECTORIO_SQL = """
WITH __ZONAS_AGENTE_CTE__,
rev AS (
    SELECT agent_id,
           ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio,
           COUNT(*)::int AS n_resenas
    FROM agent_review
    GROUP BY agent_id
)
SELECT a.id::text, a.slug, a.nombre, a.foto_url, a.telefono, a.email,
       COALESCE(array_agg(DISTINCT sp.zona_nombre) FILTER (WHERE sp.zona_nombre IS NOT NULL), '{}') AS zonas,
       agcy.agencia_nombre, COALESCE(agcy.agencia_verificada, false) AS agencia_verificada,
       rev.rating_promedio, COALESCE(rev.n_resenas, 0) AS n_resenas,
       __AGENTE_TIPOS__ AS tipos, __PREFERENTE__ AS preferente_json
FROM agent a
LEFT JOIN sp  ON sp.agent_id = a.id
LEFT JOIN rev ON rev.agent_id = a.id
LEFT JOIN LATERAL (
    SELECT ag.nombre AS agencia_nombre, ag.verificada AS agencia_verificada
    FROM agency_member am2 JOIN agency ag ON ag.id = am2.agency_id
    WHERE am2.agent_id = a.id LIMIT 1
) agcy ON true
-- Programa de agentes: el directorio lista a todo agente con cuenta activa
-- (el registro es gratis; basta verificar el correo para quedar activo).
WHERE a.estado = 'activo'
GROUP BY a.id, a.slug, a.nombre, a.foto_url, a.telefono,
         agcy.agencia_nombre, agcy.agencia_verificada, rev.rating_promedio, rev.n_resenas
ORDER BY a.nombre
LIMIT 500
""".replace("__AGENTE_TIPOS__", _agente_tipos_sql("a")).replace("__ZONAS_AGENTE_CTE__", _ZONAS_AGENTE_CTE) \
   .replace("__PREFERENTE__", _preferente_zonas_sql("a"))


@router.get("/agentes", response_model=list[AgenteDirectorio])
@limiter.limit("60/minute")
async def get_agentes_directorio(
    request: Request,
    tipo: Optional[list[str]] = Query(default=None, description="member|certified|preferred|casa (OR)"),
):
    """Directorio público de agentes activos, para /agentes ('Encuentra un agente').
    `?tipo=` filtra por tipo de agente (un agente puede tener varios)."""
    filtro = _norm_agente_tipos(tipo)
    pool = get_pool()
    rows = await pool.fetch(_AGENTES_DIRECTORIO_SQL)
    out = [_agente_directorio(r) for r in rows]
    if filtro:
        out = [a for a in out if set(a.tipos) & set(filtro)]
    return out


# ── Directorio paginado + filtrado + ordenado (estilo realtor.com) ─────────────
# OJO orden de rutas: este GET /agentes/buscar DEBE ir antes de GET /agentes/{agent_id}
# o FastAPI matchea "buscar" como agent_id.
class AgenteCard(BaseModel):
    id: str
    slug: Optional[str] = None
    nombre: str
    foto_url: Optional[str] = None
    telefono: Optional[str] = None
    agencia_nombre: Optional[str] = None
    agencia_verificada: bool = False
    agencia_logo: Optional[str] = None
    verificado: bool = False
    rating_promedio: Optional[float] = None
    n_resenas: int = 0
    zonas: list[str] = []
    exclusivo: bool = False
    destacado: bool = False          # patrocinador de zona flotado arriba en orden 'relevantes'
    bio_corta: Optional[str] = None
    idiomas: list[str] = []
    especialidades: list[str] = []
    anios_experiencia: Optional[int] = None
    n_activos: int = 0
    cerradas_12m: int = 0
    precio_min: Optional[float] = None
    precio_max: Optional[float] = None
    # Programa de agentes: insignias de tipo (member/certified/preferred/casa) y
    # zonas de Realtor Preferido pagadas — mismos datos que el directorio /agentes.
    tipos: list[str] = []
    preferente: list[dict] = []


class AgentesBuscarResponse(BaseModel):
    items: list[AgenteCard]
    total: int
    page: int
    page_size: int


# intención/tipo → especialidades que filtran (overlap). Vocabulario del perfil.
_INTENCION_ESP = {"comprar": ["compra"], "vender": ["venta"], "arrendar": ["arriendo"]}
_TIPO_ESP = {"compra-venta": ["compra", "venta"], "arrendamiento": ["arriendo"], "inversion": ["inversion"]}
_ORDEN_SQL = {
    "relevantes":       "exclusivo DESC, rating_promedio DESC NULLS LAST, n_activos DESC",
    "mas-vendidos":     "cerradas_12m DESC, rating_promedio DESC NULLS LAST",
    "mejor-calificados":"rating_promedio DESC NULLS LAST, n_resenas DESC",
    "mas-propiedades":  "n_activos DESC, rating_promedio DESC NULLS LAST",
}

# Agregados por agente (sin N+1): agencia, reseñas, listings activos, cierres 12m, zonas.
_AGENTE_CARD_BASE = """
    SELECT a.id::text, COALESCE(a.ciudad_id, 1) AS ciudad_id, a.slug, a.nombre, a.foto_url, a.telefono,
           -- a.verificado no existe en ninguna migración (500 en /agentes/buscar); el
           -- flag real es a.certificado (migr 0130), igual que _AGENTE_PERFIL_SQL.
           COALESCE(a.certificado, false) AS verificado,
           left(a.bio, 180) AS bio_corta, a.anios_experiencia,
           COALESCE(a.idiomas, '{}') AS idiomas, COALESCE(a.especialidades, '{}') AS especialidades,
           agcy.agencia_nombre, COALESCE(agcy.agencia_verificada, false) AS agencia_verificada, agcy.agencia_logo,
           rev.rating_promedio, COALESCE(rev.n_resenas, 0) AS n_resenas,
           COALESCE(lst.n_activos, 0) AS n_activos, lst.precio_min, lst.precio_max,
           COALESCE(ven.cerradas_12m, 0) AS cerradas_12m,
           COALESCE(spz.zonas, '{}') AS zonas, COALESCE(spz.exclusivo, false) AS exclusivo,
           __AGENTE_TIPOS__ AS tipos, __PREFERENTE__ AS preferente_json
    FROM agent a
    LEFT JOIN LATERAL (
        SELECT ag.nombre AS agencia_nombre, ag.verificada AS agencia_verificada, ag.logo_url AS agencia_logo
        FROM agency_member am JOIN agency ag ON ag.id = am.agency_id WHERE am.agent_id = a.id LIMIT 1
    ) agcy ON true
    LEFT JOIN LATERAL (
        SELECT ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio, COUNT(*)::int AS n_resenas
        FROM agent_review WHERE agent_id = a.id
    ) rev ON true
    LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS n_activos, MIN(precio)::float8 AS precio_min, MAX(precio)::float8 AS precio_max
        FROM listing WHERE agent_id = a.id AND estado = 'publicado'
    ) lst ON true
    LEFT JOIN LATERAL (
        SELECT COUNT(DISTINCT matricula_inmobiliaria)::int AS cerradas_12m
        FROM propiedad_evento WHERE agent_id = a.id AND tipo_evento = 'venta'
          AND matricula_inmobiliaria IS NOT NULL AND fecha > CURRENT_DATE - INTERVAL '12 months'
    ) ven ON true
    LEFT JOIN LATERAL (
        SELECT array_agg(DISTINCT zn) FILTER (WHERE zn IS NOT NULL) AS zonas, bool_or(true) AS exclusivo
        FROM sponsorship s
        JOIN agency_member am2 ON am2.agency_id = s.agency_id AND am2.agent_id = a.id
        CROSS JOIN LATERAL (SELECT CASE s.zona_nivel
              WHEN 'comuna' THEN (SELECT b.comuna FROM raw.barrios b JOIN analytics.barrios_cd bc ON bc.barrio_id=b.id WHERE bc.cd_comuna=s.zona_codigo::int LIMIT 1)
              WHEN 'barrio' THEN (SELECT nombre FROM raw.barrios WHERE id=s.zona_codigo::int) END AS zn) z
        WHERE s.estado = 'activa' AND CURRENT_DATE BETWEEN s.fecha_inicio AND s.fecha_fin
    ) spz ON true
    WHERE a.estado = 'activo'
""".replace("__AGENTE_TIPOS__", _agente_tipos_sql("a")).replace("__PREFERENTE__", _preferente_zonas_sql("a"))


@router.get("/agentes/buscar", response_model=AgentesBuscarResponse)
@limiter.limit("60/minute")
async def buscar_agentes(
    request: Request,
    ciudad: Optional[str] = Query(default=None),       # slug de ciudades
    zona: Optional[str] = Query(default=None, max_length=80),    # nombre/slug de barrio o comuna
    comuna: Optional[str] = Query(default=None, max_length=80),  # comuna (deep-link del aviso "agente no registrado")
    nombre: Optional[str] = Query(default=None, max_length=80),  # nombre agente o agencia
    intencion: Optional[str] = Query(default=None),    # comprar|vender|arrendar
    tipo: Optional[str] = Query(default=None),         # todos|compra-venta|arrendamiento|inversion
    tipo_agente: Optional[str] = Query(default=None),  # member|certified|preferred|casa (CSV, OR) — estado del agente
    idiomas: Optional[str] = Query(default=None),      # csv
    especialidad: Optional[str] = Query(default=None),
    precio_min: Optional[float] = Query(default=None),
    precio_max: Optional[float] = Query(default=None),
    rating_min: Optional[float] = Query(default=None),
    orden: str = Query(default="relevantes"),
    pg: int = Query(default=1, ge=1, le=1000),
    page_size: int = Query(default=20, ge=1, le=50),
):
    """Búsqueda paginada de agentes con filtros + orden. 1 query (CTE + window count)."""
    pool = get_pool()
    conds, args = [], []
    def add(expr: str, val):
        args.append(val)
        conds.append(expr.replace("$$", f"${len(args)}"))

    if ciudad:
        cid = await pool.fetchval("SELECT id FROM ciudades WHERE slug = $1 OR lower(nombre) = lower($1)", ciudad)
        if cid is not None:
            add("c.ciudad_id = $$", cid)
    if nombre:
        add("(c.nombre ILIKE '%'||$$||'%' OR c.agencia_nombre ILIKE '%'||$$||'%')", escape_like(nombre))
    if zona:
        add("EXISTS (SELECT 1 FROM unnest(c.zonas) z WHERE z ILIKE '%'||$$||'%')", escape_like(zona.replace("-", " ")))
    if comuna:
        add("EXISTS (SELECT 1 FROM unnest(c.zonas) z WHERE z ILIKE '%'||$$||'%')", escape_like(comuna.replace("-", " ")))
    # intención + tipo → especialidades (overlap)
    esp_overlap = list(_INTENCION_ESP.get(intencion or "", [])) + list(_TIPO_ESP.get(tipo or "", []))
    if especialidad:
        esp_overlap.append(especialidad)
    if esp_overlap:
        add("c.especialidades && $$::text[]", list(set(esp_overlap)))
    if tipo_agente:
        # estado del agente (deep-link del aviso "no registrado": ?tipo_agente=certified,preferred).
        # Valores desconocidos se ignoran (no 422) para no vaciar el directorio por un typo.
        ta = [x for x in (s.strip() for s in tipo_agente.split(",")) if x in AGENTE_TIPOS]
        if ta:
            add("COALESCE(c.tipos && $$::text[], FALSE)", ta)
    if idiomas:
        add("c.idiomas && $$::text[]", [s.strip() for s in idiomas.split(",") if s.strip()])
    if precio_min is not None:
        add("c.precio_max >= $$", precio_min)
    if precio_max is not None:
        add("c.precio_min <= $$", precio_max)
    if rating_min is not None:
        add("c.rating_promedio >= $$", rating_min)

    where = (" AND " + " AND ".join(conds)) if conds else ""
    order_by = _ORDEN_SQL.get(orden, _ORDEN_SQL["relevantes"])
    offset = (pg - 1) * page_size
    args_page = args + [page_size, offset]
    sql = (
        "WITH c AS (" + _AGENTE_CARD_BASE + ") "
        "SELECT *, count(*) OVER() AS total FROM c WHERE true" + where +
        f" ORDER BY {order_by}, nombre LIMIT ${len(args)+1} OFFSET ${len(args)+2}"
    )
    rows = await pool.fetch(sql, *args_page)
    total = int(rows[0]["total"]) if rows else 0
    destacar = orden == "relevantes"
    items = []
    for r in rows:
        d = {k: r[k] for k in r.keys() if k not in ("total", "ciudad_id")}
        d["zonas"] = list(d.get("zonas") or [])
        d["idiomas"] = list(d.get("idiomas") or [])
        d["especialidades"] = list(d.get("especialidades") or [])
        d["destacado"] = bool(destacar and d.get("exclusivo"))
        d["tipos"] = list(d.get("tipos") or [])
        d["preferente"] = _parse_preferente(d.pop("preferente_json", None))
        items.append(AgenteCard(**d))
    return AgentesBuscarResponse(items=items, total=total, page=pg, page_size=page_size)


# ── Perfil público de un agente (tipo Zillow) ─────────────────────────────────
# Self-descrito (bio, foto) + auto-agregado de su actividad IN-PLATFORM: listings
# activos + cerrados (sus "cierres"), zonas, reseñas. NO expone email (contacto va
# por WhatsApp con el teléfono). Cierres = listing.estado='cerrado' del propio
# agente — self-marcado, no verificado-MLS (no existe ese feed acá). Vacío hasta
# que agentes registrados creen/cierren listings in-platform.
# mostrar_exacto: no devolvemos geom ni dirección exacta — solo barrio/municipio,
# así el mostrar_exacto=false se respeta por omisión.
class AgentePerfilListing(BaseModel):
    id: str
    map_id: Optional[int] = None   # id numérico del listing en el mapa (hash md5(url)); deep-link /map?listing=
    slug: Optional[str] = None
    titulo: Optional[str] = None
    precio: Optional[float] = None
    moneda: str = "COP"
    operacion: Optional[str] = None
    tipo_inmueble: Optional[str] = None
    area_m2: Optional[float] = None
    habitaciones: Optional[int] = None
    banos: Optional[int] = None
    municipio: Optional[str] = None
    barrio: Optional[str] = None
    foto_portada: Optional[str] = None


class AgentePerfilResena(BaseModel):
    calificacion: int
    comentario: Optional[str] = Field(default=None, max_length=2000)
    autor: str = "Usuario"
    created_at: Optional[datetime] = None


class AgentePerfilZona(BaseModel):
    nivel: str
    nombre: Optional[str] = None
    exclusivo: bool = True  # true = patrocinio exclusivo (sponsorship); false = cupo de Realtor Preferido


class AgentePerfil(BaseModel):
    id: str
    slug: Optional[str] = None
    ciudad_id: int = 1
    nombre: str
    foto_url: Optional[str] = None
    bio: Optional[str] = None
    titulo: Optional[str] = None               # rol ("Agente de compra y venta")
    verificado: bool = False                   # = agent.certificado (badge "Agente verificado")
    anios_experiencia: Optional[int] = None    # NULL hasta que el agente lo complete
    idiomas: list[str] = []
    especialidades: list[str] = []
    licencias: list[Any] = []                  # [{entidad, numero}] o strings
    telefono: Optional[str] = None  # para link WhatsApp/llamar; email nunca se expone
    agencia_nombre: Optional[str] = None
    agencia_verificada: bool = False
    agencia_logo: Optional[str] = None
    miembro_desde: Optional[datetime] = None
    rating_promedio: Optional[float] = None
    n_resenas: int = 0
    responde_rapido: bool = False            # #23: sello si mediana respuesta <= 12h (>=3 visitas)
    mediana_resp_horas: Optional[float] = None
    n_leads: int = 0                         # #23: leads (visitas) maduros 180d — base de las tasas
    tasa_respuesta: Optional[float] = None   # % de leads respondidos (= contacto); None si <3 leads
    tasa_oferta: Optional[float] = None      # % de leads que llegaron a oferta (etapa embudo); None si <3
    tasa_conversion: Optional[float] = None  # % de leads que terminaron en venta atribuida; None si <3
    zonas: list[AgentePerfilZona] = []
    activos: list[AgentePerfilListing] = []
    cierres: list[AgentePerfilListing] = []
    n_activos: int = 0
    n_cierres: int = 0
    vendidas_12m: int = 0                       # cierres reales (propiedad_evento) últimos 12m
    precio_min: Optional[float] = None
    precio_max: Optional[float] = None
    resenas: list[AgentePerfilResena] = []
    tipos: list[str] = []  # member|certified|preferred|casa — varios a la vez, calculados en vivo
    preferente: list[dict] = []  # [{nivel, nombre}] cupos pagados de Realtor Preferido
    representados: list[dict] = []  # anuncios importados con representación aprobada y cubierta


_AGENTE_PERFIL_SQL = """
SELECT a.id::text, a.slug, COALESCE(a.ciudad_id, 1) AS ciudad_id, a.nombre, a.foto_url,
       -- agent.verificado no existe en ninguna migración (500 en /agentes/{id}); el
       -- flag real de "verificado por el equipo" es agent.certificado (migr 0130).
       a.bio, a.titulo, COALESCE(a.certificado, false) AS verificado,
       a.anios_experiencia, a.idiomas, a.especialidades, a.licencias,
       a.telefono, a.created_at AS miembro_desde,
       agcy.agencia_nombre, COALESCE(agcy.agencia_verificada, false) AS agencia_verificada,
       agcy.agencia_logo,
       rev.rating_promedio, COALESCE(rev.n_resenas, 0) AS n_resenas,
       resp.mediana_resp_horas, COALESCE(resp.n_resp, 0) AS n_resp,
       COALESCE(resp.n_leads, 0) AS n_leads, COALESCE(resp.n_ofertas, 0) AS n_ofertas,
       COALESCE(resp.n_conversiones, 0) AS n_conversiones,
       (SELECT count(DISTINCT pe.matricula_inmobiliaria) FROM propiedad_evento pe
        WHERE pe.agent_id = a.id AND pe.tipo_evento = 'venta'
          AND pe.fecha > CURRENT_DATE - INTERVAL '12 months') AS vendidas_12m,
       __AGENTE_TIPOS__ AS tipos, __PREFERENTE__ AS preferente_json
FROM agent a
LEFT JOIN LATERAL (
    SELECT ag.nombre AS agencia_nombre, ag.verificada AS agencia_verificada, ag.logo_url AS agencia_logo
    FROM agency_member am JOIN agency ag ON ag.id = am.agency_id
    WHERE am.agent_id = a.id LIMIT 1
) agcy ON true
LEFT JOIN (
    SELECT agent_id, ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio,
           COUNT(*)::int AS n_resenas
    FROM agent_review GROUP BY agent_id
) rev ON rev.agent_id = a.id
-- #23 responsividad estilo Zillow, sobre los leads (visitas) de 180 días,
-- excluyendo los <48h (aún sin tiempo justo de responder):
--   n_leads   = denominador      n_resp = estado<>'pendiente' (tasa de respuesta = contacto)
--   n_ofertas = resultado='oferta' → tasa de oferta (etapa del embudo)
--   n_conversiones = leads con una venta atribuida (propiedad_evento) → conversión real
--   mediana   = horas en responder (solo respondidos; updated_at proxy de 1ra resp)
LEFT JOIN LATERAL (
    SELECT count(*) AS n_leads,
           count(*) FILTER (WHERE v.estado <> 'pendiente') AS n_resp,
           count(*) FILTER (WHERE v.resultado = 'oferta') AS n_ofertas,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM propiedad_evento pe
             WHERE pe.visita_solicitud_id = v.id AND pe.tipo_evento = 'venta'
           )) AS n_conversiones,
           percentile_cont(0.5) WITHIN GROUP (
             ORDER BY EXTRACT(EPOCH FROM (v.updated_at - v.created_at)) / 3600.0
           ) FILTER (WHERE v.estado <> 'pendiente') AS mediana_resp_horas
    FROM visita_solicitud v
    WHERE v.agent_id = a.id
      AND v.created_at > NOW() - INTERVAL '180 days'
      AND v.created_at < NOW() - INTERVAL '48 hours'
) resp ON true
WHERE a.id = $1 AND a.estado = 'activo'
""".replace("__AGENTE_TIPOS__", _agente_tipos_sql("a")).replace("__PREFERENTE__", _preferente_zonas_sql("a"))

# Anuncios importados que el agente representa (Programa de agentes): representación
# APROBADA (vincular anuncios es gratis e ilimitado) — nunca un perfil inferido.
_AGENTE_REPRESENTADOS_SQL = """
SELECT ('x'||substr(md5(l.url),1,8))::bit(32)::int AS map_id, l.url, l.precio_cop::float8 AS precio,
       l.tipo_operacion AS operacion, l.tipo_inmueble, l.area_m2::float8 AS area_m2,
       NULLIF(l.habitaciones, -1) AS habitaciones, b.nombre AS barrio, l.fotos[1] AS foto_portada
FROM listing_representacion r
JOIN staging.stg_listings_unificado l ON l.url = r.listing_url
LEFT JOIN raw.barrios b ON b.id = l.barrio_id
WHERE r.agent_id = $1::uuid AND r.estado = 'aprobado'
ORDER BY r.updated_at DESC
LIMIT 60
"""

_AGENTE_PERFIL_LISTINGS_SQL = """
SELECT l.id::text, ('x'||substr(md5(l.id::text),1,8))::bit(32)::int AS map_id,
       l.slug, l.titulo, l.precio::float8 AS precio, l.moneda,
       l.operacion::text AS operacion, l.tipo_inmueble::text AS tipo_inmueble,
       l.area_m2::float8 AS area_m2, l.habitaciones, l.banos,
       l.municipio, l.barrio, l.estado::text AS estado,
       (SELECT url FROM listing_media m WHERE m.listing_id = l.id AND m.es_portada LIMIT 1) AS foto_portada
FROM listing l
WHERE l.agent_id = $1 AND l.estado IN ('publicado', 'cerrado')
ORDER BY l.updated_at DESC
"""

_AGENTE_PERFIL_ZONAS_SQL = """
WITH __ZONAS_AGENTE_CTE__
SELECT sp.nivel, sp.zona_nombre AS nombre, bool_or(sp.exclusivo) AS exclusivo
FROM sp
WHERE sp.agent_id = $1::uuid
GROUP BY sp.nivel, sp.zona_nombre
""".replace("__ZONAS_AGENTE_CTE__", _ZONAS_AGENTE_CTE)

_AGENTE_PERFIL_RESENAS_SQL = """
SELECT r.calificacion, r.comentario, r.created_at,
       COALESCE(NULLIF(split_part(u.nombre, ' ', 1), ''), 'Usuario') AS autor
FROM agent_review r
LEFT JOIN public.usuarios u ON u.id = r.user_id
WHERE r.agent_id = $1
ORDER BY r.created_at DESC
LIMIT 20
"""


async def _resolver_agent_id(pool, agent_id: str) -> Optional[str]:
    """Resuelve el param de ruta (slug o UUID) al UUID real del agente activo.
    Permite /agentes/<slug> sin romper los links viejos por UUID."""
    return await pool.fetchval(
        "SELECT id::text FROM agent WHERE (slug = $1 OR id::text = $1) AND estado = 'activo'",
        agent_id,
    )


@router.get("/agentes/{agent_id}", response_model=AgentePerfil)
@limiter.limit("60/minute")
async def get_agente_perfil(request: Request, agent_id: str):
    """Perfil público de un agente: bio/foto + su actividad in-platform + reseñas.
    `agent_id` puede ser el slug o el UUID."""
    pool = get_pool()
    real_id = await _resolver_agent_id(pool, agent_id)
    if not real_id:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    base = await pool.fetchrow(_AGENTE_PERFIL_SQL, real_id)
    if not base:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    listings = await pool.fetch(_AGENTE_PERFIL_LISTINGS_SQL, real_id)
    zonas = await pool.fetch(_AGENTE_PERFIL_ZONAS_SQL, real_id)
    resenas = await pool.fetch(_AGENTE_PERFIL_RESENAS_SQL, real_id)
    try:
        representados = [dict(r) for r in await pool.fetch(_AGENTE_REPRESENTADOS_SQL, real_id)]
    except Exception:
        logger.exception("representados de %s falló", real_id)
        representados = []

    activos, cierres, precios = [], [], []
    for r in listings:
        item = AgentePerfilListing(**{k: r[k] for k in r.keys() if k != "estado"})
        if r["precio"] is not None:
            precios.append(r["precio"])
        (cierres if r["estado"] == "cerrado" else activos).append(item)

    # #23 tasas estilo Zillow: solo con >=3 leads maduros (cold-start neutral, no
    # penaliza al agente nuevo). None -> el front las oculta.
    n_leads = base["n_leads"]
    def _tasa(n):
        return round(n * 100.0 / n_leads, 1) if n_leads >= 3 else None

    # JSONB llega como str desde asyncpg; TEXT[] llega como lista.
    licencias = base["licencias"]
    if isinstance(licencias, str):
        try:
            licencias = json.loads(licencias)
        except (ValueError, TypeError):
            licencias = []

    return AgentePerfil(
        id=base["id"], slug=base["slug"], ciudad_id=base["ciudad_id"],
        nombre=base["nombre"], foto_url=base["foto_url"], bio=base["bio"],
        titulo=base["titulo"], verificado=base["verificado"],
        anios_experiencia=base["anios_experiencia"],
        idiomas=list(base["idiomas"] or []), especialidades=list(base["especialidades"] or []),
        tipos=list(base["tipos"] or []),
        preferente=_parse_preferente(base["preferente_json"]),
        representados=representados,
        licencias=licencias or [],
        telefono=base["telefono"], agencia_nombre=base["agencia_nombre"],
        agencia_verificada=base["agencia_verificada"], agencia_logo=base["agencia_logo"],
        miembro_desde=base["miembro_desde"],
        rating_promedio=base["rating_promedio"], n_resenas=base["n_resenas"],
        responde_rapido=((base["n_resp"] or 0) >= 3 and base["mediana_resp_horas"] is not None
                         and base["mediana_resp_horas"] <= 12),
        mediana_resp_horas=round(float(base["mediana_resp_horas"]), 1) if base["mediana_resp_horas"] is not None else None,
        n_leads=n_leads, tasa_respuesta=_tasa(base["n_resp"]), tasa_oferta=_tasa(base["n_ofertas"]),
        tasa_conversion=_tasa(base["n_conversiones"]),
        zonas=[AgentePerfilZona(nivel=z["nivel"], nombre=z["nombre"], exclusivo=z["exclusivo"]) for z in zonas
               if z["nombre"]],
        activos=activos, cierres=cierres, n_activos=len(activos), n_cierres=len(cierres),
        vendidas_12m=int(base["vendidas_12m"] or 0),
        precio_min=min(precios) if precios else None,
        precio_max=max(precios) if precios else None,
        resenas=[AgentePerfilResena(**dict(r)) for r in resenas],
    )


class ResenaIn(BaseModel):
    calificacion: int = Field(ge=1, le=5)
    comentario: Optional[str] = Field(default=None, max_length=2000)


@router.post("/agentes/{agent_id}/resenas", status_code=201)
@limiter.limit("10/minute")
async def crear_resena_agente(request: Request, agent_id: str, body: ResenaIn, current_user: dict = Depends(get_current_user)):
    """Deja/actualiza tu reseña de un agente. Login-gated: un usuario, una
    reseña por agente (UNIQUE agent_id+user_id) — es el piso anti-spam, sin
    cola de moderación (ponytail: agregar si aparece abuso)."""
    pool = get_pool()
    agente = await pool.fetchval("SELECT 1 FROM agent WHERE id = $1 AND estado = 'activo'", agent_id)
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    await pool.execute(
        """INSERT INTO agent_review (agent_id, user_id, calificacion, comentario)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (agent_id, user_id)
           DO UPDATE SET calificacion = EXCLUDED.calificacion,
                         comentario = EXCLUDED.comentario,
                         created_at = now()""",
        agent_id, current_user["id"], body.calificacion, body.comentario,
    )
    return {"ok": True}


# ── Formulario de contacto público del agente ─────────────────────────────────
# El usuario contacta al agente y/o deja su info para que lo contacten. Escribe un
# lead en visita_solicitud ruteado por agent_id → cae en /realtor/agenda del agente
# (rama `OR v.agent_id = $1`). El navegador NUNCA escribe a GHL: GHL hace pull del
# lead por /ghl/leads. Consentimiento (Ley 1581) se exige y persiste server-side.
_INTERESES_CONTACTO = ("comprar", "vender", "arrendar")


class ContactoAgenteIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    email: Optional[str] = Field(default=None, max_length=200)
    telefono: Optional[str] = Field(default=None, max_length=40)
    mensaje: Optional[str] = Field(default=None, max_length=2000)
    interes: str = Field(default="comprar", max_length=20)
    consentimiento: bool = False


@router.post("/agentes/{agent_id}/contactar", status_code=201)
@limiter.limit("10/minute")
async def contactar_agente(
    request: Request,
    agent_id: str,
    body: ContactoAgenteIn,
    current_user: Optional[dict] = Depends(get_optional_user),
):
    """Lead de contacto hacia el agente (público). Valida consentimiento + datos
    en el server (no se confía del checkbox del cliente)."""
    if not body.consentimiento:
        raise HTTPException(status_code=400, detail="Debes aceptar el tratamiento de datos para enviar el mensaje")
    email = (body.email or "").strip() or None
    telefono = (body.telefono or "").strip() or None
    if not (email or telefono):
        raise HTTPException(status_code=400, detail="Deja un email o un teléfono para que el agente te contacte")
    if body.interes not in _INTERESES_CONTACTO:
        raise HTTPException(status_code=400, detail="Interés inválido")
    if email and not ("@" in email and "." in email.rsplit("@", 1)[-1]):
        raise HTTPException(status_code=400, detail="Email inválido")

    pool = get_pool()
    real_id = await _resolver_agent_id(pool, agent_id)
    if not real_id:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    vid = await pool.fetchval(
        """INSERT INTO visita_solicitud
             (listing_url, usuario_id, agent_id, nombre, email, telefono, mensaje,
              intencion, estado, consentimiento, consentimiento_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pendiente', true, now())
           RETURNING id""",
        f"agente:{real_id}", (current_user or {}).get("id"), real_id,
        body.nombre.strip(), email, telefono, (body.mensaje or "").strip() or None,
        body.interes,
    )
    # Campanita del agente: le escribieron (best-effort, nunca tumba el contacto).
    from api.services import notificaciones_service as notif
    await notif.notificar_agente(
        pool, real_id, "contacto", f"{body.nombre.strip()} te escribió",
        f"Quiere {body.interes}. Respóndele pronto: el primero que contesta se queda el cliente.",
        notif.URL_AGENDA, f"contacto:{vid}",
    )
    return {"ok": True, "id": str(vid)}


# ── Agentes similares (misma zona patrocinada) ────────────────────────────────
_AGENTES_SIMILARES_SQL = """
WITH __ZONAS_AGENTE_CTE__,
otros AS (
    -- agentes con al menos una zona en común (patrocinio o cupo Preferido)
    SELECT DISTINCT o.agent_id
    FROM zonas_ag mine
    JOIN zonas_ag o ON o.nivel = mine.nivel AND o.codigo = mine.codigo
    WHERE mine.agent_id = $1::uuid AND o.agent_id <> $1::uuid
),
rev AS (
    SELECT agent_id, ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio,
           COUNT(*)::int AS n_resenas
    FROM agent_review GROUP BY agent_id
)
SELECT a.id::text, a.slug, a.nombre, a.foto_url, a.telefono, a.email,
       COALESCE(array_agg(DISTINCT sp.zona_nombre) FILTER (WHERE sp.zona_nombre IS NOT NULL), '{}') AS zonas,
       agcy.agencia_nombre, COALESCE(agcy.agencia_verificada, false) AS agencia_verificada,
       rev.rating_promedio, COALESCE(rev.n_resenas, 0) AS n_resenas,
       __AGENTE_TIPOS__ AS tipos, __PREFERENTE__ AS preferente_json
FROM otros o
JOIN agent a ON a.id = o.agent_id AND a.estado = 'activo'
LEFT JOIN sp  ON sp.agent_id = a.id
LEFT JOIN rev ON rev.agent_id = a.id
LEFT JOIN LATERAL (
    SELECT ag.nombre AS agencia_nombre, ag.verificada AS agencia_verificada
    FROM agency_member am2 JOIN agency ag ON ag.id = am2.agency_id
    WHERE am2.agent_id = a.id LIMIT 1
) agcy ON true
GROUP BY a.id, a.slug, a.nombre, a.foto_url, a.telefono,
         agcy.agencia_nombre, agcy.agencia_verificada, rev.rating_promedio, rev.n_resenas
ORDER BY rev.rating_promedio DESC NULLS LAST, a.nombre
LIMIT 6
""".replace("__AGENTE_TIPOS__", _agente_tipos_sql("a")).replace("__ZONAS_AGENTE_CTE__", _ZONAS_AGENTE_CTE) \
   .replace("__PREFERENTE__", _preferente_zonas_sql("a"))


@router.get("/agentes/{agent_id}/similares", response_model=list[AgenteDirectorio])
@limiter.limit("60/minute")
async def get_agentes_similares(request: Request, agent_id: str):
    """Otros agentes activos en la(s) misma(s) zona(s) patrocinada(s)."""
    pool = get_pool()
    real_id = await _resolver_agent_id(pool, agent_id)
    if not real_id:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    rows = await pool.fetch(_AGENTES_SIMILARES_SQL, real_id)
    return [_agente_directorio(r) for r in rows]
