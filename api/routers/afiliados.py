import logging
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator

from api.utils.urls import require_plain_text

from api.consent import exigir_habeas, registrar_consentimiento
from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.services import afiliado_service, aplicaciones_service, embajador_service
from api.utils import ghl_client

logger = logging.getLogger(__name__)
router = APIRouter()


class AplicarAfiliadoIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    email: EmailStr = Field(max_length=254)
    telefono: Optional[str] = Field(None, max_length=30)
    canal: Optional[str] = Field(None, max_length=200)
    # Sector (barrio) donde se mueve. Opcional: quien trabaja en varios sectores lo deja vacío.
    barrio_id: Optional[int] = None
    experiencia: Optional[str] = Field(None, max_length=1000)
    # Lo que el equipo revisa para aprobar: dónde está su audiencia y por qué quiere ser afiliado.
    redes: str = Field(min_length=3, max_length=500)
    motivacion: str = Field(min_length=10, max_length=1000)
    _v_nombre = field_validator("nombre")(require_plain_text(120, required=True))
    _v_canal = field_validator("canal")(require_plain_text(200))
    _v_exp = field_validator("experiencia")(require_plain_text(1000))
    _v_redes = field_validator("redes")(require_plain_text(500, required=True))
    _v_mot = field_validator("motivacion")(require_plain_text(1000, required=True))
    habeas_data: bool = False  # autorización de tratamiento de datos (obligatoria, Ley 1581)
    # Código que PIDE para su link (su nombre/marca). Se respeta al aprobar si sigue libre. Letras,
    # números y guiones; sin empezar/terminar en guion. Se guarda en minúsculas.
    codigo: str = Field(min_length=3, max_length=30,
                        pattern=r"^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$")


class AplicarOut(BaseModel):
    ok: bool
    aplicacion_id: int
    estado: str = "nuevo"          # 'nuevo' = en revisión; 'aprobado' = ya tenía su acceso
    codigo: Optional[str] = None   # siempre None: el código nace cuando el equipo aprueba
    mensaje: str


@router.post("/aplicar", response_model=AplicarOut)
@limiter.limit("5/minute")
async def aplicar_afiliado(request: Request, body: AplicarAfiliadoIn = Body(...), pool=Depends(get_pool)):
    """Solicitud de afiliado. NO activa nada: queda 'nuevo' en la cola de la consola y recién cuando
    alguien del equipo la aprueba se crean la cuenta, el código y el panel."""
    exigir_habeas(body.habeas_data)
    if body.barrio_id is not None and not await pool.fetchval("SELECT 1 FROM raw.barrios WHERE id = $1", body.barrio_id):
        raise HTTPException(status_code=422, detail="El sector elegido no existe.")
    await registrar_consentimiento(pool, body.email, 'afiliado')
    email = body.email.lower()
    # Dedup: una solicitud abierta (o ya aprobada) del mismo correo no se duplica.
    previa = await pool.fetchrow(
        "SELECT id, COALESCE(estado,'nuevo') AS estado FROM public.aplicacion_referidor "
        "WHERE lower(email) = $1 AND tipo = 'afiliado' AND COALESCE(estado,'nuevo') <> 'rechazado' "
        "ORDER BY id DESC LIMIT 1",
        email,
    )
    if previa:
        aprobada = previa["estado"] == "aprobado"
        return AplicarOut(
            ok=True, aplicacion_id=previa["id"], estado=previa["estado"],
            mensaje=("Tu solicitud ya fue aprobada. Inicia sesión con tu correo para ver tu panel." if aprobada
                     else "Ya tenemos tu solicitud y la estamos revisando. Te avisamos por correo."))

    codigo = body.codigo.strip().lower()
    async with pool.acquire() as conn:
        if not await embajador_service._codigo_libre(conn, codigo):  # único entre afiliados y embajadores
            raise HTTPException(status_code=409, detail="Ese código ya está tomado. Elige otro.")
    try:
        aplicacion_id = await pool.fetchval(
            """
            INSERT INTO public.aplicacion_referidor
                (tipo, nombre, email, telefono, canal, barrio_id, redes, experiencia, motivacion, codigo_solicitado, estado)
            VALUES ('afiliado', $1, $2, $3, $4, $5, $6, $7, $8, $9, 'nuevo')
            RETURNING id
            """,
            body.nombre, body.email, body.telefono, body.canal, body.barrio_id, body.redes, body.experiencia,
            body.motivacion, codigo,
        )
    except Exception:
        logger.exception("Error inesperado en aplicar_afiliado")
        raise HTTPException(status_code=500, detail="Error interno del servidor")

    ghl_client.spawn(ghl_client.sync_referidor(aplicacion_id))  # background, best-effort
    from api.utils.email import notify_aplicante_recibida
    ghl_client.spawn(notify_aplicante_recibida(body.email, body.nombre, "afiliados"))

    return AplicarOut(
        ok=True,
        aplicacion_id=aplicacion_id,
        estado="nuevo",
        mensaje="¡Recibimos tu solicitud! Nuestro equipo la revisa y te avisa por correo en máximo 2 días hábiles. "
                "Cuando la aprobemos recibirás tu código y el acceso a tu panel.",
    )


class AtribuirIn(BaseModel):
    codigo: str = Field(min_length=1, max_length=60)
    manual: bool = False  # True = el usuario escribió el código en un form de pago


@router.post("/atribuir")
@limiter.limit("20/minute")
async def atribuir(request: Request, body: AtribuirIn = Body(...),
                   user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    """Atribuye un código al usuario actual. Dos caminos:
    - pasivo (manual=False): el front lo llama tras login cuando hay un `?ref=` guardado.
    - explícito (manual=True): el usuario escribió el código en un form de pago.
    Responde siempre 200 con el resultado (el front limpia la cookie sin importar el motivo)."""
    async with pool.acquire() as conn:
        res = await afiliado_service.atribuir_referido(conn, body.codigo, user["id"], manual=body.manual)
        # El código puede ser de un afiliado O de un embajador — mismo campo en el front.
        # Si no resolvió como afiliado, probamos embajador.
        if not res["attributed"] and res["reason"] == "codigo_invalido":
            res = await embajador_service.atribuir_directo(conn, body.codigo, user["id"], manual=body.manual)
    return res


async def _detalle_sin_panel(pool, user: dict, tipo: str) -> str:
    """Por qué no hay panel: en revisión, rechazada o nunca aplicó."""
    sol = await aplicaciones_service.estado_solicitud(pool, user["email"], tipo)
    if sol and sol["estado"] in ("nuevo", "revisando"):
        return "Tu solicitud está en revisión. Te avisamos por correo cuando la aprobemos."
    if sol and sol["estado"] == "rechazado":
        return "Tu solicitud no fue aprobada" + (f": {sol['motivo']}" if sol["motivo"] else ".")
    return "No eres afiliado. Aplica en /afiliado."


@router.get("/panel")
async def panel(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        data = await afiliado_service.panel_afiliado(conn, user["id"])
    if data is None:
        raise HTTPException(status_code=404, detail=await _detalle_sin_panel(pool, user, "afiliado"))
    return data
