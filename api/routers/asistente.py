"""Asistente del realtor (modelo open source local vía Ollama).

Montado SOLO si ASISTENTE_HABILITADO=1 (ver main.py): mientras se prueba en local
no existe en DEV/PROD.

Realtor (/api/v1/realtor/asistente):
- GET  /avisos              → recordatorios por reglas fijas (sin LLM): la campanita.
- POST /chat                → conversación; el cliente manda el historial (sin estado aquí).
- POST /chat/{id}/feedback  → 👍/👎 del realtor sobre una respuesta.

Admin (/api/v1/admin/asistente):
- GET   /                   → interacciones (por defecto: las que salieron mal y sin revisar).
- PATCH /{id}               → marcar revisada.

OJO: sin `from __future__ import annotations` en este archivo. Con el decorador de
slowapi (@limiter.limit) las anotaciones quedan como texto y FastAPI no resuelve
`body: ChatRequest` → lo toma como query param y /chat responde 422.
"""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from api.db import get_pool
from api.dependencies import get_current_user
from api.limiter import limiter
from api.routers.admin import require_admin
from api.routers.realtor import _agent_del_usuario
from api.services.asistente import agente, llm, registro
from api.services.asistente.herramientas import Realtor, avisos

router = APIRouter()
admin_router = APIRouter()


async def _realtor(user: dict, pool) -> Realtor:
    a = await _agent_del_usuario(user, pool)
    return Realtor(agent_id=a.id, usuario_id=user.get("id"), nombre=a.nombre or "")


class Mensaje(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class ChatRequest(BaseModel):
    mensajes: list[Mensaje] = Field(min_length=1, max_length=30)


class FeedbackRequest(BaseModel):
    valor: Literal[-1, 1]
    comentario: str | None = Field(default=None, max_length=500)


@router.get("/avisos")
async def get_avisos(user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    r = await _realtor(user, pool)
    return {"avisos": await avisos(pool, r)}


@router.post("/chat")
@limiter.limit("20/minute")
async def chat(request: Request, body: ChatRequest,
               user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    if body.mensajes[-1].role != "user":
        raise HTTPException(status_code=400, detail="El último mensaje debe ser del realtor")
    r = await _realtor(user, pool)
    try:
        return await agente.responder(pool, r, [m.model_dump() for m in body.mensajes])
    except llm.LLMNoDisponible as e:
        raise HTTPException(status_code=503, detail=f"El asistente no está disponible: {e}")


@router.post("/chat/{interaccion_id}/feedback")
async def dar_feedback(interaccion_id: int, body: FeedbackRequest,
                       user: dict = Depends(get_current_user), pool=Depends(get_pool)):
    r = await _realtor(user, pool)
    ok = await registro.feedback(pool, interaccion_id=interaccion_id, agent_id=r.agent_id,
                                 valor=body.valor, comentario=body.comentario)
    if not ok:
        raise HTTPException(status_code=404, detail="Respuesta no encontrada")
    return {"ok": True}


# ─────────────────────────────── admin ───────────────────────────────

# Lo que el admin debe mirar: fallas del asistente, intentos de seguridad y 👎.
# (pide_cambio / fuera_de_alcance son señal de producto, no problemas → filtro "todas".)
_POR_REVISAR = ("NOT {p}revisado AND ({p}estado IN ('no_sabe', 'no_verificada', 'error', 'seguridad', 'pausado') "
                "OR {p}feedback = -1)")


@admin_router.get("")
async def listar(
    filtro: Literal["pendientes", "seguridad", "todas"] = Query("pendientes"),
    limite: int = Query(100, ge=1, le=500),
    admin: dict = Depends(require_admin),
):
    pool = get_pool()
    where = {
        "pendientes": "WHERE " + _POR_REVISAR.format(p="i."),
        "seguridad": "WHERE i.estado IN ('seguridad', 'pausado')",
        "todas": "",
    }[filtro]
    async with pool.acquire() as conn:
        rows = await conn.fetch(f"""
            SELECT i.id, i.created_at, a.nombre AS realtor, a.email AS realtor_email,
                   i.pregunta, i.respuesta, i.estado,
                   i.motivo, i.respuesta_rechazada, i.herramientas, i.modelo, i.duracion_ms,
                   i.feedback, i.feedback_comentario, i.revisado
            FROM public.asistente_interaccion i
            JOIN public.agent a ON a.id = i.agent_id
            {where}
            ORDER BY (i.estado IN ('seguridad', 'pausado')) DESC, i.created_at DESC
            LIMIT $1
        """, limite)
        resumen = await conn.fetchrow(f"""
            SELECT COUNT(*) AS total,
                   COUNT(*) FILTER (WHERE estado = 'ok') AS ok,
                   COUNT(*) FILTER (WHERE estado = 'no_sabe') AS no_sabe,
                   COUNT(*) FILTER (WHERE estado = 'no_verificada') AS no_verificada,
                   COUNT(*) FILTER (WHERE estado = 'pide_cambio') AS pide_cambio,
                   COUNT(*) FILTER (WHERE estado = 'fuera_de_alcance') AS fuera_de_alcance,
                   COUNT(*) FILTER (WHERE estado = 'error') AS error,
                   COUNT(*) FILTER (WHERE estado IN ('seguridad', 'pausado')) AS seguridad,
                   COUNT(*) FILTER (WHERE feedback = -1) AS feedback_negativo,
                   COUNT(*) FILTER (WHERE {_POR_REVISAR.format(p='')}) AS por_revisar,
                   ROUND(AVG(duracion_ms) FILTER (WHERE estado IN ('ok', 'no_sabe', 'no_verificada'))) AS ms_promedio
            FROM public.asistente_interaccion
            WHERE created_at >= NOW() - INTERVAL '30 days'
        """)
    return {
        "resumen_30d": dict(resumen),
        "items": [{**dict(x), "created_at": x["created_at"].isoformat()} for x in rows],
    }


@admin_router.patch("/{interaccion_id}")
async def marcar_revisada(interaccion_id: int, admin: dict = Depends(require_admin)):
    pool = get_pool()
    async with pool.acquire() as conn:
        res = await conn.execute(
            "UPDATE public.asistente_interaccion SET revisado = TRUE WHERE id = $1", interaccion_id)
    if not res.endswith(" 1"):
        raise HTTPException(status_code=404, detail="No existe")
    return {"ok": True}
