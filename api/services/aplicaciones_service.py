"""G11: revisión admin de aplicaciones (embajador/afiliado/pasantía) y posts de comunidad.

Afiliados y embajadores NO se activan solos: aplican (redes, motivo, y el barrio si es embajador),
la solicitud queda 'nuevo' en esta cola y recién cuando alguien del equipo la aprueba se crean la
cuenta, el código y el panel (`aprobar_referidor`)."""
import logging
import os
import secrets
from typing import Optional

from fastapi import HTTPException

from api.services import afiliado_service, embajador_assurance_service, embajador_service
from api.utils import email as email_mod
from api.utils.ghl_client import spawn

logger = logging.getLogger(__name__)
_APP_URL = lambda: os.getenv("APP_URL", "https://medellin.social")  # noqa: E731
_ALFABETO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sin 0/O/1/I/L
_PREFIJO = {"embajador": "EMB", "afiliado": "AFI"}


def _codigo(tipo: str) -> str:
    return f"{_PREFIJO[tipo]}-" + "".join(secrets.choice(_ALFABETO) for _ in range(6))


async def listar(pool, tipo: str | None, estado: str | None, limit: int = 100) -> list[dict]:
    """Cola unificada. Los estados 'nuevo'/NULL son pendientes."""
    rows = await pool.fetch(
        """
        SELECT * FROM (
          SELECT 'referidor'::text AS fuente, a.id, a.tipo, a.nombre, a.email, a.telefono, a.canal AS detalle,
                 a.barrio_id, b.nombre AS barrio, COALESCE(a.estado,'nuevo') AS estado, a.codigo, a.motivo,
                 a.redes, a.experiencia, a.motivacion, a.codigo_solicitado, a.created_at
          FROM public.aplicacion_referidor a
          LEFT JOIN raw.barrios b ON b.id = a.barrio_id
          UNION ALL
          SELECT 'pasantia', id, 'pasante', nombre, email, telefono,
                 ruta_interes || ' · ' || programa_semestre, NULL, NULL, COALESCE(estado,'nuevo'), NULL, motivo,
                 NULL, NULL, NULL, NULL, created_at
          FROM public.aplicaciones_pasantia
        ) a
        WHERE ($1::text IS NULL OR a.tipo = $1) AND ($2::text IS NULL OR a.estado = $2)
        ORDER BY created_at DESC LIMIT $3
        """,
        tipo, estado, limit,
    )
    return [dict(r, created_at=r["created_at"].isoformat() if r["created_at"] else None) for r in rows]


async def estado_solicitud(pool, email: str, tipo: str) -> Optional[dict]:
    """Última solicitud de ese correo para ese programa (None si nunca aplicó). Lo usan los paneles
    para decir «tu solicitud está en revisión» en vez de «aplica» a quien ya aplicó."""
    row = await pool.fetchrow(
        "SELECT COALESCE(estado,'nuevo') AS estado, motivo FROM public.aplicacion_referidor "
        "WHERE lower(email) = lower($1) AND tipo = $2 ORDER BY id DESC LIMIT 1",
        email, tipo)
    return dict(row) if row else None


async def _crear_perfil(conn, app) -> dict:
    """Crea la cuenta (si no existía), el perfil y el código. Devuelve {usuario_id, codigo, nuevo}.

    Prueba primero el código que pidió el aplicante; si ya lo tomó alguien, genera uno. Cada intento
    va en su propio savepoint: un choque de código no tumba la aprobación entera."""
    tipo = app["tipo"]
    intentos = []
    if app["codigo_solicitado"]:
        intentos.append(app["codigo_solicitado"].strip().lower())
    intentos += [_codigo(tipo).lower() for _ in range(5)]
    for codigo in intentos:
        try:
            async with conn.transaction():
                if tipo == "embajador":
                    return await embajador_service.registrar_embajador(
                        conn, app["nombre"], app["email"], app["telefono"], app["barrio_id"], codigo)
                return await afiliado_service.registrar_afiliado(
                    conn, app["nombre"], app["email"], app["telefono"], codigo)
        except (embajador_service.CodigoTomado, afiliado_service.CodigoTomado):
            continue
        except embajador_service.BarrioTomado:
            raise HTTPException(409, "Ese barrio ya tiene un embajador activo. Rechaza esta solicitud o desactiva al actual.")
        except ValueError as e:
            raise HTTPException(422, str(e))
    raise HTTPException(409, "No se pudo asignar un código libre; reintenta")


async def aprobar_referidor(pool, app_id: int, admin_email: str) -> dict:
    app = await pool.fetchrow("SELECT * FROM public.aplicacion_referidor WHERE id=$1", app_id)
    if not app:
        raise HTTPException(404, "Aplicación no encontrada")
    if app["estado"] == "aprobado":  # idempotente: no regenera el código
        return {"id": app_id, "estado": "aprobado", "codigo": app["codigo"]}
    if app["estado"] == "rechazado":
        raise HTTPException(409, "La aplicación ya fue rechazada")
    async with pool.acquire() as conn:
        async with conn.transaction():
            # Bloquea la fila: dos personas aprobando a la vez no crean dos perfiles.
            app = await conn.fetchrow("SELECT * FROM public.aplicacion_referidor WHERE id=$1 FOR UPDATE", app_id)
            if app["estado"] == "aprobado":
                return {"id": app_id, "estado": "aprobado", "codigo": app["codigo"]}
            if app["estado"] == "rechazado":
                raise HTTPException(409, "La aplicación ya fue rechazada")
            res = await _crear_perfil(conn, app)
            await conn.execute(
                "UPDATE public.programa_terminos_aceptacion SET usuario_id = $1 "
                "WHERE lower(email) = lower($2) AND programa = $3 AND usuario_id IS NULL",
                res["usuario_id"], app["email"], app["tipo"])
            await conn.execute(
                "UPDATE public.aplicacion_referidor SET estado='aprobado', codigo=$2, revisado_at=NOW(), "
                "revisado_por=$3 WHERE id=$1",
                app_id, res["codigo"], admin_email)
    if app["tipo"] == "embajador" and res.get("nuevo"):
        # Assessment de la guía del embajador (best-effort, post-commit): si falla no deshace la aprobación.
        try:
            async with pool.acquire() as conn:
                emb_id = await conn.fetchval("SELECT id FROM public.embajadores WHERE usuario_id = $1", res["usuario_id"])
                if emb_id:
                    await embajador_assurance_service.crear_assessment(conn, emb_id, roles=["community"])
        except Exception:
            logger.warning("crear_assessment embajador falló (no bloquea la aprobación)", exc_info=True)
    spawn(email_mod.notify_referidor_aprobado(app["email"], app["nombre"], app["tipo"], res["codigo"], _APP_URL()))
    return {"id": app_id, "estado": "aprobado", "codigo": res["codigo"]}


async def rechazar_referidor(pool, app_id: int, motivo: str, admin_email: str) -> dict:
    app = await pool.fetchrow("SELECT * FROM public.aplicacion_referidor WHERE id=$1", app_id)
    if not app:
        raise HTTPException(404, "Aplicación no encontrada")
    if app["estado"] == "aprobado":
        raise HTTPException(409, "La aplicación ya fue aprobada")
    await pool.execute(
        "UPDATE public.aplicacion_referidor SET estado='rechazado', motivo=$2, revisado_at=NOW(), revisado_por=$3 WHERE id=$1",
        app_id, motivo, admin_email)
    spawn(email_mod.notify_aplicante_rechazada(app["email"], app["nombre"], app["tipo"], motivo))
    return {"id": app_id, "estado": "rechazado"}


async def resolver_pasantia(pool, app_id: int, estado: str, motivo: str | None, admin_email: str) -> dict:
    app = await pool.fetchrow("SELECT * FROM public.aplicaciones_pasantia WHERE id=$1", app_id)
    if not app:
        raise HTTPException(404, "Aplicación no encontrada")
    if app["estado"] in ("aprobado", "rechazado") and app["estado"] != estado:
        raise HTTPException(409, f"La aplicación ya está {app['estado']}")
    await pool.execute(
        "UPDATE public.aplicaciones_pasantia SET estado=$2, motivo=$3, revisado_at=NOW(), revisado_por=$4 WHERE id=$1",
        app_id, estado, motivo, admin_email)
    if app["estado"] != estado:
        if estado == "aprobado":
            spawn(email_mod.notify_pasante_aprobado(app["email"], app["nombre"], app["ruta_interes"]))
        elif estado == "rechazado":
            spawn(email_mod.notify_aplicante_rechazada(app["email"], app["nombre"], "pasantías", motivo or ""))
    return {"id": app_id, "estado": estado}
