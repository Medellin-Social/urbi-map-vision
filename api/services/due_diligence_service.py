"""Due diligence — el realtor pide y revisa los DOCUMENTOS del inmueble.

Es un TRACKER manual, no un scraper. Los documentos (certificado de tradición,
paz y salvo, etc.) los revisa el realtor a mano y marca cada uno. Cuáles se piden
depende de la operación y de lo declarado: api/schemas/documentos_dd.py.
Alimenta el badge del dashboard y el sello «Verificada».
"""
from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List

from api.schemas.documentos_dd import DOCUMENTOS, documentos_para

_ESTADOS_ITEM = frozenset(["verificado", "rechazado"])

_INSERT_SQL = (
    "INSERT INTO due_diligence_item (id, intake_id, clave, declarado, estado, obligatorio, orden) "
    "VALUES ($1, $2, $3, $4::jsonb, 'pendiente', $5, $6)"
)


def items_checklist(declaraciones: Dict[str, Any] | None, operacion: str = "venta") -> List[Dict[str, Any]]:
    """Puro: un item por documento que aplica a esta operación y declaraciones."""
    return documentos_para(operacion, declaraciones)


async def insertar_checklist(conn: Any, intake_id: Any, operacion: str,
                             declaraciones: Dict[str, Any] | None) -> int:
    """Inserta los items 'pendiente' con una conexión ya abierta (p. ej. en una transacción)."""
    items = items_checklist(declaraciones, operacion)
    for it in items:
        await conn.execute(_INSERT_SQL, str(uuid.uuid4()), intake_id, it["clave"],
                           json.dumps(it["declarado"]), it["obligatorio"], it["orden"])
    return len(items)


async def generar_checklist(intake: Any, pool: Any) -> int:
    """Crea un due_diligence_item 'pendiente' por documento. Devuelve count."""
    async with pool.acquire() as conn:
        return await insertar_checklist(
            conn, intake.id, getattr(intake, "operacion", None) or "venta",
            getattr(intake, "declaraciones", None))


def presentar_item(row: Dict[str, Any]) -> Dict[str, Any]:
    """Agrega texto/ayuda del catálogo. Items viejos (claves del cuestionario) quedan sin ayuda."""
    doc = DOCUMENTOS.get(row["clave"], {})
    return {**row, "texto": doc.get("texto"), "ayuda": doc.get("ayuda")}


async def verificar_item(
    item_id: str, agent_id: str, estado: str, nota: str | None, pool: Any,
    evidencia: str | None = None,
) -> None:
    """Marca un item como verificado|rechazado con quién y cuándo.

    evidencia (Gap A): link/referencia de la prueba. Si es None NO pisa la que ya
    hubiera (COALESCE) — el archivo bytea se sube aparte por /evidencia.
    """
    if estado not in _ESTADOS_ITEM:
        raise ValueError(f"Estado inválido: {estado!r} (usa verificado|rechazado)")
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE due_diligence_item SET estado = $1, nota = $2, "
            "verificado_por = $3, verificado_at = NOW(), "
            "evidencia = COALESCE($5, evidencia) WHERE id = $4",
            estado, nota, agent_id, item_id, evidencia,
        )


async def checklist_verificado(intake_id: str, pool: Any) -> bool:
    """True si TODOS los documentos obligatorios quedaron 'verificado'.

    Condición para levantar listing.verificado. Un obligatorio rechazado NO da el
    sello; los opcionales (pendientes o rechazados) no lo bloquean.
    """
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT COUNT(*) AS total, "
            "COUNT(*) FILTER (WHERE estado = 'verificado') AS ok "
            "FROM due_diligence_item WHERE intake_id = $1 AND obligatorio",
            intake_id,
        )
    return row["total"] > 0 and row["total"] == row["ok"]


async def checklist_completo(intake_id: str, pool: Any) -> bool:
    """True si no queda ningún documento OBLIGATORIO 'pendiente' para el intake."""
    async with pool.acquire() as conn:
        pendientes = await conn.fetchval(
            "SELECT COUNT(*) FROM due_diligence_item "
            "WHERE intake_id = $1 AND estado = 'pendiente' AND obligatorio",
            intake_id,
        )
    return pendientes == 0
