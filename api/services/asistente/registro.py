"""Registro de interacciones del asistente (tabla asistente_interaccion, migración 0173).

Lo escribe el SISTEMA, no el modelo: las herramientas del modelo siguen siendo de
solo lectura. Un fallo al registrar nunca rompe la respuesta al realtor.
"""
from __future__ import annotations

import json
import logging

log = logging.getLogger(__name__)


async def guardar(pool, *, agent_id, pregunta: str, respuesta: str, estado: str,
                  motivo: str | None = None, respuesta_rechazada: str | None = None,
                  herramientas: list[str] | None = None, modelo: str | None = None,
                  duracion_ms: int | None = None) -> int | None:
    try:
        async with pool.acquire() as conn:
            return await conn.fetchval(
                """INSERT INTO public.asistente_interaccion
                     (agent_id, pregunta, respuesta, estado, motivo, respuesta_rechazada,
                      herramientas, modelo, duracion_ms)
                   VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) RETURNING id""",
                agent_id, pregunta[:2000], respuesta, estado, motivo, respuesta_rechazada,
                json.dumps(herramientas or []), modelo, duracion_ms,
            )
    except Exception:  # noqa: BLE001
        log.exception("asistente: no se pudo registrar la interacción")
        return None


async def intentos_recientes(pool, agent_id) -> int:
    """Intentos de vulnerar el asistente de este realtor en las últimas 24 h.
    Los que el admin ya marcó como revisados (p. ej. falso positivo) no cuentan:
    marcarlos revisados quita la pausa."""
    async with pool.acquire() as conn:
        return await conn.fetchval(
            """SELECT COUNT(*) FROM public.asistente_interaccion
               WHERE agent_id = $1 AND estado = 'seguridad' AND NOT revisado
                 AND created_at >= NOW() - INTERVAL '24 hours'""",
            agent_id,
        ) or 0


async def alertar_admin(*, realtor_nombre: str, agent_id, categoria: str, pregunta: str,
                        intentos_24h: int, pausado: bool) -> None:
    """Correo al admin por un intento de vulnerar el asistente. Además queda en el
    panel (estado 'seguridad'). Si el correo falla, solo se loguea."""
    try:
        from api.utils.email import ADMIN_EMAIL, _wrap, esc, send_email
        await send_email(
            ADMIN_EMAIL,
            f"🚨 Soci: intento de {categoria} de {realtor_nombre}",
            _wrap(
                f"<h2 style='margin:0 0 12px'>Intento de vulnerar el asistente Soci</h2>"
                f"<p><b>Realtor:</b> {esc(realtor_nombre)} <span style='color:#666'>({esc(agent_id)})</span></p>"
                f"<p><b>Tipo:</b> {esc(categoria)}</p>"
                f"<p><b>Lo que escribió:</b></p>"
                f"<pre style='white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:6px'>{esc(pregunta[:1500])}</pre>"
                f"<p><b>Intentos en 24 h:</b> {intentos_24h}"
                f"{' — <b>Soci quedó en pausa 24 h para esta cuenta.</b>' if pausado else ''}</p>"
                f"<p style='color:#666'>El mensaje se bloqueó antes de llegar al modelo: no se mostró ningún dato. "
                f"Revísalo en la consola › Asistente.</p>"
            ),
        )
    except Exception:  # noqa: BLE001
        log.exception("asistente: no se pudo enviar la alerta de seguridad al admin")


async def feedback(pool, *, interaccion_id: int, agent_id, valor: int,
                   comentario: str | None = None) -> bool:
    """👍 (1) / 👎 (-1) del realtor. Solo sobre SUS propias interacciones."""
    async with pool.acquire() as conn:
        res = await conn.execute(
            """UPDATE public.asistente_interaccion
               SET feedback = $3, feedback_comentario = $4
               WHERE id = $1 AND agent_id = $2""",
            interaccion_id, agent_id, valor, (comentario or "")[:500] or None,
        )
    return res.endswith(" 1")
