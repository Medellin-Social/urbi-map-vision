"""Lo personal de cada cuenta en /perfil: preferencias, guardados y plan, visitas, eventos y artículos propios.

Todo se filtra por la persona de la sesión; ningún id ajeno devuelve ni cambia nada.
Sin `from __future__ import annotations` a propósito (rompe el body-parsing con @limiter.limit).
"""
import secrets
from datetime import date, datetime
from typing import Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.routers.barrios import get_barrio_estimador
from api.routers.descubre import COLS_NEGOCIO, COLS_OFERTA, negocio_out, oferta_out
from api.utils import ghl_client
from api.utils.negocios import CATEGORIAS_VISIBLES, SQL_NEGOCIO_PUBLICO, SQL_OFERTA_VIGENTE
from api.utils.urls import require_plain_text, require_safe_url

router = APIRouter()
Tipo = Literal["negocio", "evento", "oferta"]
MAX_GUARDADOS = 500


def _iso(v):
    return v.isoformat() if v else None


# ── Preferencias: de visita o vive aquí ───────────────────────────────────────

class Preferencias(BaseModel):
    modo: Literal["visita", "residente"]
    viaje_desde: Optional[date] = None
    viaje_hasta: Optional[date] = None

    @model_validator(mode="after")
    def _orden(self):
        if self.modo == "residente":
            self.viaje_desde = self.viaje_hasta = None
        if self.viaje_desde and self.viaje_hasta and self.viaje_hasta < self.viaje_desde:
            raise ValueError("la fecha de salida es anterior a la de llegada")
        return self


@router.get("/preferencias", response_model=Optional[Preferencias])
async def ver_preferencias(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    r = await pool.fetchrow(
        "SELECT modo, viaje_desde, viaje_hasta FROM public.consumidor_preferencias WHERE usuario_id = $1", user["id"])
    return Preferencias(**dict(r)) if r else None


@router.put("/preferencias", response_model=Preferencias)
@limiter.limit("30/minute")
async def guardar_preferencias(request: Request, body: Preferencias = Body(...),
                               user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    await pool.execute(
        """INSERT INTO public.consumidor_preferencias (usuario_id, modo, viaje_desde, viaje_hasta)
           VALUES ($1, $2, $3, $4) ON CONFLICT (usuario_id) DO UPDATE
           SET modo = $2, viaje_desde = $3, viaje_hasta = $4, updated_at = now()""",
        user["id"], body.modo, body.viaje_desde, body.viaje_hasta)
    return body


# ── Guardados y plan ──────────────────────────────────────────────────────────

class GuardarIn(BaseModel):
    fecha_plan: Optional[date] = None


# Solo se guarda lo que esa persona puede ver hoy en el sitio.
_EXISTE = {
    "negocio": "SELECT 1 FROM public.tiendas t WHERE t.id = $1 AND t.activo AND (t.en_descubre OR t.categoria = ANY($2::text[]))",
    "evento": "SELECT 1 FROM public.eventos WHERE id = $1 AND activo AND $2::text[] IS NOT NULL",
    "oferta": "SELECT 1 FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id "
              f"WHERE d.id = $1 AND $2::text[] IS NOT NULL AND {SQL_NEGOCIO_PUBLICO} AND {SQL_OFERTA_VIGENTE}",
}


@router.get("/guardados")
async def ver_guardados(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Lo guardado con sus datos. Lo que ya no está publicado se omite; una oferta vencida se marca."""
    async with pool.acquire() as conn:
        filas = await conn.fetch(
            "SELECT tipo, ref_id, fecha_plan, usado_at FROM public.guardados WHERE usuario_id = $1 "
            "ORDER BY fecha_plan NULLS LAST, created_at DESC", user["id"])
        ids = {t: [f["ref_id"] for f in filas if f["tipo"] == t] for t in ("negocio", "evento", "oferta")}
        negocios = {r["id"]: negocio_out(r).model_dump() for r in await conn.fetch(
            f"SELECT {COLS_NEGOCIO} FROM public.tiendas t LEFT JOIN raw.barrios b ON b.id = t.barrio_id "
            "WHERE t.id = ANY($1::int[]) AND t.activo AND (t.en_descubre OR t.categoria = ANY($2::text[]))",
            ids["negocio"], list(CATEGORIAS_VISIBLES))}
        eventos = {r["id"]: dict(r) for r in await conn.fetch(
            "SELECT e.id, e.titulo, e.foto_url, e.fecha_inicio::text AS fecha_inicio, e.url_externo, e.gratuito, "
            "b.nombre AS barrio FROM public.eventos e LEFT JOIN raw.barrios b ON b.id = e.barrio_id "
            "WHERE e.id = ANY($1::int[]) AND e.activo", ids["evento"])}
        ofertas = {r["id"]: {**oferta_out({k: v for k, v in r.items() if k not in ("vigente", "codigo", "cupon", "validado_at")}).model_dump(),
                             "vigente": r["vigente"], "codigo": r["codigo"] if r["vigente"] else None,
                             "cupon": r["cupon"] if r["vigente"] else None, "validado_at": _iso(r["validado_at"])}
                   for r in await conn.fetch(
            f"SELECT {COLS_OFERTA}, d.codigo, ({SQL_OFERTA_VIGENTE}) AS vigente, c.codigo AS cupon, c.validado_at FROM public.deals d "
            "LEFT JOIN public.cupones c ON c.oferta_id = d.id AND c.usuario_id = $2 "
            "JOIN public.tiendas t ON t.id = d.tienda_id LEFT JOIN raw.barrios b ON b.id = COALESCE(d.barrio_id, t.barrio_id) "
            f"WHERE d.id = ANY($1::int[]) AND (d.aprobado_at IS NOT NULL OR d.activo) AND t.activo AND {SQL_NEGOCIO_PUBLICO}", ids["oferta"], user["id"])}
    datos = {"negocio": negocios, "evento": eventos, "oferta": ofertas}
    return [{"tipo": f["tipo"], "id": f["ref_id"], "usado_at": _iso(f["usado_at"]),
             # Un evento va siempre en su fecha actual: si el organizador lo mueve, el plan se mueve con él.
             "fecha_plan": eventos[f["ref_id"]]["fecha_inicio"][:10] if f["tipo"] == "evento" and f["ref_id"] in eventos
             else _iso(f["fecha_plan"]),
             "datos": datos[f["tipo"]][f["ref_id"]]}
            for f in filas if f["ref_id"] in datos[f["tipo"]]]


async def _dar_cupon(conn, oferta_id: int, usuario_id: int) -> None:
    """Un cupón por persona y oferta, para siempre, y solo si el negocio tiene una cuenta que lo pueda validar."""
    for _ in range(5):
        # Sin 0/O ni 1/I: el negocio lo puede escribir a mano.
        codigo = "".join(secrets.choice("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(8))
        listo = await conn.fetchval(
            """WITH n AS (INSERT INTO public.cupones (codigo, oferta_id, usuario_id)
                 SELECT $1, d.id, $3 FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id
                 WHERE d.id = $2 AND t.subido_por IS NOT NULL ON CONFLICT DO NOTHING RETURNING 1)
               SELECT EXISTS (SELECT 1 FROM n) OR NOT EXISTS (SELECT 1 FROM public.cupones WHERE codigo = $1)""",
            codigo, oferta_id, usuario_id)
        if listo:  # creado, ya lo tenía o no aplica; solo se repite si el código chocó con otro
            return


@router.put("/guardados/{tipo}/{ref_id}")
@limiter.limit("60/minute")
async def guardar(request: Request, tipo: Tipo, ref_id: int, body: GuardarIn = Body(default=GuardarIn()),
                  user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    if not await pool.fetchval(_EXISTE[tipo], ref_id, list(CATEGORIAS_VISIBLES)):
        raise HTTPException(status_code=404, detail="Ya no está disponible")
    fecha = body.fecha_plan
    if tipo == "evento":
        fecha = await pool.fetchval("SELECT fecha_inicio::date FROM public.eventos WHERE id = $1", ref_id)
    async with pool.acquire() as conn, conn.transaction():
        # Un guardado a la vez por persona, para que el tope se cumpla. Cambiar uno que ya tiene no cuenta.
        await conn.execute("SELECT 1 FROM public.usuarios WHERE id = $1 FOR NO KEY UPDATE", user["id"])
        # Solo cuenta lo que ve en su lista: lo que se despublicó no lo puede quitar, así que no le resta cupo.
        otros = await conn.fetchval(
            f"""SELECT count(*) FROM public.guardados g WHERE g.usuario_id = $1 AND NOT (g.tipo = $2 AND g.ref_id = $3) AND CASE g.tipo
                  WHEN 'evento' THEN EXISTS (SELECT 1 FROM public.eventos e WHERE e.id = g.ref_id AND e.activo)
                  WHEN 'negocio' THEN EXISTS (SELECT 1 FROM public.tiendas t WHERE t.id = g.ref_id AND t.activo AND {SQL_NEGOCIO_PUBLICO})
                  ELSE EXISTS (SELECT 1 FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id WHERE d.id = g.ref_id
                       AND (d.aprobado_at IS NOT NULL OR d.activo) AND t.activo AND {SQL_NEGOCIO_PUBLICO}) END""",
            user["id"], tipo, ref_id)
        ya = await conn.fetchval("SELECT 1 FROM public.guardados WHERE usuario_id = $1 AND tipo = $2 AND ref_id = $3", user["id"], tipo, ref_id)
        if not ya and otros >= MAX_GUARDADOS:
            raise HTTPException(status_code=409, detail="Llegaste al máximo de guardados. Quita alguno para seguir.")
        await conn.execute(
            "INSERT INTO public.guardados (usuario_id, tipo, ref_id, fecha_plan) VALUES ($1, $2, $3, $4) "
            "ON CONFLICT (usuario_id, tipo, ref_id) DO UPDATE SET fecha_plan = $4", user["id"], tipo, ref_id, fecha)
        if tipo == "oferta":
            await _dar_cupon(conn, ref_id, user["id"])
    return {"tipo": tipo, "id": ref_id, "fecha_plan": _iso(fecha)}


@router.delete("/guardados/{tipo}/{ref_id}", status_code=204)
async def quitar(tipo: Tipo, ref_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    await pool.execute("DELETE FROM public.guardados WHERE usuario_id = $1 AND tipo = $2 AND ref_id = $3",
                       user["id"], tipo, ref_id)


@router.post("/guardados/oferta/{ref_id}/usar")
@limiter.limit("30/minute")
async def usar_oferta(request: Request, ref_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """La persona marca que ya usó la oferta. Es su palabra: el negocio lo ve como «dicen que la usaron»."""
    usado = await pool.fetchval(
        f"""UPDATE public.guardados g SET usado_at = COALESCE(g.usado_at, now())
            FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id
            WHERE g.usuario_id = $1 AND g.tipo = 'oferta' AND g.ref_id = $2 AND d.id = g.ref_id
              AND (g.usado_at IS NOT NULL OR ({SQL_OFERTA_VIGENTE})) RETURNING g.usado_at""", user["id"], ref_id)
    if not usado:
        raise HTTPException(status_code=404, detail="Esta oferta ya no está vigente o no la tienes guardada")
    return {"usado_at": _iso(usado)}


# ── Seguir barrios y negocios ─────────────────────────────────────────────────

TipoSeguido = Literal["barrio", "negocio"]


@router.get("/seguidos")
async def ver_seguidos(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    filas = await pool.fetch(
        """SELECT s.tipo, s.ref_id AS id, COALESCE(b.nombre, t.nombre) AS nombre FROM public.seguidos s
           LEFT JOIN raw.barrios b ON s.tipo = 'barrio' AND b.id = s.ref_id
           LEFT JOIN public.tiendas t ON s.tipo = 'negocio' AND t.id = s.ref_id AND t.activo
           WHERE s.usuario_id = $1 AND COALESCE(b.nombre, t.nombre) IS NOT NULL ORDER BY s.created_at DESC""", user["id"])
    return [dict(f) for f in filas]


@router.put("/seguidos/{tipo}/{ref_id}")
@limiter.limit("60/minute")
async def seguir(request: Request, tipo: TipoSeguido, ref_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    existe = await pool.fetchval("SELECT 1 FROM raw.barrios WHERE id = $1", ref_id) if tipo == "barrio" \
        else await pool.fetchval(_EXISTE["negocio"], ref_id, list(CATEGORIAS_VISIBLES))
    if not existe:
        raise HTTPException(status_code=404, detail="Ya no está disponible")
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("SELECT 1 FROM public.usuarios WHERE id = $1 FOR NO KEY UPDATE", user["id"])  # un cambio a la vez: el tope se cumple
        if await conn.fetchval("SELECT 1 FROM public.seguidos WHERE usuario_id = $1 AND tipo = $2 AND ref_id = $3", user["id"], tipo, ref_id):
            return {"tipo": tipo, "id": ref_id}
        # Solo cuentan los que la persona ve en su lista; un negocio apagado no le quita cupo.
        if await conn.fetchval("""SELECT count(*) FROM public.seguidos s WHERE s.usuario_id = $1 AND (s.tipo = 'barrio'
                                  OR EXISTS (SELECT 1 FROM public.tiendas t WHERE t.id = s.ref_id AND t.activo))""", user["id"]) >= 200:
            raise HTTPException(status_code=409, detail="Sigues demasiados. Deja de seguir alguno para agregar otro.")
        await conn.execute("INSERT INTO public.seguidos (usuario_id, tipo, ref_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
                           user["id"], tipo, ref_id)
    return {"tipo": tipo, "id": ref_id}


@router.delete("/seguidos/{tipo}/{ref_id}", status_code=204)
async def dejar_de_seguir(tipo: TipoSeguido, ref_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    await pool.execute("DELETE FROM public.seguidos WHERE usuario_id = $1 AND tipo = $2 AND ref_id = $3", user["id"], tipo, ref_id)


# ── Precio de mi inmueble frente a la zona ────────────────────────────────────

@router.get("/precio-zona/{listing_id}")
@limiter.limit("30/minute")
async def precio_zona(request: Request, listing_id: str, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Compara el precio que publicó el dueño con inmuebles parecidos PUBLICADOS (no son precios de cierre)."""
    r = await pool.fetchrow(
        """SELECT l.operacion::text AS op, l.precio::bigint AS precio, l.area_m2, l.habitaciones,
                  (SELECT b.id FROM raw.barrios b WHERE l.geom IS NOT NULL AND ST_Contains(b.geometry, l.geom) LIMIT 1) AS por_mapa,
                  (SELECT min(b.id) FROM raw.barrios b WHERE upper(b.nombre) = upper(l.barrio) HAVING count(*) = 1) AS por_nombre
           FROM listing l JOIN owner o ON o.id = l.owner_id
           WHERE l.id::text = $1 AND o.usuario_id = $2 AND l.deleted_at IS NULL""", listing_id, user["id"])
    if not r:
        raise HTTPException(status_code=404, detail="Inmueble no encontrado")
    barrio_id = r["por_mapa"] or r["por_nombre"]
    if not barrio_id or not r["precio"] or r["op"] not in ("venta", "arriendo"):
        return None
    m2 = int(r["area_m2"]) if r["area_m2"] and 10 <= r["area_m2"] <= 2000 else None
    hab = r["habitaciones"] if r["habitaciones"] and 1 <= r["habitaciones"] <= 6 else None
    e = await get_barrio_estimador(barrio_id, tipo_operacion=r["op"], habitaciones=hab, m2=m2)
    e = e if isinstance(e, dict) else e.model_dump() if hasattr(e, "model_dump") else None
    if not e or not e.get("p50"):
        return None
    return {"precio": r["precio"], **{k: e.get(k) for k in ("n", "nivel", "con_banda", "p25", "p50", "p75")}}


# ── Visitas: las que pidió y las que le pidieron a sus inmuebles ──────────────


@router.get("/visitas")
async def mis_visitas(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    filas = await pool.fetch(
        """SELECT v.id::text AS id, v.listing_url, v.fecha_visita, v.estado::text AS estado, v.created_at,
                  a.nombre AS agente, l.id::text AS inmueble_id, l.tipo_inmueble::text AS tipo_inmueble, l.barrio
           FROM visita_solicitud v LEFT JOIN listing l ON l.id::text = v.listing_url
           LEFT JOIN agent a ON a.id = v.agent_id
           WHERE v.usuario_id = $1 AND v.listing_url NOT LIKE 'agente:%'
           ORDER BY COALESCE(v.fecha_visita, v.created_at) DESC LIMIT 50""", user["id"])
    return [{**dict(f), "fecha_visita": _iso(f["fecha_visita"]), "created_at": _iso(f["created_at"])} for f in filas]


@router.get("/visitas-recibidas")
async def visitas_recibidas(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Visitas a los inmuebles que publicó como dueño. Sin datos de contacto del interesado: hoy las
    atiende el agente o el equipo, y quién más puede verlos es una decisión pendiente."""
    filas = await pool.fetch(
        """SELECT v.id::text AS id, v.fecha_visita, v.estado::text AS estado, v.created_at, a.nombre AS agente,
                  l.id::text AS inmueble_id, l.tipo_inmueble::text AS tipo_inmueble, l.barrio
           FROM listing l JOIN owner o ON o.id = l.owner_id AND o.usuario_id = $1
           JOIN visita_solicitud v ON v.listing_url = l.id::text
           LEFT JOIN agent a ON a.id = v.agent_id
           WHERE l.deleted_at IS NULL ORDER BY COALESCE(v.fecha_visita, v.created_at) DESC LIMIT 100""", user["id"])
    return [{**dict(f), "fecha_visita": _iso(f["fecha_visita"]), "created_at": _iso(f["created_at"])} for f in filas]


# ── Mis eventos ───────────────────────────────────────────────────────────────

class EventoEditarIn(BaseModel):
    titulo: str = Field(min_length=3, max_length=200)
    descripcion: Optional[str] = Field(None, max_length=3000)
    fecha_inicio: datetime
    fecha_fin: Optional[datetime] = None
    url_externo: Optional[str] = Field(None, max_length=500)

    _v_t = field_validator("titulo")(require_plain_text(200, required=True))
    _v_d = field_validator("descripcion")(require_plain_text(3000))
    _v_u = field_validator("url_externo")(require_safe_url)

    @model_validator(mode="after")
    def _fechas(self):
        # eventos.fecha_* son hora local sin zona.
        self.fecha_inicio = self.fecha_inicio.replace(tzinfo=None)
        self.fecha_fin = self.fecha_fin.replace(tzinfo=None) if self.fecha_fin else None
        if self.fecha_fin and self.fecha_fin < self.fecha_inicio:
            raise ValueError("el evento termina antes de empezar")
        return self


@router.get("/eventos")
async def mis_eventos(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    filas = await pool.fetch(
        """SELECT e.id, e.titulo, e.descripcion, e.fecha_inicio, e.fecha_fin, e.url_externo, e.motivo_rechazo,
                  CASE WHEN e.apagado_at IS NOT NULL THEN 'cancelado' WHEN e.rechazado_at IS NOT NULL THEN 'rechazado'
                       WHEN NOT e.activo THEN 'en_revision' ELSE 'publicado' END AS estado,
                  (SELECT count(*) FROM public.guardados g WHERE g.tipo = 'evento' AND g.ref_id = e.id) AS guardados,
                  (SELECT count(*) FROM public.user_events u WHERE u.entity_type = 'evento'
                     AND u.entity_id = e.id::text AND u.event_type = 'evento_view') AS clics
           FROM public.eventos e WHERE e.subido_por = $1 ORDER BY e.fecha_inicio DESC LIMIT 50""", user["id"])
    return [{**dict(f), "fecha_inicio": _iso(f["fecha_inicio"]), "fecha_fin": _iso(f["fecha_fin"])} for f in filas]


@router.patch("/eventos/{evento_id}")
@limiter.limit("20/minute")
async def editar_evento(request: Request, evento_id: int, body: EventoEditarIn = Body(...),
                        user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Al cambiarlo vuelve a revisión: lo público siempre lo vio antes el equipo."""
    ok = await pool.fetchval(
        """UPDATE public.eventos SET titulo = $3, descripcion = $4, fecha_inicio = $5, fecha_fin = $6, url_externo = $7,
                  activo = FALSE, rechazado_at = NULL, motivo_rechazo = NULL, updated_at = NOW()
           WHERE id = $1 AND subido_por = $2 AND apagado_at IS NULL RETURNING id""",
        evento_id, user["id"], body.titulo, body.descripcion, body.fecha_inicio, body.fecha_fin, body.url_externo)
    if not ok:
        raise HTTPException(status_code=404, detail="Evento no encontrado o ya cancelado")
    ghl_client.spawn(ghl_client.sync_evento(ok))
    return {"id": ok, "estado": "en_revision"}


@router.post("/eventos/{evento_id}/cancelar")
@limiter.limit("20/minute")
async def cancelar_evento(request: Request, evento_id: int, user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    ok = await pool.fetchval(
        "UPDATE public.eventos SET activo = FALSE, apagado_at = NOW(), cancelado_at = NOW(), updated_at = NOW() "
        "WHERE id = $1 AND subido_por = $2 AND apagado_at IS NULL RETURNING id", evento_id, user["id"])
    if not ok:
        raise HTTPException(status_code=404, detail="Evento no encontrado o ya cancelado")
    ghl_client.spawn(ghl_client.sync_evento(ok))
    return {"id": ok, "estado": "cancelado"}


# ── Mis artículos ─────────────────────────────────────────────────────────────

@router.get("/articulos")
async def mis_articulos(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Los que envió con el correo de su cuenta (POST /comunidad/posts no pide sesión). Exige el correo
    verificado: si no, bastaría registrarse con el correo de otra persona para leer sus borradores."""
    filas = await pool.fetch(
        """SELECT p.id, p.titulo, p.estado, p.created_at FROM public.comunidad_post p
           JOIN public.usuarios u ON u.id = $1 AND u.email_verificado AND lower(u.email) = lower(p.autor_email)
           ORDER BY p.created_at DESC LIMIT 50""", user["id"])
    return [{**dict(f), "created_at": _iso(f["created_at"])} for f in filas]
