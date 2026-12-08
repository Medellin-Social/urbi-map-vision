import logging
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator

from api.utils.urls import require_plain_text

from api.consent import exigir_habeas, registrar_consentimiento
from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.services import embajador_service, embajador_assurance_service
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
    motivacion: Optional[str] = Field(None, max_length=1000)
    _v_nombre = field_validator("nombre")(require_plain_text(120, required=True))
    _v_exp = field_validator("experiencia")(require_plain_text(1000))
    _v_mot = field_validator("motivacion")(require_plain_text(1000))
    habeas_data: bool = False  # autorización de tratamiento de datos (obligatoria, Ley 1581)


class AplicarOut(BaseModel):
    ok: bool
    aplicacion_id: int
    codigo: str
    mensaje: str


@router.post("/aplicar", response_model=AplicarOut)
@limiter.limit("5/minute")
async def aplicar_embajador(request: Request, body: AplicarEmbajadorIn = Body(...), pool=Depends(get_pool)):
    exigir_habeas(body.habeas_data)
    if body.barrio_id is not None and not await pool.fetchval("SELECT 1 FROM raw.barrios WHERE id = $1", body.barrio_id):
        raise HTTPException(status_code=422, detail="barrio_id no existe")
    await registrar_consentimiento(pool, body.email, 'embajador')
    # First-come: si el barrio está libre, se activa al instante con su código.
    try:
        async with pool.acquire() as conn:
            async with conn.transaction():
                aplicacion_id = await conn.fetchval(
                    """
                    INSERT INTO public.aplicacion_referidor
                        (tipo, nombre, email, telefono, barrio_id, experiencia, motivacion, estado)
                    VALUES ('embajador', $1, $2, $3, $4, $5, $6, 'aprobado')
                    RETURNING id
                    """,
                    body.nombre, body.email, body.telefono, body.barrio_id, body.experiencia, body.motivacion,
                )
                res = await embajador_service.registrar_embajador(
                    conn, body.nombre, body.email, body.telefono, body.barrio_id, body.codigo)
    except embajador_service.BarrioTomado:
        raise HTTPException(status_code=409, detail="Ese barrio ya tiene un embajador. Elige otro barrio.")
    except embajador_service.CodigoTomado:
        raise HTTPException(status_code=409, detail="Ese código ya está tomado. Elige otro.")
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception:
        logger.exception("Error inesperado en aplicar_embajador")
        raise HTTPException(status_code=500, detail="Error interno del servidor")

    ghl_client.spawn(ghl_client.sync_referidor(aplicacion_id))  # background, best-effort
    from api.services.aplicaciones_service import _APP_URL
    from api.utils.email import notify_referidor_aprobado
    ghl_client.spawn(notify_referidor_aprobado(body.email, body.nombre, "embajador", res["codigo"], _APP_URL()))

    # Assurance (best-effort, POST-commit): representa el modelo del doc (assessment,
    # requisitos, clearance). Si falla NO rompe el alta — el embajador ya quedó activo.
    try:
        async with pool.acquire() as conn:
            emb_id = await conn.fetchval(
                "SELECT id FROM public.embajadores WHERE usuario_id = $1", res["usuario_id"])
            if emb_id:
                await embajador_assurance_service.crear_assessment(conn, emb_id, roles=["community"])
    except Exception:
        logger.warning("crear_assessment embajador falló (no bloquea el alta)", exc_info=True)

    return AplicarOut(
        ok=True,
        aplicacion_id=aplicacion_id,
        codigo=res["codigo"],
        mensaje="¡Felicidades, ya eres el embajador de tu barrio! Inicia sesión con tu correo para ver tu panel.",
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
            raise HTTPException(status_code=404, detail="No eres embajador. Aplica en /embajador.")
        emb_id = await conn.fetchval("SELECT id FROM public.embajadores WHERE usuario_id = $1", user["id"])
        data["assessment"] = await embajador_assurance_service.panel_assessment(conn, emb_id) if emb_id else None
    return data
