"""Notificaciones in-app (campanita). Un solo punto de escritura: `notificar`.

Best-effort SIEMPRE: un aviso que falla se loguea y el flujo que lo disparó sigue
(publicar, pagar, agendar… nunca se caen por la campanita). `dedupe_key` evita
repetir el mismo aviso: re-corridas del cron o reintentos de webhooks no duplican.

`db` puede ser el pool o una conexión de asyncpg. Si es una conexión dentro de una
transacción, el INSERT va en un savepoint: si falla no aborta la transacción del caller.

Destinatarios: siempre un `usuarios.id`. Los helpers resuelven desde el agente
(agent.usuario_id), el propietario (owner.usuario_id) o el dueño de un listing.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

logger = logging.getLogger(__name__)

# Rutas a donde lleva cada aviso al tocarlo (una sola fuente para no regar strings).
URL_BANDEJA = "/realtor/dashboard?section=bandeja"
URL_AGENDA = "/realtor/dashboard?tab=agenda"
URL_MIS_LISTINGS = "/realtor/dashboard?section=listings"
URL_CUENTA = "/realtor/dashboard?section=cuenta"
URL_MIS_PROPIEDADES = "/mis-propiedades"
URL_PERFIL = "/perfil"

_MAX_TITULO = 140
_MAX_CUERPO = 400

# Destino resuelto en el mismo INSERT (sin un SELECT previo): 0 filas = no hay usuario.
_INSERT_TAIL = (
    " ON CONFLICT (usuario_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id"
)
_INSERT_USUARIO = (
    "INSERT INTO public.notificacion (usuario_id, tipo, titulo, cuerpo, url, dedupe_key) "
    "SELECT u.id, $2, $3, $4, $5, $6 FROM public.usuarios u WHERE u.id = $1::int" + _INSERT_TAIL
)
_INSERT_AGENTE = (
    "INSERT INTO public.notificacion (usuario_id, tipo, titulo, cuerpo, url, dedupe_key) "
    "SELECT a.usuario_id, $2, $3, $4, $5, $6 FROM agent a "
    "WHERE a.id = $1::uuid AND a.usuario_id IS NOT NULL" + _INSERT_TAIL
)
_INSERT_OWNER = (
    "INSERT INTO public.notificacion (usuario_id, tipo, titulo, cuerpo, url, dedupe_key) "
    "SELECT o.usuario_id, $2, $3, $4, $5, $6 FROM owner o "
    "WHERE o.id = $1::uuid AND o.usuario_id IS NOT NULL" + _INSERT_TAIL
)
_INSERT_DUENO_LISTING = (
    "INSERT INTO public.notificacion (usuario_id, tipo, titulo, cuerpo, url, dedupe_key) "
    "SELECT o.usuario_id, $2, $3, $4, $5, $6 FROM listing l JOIN owner o ON o.id = l.owner_id "
    "WHERE l.id = $1::uuid AND o.usuario_id IS NOT NULL" + _INSERT_TAIL
)


def _corta(s: Optional[str], n: int) -> Optional[str]:
    s = " ".join((s or "").split())
    if not s:
        return None
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


async def _insertar(db: Any, sql: str, destino: Any, tipo: str, titulo: str,
                    cuerpo: Optional[str], url: Optional[str], dedupe_key: Optional[str]) -> bool:
    """True si se creó el aviso. Nunca lanza."""
    if destino is None:
        return False
    args = (sql, destino, tipo, _corta(titulo, _MAX_TITULO) or "Tienes un aviso nuevo",
            _corta(cuerpo, _MAX_CUERPO), url or None, dedupe_key or None)
    try:
        en_tx = getattr(db, "is_in_transaction", None)
        if callable(en_tx) and en_tx():
            async with db.transaction():  # savepoint: un fallo aquí no aborta al caller
                return await db.fetchval(*args) is not None
        return await db.fetchval(*args) is not None
    except Exception:
        logger.exception("notificar(%s → %s) falló", tipo, destino)
        return False


async def notificar(db: Any, usuario_id: Any, tipo: str, titulo: str, cuerpo: Optional[str] = None,
                    url: Optional[str] = None, dedupe_key: Optional[str] = None) -> bool:
    """Aviso a un usuario (usuarios.id)."""
    try:
        uid = int(usuario_id) if usuario_id is not None else None
    except (TypeError, ValueError):
        uid = None
    return await _insertar(db, _INSERT_USUARIO, uid, tipo, titulo, cuerpo, url, dedupe_key)


def _txt(x: Any) -> Optional[str]:
    return str(x) if x is not None else None


async def notificar_agente(db: Any, agent_id: Any, tipo: str, titulo: str, cuerpo: Optional[str] = None,
                           url: Optional[str] = None, dedupe_key: Optional[str] = None) -> bool:
    """Aviso al usuario de un agente (agent.id → agent.usuario_id)."""
    return await _insertar(db, _INSERT_AGENTE, _txt(agent_id), tipo, titulo, cuerpo, url, dedupe_key)


async def notificar_owner(db: Any, owner_id: Any, tipo: str, titulo: str, cuerpo: Optional[str] = None,
                          url: Optional[str] = None, dedupe_key: Optional[str] = None) -> bool:
    """Aviso al usuario de un propietario (owner.id → owner.usuario_id)."""
    return await _insertar(db, _INSERT_OWNER, _txt(owner_id), tipo, titulo, cuerpo, url, dedupe_key)


async def notificar_dueno_listing(db: Any, listing_id: Any, tipo: str, titulo: str, cuerpo: Optional[str] = None,
                                  url: Optional[str] = None, dedupe_key: Optional[str] = None) -> bool:
    """Aviso al propietario de un listing (listing.owner_id → owner.usuario_id)."""
    return await _insertar(db, _INSERT_DUENO_LISTING, _txt(listing_id), tipo, titulo, cuerpo, url, dedupe_key)


# ── Textos que dependen del cambio (puros, testeables sin DB) ─────────────────

_BOGOTA = timezone(timedelta(hours=-5))  # Colombia, sin DST


def fmt_bogota(d: datetime) -> str:
    """'15/12 a las 3:30 pm' en hora de Bogotá. Naive = UTC (así lo guarda asyncpg)."""
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    b = d.astimezone(_BOGOTA)
    return f"{b:%d/%m} a las {b:%I:%M %p}".replace(" 0", " ").replace("AM", "am").replace("PM", "pm")


def aviso_visita_comprador(previa: Any, estado: str, fecha_nueva: Optional[datetime]):
    """(titulo, cuerpo, clave) del aviso al comprador cuando el agente cambia su visita,
    o None si no hay nada que contarle (o la pidió sin sesión). Confirmada / nueva hora /
    cancelada. 'realizada' y 'no_asistio' no se avisan."""
    if not previa or not previa["usuario_id"]:
        return None
    if fecha_nueva is not None and fecha_nueva.tzinfo is None:
        fecha_nueva = fecha_nueva.replace(tzinfo=timezone.utc)  # asyncpg: naive → UTC
    antes, fecha_antes = previa["estado"], previa["fecha_visita"]
    if estado == "cancelada" and antes != "cancelada":
        return ("El agente canceló tu visita",
                "Si aún te interesa el inmueble, puedes pedir otra fecha desde el mapa.", "cancelada")
    if estado == "confirmada" and fecha_nueva and fecha_antes and fecha_nueva != fecha_antes:
        cuando = fmt_bogota(fecha_nueva)
        return ("Tu visita cambió de hora", f"Nueva fecha: {cuando}.", f"hora:{fecha_nueva.isoformat()}")
    if estado == "confirmada" and antes != "confirmada":
        f = fecha_nueva or fecha_antes
        return ("El agente confirmó tu visita",
                f"Te espera el {fmt_bogota(f)}." if f else "Pronto te contacta para cuadrar la hora.",
                "confirmada")
    return None


# ── Lectura (router) ──────────────────────────────────────────────────────────

LIMITE_LISTA = 30


async def listar(db: Any, usuario_id: int, limite: int = LIMITE_LISTA) -> dict:
    rows = await db.fetch(
        "SELECT id::text AS id, tipo, titulo, cuerpo, url, created_at, leida_at IS NOT NULL AS leida "
        "FROM public.notificacion WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT $2",
        usuario_id, limite,
    )
    no_leidas = await db.fetchval(
        "SELECT count(*) FROM public.notificacion WHERE usuario_id = $1 AND leida_at IS NULL", usuario_id,
    )
    return {
        "items": [{**dict(r), "created_at": r["created_at"].isoformat()} for r in rows],
        "no_leidas": int(no_leidas or 0),
    }


async def marcar_leidas(db: Any, usuario_id: int, ids: Optional[list[str]] = None) -> int:
    """ids=None → todas. Solo toca filas del propio usuario. Devuelve cuántas marcó."""
    if ids is None:
        r = await db.execute(
            "UPDATE public.notificacion SET leida_at = now() WHERE usuario_id = $1 AND leida_at IS NULL",
            usuario_id,
        )
    else:
        if not ids:
            return 0
        r = await db.execute(
            "UPDATE public.notificacion SET leida_at = now() "
            "WHERE usuario_id = $1 AND leida_at IS NULL AND id = ANY($2::uuid[])",
            usuario_id, ids,
        )
    try:
        return int(str(r).split()[-1])
    except (ValueError, IndexError):
        return 0
