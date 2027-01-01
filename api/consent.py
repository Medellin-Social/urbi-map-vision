"""Consentimiento de habeas data para formularios sin cuenta (Ley 1581/2012, G4)."""
from fastapi import HTTPException

from api.legal import HABEAS_DATA_VERSION, TERMINOS_PROGRAMA_VERSION

_MSG = "Debes aceptar la Política de Tratamiento de Datos para continuar."
_MSG_TERMINOS = "Debes aceptar los términos del programa para continuar."


def exigir_habeas(aceptado: bool) -> None:
    if not aceptado:
        raise HTTPException(status_code=422, detail=_MSG)


def exigir_terminos_programa(aceptado: bool) -> None:
    if not aceptado:
        raise HTTPException(status_code=422, detail=_MSG_TERMINOS)


async def registrar_terminos_programa(pool, email: str, programa: str, ip: str | None = None,
                                      user_agent: str | None = None) -> None:
    """Prueba de que aceptó los términos del programa (versión, fecha, IP y navegador). Una vez por
    correo, programa y versión. A diferencia del habeas data NO es best-effort: sin la prueba no hay
    solicitud, así que un fallo sube como error."""
    await pool.execute(
        "INSERT INTO public.programa_terminos_aceptacion (email, programa, version, ip, user_agent) "
        "VALUES ($1, $2, $3, $4, $5) ON CONFLICT (lower(email), programa, version) DO NOTHING",
        email.strip().lower(), programa, TERMINOS_PROGRAMA_VERSION, (ip or None),
        (user_agent or "")[:300] or None,
    )


async def registrar_consentimiento(pool, email: str | None, origen: str) -> None:
    """Deja prueba de la autorización. Nunca rompe el formulario: si falla, se loguea."""
    if not email:
        return
    try:
        await pool.execute(
            "INSERT INTO public.consentimiento_datos (email, origen, version) VALUES ($1, $2, $3)",
            email.strip().lower(), origen, HABEAS_DATA_VERSION,
        )
    except Exception:
        import logging
        logging.getLogger(__name__).exception("No se pudo registrar el consentimiento (%s)", origen)
