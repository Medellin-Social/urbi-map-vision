import logging
from typing import Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator

from api.utils.urls import require_plain_text

from api.consent import (
    exigir_habeas, exigir_terminos_programa, registrar_consentimiento, registrar_terminos_programa,
)
from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import client_ip, limiter
from api.services import (
    aplicaciones_service, embajador_assurance_service, embajador_service, referido_comun, referido_perfil,
)
from api.utils import ghl_client

logger = logging.getLogger(__name__)
router = APIRouter()


class AplicarEmbajadorIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    email: EmailStr = Field(max_length=254)
    telefono: Optional[str] = Field(None, max_length=30)
    barrio_id: int
    codigo: str = Field(min_length=3, max_length=30,
                        pattern=r"^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$")
    experiencia: Optional[str] = Field(None, max_length=1000)
    # Lo que el equipo revisa para aprobar: sus redes/perfiles y por qué quiere ser embajador de ese barrio.
    redes: str = Field(min_length=3, max_length=500)
    motivacion: str = Field(min_length=10, max_length=1000)
    _v_nombre = field_validator("nombre")(require_plain_text(120, required=True))
    _v_exp = field_validator("experiencia")(require_plain_text(1000))
    _v_redes = field_validator("redes")(require_plain_text(500, required=True))
    _v_mot = field_validator("motivacion")(require_plain_text(1000, required=True))
    habeas_data: bool = False  # autorización de tratamiento de datos (obligatoria, Ley 1581)
    acepta_terminos: bool = False  # términos del programa de embajadores (obligatorio; queda con versión, IP y fecha)


class AplicarOut(BaseModel):
    ok: bool
    aplicacion_id: int
    estado: str = "nuevo"          # 'nuevo' = en revisión; 'aprobado' = ya tenía su acceso
    codigo: Optional[str] = None   # siempre None: el código nace cuando el equipo aprueba
    mensaje: str


@router.post("/aplicar", response_model=AplicarOut)
@limiter.limit("5/minute")
async def aplicar_embajador(request: Request, body: AplicarEmbajadorIn = Body(...), pool=Depends(get_pool)):
    """Solicitud de embajador de un barrio. NO activa nada: queda 'nuevo' en la cola de la consola y
    recién cuando alguien del equipo la aprueba se crean la cuenta, el código y el panel."""
    exigir_habeas(body.habeas_data)
    exigir_terminos_programa(body.acepta_terminos)
    if body.barrio_id is not None and not await pool.fetchval("SELECT 1 FROM raw.barrios WHERE id = $1", body.barrio_id):
        raise HTTPException(status_code=422, detail="barrio_id no existe")
    await registrar_consentimiento(pool, body.email, 'embajador')
    email = body.email.lower()
    previa = await pool.fetchrow(
        "SELECT id, COALESCE(estado,'nuevo') AS estado FROM public.aplicacion_referidor "
        "WHERE lower(email) = $1 AND tipo = 'embajador' AND COALESCE(estado,'nuevo') <> 'rechazado' "
        "ORDER BY id DESC LIMIT 1",
        email,
    )
    if previa:
        aprobada = previa["estado"] == "aprobado"
        return AplicarOut(
            ok=True, aplicacion_id=previa["id"], estado=previa["estado"],
            mensaje=("Tu solicitud ya fue aprobada. Inicia sesión con tu correo para ver tu panel." if aprobada
                     else "Ya tenemos tu solicitud y la estamos revisando. Te avisamos por correo."))

    # Un embajador por barrio: si ya hay uno activo no se recibe otra solicitud para ese barrio.
    if await pool.fetchval("SELECT 1 FROM public.embajadores WHERE barrio_id = $1 AND activo", body.barrio_id):
        raise HTTPException(status_code=409, detail="Ese barrio ya tiene un embajador. Elige otro barrio.")
    codigo = body.codigo.strip().lower()
    if referido_comun.codigo_reservado(codigo):
        raise HTTPException(status_code=409, detail="Ese código no está disponible. Elige otro.")
    async with pool.acquire() as conn:
        if not await embajador_service._codigo_libre(conn, codigo):  # único entre afiliados y embajadores
            raise HTTPException(status_code=409, detail="Ese código ya está tomado. Elige otro.")
    # Sin la prueba de que aceptó los términos no hay solicitud (no es best-effort como el habeas data).
    await registrar_terminos_programa(pool, body.email, 'embajador', client_ip(request),
                                      request.headers.get("user-agent"))
    try:
        aplicacion_id = await pool.fetchval(
            """
            INSERT INTO public.aplicacion_referidor
                (tipo, nombre, email, telefono, barrio_id, redes, experiencia, motivacion, codigo_solicitado, estado)
            VALUES ('embajador', $1, $2, $3, $4, $5, $6, $7, $8, 'nuevo')
            RETURNING id
            """,
            body.nombre, body.email, body.telefono, body.barrio_id, body.redes, body.experiencia,
            body.motivacion, codigo,
        )
    except Exception:
        logger.exception("Error inesperado en aplicar_embajador")
        raise HTTPException(status_code=500, detail="Error interno del servidor")

    ghl_client.spawn(ghl_client.sync_referidor(aplicacion_id))  # background, best-effort
    from api.utils.email import notify_aplicante_recibida
    ghl_client.spawn(notify_aplicante_recibida(body.email, body.nombre, "embajadores de barrio"))

    return AplicarOut(
        ok=True,
        aplicacion_id=aplicacion_id,
        estado="nuevo",
        mensaje="¡Recibimos tu solicitud! Nuestro equipo la revisa y te avisa por correo en máximo 2 días hábiles. "
                "Cuando la aprobemos recibirás tu código y el acceso a tu panel de embajador.",
    )


@router.get("/barrios-ocupados")
async def barrios_ocupados(pool=Depends(get_pool)):
    """Público: barrios que ya tienen embajador activo → el form los marca como ocupados
    (first-come: no dejar aplicar a un barrio tomado)."""
    rows = await pool.fetch(
        "SELECT barrio_id FROM public.embajadores WHERE activo AND barrio_id IS NOT NULL")
    return {"barrio_ids": [r["barrio_id"] for r in rows]}


@router.get("/panel")
async def panel(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        data = await embajador_service.panel_embajador(conn, user["id"])
        if data is None:
            sol = await aplicaciones_service.estado_solicitud(pool, user["email"], "embajador")
            if sol and sol["estado"] in ("nuevo", "revisando"):
                detalle = "Tu solicitud está en revisión. Te avisamos por correo cuando la aprobemos."
            elif sol and sol["estado"] == "rechazado":
                detalle = "Tu solicitud no fue aprobada" + (f": {sol['motivo']}" if sol["motivo"] else ".")
            else:
                detalle = "No eres embajador. Aplica en /embajador."
            raise HTTPException(status_code=404, detail=detalle)
        emb_id = await conn.fetchval("SELECT id FROM public.embajadores WHERE usuario_id = $1", user["id"])
        data["assessment"] = await embajador_assurance_service.panel_assessment(conn, emb_id) if emb_id else None
    return data


# ── Prospectos: negocios del barrio que todavía no tienen dueño en la plataforma ──

class ProspectoIn(BaseModel):
    estado: Optional[Literal["contactado", "interesado", "no_quiere"]] = None   # None = volver a «por contactar»
    nota: Optional[str] = Field(None, max_length=200)

    _v_n = field_validator("nota")(require_plain_text(200))


async def _barrio_embajador(pool, user_id: int) -> int:
    b = await pool.fetchval("SELECT barrio_id FROM public.embajadores WHERE usuario_id = $1 AND activo AND barrio_id IS NOT NULL", user_id)
    if not b:
        raise HTTPException(status_code=404, detail="No tienes un barrio asignado")
    return b


@router.get("/panel/prospectos")
async def prospectos(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Negocios del barrio con teléfono y sin dueño registrado. El teléfono es el que publica el propio negocio."""
    barrio_id = await _barrio_embajador(pool, user["id"])
    filas = await pool.fetch(
        # Hasta 500 por estado: los ya marcados nunca tapan a los que faltan por contactar.
        """SELECT id, nombre, categoria, direccion, telefono, whatsapp, estado, nota, updated_at FROM (
             SELECT t.id, t.nombre, t.categoria, t.direccion, t.telefono, t.whatsapp, p.estado, p.nota, p.updated_at::text AS updated_at,
                    row_number() OVER (PARTITION BY p.estado ORDER BY t.nombre, t.id) AS n
             FROM public.tiendas t LEFT JOIN public.prospectos p ON p.tienda_id = t.id AND p.usuario_id = $2
             WHERE t.barrio_id = $1 AND t.activo AND t.subido_por IS NULL AND COALESCE(t.telefono, t.whatsapp) IS NOT NULL) x
           WHERE n <= 500
           ORDER BY (estado IS NULL), array_position(ARRAY['interesado', 'contactado', 'no_quiere']::text[], estado::text), nombre, id""",
        barrio_id, user["id"])
    return [dict(f) for f in filas]


@router.put("/panel/prospectos/{tienda_id}")
@limiter.limit("60/minute")
async def marcar_prospecto(request: Request, tienda_id: int, body: ProspectoIn = Body(...),
                           user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    barrio_id = await _barrio_embajador(pool, user["id"])
    if not await pool.fetchval("SELECT 1 FROM public.tiendas WHERE id = $1 AND barrio_id = $2 AND activo AND subido_por IS NULL "
                               "AND COALESCE(telefono, whatsapp) IS NOT NULL", tienda_id, barrio_id):
        raise HTTPException(status_code=404, detail="Ese negocio ya no está en tu lista")
    if body.estado is None:
        await pool.execute("DELETE FROM public.prospectos WHERE usuario_id = $1 AND tienda_id = $2", user["id"], tienda_id)
    else:
        await pool.execute(
            "INSERT INTO public.prospectos (usuario_id, tienda_id, estado, nota) VALUES ($1, $2, $3, $4) "
            "ON CONFLICT (usuario_id, tienda_id) DO UPDATE SET estado = $3, nota = $4, updated_at = now()",
            user["id"], tienda_id, body.estado, body.nota)
    return {"id": tienda_id, "estado": body.estado, "nota": body.nota}


@router.get("/panel/perfil")
async def perfil(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Perfil editable del embajador. Foto, bio y video salen en la página pública de su barrio."""
    async with pool.acquire() as conn:
        data = await referido_perfil.leer(conn, "embajador", user["id"])
    if data is None:
        raise HTTPException(status_code=404, detail="No eres embajador. Aplica en /embajador.")
    return data


@router.put("/panel/perfil")
@limiter.limit("20/minute")
async def guardar_perfil(request: Request, body: referido_perfil.PerfilEmbajadorIn = Body(...),
                         user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        data = await referido_perfil.guardar(conn, "embajador", user["id"], body.model_dump())
    if data is None:
        raise HTTPException(status_code=404, detail="No eres embajador. Aplica en /embajador.")
    return data
