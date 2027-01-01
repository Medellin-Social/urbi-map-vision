"""Lo que el dueño de un negocio maneja desde su perfil: su ficha y sus ofertas. Y la cola del equipo.

Reglas: · cada oferta ocupa un cupo pagado (una suscripción 'deal' vigente de ese negocio);
        · nada llega al público sin que el equipo lo apruebe, salvo teléfono, WhatsApp y dirección.
Sin `from __future__ import annotations` a propósito (rompe el body-parsing con @limiter.limit).
"""
import json
from datetime import date
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.routers.admin import _audit, require_admin
from api.routers.business import _sanitize_foto
from api.services.notificaciones_service import notificar
from api.services.seguidores_service import anunciar_oferta
from api.utils import ghl_client
from api.utils.telefono import telefono_valido, whatsapp_valido
from api.utils.negocios import CATEGORIAS_DESCUBRE, HOY, SQL_CUPO_PAGADO, SQL_NEGOCIO_PUBLICO, SQL_OFERTA_FIN, SQL_OFERTA_VIGENTE, SQL_SUS_VIGENTE
from api.utils.urls import require_plain_text, require_safe_url

router = APIRouter()
admin_router = APIRouter()

DIRECTOS = ("telefono", "whatsapp", "direccion")
REVISADOS = ("nombre", "descripcion", "instagram", "website", "foto_url")


class FichaIn(BaseModel):
    nombre: str = Field(min_length=2, max_length=120)
    descripcion: Optional[str] = None
    direccion: Optional[str] = None
    telefono: Optional[str] = None
    whatsapp: Optional[str] = None
    instagram: Optional[str] = None
    website: Optional[str] = None
    foto_url: Optional[str] = None

    _v_nombre = field_validator("nombre")(require_plain_text(120, required=True))
    _v_desc = field_validator("descripcion")(require_plain_text(2000))
    _v_dir = field_validator("direccion")(require_plain_text(200))
    _v_tel = field_validator("telefono", "whatsapp")(require_plain_text(30))  # el formato, en editar_ficha
    _v_ig = field_validator("instagram")(require_plain_text(100))
    _v_web = field_validator("website")(require_safe_url)
    _v_foto = field_validator("foto_url")(require_safe_url)

    @model_validator(mode="after")
    def _contacto(self):
        for c in (*DIRECTOS, *REVISADOS):
            setattr(self, c, (getattr(self, c) or "").strip() or None)
        if not self.telefono and not self.whatsapp:
            raise ValueError("deja al menos un teléfono o un WhatsApp")
        return self


def _json(v):
    return json.loads(v) if isinstance(v, str) else v


async def _mio(conn, tienda_id: int, user_id: int, bloquear: bool = False):
    r = await conn.fetchrow(
        f"SELECT * FROM public.tiendas WHERE id = $1 AND subido_por = $2{' FOR UPDATE' if bloquear else ''}",
        tienda_id, user_id)
    if not r:
        raise HTTPException(status_code=404, detail="Negocio no encontrado")
    return r


@router.get("/mi-negocio/{tienda_id}")
async def ver_ficha(tienda_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    t = await _mio(pool, tienda_id, user["id"])
    return {"id": t["id"], "categoria": t["categoria"], "activo": t["activo"], "en_descubre": t["en_descubre"], "ubicacion_aprox": t["ubicacion_aprox"] or t["lat"] is None,
            **{c: t[c] for c in (*DIRECTOS, *REVISADOS)}, "foto_url": _sanitize_foto(t["foto_url"]),
            "cambios_pendientes": _json(t["cambios_pendientes"])}


@router.patch("/mi-negocio/{tienda_id}")
@limiter.limit("20/minute")
async def editar_ficha(request: Request, tienda_id: int, body: FichaIn = Body(...),
                       user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Publicado: el contacto cambia ya y el resto espera revisión sin bajar la ficha. Rechazado o en
    revisión: se corrige directo y (re)entra a la cola. Apagado por el equipo: no se toca."""
    async with pool.acquire() as conn, conn.transaction():
        t = await _mio(conn, tienda_id, user["id"], bloquear=True)
        if t["apagado_at"]:
            raise HTTPException(status_code=409, detail="Este negocio está pausado por el equipo. Escríbenos para activarlo.")
        nuevo = body.model_dump()
        # Un número viejo incompleto no debe impedir que corrija lo demás: solo se exige en el que cambia.
        for c in ("telefono", "whatsapp"):
            if nuevo[c] != ((t[c] or "").strip() or None):
                try:
                    (whatsapp_valido if c == "whatsapp" else telefono_valido)(nuevo[c])
                except ValueError as e:
                    raise HTTPException(status_code=422, detail=f"{'WhatsApp' if c == 'whatsapp' else 'Teléfono'}: {e}")
        # La foto de Google no se muestra (ver_ficha la oculta): devolverla vacía no es pedir que se borre.
        if nuevo["foto_url"] is None and t["foto_url"] and _sanitize_foto(t["foto_url"]) is None:
            nuevo["foto_url"] = t["foto_url"]
        aplicar = DIRECTOS if t["activo"] else (*DIRECTOS, *REVISADOS)
        sets = ", ".join(f"{c} = ${i}" for i, c in enumerate(aplicar, start=2))
        extra = "" if t["activo"] else ", rechazado_at = NULL, motivo_rechazo = NULL"
        await conn.execute(f"UPDATE public.tiendas SET {sets}{extra}, updated_at = NOW() WHERE id = $1",
                           tienda_id, *(nuevo[c] for c in aplicar))
        cambios = {c: nuevo[c] for c in REVISADOS if nuevo[c] != t[c]} if t["activo"] else {}
        await conn.execute(
            "UPDATE public.tiendas SET cambios_pendientes = $2::jsonb, cambios_at = CASE WHEN $2::jsonb IS NULL "
            "THEN NULL ELSE NOW() END WHERE id = $1", tienda_id, json.dumps(cambios) if cambios else None)
    ghl_client.spawn(ghl_client.sync_tienda(tienda_id))
    return {"id": tienda_id, "en_revision": bool(cambios) or not t["activo"], "cambios_pendientes": cambios or None}


class UbicacionIn(BaseModel):
    lat: float = Field(ge=5.9, le=6.6)      # Valle de Aburrá y Oriente cercano
    lon: float = Field(ge=-75.9, le=-75.2)


@router.put("/mi-negocio/{tienda_id}/ubicacion")
@limiter.limit("10/minute")
async def poner_ubicacion(request: Request, tienda_id: int, body: UbicacionIn = Body(...),
                          user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """El dueño, parado en su local, fija el punto exacto. Con eso salen los avisos de «estás cerca»."""
    async with pool.acquire() as conn, conn.transaction():
        t = await _mio(conn, tienda_id, user["id"], bloquear=True)
        if t["apagado_at"]:
            raise HTTPException(status_code=409, detail="Este negocio está pausado por el equipo. Escríbenos para activarlo.")
        await conn.execute("UPDATE public.tiendas SET lat = $2, lon = $3, ubicacion_aprox = FALSE, updated_at = NOW() WHERE id = $1",
                           tienda_id, body.lat, body.lon)
    ghl_client.spawn(ghl_client.sync_tienda(tienda_id))
    return {"id": tienda_id, "ubicacion_aprox": False}


# ── Cupones: el negocio confirma que el cliente lo usó ────────────────────────

_CUPON = f"""SELECT c.codigo, c.validado_at, d.tipo_deal AS tipo, d.descripcion, d.condiciones, t.id AS tienda_id, t.nombre AS negocio,
    c.usuario_id, c.oferta_id, ({SQL_OFERTA_VIGENTE}) AS vigente
    FROM public.cupones c JOIN public.deals d ON d.id = c.oferta_id JOIN public.tiendas t ON t.id = d.tienda_id
    WHERE c.codigo = upper($1) AND t.subido_por = $2"""


def _cupon_out(r) -> dict:
    return {**{k: r[k] for k in ("codigo", "tipo", "descripcion", "condiciones", "tienda_id", "negocio", "vigente")},
            "validado_at": r["validado_at"].isoformat() if r["validado_at"] else None}


@router.get("/cupones/{codigo}")
@limiter.limit("30/minute")
async def ver_cupon(request: Request, codigo: str, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    r = await pool.fetchrow(_CUPON, codigo[:20], user["id"])
    if not r:
        raise HTTPException(status_code=404, detail="Este cupón no es de una oferta de tu negocio")
    return _cupon_out(r)


@router.post("/cupones/{codigo}/validar")
@limiter.limit("30/minute")
async def validar_cupon(request: Request, codigo: str, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        r = await conn.fetchrow(f"{_CUPON} FOR UPDATE OF c", codigo[:20], user["id"])
        if not r:
            raise HTTPException(status_code=404, detail="Este cupón no es de una oferta de tu negocio")
        if r["validado_at"]:
            raise HTTPException(status_code=409, detail="Este cupón ya se usó")
        if not r["vigente"]:
            raise HTTPException(status_code=409, detail="Esta oferta ya terminó")
        cuando = await conn.fetchval("UPDATE public.cupones SET validado_at = now() WHERE codigo = $1 RETURNING validado_at", r["codigo"])
        await conn.execute("UPDATE public.guardados SET usado_at = COALESCE(usado_at, $3) WHERE usuario_id = $1 AND tipo = 'oferta' AND ref_id = $2",
                           r["usuario_id"], r["oferta_id"], cuando)
    await notificar(pool, r["usuario_id"], "cupon", f"Usaste «{r['tipo']}» en {r['negocio']}", "Sigue el negocio para enterarte de la próxima oferta.",
                    f"/negocio/{r['tienda_id']}", f"cupon:{r['codigo']}")
    return {**_cupon_out(r), "validado_at": cuando.isoformat()}


# ── Ofertas ───────────────────────────────────────────────────────────────────

class OfertaIn(BaseModel):
    tipo: str = Field(min_length=2, max_length=40)            # "2x1", "20% de descuento"
    descripcion: str = Field(min_length=5, max_length=160)
    condiciones: Optional[str] = Field(None, max_length=300)
    codigo: Optional[str] = Field(None, max_length=24, pattern=r"^[A-Za-z0-9-]*$")
    fecha_inicio: Optional[date] = None
    fecha_fin: Optional[date] = None
    foto_url: Optional[str] = Field(None, max_length=500)

    _v_tipo = field_validator("tipo")(require_plain_text(40, required=True))
    _v_desc = field_validator("descripcion")(require_plain_text(160, required=True))
    _v_cond = field_validator("condiciones")(require_plain_text(300))
    _v_foto = field_validator("foto_url")(require_safe_url)

    @model_validator(mode="after")
    def _limpiar(self):
        self.codigo = (self.codigo or "").upper() or None
        if self.fecha_inicio and self.fecha_fin and self.fecha_fin < self.fecha_inicio:
            raise ValueError("la oferta termina antes de empezar")
        return self


# Cupos pagados y vigentes de un negocio, y cuáles siguen libres (sin oferta en revisión ni al aire).
_CUPOS = f"""
    SELECT s.id, s.fecha_fin, NOT EXISTS (SELECT 1 FROM public.deals d WHERE d.suscripcion_id = s.id AND d.tienda_id = s.tienda_id AND d.retirado_at IS NULL
             AND d.rechazado_at IS NULL AND (d.fecha_fin IS NULL OR d.fecha_fin >= {HOY})) AS libre
    FROM public.suscripciones_negocio s JOIN public.planes_negocio p ON p.id = s.plan_id
    WHERE s.tienda_id = $1 AND p.tipo::text = 'deal' AND {SQL_SUS_VIGENTE}
    ORDER BY s.fecha_fin DESC NULLS FIRST, s.id"""

_ESTADO = f"""CASE WHEN d.retirado_at IS NOT NULL THEN 'retirada' WHEN d.rechazado_at IS NOT NULL THEN 'rechazada'
    WHEN d.fecha_fin < {HOY} THEN 'terminada'
    WHEN d.suscripcion_id IS NOT NULL AND NOT {SQL_CUPO_PAGADO} THEN 'terminada'
    WHEN d.activo AND NOT (t.activo AND {SQL_NEGOCIO_PUBLICO}) THEN 'pausada' WHEN d.activo AND d.fecha_inicio > {HOY} THEN 'programada'
    WHEN d.activo THEN 'publicada' WHEN d.aprobado_at IS NOT NULL THEN 'terminada' ELSE 'en_revision' END"""


@router.get("/mi-negocio/{tienda_id}/ofertas")
async def mis_ofertas(tienda_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        await _mio(conn, tienda_id, user["id"])
        cupos = await conn.fetch(_CUPOS, tienda_id)
        filas = await conn.fetch(
            f"""SELECT d.id, d.tipo_deal AS tipo, d.descripcion, d.condiciones, d.codigo, d.fecha_inicio::text AS fecha_inicio,
                       ({SQL_OFERTA_FIN})::text AS fecha_fin, d.motivo_rechazo, {_ESTADO} AS estado,
                       (SELECT count(*) FROM public.user_events u WHERE u.entity_type IN ('oferta', 'deal')
                          AND u.entity_id = d.id::text AND u.event_type = 'impression') AS vistas,
                       (SELECT count(*) FROM public.guardados g WHERE g.tipo = 'oferta' AND g.ref_id = d.id) AS guardadas,
                       (SELECT count(*) FROM public.guardados g WHERE g.tipo = 'oferta' AND g.ref_id = d.id
                          AND g.usado_at IS NOT NULL) AS usadas,
                       (SELECT count(*) FROM public.cupones c WHERE c.oferta_id = d.id AND c.validado_at IS NOT NULL) AS canjeadas
                FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id WHERE d.tienda_id = $1 ORDER BY d.created_at DESC LIMIT 50""", tienda_id)
    return {"cupos": len(cupos), "libres": sum(c["libre"] for c in cupos), "ofertas": [dict(f) for f in filas]}


@router.post("/mi-negocio/{tienda_id}/ofertas", status_code=201)
@limiter.limit("10/minute")
async def crear_oferta(request: Request, tienda_id: int, body: OfertaIn = Body(...),
                       user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        # El bloqueo de la ficha evita que dos envíos a la vez usen el mismo cupo.
        t = await _mio(conn, tienda_id, user["id"], bloquear=True)
        if not t["activo"]:
            raise HTTPException(status_code=409, detail="Tu negocio aún no está publicado. Podrás crear ofertas cuando lo aprobemos.")
        if body.fecha_fin and await conn.fetchval(f"SELECT $1::date < {HOY}", body.fecha_fin):
            raise HTTPException(status_code=422, detail="La fecha final ya pasó")
        cupos = await conn.fetch(_CUPOS, tienda_id)
        libres = [c for c in cupos if c["libre"]]
        libre = next((c["id"] for c in libres if not (body.fecha_inicio and c["fecha_fin"] and c["fecha_fin"] < body.fecha_inicio)), None)
        if libre is None and libres:
            raise HTTPException(status_code=422, detail="Tu cupo vence antes de que empiece la oferta. Elige una fecha anterior.")
        if libre is None:
            raise HTTPException(status_code=402, detail="No tienes un cupo libre. Retira una oferta o compra otro cupo." if cupos
                                else "Necesitas un cupo de oferta para publicarla.")
        oferta_id = await conn.fetchval(
            """INSERT INTO public.deals (tienda_id, suscripcion_id, subido_por, tipo_deal, descripcion, condiciones, codigo,
                   categoria, barrio_id, ciudad_id, fecha_inicio, fecha_fin, foto_url, activo, destacado)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, 1), $11, $12, $13, FALSE, FALSE) RETURNING id""",
            tienda_id, libre, user["id"], body.tipo, body.descripcion, body.condiciones, body.codigo, t["categoria"],
            t["barrio_id"], t["ciudad_id"], body.fecha_inicio, body.fecha_fin, body.foto_url)
    return {"id": oferta_id, "estado": "en_revision"}


@router.post("/mi-negocio/{tienda_id}/ofertas/{oferta_id}/retirar")
@limiter.limit("20/minute")
async def retirar_oferta(request: Request, tienda_id: int, oferta_id: int,
                         user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    await _mio(pool, tienda_id, user["id"])
    ok = await pool.fetchval(
        "UPDATE public.deals SET activo = FALSE, retirado_at = NOW() WHERE id = $1 AND tienda_id = $2 "
        "AND retirado_at IS NULL RETURNING id", oferta_id, tienda_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Oferta no encontrada o ya retirada")
    return {"id": ok, "estado": "retirada"}


# ── Equipo ────────────────────────────────────────────────────────────────────

class MotivoIn(BaseModel):
    motivo: str = Field(min_length=3, max_length=500)


class MostrarIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)
    mostrar: bool


@admin_router.get("/ofertas/pendientes")
async def ofertas_pendientes(admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    filas = await pool.fetch(
        f"""SELECT d.id, d.tipo_deal AS tipo, d.descripcion, d.condiciones, d.codigo, d.fecha_inicio::text AS fecha_inicio,
                  d.fecha_fin::text AS fecha_fin, d.foto_url, d.created_at, t.nombre AS negocio, t.telefono, u.email
           FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id LEFT JOIN public.usuarios u ON u.id = d.subido_por
           WHERE NOT d.activo AND d.subido_por IS NOT NULL AND d.aprobado_at IS NULL AND d.rechazado_at IS NULL
             AND d.retirado_at IS NULL AND (d.fecha_fin IS NULL OR d.fecha_fin >= {HOY}) AND {SQL_CUPO_PAGADO} ORDER BY d.created_at""")
    return [{**dict(f), "created_at": f["created_at"].isoformat() if f["created_at"] else None} for f in filas]


@admin_router.post("/ofertas/{oferta_id}/aprobar")
@limiter.limit("30/minute")
async def aprobar_oferta(request: Request, oferta_id: int, admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        # Primero la ficha y luego la oferta, igual que al crearla: nadie la pausa ni la retira a mitad de camino.
        activo = await conn.fetchval("SELECT activo FROM public.tiendas WHERE id = (SELECT tienda_id FROM public.deals WHERE id = $1) FOR UPDATE", oferta_id)
        if activo is False:
            raise HTTPException(status_code=409, detail="El negocio está apagado. Actívalo antes de aprobar su oferta.")
        ok = await conn.fetchval(
            f"""UPDATE public.deals d SET activo = TRUE, destacado = TRUE, aprobado_at = NOW()
                FROM public.suscripciones_negocio s
                WHERE d.id = $1 AND s.id = d.suscripcion_id AND {SQL_CUPO_PAGADO} AND (s.fecha_fin IS NULL OR s.fecha_fin >= GREATEST({HOY}, d.fecha_inicio))
                  AND (d.fecha_fin IS NULL OR d.fecha_fin >= {HOY}) AND NOT d.activo AND d.aprobado_at IS NULL AND d.rechazado_at IS NULL AND d.retirado_at IS NULL
                RETURNING d.id""", oferta_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Oferta no encontrada, ya resuelta, terminada o con el cupo vencido")
        # Aprobar una oferta la hace pública: su negocio también tiene que verse.
        await conn.execute(f"UPDATE public.tiendas t SET en_descubre = TRUE FROM public.deals d WHERE d.id = $1 AND t.id = d.tienda_id AND NOT {SQL_NEGOCIO_PUBLICO}", oferta_id)
        o = await conn.fetchrow(
            f"SELECT d.id AS oferta_id, d.tipo_deal, d.subido_por, t.id, t.nombre, t.barrio_id, (d.fecha_inicio IS NULL OR d.fecha_inicio <= {HOY}) AS ya "
            "FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id WHERE d.id = $1", oferta_id)
    await _audit(pool, admin, "aprobar_oferta", "deal", str(oferta_id), {}, request)
    await notificar(pool, o["subido_por"], "oferta", "Aprobamos tu oferta", o["tipo_deal"], f"/perfil?como=negocio&tab=ofertas&negocio={o['id']}", f"oferta:{oferta_id}:ok")
    if o["ya"]:  # una programada se anuncia el día que empieza (anunciar_programadas)
        await anunciar_oferta(pool, o)
    return {"id": ok, "activo": True}


@admin_router.post("/ofertas/{oferta_id}/rechazar")
@limiter.limit("30/minute")
async def rechazar_oferta(request: Request, oferta_id: int, body: MotivoIn = Body(...),
                          admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    ok = await pool.fetchval(
        "UPDATE public.deals SET rechazado_at = NOW(), motivo_rechazo = $2 WHERE id = $1 AND NOT activo "
        "AND aprobado_at IS NULL AND rechazado_at IS NULL AND retirado_at IS NULL RETURNING id", oferta_id, body.motivo.strip())
    if not ok:
        raise HTTPException(status_code=404, detail="Oferta no encontrada o ya resuelta")
    await _audit(pool, admin, "rechazar_oferta", "deal", str(oferta_id), {"motivo": body.motivo}, request)
    o = await pool.fetchrow("SELECT subido_por, tipo_deal, tienda_id FROM public.deals WHERE id = $1", oferta_id)
    await notificar(pool, o["subido_por"], "oferta", f"No publicamos «{o['tipo_deal']}»", body.motivo.strip(),
                    f"/perfil?como=negocio&tab=ofertas&negocio={o['tienda_id']}", f"oferta:{oferta_id}:no")
    return {"id": ok, "rechazada": True}


@admin_router.get("/fichas/pendientes")
async def fichas_pendientes(admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    filas = await pool.fetch(
        """SELECT t.id, t.nombre, t.descripcion, t.instagram, t.website, t.foto_url, t.cambios_pendientes,
                  t.cambios_at, u.email FROM public.tiendas t LEFT JOIN public.usuarios u ON u.id = t.subido_por
           WHERE t.cambios_pendientes IS NOT NULL AND t.activo ORDER BY t.cambios_at""")
    return [{"id": f["id"], "negocio": f["nombre"], "email": f["email"], "created_at": f["cambios_at"].isoformat(),
             "version": f["cambios_at"].isoformat(),
             "cambios": [{"campo": c, "antes": f[c], "despues": v} for c, v in _json(f["cambios_pendientes"]).items()
                         if c in REVISADOS]} for f in filas]


class VersionIn(BaseModel):
    version: str = Field(max_length=40)   # la que vio el equipo: si el dueño cambió algo después, no se aprueba a ciegas


async def _ficha_revisada(conn, tienda_id: int, version: str):
    t = await conn.fetchrow("SELECT cambios_pendientes, cambios_at FROM public.tiendas WHERE id = $1 FOR UPDATE", tienda_id)
    if not t or not t["cambios_pendientes"]:
        raise HTTPException(status_code=404, detail="No hay cambios por revisar")
    if t["cambios_at"].isoformat() != version:
        raise HTTPException(status_code=409, detail="El negocio volvió a cambiar su ficha. Recarga y revisa la nueva versión.")
    return t


@admin_router.post("/fichas/{tienda_id}/aprobar")
@limiter.limit("30/minute")
async def aprobar_ficha(request: Request, tienda_id: int, body: VersionIn = Body(...),
                        admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        t = await _ficha_revisada(conn, tienda_id, body.version)
        cambios = {c: v for c, v in _json(t["cambios_pendientes"]).items() if c in REVISADOS}
        sets = "".join(f"{c} = ${i}, " for i, c in enumerate(cambios, start=2))
        await conn.execute(f"UPDATE public.tiendas SET {sets}cambios_pendientes = NULL, cambios_at = NULL, "
                           "updated_at = NOW() WHERE id = $1", tienda_id, *cambios.values())
    await _audit(pool, admin, "aprobar_ficha", "tienda", str(tienda_id), {"campos": list(cambios)}, request)
    ghl_client.spawn(ghl_client.sync_tienda(tienda_id))
    return {"id": tienda_id, "aplicados": list(cambios)}


class RechazoFichaIn(MotivoIn, VersionIn):
    pass


@admin_router.post("/fichas/{tienda_id}/rechazar")
@limiter.limit("30/minute")
async def rechazar_ficha(request: Request, tienda_id: int, body: RechazoFichaIn = Body(...),
                         admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    async with pool.acquire() as conn, conn.transaction():
        await _ficha_revisada(conn, tienda_id, body.version)
        await conn.execute("UPDATE public.tiendas SET cambios_pendientes = NULL, cambios_at = NULL WHERE id = $1", tienda_id)
    await _audit(pool, admin, "rechazar_ficha", "tienda", str(tienda_id), {"motivo": body.motivo}, request)
    return {"id": tienda_id, "rechazada": True}


@admin_router.post("/descubre/negocios")
@limiter.limit("30/minute")
async def mostrar_en_descubre(request: Request, body: MostrarIn = Body(...),
                              admin: dict = Depends(require_admin), pool=Depends(get_pool)):
    """Enciende o apaga negocios ya revisados en /descubre (solo categorías de consumo)."""
    ids = await pool.fetch(
        "UPDATE public.tiendas SET en_descubre = $2, updated_at = NOW() WHERE id = ANY($1::int[]) "
        "AND categoria = ANY($3::text[]) RETURNING id", body.ids, body.mostrar, list(CATEGORIAS_DESCUBRE))
    await _audit(pool, admin, "mostrar_en_descubre", "tienda", ",".join(str(i) for i in body.ids[:20]),
                 {"mostrar": body.mostrar, "cambiados": len(ids)}, request)
    return {"cambiados": len(ids)}
