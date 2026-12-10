"""Moderación de la publicación inicial del listing (admin)."""
import json
from types import SimpleNamespace

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel  # noqa: F401 (usado en RechazoRequest)

from api.db import get_pool
from api.limiter import limiter
from api.routers.admin import _audit, require_admin
from api.services.listing_service import EstadoError
from api.services.moderacion_service import aprobar, rechazar

router = APIRouter()


class RechazoRequest(BaseModel):
    motivo: str


async def _cargar_listing(listing_id: str, pool):
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT id, estado, published_at FROM listing WHERE id = $1", listing_id
        )
    if not row:
        raise HTTPException(status_code=404, detail="Listing no encontrado")
    return SimpleNamespace(**dict(row))


@router.post("/listings/{listing_id}/aprobar")
@limiter.limit("30/minute")
async def aprobar_listing(request: Request, listing_id: str, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    listing = await _cargar_listing(listing_id, pool)
    try:
        await aprobar(listing, admin["email"], pool)
    except EstadoError as e:
        raise HTTPException(status_code=409, detail=str(e))
    await _audit(pool, admin, "aprobar_listing", "listing", listing_id, None, request)
    return {"id": listing_id, "estado": "publicado"}


@router.post("/listings/{listing_id}/rechazar")
@limiter.limit("30/minute")
async def rechazar_listing(
    request: Request, listing_id: str, req: RechazoRequest = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    listing = await _cargar_listing(listing_id, pool)
    try:
        await rechazar(listing, admin["email"], req.motivo, pool)
    except (EstadoError, ValueError) as e:
        raise HTTPException(status_code=409, detail=str(e))
    await _audit(pool, admin, "rechazar_listing", "listing", listing_id, {"motivo": req.motivo}, request)
    return {"id": listing_id, "estado": "rechazado"}


@router.get("/listings/en-revision")
async def listar_en_revision(admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    """Listings de propietario pendientes de aprobación (estado = en_revision)."""
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT l.id::text, l.operacion::text AS tipo_operacion,
                   l.tipo_inmueble::text, l.precio AS precio_cop,
                   l.barrio, l.municipio, l.estado::text,
                   l.nombre_contacto, l.telefono, l.email_contacto,
                   l.created_at,
                   l.titulo, l.descripcion, l.direccion_aprox AS direccion, l.nombre_edificio,
                   l.area_m2::float8 AS area_m2, l.area_lote_m2::float8 AS area_lote_m2,
                   l.habitaciones, l.banos, l.parqueaderos, l.estrato, l.antiguedad_anios,
                   l.administracion::float8 AS administracion, l.amoblado, l.mascotas, l.permite_airbnb,
                   COALESCE(l.amenidades, '{}') AS amenidades, l.matricula_inmobiliaria, l.cedula_catastral,
                   l.tour_url, l.video_url, l.horario_contacto,
                   ST_Y(l.geom) AS lat, ST_X(l.geom) AS lon,
                   COALESCE(l.declaraciones, '{}'::jsonb)::text AS declaraciones,
                   COALESCE(l.caracteristicas, '{}'::jsonb)::text AS caracteristicas,
                   (SELECT to_jsonb(ac) - 'listing_id' - 'created_at' FROM listing_acceso ac
                     WHERE ac.listing_id = l.id)::text AS acceso,
                   (SELECT array_agg(m.url ORDER BY m.orden)
                    FROM listing_media m WHERE m.listing_id = l.id) AS fotos,
                   -- Posible duplicado: ya publicado a <100 m, misma operación, área ±5% y precio ±10%.
                   COALESCE((SELECT json_agg(d) FROM (
                       SELECT s.fuente, s.precio_cop::float8 AS precio_cop, s.area_m2::float8 AS area_m2,
                              ('x'||substr(md5(s.url),1,8))::bit(32)::int AS map_id
                       FROM staging.stg_listings_unificado s
                       WHERE s.lat BETWEEN ST_Y(l.geom) - 0.0009 AND ST_Y(l.geom) + 0.0009
                         AND s.lon BETWEEN ST_X(l.geom) - 0.0009 AND ST_X(l.geom) + 0.0009
                         AND s.url <> l.id::text AND s.tipo_operacion = l.operacion::text
                         AND s.area_m2 BETWEEN l.area_m2 * 0.95 AND l.area_m2 * 1.05
                         AND s.precio_cop BETWEEN l.precio * 0.9 AND l.precio * 1.1
                       LIMIT 5) d), '[]'::json)::text AS duplicados
            FROM listing l
            WHERE l.estado = 'en_revision' AND l.deleted_at IS NULL
            ORDER BY l.created_at ASC
            """
        )
    return [
        {**dict(r), **{k: json.loads(r[k]) if r[k] else None
                       for k in ("declaraciones", "caracteristicas", "acceso", "duplicados")}}
        for r in rows
    ]
