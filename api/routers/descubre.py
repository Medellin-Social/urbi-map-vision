"""Descubre: la cara pública para consumidores y visitantes (negocios de consumo y ofertas).

Los eventos salen de GET /comunidad/todos/eventos, que ya filtra por fechas. Aquí nada es personal:
lo guardado, el plan y los códigos viven en consumidor.py y piden sesión.

Sin `from __future__ import annotations` a propósito (rompe el body-parsing con @limiter.limit).
"""
import json
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from api.db import get_pool
from api.routers.business import _sanitize_foto
from api.utils.like_escape import escape_like
from api.utils.negocios import CATEGORIAS_VISIBLES, GRUPOS_DESCUBRE, HOY, SQL_NEGOCIO_PUBLICO, SQL_OFERTA_FIN, SQL_OFERTA_VIGENTE

router = APIRouter()


class NegocioDescubre(BaseModel):
    id: int
    nombre: str
    descripcion: Optional[str]
    categoria: Optional[str]
    barrio: Optional[str]
    direccion: Optional[str]
    foto_url: Optional[str]
    telefono: Optional[str]
    whatsapp: Optional[str]
    instagram: Optional[str]
    website: Optional[str]
    precio_rango: Optional[str]
    lat: Optional[float]
    lon: Optional[float]
    ubicacion_aprox: bool   # TRUE: el punto es el barrio, no el local
    ofertas: int
    patrocinado: bool


class OfertaDescubre(BaseModel):
    id: int
    tienda_id: int
    negocio: str
    tipo: str
    descripcion: str
    condiciones: Optional[str]
    categoria: Optional[str]
    barrio: Optional[str]
    foto_url: Optional[str]
    fecha_fin: Optional[str]
    lat: Optional[float]
    lon: Optional[float]
    ubicacion_aprox: bool
    patrocinado: bool    # ocupa un cupo pagado o el negocio es Business Pro
    tiene_codigo: bool   # el código solo se entrega al guardar la oferta, con sesión


class NegociosOut(BaseModel):
    total: int
    grupos: dict[str, int]   # cuántos hay por grupo, para no ofrecer un filtro vacío
    negocios: list[NegocioDescubre]


COLS_NEGOCIO = f"""t.id, t.nombre, t.descripcion, t.categoria, b.nombre AS barrio, t.direccion, t.foto_url,
    t.telefono, t.whatsapp, t.instagram, t.website, t.precio_rango, t.lat, t.lon, t.ubicacion_aprox,
    (SELECT count(*) FROM public.deals d WHERE d.tienda_id = t.id AND {SQL_OFERTA_VIGENTE}) AS ofertas,
    (t.plan = 'featured') IS TRUE AS patrocinado"""

COLS_OFERTA = f"""d.id, d.tienda_id, t.nombre AS negocio, d.tipo_deal AS tipo, d.descripcion, d.condiciones,
    COALESCE(d.categoria, t.categoria) AS categoria, b.nombre AS barrio, COALESCE(d.foto_url, t.foto_url) AS foto_url,
    ({SQL_OFERTA_FIN})::text AS fecha_fin, t.lat, t.lon, t.ubicacion_aprox, (d.codigo IS NOT NULL) AS tiene_codigo,
    (d.suscripcion_id IS NOT NULL OR (t.plan = 'featured') IS TRUE) AS patrocinado"""


def negocio_out(r) -> NegocioDescubre:
    return NegocioDescubre(**{**dict(r), "foto_url": _sanitize_foto(r["foto_url"])})


def oferta_out(r) -> OfertaDescubre:
    return OfertaDescubre(**{**dict(r), "foto_url": _sanitize_foto(r["foto_url"])})


# Quien vive aquí ve además los servicios del hogar, que ya son públicos en /local-business.
_VISIBLE = "t.activo AND (t.en_descubre OR ($1::boolean AND t.categoria = ANY($2::text[])))"


@router.get("/negocios", response_model=NegociosOut)
async def negocios(
    modo: Literal["visita", "residente"] = Query("visita"),
    grupo: Optional[str] = Query(None, max_length=20),
    q: Optional[str] = Query(None, max_length=80),
    barrio_id: Optional[int] = Query(None),
    lat: Optional[float] = Query(None, ge=5.9, le=6.6),
    lon: Optional[float] = Query(None, ge=-75.9, le=-75.2),
    limit: int = Query(12, ge=1, le=48),
    offset: int = Query(0, ge=0, le=5000),
    pool=Depends(get_pool),
):
    todos = {**GRUPOS_DESCUBRE, "hogar": CATEGORIAS_VISIBLES}
    base = (modo == "residente", list(CATEGORIAS_VISIBLES))
    cats = list(todos.get(grupo, ())) if grupo else None
    texto = f"%{escape_like(q.strip())}%" if q and q.strip() else None
    donde = f"""{_VISIBLE} AND ($3::text[] IS NULL OR t.categoria = ANY($3::text[]))
        AND ($4::text IS NULL OR t.nombre ILIKE $4 OR t.descripcion ILIKE $4)
        AND ($5::int IS NULL OR t.barrio_id = $5)"""
    async with pool.acquire() as conn:
        filas = await conn.fetch(
            f"""SELECT {COLS_NEGOCIO} FROM public.tiendas t LEFT JOIN raw.barrios b ON b.id = t.barrio_id
                WHERE {donde}
                ORDER BY CASE WHEN $8::float IS NOT NULL AND $9::float IS NOT NULL AND NOT t.ubicacion_aprox
                              THEN power(t.lat - $8, 2) + power((t.lon - $9) * cos(radians($8)), 2) END NULLS LAST,
                         (t.plan = 'featured') IS TRUE DESC, md5(t.id::text || {HOY}::text) LIMIT $6 OFFSET $7""",
            *base, cats, texto, barrio_id, limit, offset, lat, lon)
        total = await conn.fetchval(f"SELECT count(*) FROM public.tiendas t WHERE {donde}", *base, cats, texto, barrio_id)
        por_cat = await conn.fetch(
            f"SELECT t.categoria, count(*) AS n FROM public.tiendas t WHERE {_VISIBLE} GROUP BY 1", *base)
    n = {r["categoria"]: r["n"] for r in por_cat}
    grupos = {g: sum(n.get(c, 0) for c in cs) for g, cs in todos.items()}
    return NegociosOut(total=total or 0, grupos={g: c for g, c in grupos.items() if c},
                       negocios=[negocio_out(r) for r in filas])


@router.get("/ofertas", response_model=list[OfertaDescubre])
async def ofertas(
    lat: Optional[float] = Query(None, ge=5.9, le=6.6),
    lon: Optional[float] = Query(None, ge=-75.9, le=-75.2),
    limit: int = Query(12, ge=1, le=48), pool=Depends(get_pool),
):
    filas = await pool.fetch(
        f"""SELECT {COLS_OFERTA} FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id
            LEFT JOIN raw.barrios b ON b.id = COALESCE(d.barrio_id, t.barrio_id)
            WHERE {SQL_OFERTA_VIGENTE} AND {SQL_NEGOCIO_PUBLICO}
            ORDER BY CASE WHEN $2::float IS NOT NULL AND $3::float IS NOT NULL AND NOT t.ubicacion_aprox
                          THEN power(t.lat - $2, 2) + power((t.lon - $3) * cos(radians($2)), 2) END NULLS LAST,
                     md5(d.id::text || {HOY}::text) LIMIT $1""", limit, lat, lon)
    return [oferta_out(r) for r in filas]


@router.get("/negocios/{negocio_id}")
async def negocio(negocio_id: int, pool=Depends(get_pool)):
    """La página de un negocio: su ficha, horario, ofertas vigentes y otros lugares del mismo barrio."""
    cats = list(CATEGORIAS_VISIBLES)
    async with pool.acquire() as conn:
        r = await conn.fetchrow(
            f"""SELECT {COLS_NEGOCIO}, t.horario, t.barrio_id FROM public.tiendas t LEFT JOIN raw.barrios b ON b.id = t.barrio_id
                WHERE t.id = $3 AND {_VISIBLE}""", True, cats, negocio_id)
        if not r:
            raise HTTPException(status_code=404, detail="Este negocio no está publicado")
        ofertas = await conn.fetch(
            f"""SELECT {COLS_OFERTA} FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id
                LEFT JOIN raw.barrios b ON b.id = COALESCE(d.barrio_id, t.barrio_id)
                WHERE d.tienda_id = $1 AND {SQL_OFERTA_VIGENTE} ORDER BY d.id DESC LIMIT 12""", negocio_id)
        cerca = await conn.fetch(
            f"""SELECT {COLS_NEGOCIO} FROM public.tiendas t LEFT JOIN raw.barrios b ON b.id = t.barrio_id
                WHERE t.activo AND t.en_descubre AND t.barrio_id = $1 AND t.id <> $2
                ORDER BY md5(t.id::text || {HOY}::text) LIMIT 3""", r["barrio_id"], negocio_id)
    horario = r["horario"]
    ficha = {k: v for k, v in dict(r).items() if k not in ("horario", "barrio_id")}
    return {**negocio_out(ficha).model_dump(), "barrio_id": r["barrio_id"],
            "horario": json.loads(horario) if isinstance(horario, str) else horario,
            "lista_ofertas": [oferta_out(o) for o in ofertas], "cerca": [negocio_out(c) for c in cerca]}
