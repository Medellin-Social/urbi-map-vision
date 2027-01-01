"""Hot Spots: «lo mejor del barrio». El dueño elige UNA categoría de una lista corta, el equipo confirma que
de verdad la ofrece y sale en Descubre, siempre marcado como patrocinado.

Reglas: · cada Hot Spot ocupa un cupo pagado (una suscripción 'hotspot' vigente de ese negocio);
        · la lista es corta a propósito: pocas categorías llenas valen más que muchas vacías.
Sin `from __future__ import annotations` a propósito (rompe el body-parsing con @limiter.limit).
"""
from typing import Literal

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.routers.admin import _audit, require_admin
from api.routers.business import _sanitize_foto
from api.routers.negocio_dueno import MotivoIn, _mio
from api.services.notificaciones_service import notificar
from api.utils.negocios import HOY, SQL_HOTSPOT_PAGADO, SQL_NEGOCIO_PUBLICO, SQL_SUS_HOTSPOT_VIGENTE
from api.utils.urls import require_plain_text

router = APIRouter()
admin_router = APIRouter()
publico = APIRouter()

# Debe coincidir con CATEGORIAS_HOTSPOT en src/lib/hotspots.ts.
Categoria = Literal["happy_hour", "musica_en_vivo", "comida_economica", "cafe_networking"]

_SUS_VIGENTE = SQL_SUS_HOTSPOT_VIGENTE
_SUS = SQL_HOTSPOT_PAGADO
_CUPOS = f"""
    SELECT s.id, NOT EXISTS (SELECT 1 FROM public.hotspots h WHERE h.suscripcion_id = s.id
             AND h.retirado_at IS NULL AND h.rechazado_at IS NULL) AS libre
    FROM public.suscripciones_negocio s JOIN public.planes_negocio p ON p.id = s.plan_id
    WHERE s.tienda_id = $1 AND p.tipo::text = 'hotspot' AND {_SUS_VIGENTE}
    ORDER BY s.fecha_fin DESC NULLS FIRST, s.id"""
_ESTADO = f"""CASE WHEN h.retirado_at IS NOT NULL THEN 'retirado' WHEN h.rechazado_at IS NOT NULL THEN 'rechazado'
    WHEN NOT {_SUS} THEN 'terminado' WHEN h.activo AND NOT (t.activo AND {SQL_NEGOCIO_PUBLICO}) THEN 'pausado'
    WHEN h.activo THEN 'publicado' ELSE 'en_revision' END"""


class HotspotIn(BaseModel):
    categoria: Categoria
    descripcion: str = Field(min_length=5, max_length=160)   # «Cerveza artesanal a mitad de precio, 5 a 7 p. m.»

    _v = field_validator("descripcion")(require_plain_text(160, required=True))


@router.get("/mi-negocio/{tienda_id}/hotspots")
async def mis_hotspots(tienda_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        await _mio(conn, tienda_id, user["id"])
        cupos = await conn.fetch(_CUPOS, tienda_id)
        filas = await conn.fetch(
            f"""SELECT h.id, h.categoria_experiencia AS categoria, h.descripcion, h.motivo_rechazo, {_ESTADO} AS estado
                FROM public.hotspots h JOIN public.tiendas t ON t.id = h.tienda_id
                WHERE h.tienda_id = $1
                ORDER BY (h.retirado_at IS NULL AND h.rechazado_at IS NULL) DESC, h.id DESC LIMIT 50""", tienda_id)
    return {"cupos": len(cupos), "libres": sum(c["libre"] for c in cupos), "hotspots": [dict(f) for f in filas]}


@router.post("/mi-negocio/{tienda_id}/hotspots", status_code=201)
@limiter.limit("10/minute")
async def crear_hotspot(request: Request, tienda_id: int, body: HotspotIn = Body(...),
                        user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        t = await _mio(conn, tienda_id, user["id"], bloquear=True)  # dos envíos a la vez no usan el mismo cupo
        if not t["activo"]:
            raise HTTPException(status_code=409, detail="Tu negocio aún no está publicado. Podrás pedir tu Hot Spot cuando lo aprobemos.")
        cupos = await conn.fetch(_CUPOS, tienda_id)
        libre = next((c["id"] for c in cupos if c["libre"]), None)
        if libre is None:
            raise HTTPException(status_code=402, detail="Tu cupo de Hot Spot ya está en uso." if cupos else "Necesitas el plan Hot Spot para pedir una categoría.")
        if await conn.fetchval(f"SELECT 1 FROM public.hotspots h WHERE h.tienda_id = $1 AND h.categoria_experiencia = $2 "
                               f"AND h.retirado_at IS NULL AND h.rechazado_at IS NULL AND {_SUS}", tienda_id, body.categoria):
            raise HTTPException(status_code=409, detail="Ya tienes un Hot Spot en esa categoría.")
        hid = await conn.fetchval(
            """INSERT INTO public.hotspots (tienda_id, suscripcion_id, subido_por, categoria_experiencia, descripcion, barrio_id, ciudad_id, activo, destacado)
               VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 1), FALSE, FALSE) RETURNING id""",
            tienda_id, libre, user["id"], body.categoria, body.descripcion.strip(), t["barrio_id"], t["ciudad_id"])
    return {"id": hid, "estado": "en_revision"}


@router.post("/mi-negocio/{tienda_id}/hotspots/{hid}/retirar")
@limiter.limit("20/minute")
async def retirar_hotspot(request: Request, tienda_id: int, hid: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        await _mio(conn, tienda_id, user["id"])
        ok = await conn.fetchval("UPDATE public.hotspots SET retirado_at = NOW(), activo = FALSE, destacado = FALSE "
                                 "WHERE id = $1 AND tienda_id = $2 AND retirado_at IS NULL RETURNING id", hid, tienda_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Hot Spot no encontrado")
    return {"id": ok, "estado": "retirado"}


# ── Equipo ────────────────────────────────────────────────────────────────────

@admin_router.get("/hotspots/pendientes")
async def pendientes(admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    filas = await pool.fetch(
        f"""SELECT h.id, h.categoria_experiencia AS categoria, h.descripcion, h.created_at, t.nombre AS negocio, t.telefono, t.foto_url, u.email
           FROM public.hotspots h JOIN public.tiendas t ON t.id = h.tienda_id LEFT JOIN public.usuarios u ON u.id = h.subido_por
           WHERE NOT h.activo AND h.subido_por IS NOT NULL AND h.aprobado_at IS NULL AND h.rechazado_at IS NULL AND h.retirado_at IS NULL AND {_SUS}
           ORDER BY h.created_at""")
    return [{**dict(f), "created_at": f["created_at"].isoformat() if f["created_at"] else None} for f in filas]


@admin_router.post("/hotspots/{hid}/aprobar")
@limiter.limit("30/minute")
async def aprobar(request: Request, hid: int, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        activo = await conn.fetchval("SELECT activo FROM public.tiendas WHERE id = (SELECT tienda_id FROM public.hotspots WHERE id = $1) FOR UPDATE", hid)
        if activo is False:
            raise HTTPException(status_code=409, detail="El negocio está apagado. Actívalo antes de aprobar su Hot Spot.")
        h = await conn.fetchrow(
            f"""UPDATE public.hotspots h SET activo = TRUE, destacado = TRUE, aprobado_at = NOW()
                WHERE h.id = $1 AND NOT h.activo AND h.aprobado_at IS NULL AND h.rechazado_at IS NULL AND h.retirado_at IS NULL AND {_SUS}
                RETURNING h.tienda_id, h.subido_por""", hid)
        if not h:
            raise HTTPException(status_code=404, detail="Hot Spot no encontrado, ya resuelto o con el plan vencido")
        await conn.execute(f"UPDATE public.tiendas t SET en_descubre = TRUE WHERE t.id = $1 AND NOT {SQL_NEGOCIO_PUBLICO}", h["tienda_id"])
    await _audit(pool, admin, "aprobar_hotspot", "hotspot", str(hid), {}, request)
    await notificar(pool, h["subido_por"], "oferta", "Tu Hot Spot ya está publicado", "Míralo en Descubre, en «Lo mejor del barrio».",
                    f"/perfil?como=negocio&tab=ofertas&negocio={h['tienda_id']}", f"hotspot:{hid}:ok")
    return {"id": hid, "activo": True}


@admin_router.post("/hotspots/{hid}/rechazar")
@limiter.limit("30/minute")
async def rechazar(request: Request, hid: int, body: MotivoIn = Body(...), admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    h = await pool.fetchrow("UPDATE public.hotspots SET rechazado_at = NOW(), motivo_rechazo = $2 WHERE id = $1 AND NOT activo AND aprobado_at IS NULL "
                            "AND rechazado_at IS NULL AND retirado_at IS NULL RETURNING tienda_id, subido_por", hid, body.motivo.strip())
    if not h:
        raise HTTPException(status_code=404, detail="Hot Spot no encontrado o ya resuelto")
    await _audit(pool, admin, "rechazar_hotspot", "hotspot", str(hid), {"motivo": body.motivo}, request)
    await notificar(pool, h["subido_por"], "oferta", "No publicamos tu Hot Spot", body.motivo.strip(),
                    f"/perfil?como=negocio&tab=ofertas&negocio={h['tienda_id']}", f"hotspot:{hid}:no")
    return {"id": hid, "rechazado": True}


# ── Público ───────────────────────────────────────────────────────────────────

class HotspotPublico(BaseModel):
    id: int
    categoria: str
    descripcion: str
    tienda_id: int
    negocio: str
    barrio: str | None
    foto_url: str | None


@publico.get("/hotspots", response_model=list[HotspotPublico])
async def lo_mejor(pool=Depends(get_pool)):
    """Los Hot Spots al aire. El orden cambia cada día: pagar da un lugar, no el primer puesto."""
    filas = await pool.fetch(
        f"""SELECT h.id, h.categoria_experiencia AS categoria, h.descripcion, t.id AS tienda_id, t.nombre AS negocio, b.nombre AS barrio,
                   COALESCE(h.foto_url, t.foto_url) AS foto_url
            FROM public.hotspots h JOIN public.tiendas t ON t.id = h.tienda_id LEFT JOIN raw.barrios b ON b.id = COALESCE(h.barrio_id, t.barrio_id)
            WHERE h.activo AND h.retirado_at IS NULL AND h.rechazado_at IS NULL AND t.activo AND {SQL_NEGOCIO_PUBLICO}
              AND (h.fecha_fin IS NULL OR h.fecha_fin >= {HOY}) AND {_SUS}
            ORDER BY md5(h.id::text || {HOY}::text) LIMIT 400""")
    return [{**dict(f), "foto_url": _sanitize_foto(f["foto_url"])} for f in filas]
