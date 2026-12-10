import logging
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator

from api.utils.urls import require_plain_text

from api.consent import exigir_habeas, registrar_consentimiento
from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.services import afiliado_service, embajador_service
from api.utils import ghl_client

logger = logging.getLogger(__name__)
router = APIRouter()


class AplicarAfiliadoIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    email: EmailStr = Field(max_length=254)
    telefono: Optional[str] = Field(None, max_length=30)
    canal: Optional[str] = Field(None, max_length=200)
    _v_nombre = field_validator("nombre")(require_plain_text(120, required=True))
    _v_canal = field_validator("canal")(require_plain_text(200))
    habeas_data: bool = False  # autorización de tratamiento de datos (obligatoria, Ley 1581)
    # Código que el afiliado elige para su link (su nombre/marca). Letras, números y
    # guiones; sin empezar/terminar en guion. Se guarda en minúsculas.
    codigo: str = Field(min_length=3, max_length=30,
                        pattern=r"^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$")


class AplicarOut(BaseModel):
    ok: bool
    aplicacion_id: int
    codigo: str
    mensaje: str


@router.post("/aplicar", response_model=AplicarOut)
@limiter.limit("5/minute")
async def aplicar_afiliado(request: Request, body: AplicarAfiliadoIn = Body(...), pool=Depends(get_pool)):
    exigir_habeas(body.habeas_data)
    await registrar_consentimiento(pool, body.email, 'afiliado')
    # Dedup: mismo correo en las últimas 24 h → devolvemos la misma solicitud y su código
    # (sin duplicar fila ni push a GHL). El afiliado ya tiene cuenta+código de esa aplicación.
    previa = await pool.fetchval(
        "SELECT id FROM public.aplicacion_referidor WHERE lower(email) = $1 AND tipo = 'afiliado' "
        "AND created_at > NOW() - INTERVAL '24 hours' LIMIT 1",
        body.email.lower(),
    )
    if previa:
        codigo = await pool.fetchval(
            "SELECT a.codigo_referido FROM public.afiliados a "
            "JOIN usuarios u ON u.id = a.usuario_id WHERE lower(u.email) = $1",
            body.email.lower(),
        )
        return AplicarOut(ok=True, aplicacion_id=previa, codigo=codigo or "",
                          mensaje="¡Ya tienes tu código! Inicia sesión con tu correo para ver tu panel.")

    try:
        async with pool.acquire() as conn:
            async with conn.transaction():
                aplicacion_id = await conn.fetchval(
                    """
                    INSERT INTO public.aplicacion_referidor (tipo, nombre, email, telefono, canal, estado)
                    VALUES ('afiliado', $1, $2, $3, $4, 'aprobado')
                    RETURNING id
                    """,
                    body.nombre, body.email, body.telefono, body.canal,
                )
                # Auto-aprobar: crea cuenta (passwordless) + fila afiliado con su código.
                res = await afiliado_service.registrar_afiliado(
                    conn, body.nombre, body.email, body.telefono, body.codigo)
    except afiliado_service.CodigoTomado:
        raise HTTPException(status_code=409, detail="Ese código ya está tomado. Elige otro.")
    except Exception:
        logger.exception("Error inesperado en aplicar_afiliado")
        raise HTTPException(status_code=500, detail="Error interno del servidor")

    ghl_client.spawn(ghl_client.sync_referidor(aplicacion_id))  # background, best-effort
    # Auto-aprobado al instante: el correo de confirmación lleva su código y link
    # (no el de "recibimos, te respondemos en 48 h", que ya no aplica).
    from api.services.aplicaciones_service import _APP_URL
    from api.utils.email import notify_referidor_aprobado
    ghl_client.spawn(notify_referidor_aprobado(body.email, body.nombre, "afiliado", res["codigo"], _APP_URL()))

    return AplicarOut(
        ok=True,
        aplicacion_id=aplicacion_id,
        codigo=res["codigo"],
        mensaje="¡Listo! Ya tienes tu código de afiliado. Inicia sesión con tu correo para ver tu panel.",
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


@router.get("/panel")
async def panel(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        data = await afiliado_service.panel_afiliado(conn, user["id"])
    if data is None:
        raise HTTPException(status_code=404, detail="No eres afiliado. Aplica en /afiliado.")
    return data
