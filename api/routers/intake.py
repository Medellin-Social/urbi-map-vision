"""Realtor intake — captación del inventario del owner + cuestionario."""
from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from api.utils.storage import read_upload_bounded

from api.db import get_pool
from api.utils import ghl_client
from api.dependencies import get_current_user
from api.routers.asignador import _agent_del_usuario
from api.schemas.intake_cuestionario import cuestionario_para
from api.services.asignador_service import asignar_intake
from api.services.zona_sponsor_service import get_or_create_agency
from api.services.catastro_plausibilidad import plausibilidad_catastro
from api.services.due_diligence_service import (
    checklist_completo, checklist_verificado, generar_checklist, presentar_item, verificar_item,
)
from api.services.intake_service import (
    IntakeError, aceptar_intake, crear_intake, get_or_create_owner,
)

router = APIRouter()


# ── Models ────────────────────────────────────────────────────────────────────

class IntakeCreateRequest(BaseModel):
    operacion: str          # 'venta' | 'arriendo'
    tipo_inmueble: str
    geom: str               # WKT Point "POINT(lon lat)"
    direccion_aprox: Optional[str] = None
    precio_esperado: Optional[float] = None
    area_m2: Optional[float] = None
    habitaciones: Optional[int] = None
    banos: Optional[int] = None
    # Declaraciones legales (autoreporte)
    en_propiedad_horizontal: Optional[bool] = None
    al_dia_administracion: Optional[bool] = None
    al_dia_predial: Optional[bool] = None
    tiene_hipoteca: Optional[bool] = None
    tiene_escritura: Optional[bool] = None
    servicios_al_dia: Optional[bool] = None
    estado_civil: Optional[str] = None
    es_persona_juridica: Optional[bool] = None
    notas_owner: Optional[str] = None


class VerificarItemRequest(BaseModel):
    estado: str              # 'verificado' | 'rechazado'
    nota: Optional[str] = None
    evidencia: Optional[str] = None   # Gap A: link/referencia (el archivo va por /evidencia)


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.post("/intake", status_code=201)
async def crear_intake_endpoint(
    req: IntakeCreateRequest,
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """Owner crea una solicitud de captación. Valida cuestionario, resuelve zona,
    guarda en 'nuevo'."""
    # intake.owner_id es UUID FK→owner; el INT de usuarios.id jamás entra aquí.
    owner_id = await get_or_create_owner(user, pool)

    payload = req.model_dump(exclude={"operacion", "tipo_inmueble", "geom"})
    try:
        intake = await crear_intake(
            owner_id=owner_id,
            geom=req.geom,
            operacion=req.operacion,
            tipo_inmueble=req.tipo_inmueble,
            payload=payload,
            pool=pool,
        )
    except (IntakeError, ValueError) as e:
        raise HTTPException(status_code=400, detail=str(e))

    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO intake (
                id, owner_id, estado, operacion, tipo_inmueble, geom, municipio,
                barrio, zona_nivel, zona_codigo, direccion_aprox, precio_esperado,
                area_m2, habitaciones, banos, declaraciones, notas_owner
            ) VALUES (
                $1, $2, $3, $4, $5, ST_GeomFromText($6, 4326), $7, $8, $9, $10,
                $11, $12, $13, $14, $15, $16::jsonb, $17
            )
            """,
            intake["id"], intake["owner_id"], intake["estado"],
            intake["operacion"], intake["tipo_inmueble"], req.geom,
            intake["municipio"], intake["barrio"], intake["zona_nivel"],
            intake["zona_codigo"], intake["direccion_aprox"],
            intake["precio_esperado"], intake["area_m2"],
            intake["habitaciones"], intake["banos"],
            json.dumps(intake["declaraciones"]), intake["notas_owner"],
        )

    # Auto-enrutar al realtor de la zona (o al pool) + notificarle. Antes el intake
    # quedaba en 'nuevo' hasta que un admin corría /intake/:id/asignar a mano → el
    # owner lead se quedaba huérfano. Best-effort: si el asignador falla, el intake
    # ya está en DB ('nuevo') y un admin lo puede rutear después.
    estado = "nuevo"
    agent_id = None
    try:
        intake_obj = SimpleNamespace(
            id=intake["id"], estado="nuevo",
            zona_codigo=intake["zona_codigo"], geom=req.geom, agent_id=None,
        )
        resultado = await asignar_intake(intake_obj, pool)
        estado = resultado.get("estado", "nuevo")
        agent_id = resultado.get("agent_id")
    except Exception:  # noqa: BLE001 — enrutar es best-effort; la fila ya existe
        import logging
        logging.getLogger(__name__).exception("intake %s: auto-asignación falló", intake["id"])

    ghl_client.spawn(ghl_client.sync_owner_intake(intake["id"]))  # background, best-effort
    if agent_id:
        ghl_client.spawn(ghl_client.sync_agent_safe(agent_id))
    return {"id": intake["id"], "estado": estado, "agent_id": agent_id}


@router.get("/intake/mias")
async def mis_intakes(
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """Owner ve sus propias solicitudes."""
    async with pool.acquire() as conn:
        owner_id = await conn.fetchval(
            "SELECT id FROM owner WHERE usuario_id = $1", user["id"]
        )
        if owner_id is None:
            return []  # nunca ha subido inmueble → sin owner, sin intakes
        rows = await conn.fetch(
            "SELECT id, estado, operacion, tipo_inmueble, zona_codigo, created_at "
            "FROM intake WHERE owner_id = $1 ORDER BY created_at DESC",
            owner_id,
        )
    return [dict(r) for r in rows]


@router.get("/intake/{intake_id}")
async def get_intake(
    intake_id: str,
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """Detalle del intake (owner dueño o realtor asignado)."""
    async with pool.acquire() as conn:
        # Explicit columns (no SELECT *): new private columns must be opted in.
        row = await conn.fetchrow(
            """
            SELECT id, owner_id, estado, agent_id, listing_id, operacion, tipo_inmueble,
                   ST_Y(geom) AS lat, ST_X(geom) AS lon,
                   municipio, barrio, direccion_aprox, zona_nivel, zona_codigo,
                   precio_esperado, area_m2, habitaciones, banos,
                   declaraciones, notas_owner, created_at, updated_at
            FROM intake WHERE id = $1
            """,
            intake_id,
        )
        if not row:
            raise HTTPException(status_code=404)
        # Acceso UUID vs UUID: dueño (owner del usuario) o realtor asignado
        # (agent del usuario). agent_id NULL → EXISTS false.
        acceso = await conn.fetchval(
            """
            SELECT EXISTS(SELECT 1 FROM owner WHERE usuario_id = $1 AND id = $2)
                OR EXISTS(SELECT 1 FROM agent WHERE usuario_id = $1 AND id = $3)
            """,
            user["id"], row["owner_id"], row["agent_id"],
        )
    if not acceso:
        raise HTTPException(status_code=403)
    return dict(row)


@router.post("/intake/{intake_id}/aceptar")
async def aceptar_intake_endpoint(
    intake_id: str,
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """El realtor ASIGNADO acepta el intake: crea el listing 'borrador' y genera
    el checklist de due diligence. Idempotente: re-aceptar devuelve el listing
    existente sin crear otro."""
    agent = await _agent_del_usuario(user, pool)  # 403 si el usuario no es agente

    async with pool.acquire() as conn:
        # ST_AsText: aceptar_intake re-inserta la geom vía ST_GeomFromText (WKT).
        row = await conn.fetchrow(
            "SELECT id, estado, agent_id, owner_id, listing_id, zona_codigo, municipio, "
            "barrio, direccion_aprox, operacion, precio_esperado, tipo_inmueble, "
            "area_m2, habitaciones, banos, declaraciones, ST_AsText(geom) AS geom "
            "FROM intake WHERE id = $1",
            intake_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Intake no encontrado")
        if row["agent_id"] != agent.id:  # UUID vs UUID
            raise HTTPException(status_code=403, detail="Solo el realtor asignado puede aceptar")

        # Idempotente: ya aceptado → mismo listing, sin duplicar.
        if str(row["estado"]) == "aceptado" and row["listing_id"]:
            return {"intake_id": intake_id, "listing_id": str(row["listing_id"]),
                    "estado": "aceptado", "dd_items": 0}

        # listing.agency_id es NOT NULL: la agency del agent (owner primero —
        # cubre al independiente, que es owner de su propia agency).
        agency_id = await conn.fetchval(
            "SELECT agency_id FROM agency_member WHERE agent_id = $1 "
            "ORDER BY (rol = 'owner') DESC LIMIT 1",
            agent.id,
        )
        if agency_id is None:
            # Realtor independiente: se le crea su agency personal (owner).
            async with conn.transaction():
                agency_id = await get_or_create_agency(conn, agent.id)

    if row["listing_id"]:
        # Flujo "publica primero" (0053): el owner ya publicó y el intake nació
        # enlazado a ese listing. Aceptar = adoptarlo (agent/agency), no crear
        # un borrador duplicado.
        if str(row["estado"]) != "asignado":
            raise HTTPException(
                status_code=409,
                detail=f"Intake no está listo para aceptar (estado={row['estado']})",
            )
        async with pool.acquire() as conn:
            async with conn.transaction():
                result = await conn.execute(
                    "UPDATE intake SET estado = 'aceptado', updated_at = NOW() "
                    "WHERE id = $1 AND estado = 'asignado'",
                    intake_id,
                )
                if result.split()[-1] == "0":
                    raise HTTPException(status_code=409, detail="Otro proceso ya movió este intake")
                await conn.execute(
                    "UPDATE listing SET agent_id = $1, agency_id = $2, updated_at = NOW() "
                    "WHERE id = $3",
                    agent.id, agency_id, row["listing_id"],
                )
        listing_id = str(row["listing_id"])
    else:
        try:
            listing_id = await aceptar_intake(
                intake_id, SimpleNamespace(**dict(row)), str(agent.id), str(agency_id), pool,
            )
        except IntakeError as e:
            raise HTTPException(status_code=409, detail=str(e))

    # El checklist DD nace al aceptar (la verificación empieza cuando el realtor
    # toma el caso). Guard de idempotencia: generar_checklist duplicaría.
    async with pool.acquire() as conn:
        ya_hay = await conn.fetchval(
            "SELECT COUNT(*) FROM due_diligence_item WHERE intake_id = $1", intake_id
        )
    dd_items = 0
    if not ya_hay:
        decl = row["declaraciones"]
        if isinstance(decl, str):  # asyncpg entrega JSONB como str
            decl = json.loads(decl)
        dd_items = await generar_checklist(
            SimpleNamespace(id=intake_id, declaraciones=decl, operacion=str(row["operacion"])), pool
        )

    # Campanita del propietario: ya tiene realtor (una vez por inmueble).
    from api.services import notificaciones_service as notif
    await notif.notificar_owner(
        pool, row["owner_id"], "dueno_con_realtor", "Un realtor tomó tu inmueble",
        "Ya tienes realtor. Él coordina las visitas y los compradores.",
        notif.URL_MIS_PROPIEDADES, f"dueno_con_realtor:{listing_id}",
    )
    ghl_client.spawn(ghl_client.sync_owner_intake(intake_id))
    return {"intake_id": intake_id, "listing_id": listing_id,
            "estado": "aceptado", "dd_items": dd_items}


@router.get("/intake/{intake_id}/plausibilidad")
async def plausibilidad_intake(
    intake_id: str,
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """Cross-check de plausibilidad catastral del listing del intake (comuna+tipo).
    Señal de consistencia (precio/m² vs avalúo), NO verificación de identidad."""
    await _agent_del_usuario(user, pool)   # cualquier agente logueado del flujo
    async with pool.acquire() as conn:
        listing_id = await conn.fetchval("SELECT listing_id::text FROM intake WHERE id = $1", intake_id)
    if not listing_id:
        return {"estado": "sin_datos", "motivo": "El intake aún no tiene listing"}
    res = await plausibilidad_catastro(pool, listing_id)
    return res or {"estado": "sin_datos", "motivo": "Listing sin datos para contrastar"}


@router.get("/intake/{intake_id}/due-diligence")
async def get_due_diligence(
    intake_id: str,
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """Checklist de due diligence del intake (alimenta el badge del dashboard)."""
    async with pool.acquire() as conn:
        intake_row = await conn.fetchrow(
            "SELECT owner_id, agent_id FROM intake WHERE id = $1", intake_id
        )
        if not intake_row:
            raise HTTPException(status_code=404, detail="Intake no encontrado")
        # Mismo patrón UUID vs UUID de get_intake: dueño o realtor asignado.
        acceso = await conn.fetchval(
            """
            SELECT EXISTS(SELECT 1 FROM owner WHERE usuario_id = $1 AND id = $2)
                OR EXISTS(SELECT 1 FROM agent WHERE usuario_id = $1 AND id = $3)
            """,
            user["id"], intake_row["owner_id"], intake_row["agent_id"],
        )
        if not acceso:
            raise HTTPException(status_code=403)
        rows = await conn.fetch(
            "SELECT id, clave, declarado, estado, nota, verificado_por, verificado_at, "
            "evidencia, evidencia_nombre, (evidencia_bytes IS NOT NULL) AS tiene_archivo, "
            "obligatorio "
            "FROM due_diligence_item WHERE intake_id = $1 "
            "ORDER BY obligatorio DESC, orden NULLS LAST, clave",
            intake_id,
        )
    items = [presentar_item(dict(r)) for r in rows]
    oblig = [i for i in items if i["obligatorio"]]
    return {
        "intake_id": intake_id,
        "items": items,
        "completo": all(i["estado"] != "pendiente" for i in oblig) if oblig else False,
    }


@router.post("/due-diligence/{item_id}/verificar")
async def verificar_item_endpoint(
    item_id: str,
    req: VerificarItemRequest,
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """El realtor asignado marca un item verificado|rechazado (con nota opcional).
    Devuelve si el checklist quedó completo (badge del dashboard)."""
    agent = await _agent_del_usuario(user, pool)

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT d.intake_id, i.agent_id FROM due_diligence_item d "
            "JOIN intake i ON i.id = d.intake_id WHERE d.id = $1",
            item_id,
        )
    if not row:
        raise HTTPException(status_code=404, detail="Item no encontrado")
    if row["agent_id"] != agent.id:  # UUID vs UUID
        raise HTTPException(status_code=403, detail="Solo el realtor asignado puede verificar")

    try:
        await verificar_item(item_id, str(agent.id), req.estado, req.nota, pool, evidencia=req.evidencia)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    completo = await checklist_completo(str(row["intake_id"]), pool)

    # Sello "Verificada": todos los items verificados → el listing del intake
    # levanta verificado=true (aparece con sello en el mapa).
    verificado = False
    if completo and await checklist_verificado(str(row["intake_id"]), pool):
        async with pool.acquire() as conn:
            lid = await conn.fetchval(
                "UPDATE listing l SET verificado = TRUE, updated_at = NOW() "
                "FROM intake i WHERE i.id = $1 AND l.id = i.listing_id AND l.verificado = FALSE "
                "RETURNING l.id::text",
                str(row["intake_id"]),
            )
        verificado = lid is not None
        if verificado:
            # Gap C: avisar al owner que su inmueble obtuvo el sello "Verificada".
            from api.routers.realtor import _notify_owner_listing
            await _notify_owner_listing(pool, lid, "verificado")

    return {"id": item_id, "estado": req.estado, "checklist_completo": completo,
            "listing_verificado": verificado}


async def _dd_item_de_agente(item_id: str, user: dict, pool) -> None:
    """Guard: el item pertenece a un intake del realtor logueado. Lanza 404/403."""
    agent = await _agent_del_usuario(user, pool)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT i.agent_id FROM due_diligence_item d JOIN intake i ON i.id = d.intake_id "
            "WHERE d.id = $1", item_id,
        )
    if not row:
        raise HTTPException(status_code=404, detail="Item no encontrado")
    if row["agent_id"] != agent.id:
        raise HTTPException(status_code=403, detail="Solo el realtor asignado puede adjuntar evidencia")


_EVIDENCIA_MIMES = {"application/pdf", "image/jpeg", "image/png", "image/webp"}


@router.post("/due-diligence/{item_id}/evidencia")
async def subir_evidencia_dd(
    item_id: str,
    archivo: UploadFile = File(...),
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """Gap A: sube el archivo de evidencia (PDF/foto) y lo guarda EN la DB (bytea)."""
    await _dd_item_de_agente(item_id, user, pool)
    mime = (archivo.content_type or "").lower()
    if mime not in _EVIDENCIA_MIMES:   # evita XSS almacenado (text/html servido inline)
        raise HTTPException(status_code=415, detail="Solo PDF, JPG, PNG o WebP")
    data = await read_upload_bounded(archivo)   # tope de tamaño (mismo helper que listings)
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE due_diligence_item SET evidencia_bytes = $1, evidencia_nombre = $2, "
            "evidencia_mime = $3 WHERE id = $4",
            data, archivo.filename or "evidencia", mime,
            item_id,
        )
    return {"id": item_id, "nombre": archivo.filename, "bytes": len(data)}


@router.get("/due-diligence/{item_id}/evidencia")
async def descargar_evidencia_dd(
    item_id: str,
    user: dict = Depends(get_current_user),
    pool=Depends(get_pool),
):
    """Descarga el archivo de evidencia guardado en la DB."""
    await _dd_item_de_agente(item_id, user, pool)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT evidencia_bytes, evidencia_nombre, evidencia_mime "
            "FROM due_diligence_item WHERE id = $1", item_id,
        )
    if not row or row["evidencia_bytes"] is None:
        raise HTTPException(status_code=404, detail="Sin archivo de evidencia")
    mime = row["evidencia_mime"] if row["evidencia_mime"] in _EVIDENCIA_MIMES else "application/octet-stream"
    nombre = "".join(c for c in (row["evidencia_nombre"] or "evidencia") if c.isalnum() or c in " ._-")[:80] or "evidencia"
    return Response(
        content=bytes(row["evidencia_bytes"]),
        media_type=mime,
        headers={
            # Solo tipos seguros se muestran inline; el resto (evidencia vieja) se descarga.
            "Content-Disposition": f'{"inline" if mime != "application/octet-stream" else "attachment"}; filename="{nombre}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/cuestionario")
async def get_cuestionario(operacion: str = Query(...)):
    """Devuelve el esquema del cuestionario para el front (venta | arriendo)."""
    try:
        cuestionario = cuestionario_para(operacion)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return [
        {
            "id": p["id"],
            "texto": p["texto"],
            "tipo": p["tipo"],
            "obligatoria": p.get("obligatoria", False),
            "condicional_si": p.get("condicional_si"),
        }
        for p in cuestionario
    ]
