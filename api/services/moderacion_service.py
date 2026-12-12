"""Moderación del listing — publicación inicial (aprobar/rechazar).

Solo la publicación inicial pasa por aquí. Editar un listing PUBLICADO NO se
modera: los edits salen en vivo (decidido en paso 2). listing_moderacion es la
bitácora: guarda por qué se aprobó/rechazó, no solo el estado resultante.
"""
from __future__ import annotations

import uuid
from typing import Any

import logging
import os

from api.cache import insert_listing_into_cache, remove_listing_from_cache
from api.services.listing_service import transition
from api.utils import ghl_client
from api.utils.email import notify_owner_listing_aprobado, notify_owner_listing_rechazado

logger = logging.getLogger(__name__)


async def _owner_email_y_direccion(pool: Any, listing_id: str):
    try:
        row = await pool.fetchrow(
            "SELECT COALESCE(o.email, u.email) AS email, l.direccion_aprox AS direccion "
            "FROM listing l LEFT JOIN owner o ON o.id = l.owner_id "
            "LEFT JOIN usuarios u ON u.id = o.usuario_id WHERE l.id = $1", listing_id)
    except Exception:
        logger.exception("moderacion: no se pudo leer el email del dueño de %s", listing_id)
        return None, None
    return (row["email"], row["direccion"]) if row and row["email"] else (None, None)


async def _campanita_publicado(pool: Any, listing_id: Any, moderador_id: str) -> None:
    """Campanita: al propietario siempre; al realtor del listing solo si no lo publicó él
    mismo (aprobación del equipo). Best-effort (notificar nunca lanza)."""
    from api.services import notificaciones_service as notif
    lid = str(listing_id)
    await notif.notificar_dueno_listing(pool, lid, "dueno_publicado", "Tu inmueble ya está publicado",
                                        "Ya lo ven los compradores en el mapa.", notif.URL_MIS_PROPIEDADES,
                                        f"listing_publicado:{lid}")
    try:
        fila = await pool.fetchrow(
            "SELECT agent_id, COALESCE(titulo, 'Tu inmueble') AS titulo FROM listing WHERE id = $1::uuid", lid)
    except Exception:
        logger.exception("aprobar: no se pudo leer el realtor de %s", lid)
        return
    if fila and fila["agent_id"] and str(fila["agent_id"]) != str(moderador_id):
        await notif.notificar_agente(pool, fila["agent_id"], "listing_publicado",
                                     f"«{fila['titulo']}» ya está publicado",
                                     "El equipo lo aprobó y ya sale en el mapa.", notif.URL_MIS_LISTINGS,
                                     f"listing_publicado:{lid}")


async def aprobar(listing: Any, moderador_id: str, pool: Any, verificar: bool = True) -> None:
    """en_revision → publicado + bitácora. transition setea published_at 1ª vez.

    verificar=True (default, moderación admin): el aprobador da fe → sello Verificada.
    verificar=False (auto-publicación del realtor): publica SIN forzar el sello; el
    sello lo gana la verificación de documentos (DD), no el solo hecho de publicar.
    """
    transition(listing, "publicado")  # valida en_revision→publicado
    async with pool.acquire() as conn:
        if verificar:
            await conn.execute(
                "UPDATE listing SET estado = 'publicado', verificado = TRUE, "
                "published_at = COALESCE(published_at, NOW()) WHERE id = $1",
                listing.id,
            )
        else:
            await conn.execute(
                "UPDATE listing SET estado = 'publicado', "
                "published_at = COALESCE(published_at, NOW()) WHERE id = $1",
                listing.id,
            )
        await conn.execute(
            "INSERT INTO listing_moderacion (id, listing_id, accion, moderador_id) "
            "VALUES ($1, $2, 'aprobado', $3)",
            str(uuid.uuid4()), listing.id, moderador_id,
        )
    # Aprobado → al mapa al instante (sin esperar el refresh horario).
    try:
        await insert_listing_into_cache(pool, listing.id)
    except Exception:
        logger.exception("aprobar: insert_listing_into_cache falló para %s", listing.id)
    ghl_client.spawn(ghl_client.sync_listing(listing.id))
    await _campanita_publicado(pool, listing.id, moderador_id)
    email, direccion = await _owner_email_y_direccion(pool, listing.id)
    if email:
        ghl_client.spawn(notify_owner_listing_aprobado(
            email, direccion or "", os.getenv("APP_URL", "https://medellin.social")))


async def rechazar(listing: Any, moderador_id: str, motivo: str, pool: Any) -> None:
    """en_revision → rechazado + bitácora con el motivo."""
    if not motivo:
        raise ValueError("El rechazo requiere un motivo")
    transition(listing, "rechazado")  # valida en_revision→rechazado
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE listing SET estado = 'rechazado' WHERE id = $1",
            listing.id,
        )
        await conn.execute(
            "INSERT INTO listing_moderacion (id, listing_id, accion, motivo, moderador_id) "
            "VALUES ($1, $2, 'rechazado', $3, $4)",
            str(uuid.uuid4()), listing.id, motivo, moderador_id,
        )
    ghl_client.spawn(ghl_client.sync_listing(listing.id))
    try:
        await remove_listing_from_cache(pool, listing.id)
    except Exception:
        logger.exception("rechazar: remove_listing_from_cache falló para %s", listing.id)
    email, direccion = await _owner_email_y_direccion(pool, listing.id)
    if email:
        ghl_client.spawn(notify_owner_listing_rechazado(
            email, direccion or "", motivo, os.getenv("APP_URL", "https://medellin.social")))
