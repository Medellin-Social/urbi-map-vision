"""Videos de creadores: alguien pega el enlace, el equipo lo aprueba y sale en Descubre, el barrio o el negocio.

Sin `from __future__ import annotations` a propósito (rompe el body-parsing con @limiter.limit).
"""
from typing import Optional

import asyncpg
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.routers.admin import _audit, require_admin
from api.services.notificaciones_service import notificar
from api.utils.negocios import CATEGORIAS_VISIBLES, validar_barrio
from api.utils.reels import resolver
from api.utils.urls import require_plain_text

router = APIRouter()          # /cuenta
publico_router = APIRouter()  # /descubre
admin_router = APIRouter()    # /admin
MAX_PENDIENTES = 10


class ReelIn(BaseModel):
    url: str = Field(min_length=8, max_length=600)
    titulo: str = Field(min_length=3, max_length=120)
    barrio_id: Optional[int] = None
    tienda_id: Optional[int] = None

    _v_t = field_validator("titulo")(require_plain_text(120, required=True))


# El autor se muestra solo si es embajador: es una cara pública del barrio. Los demás salen sin nombre.
_PUBLICO = """SELECT r.id, r.plataforma, r.video_id, r.titulo, r.barrio_id, b.nombre AS barrio, r.tienda_id,
    t.nombre AS negocio, (SELECT u.nombre FROM public.embajadores e JOIN public.usuarios u ON u.id = e.usuario_id
        WHERE e.usuario_id = r.usuario_id AND e.activo LIMIT 1) AS embajador
    FROM public.reels r LEFT JOIN raw.barrios b ON b.id = r.barrio_id
    LEFT JOIN public.tiendas t ON t.id = r.tienda_id AND t.activo AND (t.en_descubre OR t.categoria = ANY($1::text[]))"""


@publico_router.get("/reels")
async def reels(barrio_id: Optional[int] = Query(None), tienda_id: Optional[int] = Query(None),
                limit: int = Query(12, ge=1, le=24), pool=Depends(get_pool)):
    filas = await pool.fetch(
        f"""{_PUBLICO} WHERE r.estado = 'publicado' AND ($2::int IS NULL OR r.barrio_id = $2)
            AND ($3::int IS NULL OR r.tienda_id = $3) ORDER BY r.resuelto_at DESC, r.id DESC LIMIT $4""",
        list(CATEGORIAS_VISIBLES), barrio_id, tienda_id, limit)
    return [dict(f) for f in filas]


@router.get("/reels")
async def mis_reels(tienda_id: Optional[int] = Query(None), user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    filas = await pool.fetch(
        """SELECT r.id, r.plataforma, r.video_id, r.titulo, r.estado, r.motivo, r.tienda_id, b.nombre AS barrio, t.nombre AS negocio
           FROM public.reels r LEFT JOIN raw.barrios b ON b.id = r.barrio_id LEFT JOIN public.tiendas t ON t.id = r.tienda_id
           WHERE r.usuario_id = $1 AND r.estado <> 'retirado' AND ($2::int IS NULL OR r.tienda_id = $2)
           ORDER BY (r.estado = 'rechazado'), r.id DESC LIMIT 300""", user["id"], tienda_id)
    return [dict(f) for f in filas]


@router.post("/reels", status_code=201)
@limiter.limit("10/minute")
async def proponer(request: Request, body: ReelIn = Body(...), user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    barrio_id = body.barrio_id
    await validar_barrio(pool, barrio_id)
    if body.tienda_id:
        t = await pool.fetchrow(
            "SELECT barrio_id FROM public.tiendas WHERE id = $1 AND (subido_por = $2 OR (activo AND (en_descubre OR categoria = ANY($3::text[]))))",
            body.tienda_id, user["id"], list(CATEGORIAS_VISIBLES))
        if not t:
            raise HTTPException(status_code=422, detail="Ese negocio no está publicado")
        barrio_id = t["barrio_id"] or barrio_id  # manda el barrio del negocio
    video = await resolver(body.url)
    if not video:
        raise HTTPException(status_code=422, detail="No reconocimos el video. Usa el enlace de un video público de TikTok, YouTube o Instagram.")
    try:
        async with pool.acquire() as conn, conn.transaction():
            await conn.execute("SELECT 1 FROM public.usuarios WHERE id = $1 FOR NO KEY UPDATE", user["id"])  # un envío a la vez: el tope se cumple
            if await conn.fetchval("SELECT count(*) FROM public.reels WHERE usuario_id = $1 AND estado = 'pendiente'", user["id"]) >= MAX_PENDIENTES:
                raise HTTPException(status_code=409, detail="Tienes varios videos en revisión. Espera a que el equipo los vea.")
            rid = await conn.fetchval(
                "INSERT INTO public.reels (usuario_id, plataforma, video_id, titulo, barrio_id, tienda_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
                user["id"], *video, body.titulo, barrio_id, body.tienda_id)
    except asyncpg.UniqueViolationError:
        raise HTTPException(status_code=409, detail="Ese video ya está publicado o en revisión")
    return {"id": rid, "plataforma": video[0], "video_id": video[1], "estado": "pendiente"}


@router.delete("/reels/{reel_id}", status_code=204)
async def retirar(reel_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    await pool.execute("UPDATE public.reels SET estado = 'retirado' WHERE id = $1 AND usuario_id = $2", reel_id, user["id"])


# ── Equipo ────────────────────────────────────────────────────────────────────

class MotivoIn(BaseModel):
    motivo: str = Field(min_length=3, max_length=500)


@admin_router.get("/reels/pendientes")
async def pendientes(admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    filas = await pool.fetch(
        """SELECT r.id, r.plataforma, r.video_id, r.titulo, b.nombre AS barrio, t.nombre AS negocio, u.email, r.created_at::text AS created_at
           FROM public.reels r JOIN public.usuarios u ON u.id = r.usuario_id LEFT JOIN raw.barrios b ON b.id = r.barrio_id
           LEFT JOIN public.tiendas t ON t.id = r.tienda_id WHERE r.estado = 'pendiente' ORDER BY r.id""")
    return [dict(f) for f in filas]


async def _resolver_reel(pool, reel_id: int, estado: str, motivo: Optional[str] = None):
    r = await pool.fetchrow(
        "UPDATE public.reels SET estado = $2, motivo = $3, resuelto_at = now() WHERE id = $1 AND estado = 'pendiente' "
        "RETURNING usuario_id, titulo", reel_id, estado, motivo)
    if not r:
        raise HTTPException(status_code=404, detail="Video no encontrado o ya resuelto")
    ok = estado == "publicado"
    es_embajador = await pool.fetchval("SELECT 1 FROM public.embajadores WHERE usuario_id = $1 AND activo", r["usuario_id"])
    await notificar(pool, r["usuario_id"], "reel", "Tu video ya está publicado" if ok else "Tu video no se publicó",
                    r["titulo"] if ok else f"{r['titulo']}: {motivo}",
                    "/embajador/panel#publicar" if es_embajador else "/perfil?como=miembro&tab=plan", f"reel:{reel_id}:{estado}")


@admin_router.post("/reels/{reel_id}/aprobar")
@limiter.limit("30/minute")
async def aprobar(request: Request, reel_id: int, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    await _resolver_reel(pool, reel_id, "publicado")
    await _audit(pool, admin, "aprobar_reel", "reel", str(reel_id), {}, request)
    return {"id": reel_id, "estado": "publicado"}


@admin_router.post("/reels/{reel_id}/rechazar")
@limiter.limit("30/minute")
async def rechazar(request: Request, reel_id: int, body: MotivoIn = Body(...), admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    await _resolver_reel(pool, reel_id, "rechazado", body.motivo.strip())
    await _audit(pool, admin, "rechazar_reel", "reel", str(reel_id), {"motivo": body.motivo}, request)
    return {"id": reel_id, "estado": "rechazado"}
