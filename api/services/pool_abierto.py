"""Pool de propietarios: el inmueble de un dueño que pidió realtor termina con UNO solo.

Regla (dueño del producto, 2026-12-10):
  1. Les aparece a TODOS los realtors de la zona (los que pagan la comuna o el barrio).
  2. Al que le interesa toca "Contactar" y ve el nombre y el teléfono del propietario.
     Pueden contactarlo varios. No contactar, o descartar, NO afecta el puntaje.
  3. El propietario elige: al que le da permiso, ese lo marca como suyo. Queda en
     listing.agent_id → desde ahí es un inmueble con realtor FIJO (no rota; visitas,
     edición, documentos y cierre son solo suyos) y se publica.
  4. Dirección exacta y cómo se entra (llaves/contacto) los ve solo ese realtor.
  5. Si en 24 h nadie se lo queda, pasa también a la cola del equipo (sigue en el pool).

La rotación por comuna/barrio es para los inmuebles de portales. Un inmueble de
propietario solo rota si el equipo lo publicó y todavía nadie se lo ha quedado.
"""
from __future__ import annotations

import json
import logging
import os
import uuid
from types import SimpleNamespace
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, model_validator

from api.services.due_diligence_service import insertar_checklist
from api.services.listing_service import datos_minimos_completos

logger = logging.getLogger(__name__)

SIN_REALTOR_HORAS = int(os.getenv("POOL_SIN_REALTOR_HORAS", "24"))


class PoolError(Exception):
    """Error de negocio con el código HTTP que le corresponde."""

    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status = status


# ── Cómo se entra al inmueble (lo llena el propietario en /publicar) ──────────

class Acceso(BaseModel):
    urbanizacion_cerrada: bool
    llaves_porteria: bool = False
    contacto_nombre: Optional[str] = Field(None, max_length=120)
    contacto_telefono: Optional[str] = Field(None, max_length=40)
    contacto_relacion: Optional[Literal["propietario", "familiar", "vecino", "inquilino", "otro"]] = None
    horario: Optional[str] = Field(None, max_length=120)
    indicaciones: Optional[str] = Field(None, max_length=500)

    @model_validator(mode="after")
    def _coherente(self):
        for k in ("contacto_nombre", "contacto_telefono", "horario", "indicaciones"):
            setattr(self, k, (getattr(self, k) or "").strip() or None)
        if self.llaves_porteria:
            if not self.urbanizacion_cerrada:
                raise ValueError("Solo se pueden dejar llaves en portería si hay portería")
            # Con llaves en portería nadie más tiene que abrir: no se guardan datos de terceros.
            self.contacto_nombre = self.contacto_telefono = self.contacto_relacion = None
        else:
            if not self.contacto_nombre:
                raise ValueError("Falta el nombre de quien abre la puerta")
            if sum(c.isdigit() for c in self.contacto_telefono or "") < 7:
                raise ValueError("Falta un teléfono válido de quien abre la puerta")
        return self


async def guardar_acceso(conn: Any, listing_id: str, a: Acceso) -> None:
    await conn.execute(
        "INSERT INTO listing_acceso (listing_id, urbanizacion_cerrada, llaves_porteria, contacto_nombre, "
        "contacto_telefono, contacto_relacion, horario, indicaciones) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        listing_id, a.urbanizacion_cerrada, a.llaves_porteria, a.contacto_nombre,
        a.contacto_telefono, a.contacto_relacion, a.horario, a.indicaciones,
    )


# ── Quién atiende la zona ─────────────────────────────────────────────────────

# Realtors vigentes para un barrio ($1): preferentes y patrocinio de zona (producto anterior).
_COBERTURA_CTE = """
WITH zona AS (
    SELECT $1::text AS barrio,
           (SELECT bc.cd_comuna::text FROM analytics.barrios_cd bc
             WHERE bc.barrio_id::text = $1::text LIMIT 1) AS comuna
), cobertura AS (
    SELECT DISTINCT v.agent_id FROM (
        SELECT s.agent_id, s.zona_nivel::text AS nivel, s.zona_codigo
        FROM realtor_preferido_slot s
        WHERE s.estado = 'activo' AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE)
        UNION ALL
        SELECT am.agent_id, sp.zona_nivel::text, sp.zona_codigo
        FROM sponsorship sp JOIN agency_member am ON am.agency_id = sp.agency_id
        WHERE sp.estado = 'activa' AND CURRENT_DATE BETWEEN sp.fecha_inicio AND sp.fecha_fin
    ) v
    JOIN agent a ON a.id = v.agent_id AND a.estado::text = 'activo'
    CROSS JOIN zona z
    WHERE (v.nivel = 'comuna' AND v.zona_codigo = z.comuna)
       OR (v.nivel = 'barrio' AND v.zona_codigo = z.barrio)
)
"""


async def agentes_de_zona(conn: Any, barrio_id: Any) -> list[Any]:
    """Realtors activos que atienden el barrio (por barrio o por comuna), sin repetir."""
    return await conn.fetch(
        _COBERTURA_CTE + "SELECT a.id, a.nombre, a.email FROM cobertura c JOIN agent a ON a.id = c.agent_id",
        str(barrio_id),
    )


async def atiende(conn: Any, barrio_id: Any, agent_id: Any) -> bool:
    return bool(await conn.fetchval(
        _COBERTURA_CTE + "SELECT EXISTS (SELECT 1 FROM cobertura WHERE agent_id = $2::uuid)",
        str(barrio_id), str(agent_id),
    ))


# ── Lista para el dashboard ───────────────────────────────────────────────────

_LISTA_SQL = """
SELECT i.id::text AS id, l.id::text AS listing_id, l.estado::text AS listing_estado, l.verificado,
       ('x'||substr(md5(l.id::text),1,8))::bit(32)::int AS map_id,
       l.titulo, l.descripcion, l.tipo_inmueble::text AS tipo_inmueble, l.operacion::text AS operacion,
       l.precio, l.administracion, COALESCE(l.barrio, '') AS barrio, COALESCE(l.municipio, '') AS municipio,
       l.direccion_aprox AS direccion, l.nombre_edificio, l.area_m2, l.area_lote_m2, l.habitaciones, l.banos,
       l.parqueaderos, l.estrato, l.antiguedad_anios, l.amoblado, l.mascotas, l.permite_airbnb,
       COALESCE(l.amenidades, '{}') AS amenidades, COALESCE(l.caracteristicas, '{}'::jsonb) AS caracteristicas,
       l.tour_url, l.video_url, l.matricula_inmobiliaria, l.cedula_catastral,
       l.nombre_contacto, l.telefono, l.email_contacto, l.horario_contacto,
       ST_Y(l.geom) AS lat, ST_X(l.geom) AS lon,
       i.declaraciones, i.created_at,
       COALESCE((SELECT array_agg(m.url ORDER BY m.es_portada DESC, m.orden) FROM listing_media m
                  WHERE m.listing_id = l.id AND m.url NOT LIKE 'https://placeholder.s3.amazonaws.com/%'), '{}') AS fotos,
       (SELECT COUNT(*) FROM listing_media m WHERE m.listing_id = l.id AND m.url NOT LIKE 'https://placeholder.s3.amazonaws.com/%' AND m.es_portada) AS fotos_portada,
       ac.listing_id IS NOT NULL AS tiene_acceso, ac.urbanizacion_cerrada, ac.llaves_porteria,
       ac.contacto_nombre, ac.contacto_telefono, ac.contacto_relacion, ac.horario, ac.indicaciones,
       CASE WHEN l.agent_id = $1 THEN 'mio' WHEN l.agent_id IS NOT NULL THEN 'tomado' ELSE yo.estado END AS mi_estado,
       (SELECT COUNT(*) FROM listing_representante_abierto r
         WHERE r.listing_id = l.id AND r.estado = 'contactando' AND r.agent_id <> $1) AS n_otros,
       (SELECT COUNT(*) FROM due_diligence_item d WHERE d.intake_id = i.id AND d.obligatorio) AS dd_total,
       (SELECT COUNT(*) FROM due_diligence_item d WHERE d.intake_id = i.id AND d.obligatorio AND d.estado = 'pendiente') AS dd_pendientes
FROM intake i
JOIN listing l ON l.id = i.listing_id AND l.deleted_at IS NULL AND NOT l.directo_dueno
LEFT JOIN listing_acceso ac ON ac.listing_id = l.id
LEFT JOIN listing_representante_abierto yo ON yo.listing_id = l.id AND yo.agent_id = $1
WHERE i.abierto
  AND CASE
        -- Mío: publicado o pausado. Si le faltaban datos quedó en borrador y sigue en /asignados.
        WHEN l.agent_id = $1 THEN l.estado IN ('publicado', 'pausado')
        -- Se lo quedó otro: solo se lo cuento a quien lo estaba contactando.
        WHEN l.agent_id IS NOT NULL THEN yo.estado = 'contactando' AND l.estado IN ('borrador', 'publicado', 'pausado')
        ELSE l.estado IN ('borrador', 'en_revision', 'publicado') END
  AND (l.agent_id = $1 OR
    EXISTS (SELECT 1 FROM realtor_preferido_slot s
            WHERE s.agent_id = $1 AND s.estado = 'activo' AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE)
              AND ((s.zona_nivel = 'barrio' AND s.zona_codigo = i.zona_codigo)
                OR (s.zona_nivel = 'comuna' AND s.zona_codigo IN (
                      SELECT bc.cd_comuna::text FROM analytics.barrios_cd bc WHERE bc.barrio_id::text = i.zona_codigo))))
    OR EXISTS (SELECT 1 FROM sponsorship sp JOIN agency_member am ON am.agency_id = sp.agency_id AND am.agent_id = $1
            WHERE sp.estado = 'activa' AND CURRENT_DATE BETWEEN sp.fecha_inicio AND sp.fecha_fin
              AND ((sp.zona_nivel = 'barrio' AND sp.zona_codigo = i.zona_codigo)
                OR (sp.zona_nivel = 'comuna' AND sp.zona_codigo IN (
                      SELECT bc.cd_comuna::text FROM analytics.barrios_cd bc WHERE bc.barrio_id::text = i.zona_codigo))))
  )
ORDER BY i.created_at DESC
LIMIT 200
"""

_FLOATS = ("precio", "administracion", "area_m2", "area_lote_m2")
# Para llamar al propietario: se ven al tocar "Contactar".
_CONTACTO = ("nombre_contacto", "telefono", "email_contacto", "horario_contacto")
# Para llegar a la puerta: solo el realtor que el propietario eligió.
_PRIVADOS = ("direccion", "matricula_inmobiliaria", "cedula_catastral")
_ACCESO_PRIVADO = ("contacto_nombre", "contacto_telefono", "indicaciones")
_ACCESO = ("urbanizacion_cerrada", "llaves_porteria", "contacto_relacion", "horario") + _ACCESO_PRIVADO


def _json(v: Any) -> dict:
    return (json.loads(v) if isinstance(v, str) else v) or {}


def presentar(row: Any) -> dict:
    """Fila → JSON del dashboard. Muestra toda la ficha; el contacto del
    propietario se revela al contactarlo y la dirección exacta al quedárselo."""
    d = dict(row)
    mio = d["mi_estado"] == "mio"
    for k in _FLOATS:
        d[k] = float(d[k]) if d[k] is not None else None
    d["created_at"] = d["created_at"].isoformat()
    d["amenidades"], d["fotos"] = list(d["amenidades"]), list(d["fotos"])
    d["caracteristicas"], d["declaraciones"] = _json(d["caracteristicas"]), _json(d["declaraciones"])
    d["comision_pct"] = d["caracteristicas"].get("comision_pct")
    tiene, acceso = d.pop("tiene_acceso"), {k: d.pop(k) for k in _ACCESO}
    if not mio and d["mi_estado"] != "contactando":
        for k in _CONTACTO:
            d[k] = None
    if not mio:
        for k in _PRIVADOS:
            d[k] = None
        for k in _ACCESO_PRIVADO:
            acceso[k] = None
        # ~100 m: ubica la cuadra, no la puerta.
        d["lat"] = round(d["lat"], 3) if d["lat"] is not None else None
        d["lon"] = round(d["lon"], 3) if d["lon"] is not None else None
        d["declaraciones"].pop("notas_owner", None)
    d["acceso"] = acceso if tiene else None
    total, pend = d.pop("dd_total"), d.pop("dd_pendientes")
    d["documentos_completos"] = bool(total) and pend == 0
    return d


async def listar(conn: Any, agent_id: Any) -> list[dict]:
    return [presentar(r) for r in await conn.fetch(_LISTA_SQL, agent_id)]


# ── Ficha completa de un lead asignado / del pool de rotación ─────────────────
# Mismo contenido que la ficha del pool abierto, para que el realtor decida con
# TODA la información (descripción, fotos, características, cómo se entra…).
_FICHA_SQL = """
SELECT i.id::text AS id, i.agent_id, i.estado::text AS intake_estado, i.abierto, i.zona_codigo,
       l.titulo, l.descripcion, l.direccion_aprox AS direccion, l.nombre_edificio,
       COALESCE(l.area_m2, i.area_m2) AS area_m2, l.area_lote_m2,
       COALESCE(l.habitaciones, i.habitaciones) AS habitaciones, COALESCE(l.banos, i.banos) AS banos,
       l.parqueaderos, l.estrato, l.antiguedad_anios, l.administracion, l.amoblado, l.mascotas, l.permite_airbnb,
       COALESCE(l.amenidades, '{}') AS amenidades, COALESCE(l.caracteristicas, '{}'::jsonb) AS caracteristicas,
       l.tour_url, l.video_url, l.matricula_inmobiliaria, l.cedula_catastral,
       l.nombre_contacto, l.telefono, l.email_contacto, l.horario_contacto,
       COALESCE(ST_Y(l.geom), ST_Y(i.geom)) AS lat, COALESCE(ST_X(l.geom), ST_X(i.geom)) AS lon,
       i.declaraciones,
       COALESCE((SELECT array_agg(m.url ORDER BY m.es_portada DESC, m.orden) FROM listing_media m
                  WHERE m.listing_id = l.id AND m.url NOT LIKE 'https://placeholder.s3.amazonaws.com/%'), '{}') AS fotos,
       ac.listing_id IS NOT NULL AS tiene_acceso, ac.urbanizacion_cerrada, ac.llaves_porteria,
       ac.contacto_nombre, ac.contacto_telefono, ac.contacto_relacion, ac.horario, ac.indicaciones
FROM intake i
LEFT JOIN listing l ON l.id = i.listing_id AND l.deleted_at IS NULL
LEFT JOIN listing_acceso ac ON ac.listing_id = l.id
WHERE i.id = $1
"""


async def ficha_lead(conn: Any, intake_id: str, agent_id: Any) -> dict:
    """Ficha de un intake asignado a este realtor o libre en el pool de su zona.
    Contacto y dirección exacta solo cuando ya lo aceptó (es suyo)."""
    try:
        iid = uuid.UUID(str(intake_id))
    except ValueError:
        raise PoolError(404, "Inmueble no encontrado")
    row = await conn.fetchrow(_FICHA_SQL, iid)
    if not row:
        raise PoolError(404, "Inmueble no encontrado")
    asignado_a_mi = row["agent_id"] == agent_id
    en_pool = row["intake_estado"] == "en_pool" and not row["abierto"]
    if not asignado_a_mi and not (en_pool and await atiende(conn, row["zona_codigo"], agent_id)):
        raise PoolError(403, "Este inmueble no está en tu bandeja")
    d = dict(row)
    for k in ("agent_id", "intake_estado", "abierto", "zona_codigo"):
        d.pop(k)
    mio = asignado_a_mi and row["intake_estado"] != "asignado"  # ya lo aceptó
    for k in ("area_m2", "area_lote_m2", "administracion"):
        d[k] = float(d[k]) if d[k] is not None else None
    d["amenidades"], d["fotos"] = list(d["amenidades"]), list(d["fotos"])
    d["caracteristicas"], d["declaraciones"] = _json(d["caracteristicas"]), _json(d["declaraciones"])
    tiene, acceso = d.pop("tiene_acceso"), {k: d.pop(k) for k in _ACCESO}
    if not mio:
        for k in _CONTACTO + _PRIVADOS:
            d[k] = None
        for k in _ACCESO_PRIVADO:
            acceso[k] = None
        d["lat"] = round(d["lat"], 3) if d["lat"] is not None else None
        d["lon"] = round(d["lon"], 3) if d["lon"] is not None else None
        d["declaraciones"].pop("notas_owner", None)
    d["acceso"] = acceso if tiene else None
    d["ubicacion_aproximada"] = not mio
    return d


# ── Acciones del realtor ──────────────────────────────────────────────────────

async def _bloquear(conn: Any, intake_id: str, agent_id: Any) -> Any:
    """Inmueble del pool, con candado: dos realtors no se lo pueden quedar a la vez."""
    try:
        iid = uuid.UUID(str(intake_id))
    except ValueError:
        raise PoolError(404, "Inmueble no encontrado")
    row = await conn.fetchrow(
        "SELECT i.id, i.zona_codigo, i.declaraciones, i.operacion::text AS operacion, "
        "l.id AS listing_id, l.agent_id, l.estado::text AS estado "
        "FROM intake i JOIN listing l ON l.id = i.listing_id "
        "WHERE i.id = $1 AND i.abierto AND l.deleted_at IS NULL AND NOT l.directo_dueno "
        "FOR UPDATE OF l, i", iid,
    )
    if not row:
        raise PoolError(404, "Inmueble no encontrado")
    if row["agent_id"] == agent_id:
        return row
    if not await atiende(conn, row["zona_codigo"], agent_id):
        raise PoolError(403, "Este inmueble no está en tu zona")
    if row["agent_id"] is not None:
        raise PoolError(409, "El propietario ya eligió a otro realtor")
    if row["estado"] in ("cerrado", "rechazado"):
        raise PoolError(409, "Este inmueble ya no está disponible")
    return row


async def responder(conn: Any, intake_id: str, agent_id: Any, interesa: bool) -> dict:
    """"Contactar al propietario" / "No me interesa". Se puede cambiar de opinión."""
    async with conn.transaction():
        row = await _bloquear(conn, intake_id, agent_id)
        if row["agent_id"] is not None:
            raise PoolError(409, "Este inmueble ya es tuyo")
        estado = "contactando" if interesa else "descartado"
        await _marcar(conn, row["listing_id"], agent_id, estado)
    return {"id": str(intake_id), "mi_estado": estado}


async def _marcar(conn: Any, listing_id: Any, agent_id: Any, estado: str) -> None:
    await conn.execute(
        "INSERT INTO listing_representante_abierto (listing_id, agent_id, estado) VALUES ($1, $2, $3) "
        "ON CONFLICT (listing_id, agent_id) DO UPDATE SET estado = EXCLUDED.estado, updated_at = now()",
        listing_id, agent_id, estado,
    )


async def quedarse(pool: Any, intake_id: str, agent_id: Any) -> dict:
    """El propietario le dio permiso → el inmueble es suyo y se publica."""
    from api.services.moderacion_service import aprobar

    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await _bloquear(conn, intake_id, agent_id)
            lid = row["listing_id"]
            if row["agent_id"] is not None:  # doble toque: ya es suyo
                return {"listing_id": str(lid), "estado": row["estado"], "nuevo": False}
            if not await conn.fetchval(
                "SELECT 1 FROM listing_representante_abierto WHERE listing_id = $1 AND agent_id = $2 "
                "AND estado = 'contactando'", lid, agent_id,
            ):
                raise PoolError(403, "Primero contacta al propietario")
            # en_revision → borrador: deja de esperar al equipo, ahora responde este realtor.
            await conn.execute(
                "UPDATE listing SET agent_id = $2, updated_at = now(), "
                "estado = CASE WHEN estado = 'en_revision' THEN 'borrador'::listing_estado ELSE estado END "
                "WHERE id = $1", lid, agent_id)
            await conn.execute(
                "UPDATE intake SET agent_id = $2, estado = 'aceptado', updated_at = now() WHERE id = $1", row["id"], agent_id)
            if not await conn.fetchval("SELECT 1 FROM due_diligence_item WHERE intake_id = $1 LIMIT 1", row["id"]):
                await insertar_checklist(conn, row["id"], row["operacion"], _json(row["declaraciones"]))
            ficha = await conn.fetchrow(
                "SELECT l.id, l.estado::text AS estado, l.published_at, l.tipo_inmueble::text AS tipo_inmueble, "
                "l.operacion::text AS operacion, l.precio, (l.geom IS NOT NULL) AS geom, l.barrio, l.municipio, "
                "l.area_m2, l.titulo, l.habitaciones, l.banos, (SELECT COUNT(*) FROM listing_media m "
                "WHERE m.listing_id = l.id AND m.url NOT LIKE 'https://placeholder.s3.amazonaws.com/%' AND m.es_portada) AS fotos_portada FROM listing l WHERE l.id = $1", lid,
            )
    listing = SimpleNamespace(**dict(ficha))
    # Si le faltan datos (o publicar falla) ya es suyo en borrador: lo completa y publica
    # desde su bandeja, con el flujo de siempre (/asignados/{id}/publicar).
    if listing.estado == "borrador" and datos_minimos_completos(listing)["ok"]:
        # verificar=False: publicar no da el sello «Verificada», ese lo dan los documentos.
        await aprobar(listing, str(agent_id), pool, verificar=False)
    return {"listing_id": str(lid), "estado": listing.estado, "nuevo": True}


async def soltar(conn: Any, intake_id: str, agent_id: Any) -> dict:
    """Ya no lo representa → vuelve al pool para que el propietario elija a otro."""
    async with conn.transaction():
        row = await _bloquear(conn, intake_id, agent_id)
        if row["agent_id"] != agent_id:
            raise PoolError(403, "Este inmueble no es tuyo")
        if row["estado"] == "cerrado":
            raise PoolError(409, "Este inmueble ya se cerró")
        await conn.execute("UPDATE listing SET agent_id = NULL, updated_at = now() WHERE id = $1", row["listing_id"])
        await conn.execute(
            "UPDATE intake SET agent_id = NULL, estado = 'en_pool', updated_at = now() WHERE id = $1", row["id"])
        await _marcar(conn, row["listing_id"], agent_id, "descartado")
    return {"id": str(intake_id), "mi_estado": "descartado"}


# ── Avisos y red de seguridad ─────────────────────────────────────────────────

async def avisar_zona(pool: Any, listing_id: str, barrio_id: Any) -> None:
    """Correo a todos los realtors de la zona. Best-effort: nunca tumba la publicación."""
    try:
        from api.utils.email import esc, send_email

        async with pool.acquire() as conn:
            agentes = await agentes_de_zona(conn, barrio_id)
            l = await conn.fetchrow(
                "SELECT tipo_inmueble::text AS tipo, operacion::text AS op, precio, "
                "COALESCE(barrio, 'tu zona') AS barrio FROM listing WHERE id = $1", listing_id)
        app_url = os.getenv("APP_URL", "https://medellin.social")
        from api.services import notificaciones_service as notif
        for a in agentes:
            # Campanita: también los que no tienen correo. Una vez por inmueble y realtor.
            await notif.notificar_agente(
                pool, a["id"], "lead_pool",
                f"Un propietario de {l['barrio']} busca realtor",
                f"{(l['tipo'] or 'Inmueble').capitalize()} en {l['op'] or 'venta'}. "
                "Llámalo; se lo queda el realtor al que le dé permiso.",
                notif.URL_BANDEJA, f"pool_abierto:{listing_id}",
            )
            if not a["email"]:
                continue
            try:
                await send_email(
                    a["email"], f"Nuevo inmueble en {l['barrio']}: un propietario busca realtor",
                    f"""
                    <h3 style="color:#1D9E75">Un propietario de tu zona busca realtor</h3>
                    <p>Hola {esc(a['nombre'])},</p>
                    <p><strong>{esc((l['tipo'] or '').capitalize())} en {esc(l['op'])}</strong> · {esc(l['barrio'])}
                    · ${float(l['precio'] or 0):,.0f} COP</p>
                    <p>Mira la ficha y, si te interesa, llama al propietario. Se lo queda el realtor al que
                    le dé permiso. Si no te interesa, no afecta tu puntaje.</p>
                    <p><a href="{app_url}/realtor/dashboard" style="color:#085041;font-weight:600">Ver el inmueble →</a></p>
                    """)
            except Exception:
                logger.exception("avisar_zona: falló el correo al agente %s", a["id"])
    except Exception:
        logger.exception("avisar_zona: listing %s", listing_id)


async def escalar_sin_realtor(pool: Any) -> int:
    """Nadie se lo quedó en SIN_REALTOR_HORAS → a la cola del equipo (en_revision). Los
    realtors lo siguen viendo y se lo pueden quedar. Corre en el cron de sweep_asignados."""
    r = await pool.execute(
        "UPDATE listing l SET estado = 'en_revision', updated_at = now() FROM intake i "
        "WHERE i.listing_id = l.id AND i.abierto AND l.estado = 'borrador' AND l.agent_id IS NULL "
        "AND l.deleted_at IS NULL AND i.created_at < now() - make_interval(hours => $1)", SIN_REALTOR_HORAS,
    )
    return int(r.split()[-1])
