"""Moderación de la publicación inicial del listing (admin)."""
import json
import uuid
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
                    FROM listing_media m WHERE m.listing_id = l.id AND m.url NOT LIKE 'https://placeholder.s3.amazonaws.com/%') AS fotos,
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


# ── Reclamos de inmuebles scrapeados (G9) ─────────────────────────────────────
class ResolverReclamoRequest(BaseModel):
    decision: str  # aprobado | rechazado
    nota: str = ""


@router.get("/reclamos")
async def listar_reclamos(estado: str = "pendiente", admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    """Cola de reclamos con evidencia declarada y cuántos compiten por el mismo inmueble."""
    if estado not in ("pendiente", "aprobado", "rechazado"):
        raise HTTPException(status_code=422, detail="estado inválido")
    rows = await pool.fetch(
        """
        SELECT r.id::text, r.listing_url, r.fuente, r.estado, r.nombre_contacto, r.telefono,
               r.email_contacto, r.matricula_declarada, r.mensaje, r.nota, r.created_at,
               r.resolved_at, r.intake_id::text AS intake_id,
               (SELECT COUNT(*) FROM listing_reclamo x WHERE x.listing_url = r.listing_url) AS reclamantes
        FROM listing_reclamo r WHERE r.estado = $1 ORDER BY r.created_at ASC LIMIT 200
        """, estado)
    return [dict(r) for r in rows]


@router.post("/reclamos/{reclamo_id}/resolver")
@limiter.limit("30/minute")
async def resolver_reclamo(
    request: Request, reclamo_id: str, req: ResolverReclamoRequest = Body(...),
    admin: dict = Depends(require_admin), pool=Depends(get_pool),
):
    """aprobado → este usuario es el dueño: se enruta su lead (si no lo tenía) y los otros
    reclamos del mismo inmueble pasan a rechazado. rechazado → solo este."""
    if req.decision not in ("aprobado", "rechazado"):
        raise HTTPException(status_code=422, detail="decision debe ser aprobado o rechazado")
    if req.decision == "rechazado" and not req.nota.strip():
        raise HTTPException(status_code=422, detail="El rechazo requiere una nota")
    from api.services.reclamo_service import enrutar_reclamo
    try:
        rid = str(uuid.UUID(reclamo_id))
    except ValueError:
        raise HTTPException(status_code=422, detail="reclamo_id inválido")
    rec = await pool.fetchrow(
        "UPDATE listing_reclamo SET estado = $2, nota = $3, resuelto_por = $4, resolved_at = NOW() "
        "WHERE id = $1::uuid AND estado = 'pendiente' RETURNING id::text, listing_url", rid, req.decision,
        req.nota.strip() or None, admin["email"])
    if not rec:
        raise HTTPException(status_code=409, detail="Reclamo inexistente o ya resuelto")
    intake_id = None
    if req.decision == "aprobado":
        await pool.execute(
            "UPDATE listing_reclamo SET estado = 'rechazado', resolved_at = NOW(), resuelto_por = $3, "
            "nota = COALESCE(nota, 'Otro reclamante fue aprobado') "
            "WHERE listing_url = $1 AND id <> $2::uuid AND estado = 'pendiente'",
            rec["listing_url"], rid, admin["email"])
        intake_id = await enrutar_reclamo(pool, rid)
    await _audit(pool, admin, "resolver_reclamo", "listing_reclamo", rid,
                 {"decision": req.decision, "nota": req.nota}, request)
    return {"id": rid, "estado": req.decision, "intake_id": intake_id}
