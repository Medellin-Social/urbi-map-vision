"""GHL webhook receiver.

Regla de simetría: cada entrada es la INVERSA de una salida que ya mandamos.
Implementados: evento, tienda, listing, agent, visita (+ los handlers de pago:
agent_program, sponsorship, realtor_slot, listing_featured, plan, suscripcion). listing/evento/tienda/agent usan nombres
de campo NUESTROS (custom objects + Contact estándar); visita usa la API nativa de
Calendars/Appointments de GHL — su shape (status/startTime/endpoint) está ASUMIDO
de la doc pública, pendiente de confirmar contra un appointment real (ver marcador
ponytail en ghl_client.py y _upsert_visita_from_ghl).

referidor: entra el estado de la aplicación (aprobado/rechazado) y se aplica con el mismo
servicio que la consola (código, cuenta y correo) — la comisión/pago queda fuera por decisión
("lo de pagos no es necesario").

Sigue en 501 a propósito (pagos, excluido):
  - deal: convenio/venta con comisión → es pago; además no emitimos nada
    (push_deal_to_ghl es NotImplementedError) → nada que recibir.
El pago del agente SÍ se recibe, pero por su handler propio (`agent_program`,
`sponsorship`, `realtor_slot`): status de que pagó + qué pagó → agent_program_pago
+ agent.registro_pagado_at/cert_plan. Eso cubre "verificar que el agente pagó".

Dirección por entidad:
  - listing, deal: bidireccional (confirmado 2026-08-27) -> este router los
    recibe, ghl_client.py los envía.
  - evento, tienda: bidireccional (decisión 2026-08-28, reemplaza el "solo
    salida" de 2026-08-27 para tienda) -> la administración de eventos y
    negocios locales (destacados por alcance barrio/comuna/ciudad, migración
    0079) pasa a vivir en GHL, que va a empujar hacia nuestra API. Handlers
    todavía sin implementar acá abajo — bloqueado por el mismo motivo que
    listing/deal: falta el contrato real de Talal (firma del webhook, payload
    de ejemplo, nombres de campo). tienda ya tiene el push saliente
    implementado y funcionando (push_tienda_to_ghl) — lo que falta acá es
    solo la dirección de entrada.

Todo lo que depende del contrato real (firma del webhook, nombres de campo
del payload) está sin implementar a propósito — mejor un 501 explícito que
adivinar un mapeo de payload y fallar en silencio contra datos reales.

Nada de esto arranca en el startup ni corre nada al importar el módulo — el
crash de la migración 0081 (listing.barrio_id, revertida) fue por tocar el
arranque de la app sin red de seguridad; este router no repite ese patrón,
las excepciones solo ocurren dentro del handler de la request.

Dedup: listing.id es uuid, deals.id es integer — por eso ghl_object_mapping
(migración 0082) guarda internal_object_id como TEXT con object_type como
discriminador, en vez de una tabla de mapeo por entidad.

Loop-prevention (two-way sync): cuando este receptor sí escriba en nuestra
DB, esa escritura NO debe re-emitir un evento hacia GHL — pendiente de
diseñar cuando el contrato de Talal confirme si GHL notifica sus propios
webhooks de "outbound" o si el loop hay que cortarlo acá con un flag interno.

Necesario de Talal antes de implementar upgrade():
  - Firma del webhook (header + algoritmo) -> ghl_client.verificar_webhook
  - Payload de ejemplo real por entidad (listing/deal), para saber los
    nombres de campo exactos del lado GHL
  - Si el mismo endpoint recibe ambas entidades (con un campo tipo/object en
    el payload) o si Talal expone una URL por entidad
"""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, HTTPException, Request

from api.cache import sincronizar_destacados_en_cache
from api.db import get_pool
from api.limiter import limiter
from api.services.comisiones_service import acreditar_venta, usd_desde_cop
from api.utils import ghl_client

import logging
import os
import uuid

logger = logging.getLogger(__name__)

router = APIRouter()


# Reverse de ghl_client._listing_campos_to_properties (mismos nombres de campo,
# §16 PDF) + inversa de los dropdowns confirmados (§5). Un valor de GHL que no
# esté en el reverse se descarta (mismo criterio que _map_choice en el outbound:
# no corromper la columna con un label desconocido).
_OPERACION_FROM_GHL = {"sale": "venta", "rent": "arriendo"}
_TIPO_INMUEBLE_FROM_GHL = {"apartment": "apartamento", "house": "casa"}
_ESTADO_FROM_GHL = {"draft": "borrador", "approved": "publicado"}
_MONEDA_FROM_GHL = {"cop": "COP", "usd": "USD"}


def _num(v):
    """GHL manda números de custom object a veces como str. A número o None (None
    se descarta del UPDATE, no pisa la columna con basura)."""
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return v
    try:
        return float(v) if "." in str(v) else int(v)
    except (TypeError, ValueError):
        return None


def _listing_payload_to_row(props: dict) -> dict:
    row = {
        "direccion_aprox": props.get("property_address"),
        "titulo": props.get("listing_title"),
        "estado": _ESTADO_FROM_GHL.get(str(props.get("listing_status") or "").lower()),
        "operacion": _OPERACION_FROM_GHL.get(str(props.get("operation") or "").lower()),
        "tipo_inmueble": _TIPO_INMUEBLE_FROM_GHL.get(str(props.get("property_type") or "").lower()),
        "municipio": props.get("municipality"),
        "barrio": props.get("barrio"),
        "precio": _num(props.get("price")),
        "moneda": _MONEDA_FROM_GHL.get(str(props.get("currency") or "").lower()),
        "administracion": _num(props.get("administration_hoa_fee")),
        "area_m2": _num(props.get("area_m2")),
        "area_lote_m2": _num(props.get("lot_area_m2")),
        "habitaciones": _num(props.get("bedrooms")),
        "banos": _num(props.get("bathrooms")),
        "parqueaderos": _num(props.get("parking_spaces")),
        "estrato": _num(props.get("estrato")),
        "antiguedad_anios": _num(props.get("property_age_years")),
        "descripcion": props.get("listing_description"),
        "video_url": _safe_url(props.get("video_url")),
        "tour_url": _safe_url(props.get("virtual_tour_url")),
        "amoblado": _as_bool(props.get("furnished")),
        "mascotas": _as_bool(props.get("pets_allowed")),
        "permite_airbnb": _as_bool(props.get("airbnb_allowed")),
        "nombre_contacto": props.get("contact_name"),
        "telefono": props.get("contact_phone"),
        "email_contacto": props.get("contact_email"),
        "horario_contacto": props.get("preferred_contact_hours"),
        "mostrar_exacto": _as_bool(props.get("exact_address_public")),
        # NO entran por webhook aunque SÍ los mandamos (asimetría deliberada):
        #   - verificado: sello «Verificada» se gana con due diligence, no por
        #     editar el Contact/record en GHL.
        #   - destacado: posición Featured es una promoción PAGADA (admin/pago).
        # Aceptarlos inbound dejaría regalar sello de confianza / posición pagada
        # con una edición en el CRM, saltándose los gates. estado SÍ entra (es el
        # publicar/despublicar operativo, el bidireccional confirmado 2026-08-27).
    }
    return {k: v for k, v in row.items() if v is not None}


async def _upsert_listing_from_ghl(payload: dict) -> None:
    """Target: public.listing (uuid PK). Entrada GHL→nosotros — inversa exacta de
    ghl_client._listing_campos_to_properties (los nombres de campo del lado GHL son
    NUESTROS: custom object real_estate_listing, no un contrato opaco de Talal).

    SOLO update: los listings nacen en la plataforma (owner/realtor publica); GHL
    los edita, no los origina → sin INSERT (evita adivinar FKs NOT NULL: owner_id,
    geom, slug…). Identidad: website_listing_id (uuid que mandamos en el outbound)
    o, si no viene, ghl_object_id vía ghl_object_mapping. Update parcial: None se
    descarta, no pisa columnas que el payload no trae. Loop-prevention: NO llama
    sync_listing (entrada no re-emite salida)."""
    props = payload.get("properties") or payload
    ghl_object_id = payload.get("ghl_object_id") or props.get("ghl_object_id") or payload.get("id")
    website_listing_id = props.get("website_listing_id") or payload.get("website_listing_id")

    pool = get_pool()
    internal_id = str(website_listing_id) if website_listing_id else None
    if not internal_id and ghl_object_id:
        internal_id = await pool.fetchval(
            "SELECT internal_object_id FROM public.ghl_object_mapping "
            "WHERE object_type = 'listing' AND ghl_object_id = $1",
            str(ghl_object_id),
        )
    if not internal_id:
        raise ValueError("listing: falta website_listing_id o mapeo de ghl_object_id")

    row = _listing_payload_to_row(props)
    if row:
        sets = [f"{col} = ${i + 1}" for i, col in enumerate(row)]
        params = list(row.values()) + [internal_id]
        updated = await pool.fetchval(
            f"UPDATE public.listing SET {', '.join(sets)}, updated_at = NOW() "
            f"WHERE id = ${len(params)}::uuid AND deleted_at IS NULL RETURNING id",
            *params,
        )
        if updated is None:
            raise ValueError(f"listing {internal_id} no existe o está borrado")
    await _link_mapping(pool, "listing", internal_id, ghl_object_id)


async def _upsert_deal_from_ghl(payload: dict) -> None:
    """Target: public.deals (integer PK, FK tienda_id/barrio_id/ciudad_id)."""
    raise NotImplementedError("ghl_webhook: falta contrato de payload para deal")


def _parse_dt(v):
    """ISO string → naive datetime (eventos.fecha_* son TIMESTAMP sin tz)."""
    if not v:
        return None
    return datetime.fromisoformat(str(v).replace("Z", "+00:00")).replace(tzinfo=None)


def _as_bool(v):
    if isinstance(v, bool):
        return v
    if v is None:
        return None
    return str(v).strip().lower() in ("yes", "true", "1")


# Reverse de ghl_client._evento_campos_to_properties — mismos nombres de campo
# (§1 del contrato). Solo mapea lo que GHL manda; None se descarta para que el
# UPDATE sea parcial (no pisa columnas que el payload no trae).
def _safe_url(v):
    """URL http(s) válida o None. GHL escribe directo a campos que se renderizan
    en páginas públicas: un javascript:/data: URL sería XSS almacenado. Si es
    inválida se descarta el campo (el resto del payload sigue), y se loguea."""
    from api.utils.urls import require_safe_url
    try:
        return require_safe_url(str(v)) if v is not None else None
    except ValueError:
        logger.warning("ghl_webhook: URL descartada por insegura: %.80r", v)
        return None


def _evento_payload_to_row(props: dict) -> dict:
    row = {
        "titulo": props.get("event_title"),
        "descripcion": props.get("event_description"),
        "categoria": props.get("category"),
        "tipo_audiencia": props.get("audience_type"),
        "fecha_inicio": _parse_dt(props.get("start_date")),
        "fecha_fin": _parse_dt(props.get("end_date")),
        "precio": props.get("price"),
        "gratuito": _as_bool(props.get("is_free")),
        "url_externo": _safe_url(props.get("external_url")),
        "foto_url": _safe_url(props.get("photo_url")),
        "organizador": props.get("organizer"),
        "max_asistentes": props.get("max_attendees"),
        "activo": _as_bool(props.get("is_active")),
        "destacado": _as_bool(props.get("is_featured")),
        "destacado_nivel": props.get("featured_scope"),
        "destacado_zona_codigo": props.get("featured_zone_code"),
        "barrio_id": int(props["website_barrio_id"]) if str(props.get("website_barrio_id") or "").isdigit() else None,
    }
    return {k: v for k, v in row.items() if v is not None}


async def _link_mapping(pool, object_type: str, internal_id, ghl_object_id) -> None:
    """Registra/actualiza la identidad internal↔GHL en ghl_object_mapping, para que
    el próximo webcall (entrada o salida) resuelva el record sin adivinar."""
    if not ghl_object_id:
        return
    await pool.execute(
        """
        INSERT INTO public.ghl_object_mapping
            (object_type, internal_object_id, ghl_object_id, ghl_location_id, sync_status, last_synced_at)
        VALUES ($1, $2, $3, $4, 'synced', now())
        ON CONFLICT (object_type, internal_object_id) DO UPDATE SET
            ghl_object_id = EXCLUDED.ghl_object_id, sync_status = 'synced', last_synced_at = now()
        """,
        object_type, str(internal_id), str(ghl_object_id), ghl_client._GHL_LOCATION_ID,
    )


async def _upsert_evento_from_ghl(payload: dict) -> None:
    """Target: public.eventos (GHL es la fuente: crea/edita/aprueba/rechaza).

    Identidad: `website_event_id` (nuestro id, que mandamos en el outbound) si GHL
    lo trae; si no, el `ghl_object_id` resuelto vía public.ghl_object_mapping; si
    tampoco, es un evento nacido en GHL → INSERT nuevo con fuente='interno'
    (bucket admin, evita migrar el CHECK de fuente) y fuente_id NULL (no tocar el
    índice UNIQUE(fuente,fuente_id) — la identidad vive en ghl_object_mapping).

    Loop-prevention: NO llama sync_evento — una escritura de entrada no debe
    re-emitir el evento hacia GHL."""
    props = payload.get("properties") or payload
    ghl_object_id = payload.get("ghl_object_id") or props.get("ghl_object_id") or payload.get("id")
    website_event_id = props.get("website_event_id") or payload.get("website_event_id")

    pool = get_pool()
    internal_id = None
    if str(website_event_id or "").isdigit():
        internal_id = int(website_event_id)
    elif ghl_object_id:
        internal_id = await pool.fetchval(
            "SELECT internal_object_id::int FROM public.ghl_object_mapping "
            "WHERE object_type = 'evento' AND ghl_object_id = $1",
            str(ghl_object_id),
        )

    row = _evento_payload_to_row(props)

    if internal_id:
        if row:
            sets = [f"{col} = ${i + 1}" for i, col in enumerate(row)]
            params = list(row.values()) + [internal_id]
            updated = await pool.fetchval(
                f"UPDATE public.eventos SET {', '.join(sets)}, updated_at = NOW() "
                f"WHERE id = ${len(params)} RETURNING id",
                *params,
            )
            if updated is None:
                raise ValueError(f"evento {internal_id} no existe")
        await _link_mapping(pool, "evento", internal_id, ghl_object_id)
        return

    # INSERT — evento nacido en GHL
    if not row.get("titulo") or not row.get("fecha_inicio"):
        raise ValueError("evento nuevo requiere event_title y start_date")
    row.setdefault("activo", False)   # nace pendiente hasta que GHL lo marque activo
    row["fuente"] = "interno"
    cols = list(row)
    placeholders = [f"${i + 1}" for i in range(len(cols))]
    new_id = await pool.fetchval(
        f"INSERT INTO public.eventos ({', '.join(cols)}) VALUES ({', '.join(placeholders)}) RETURNING id",
        *row.values(),
    )
    await _link_mapping(pool, "evento", new_id, ghl_object_id)


# Reverse de los mapeos de salida de ghl_client (_tienda_campos_to_standard +
# _tienda_campos_to_custom). §2 del contrato.
_PRICE_RANGE_FROM_GHL = {"budget": "$", "moderate": "$$", "upscale": "$$$", "luxury": "$$$$"}
# business_listing_status (Pending/Approved/Published/Rejected) → activo (§2)
_LISTING_STATUS_ACTIVE = {"approved": True, "published": True, "pending": False, "rejected": False}


def _tienda_payload_to_row(props: dict) -> dict:
    # activo: business_listing_status manda; si no viene, cae a `active`
    activo = None
    status = props.get("business_listing_status")
    if status is not None:
        activo = _LISTING_STATUS_ACTIVE.get(str(status).strip().lower())
    elif props.get("active") is not None:
        activo = _as_bool(props.get("active"))
    row = {
        "nombre": props.get("name"),
        "telefono": props.get("phone"),
        "website": _safe_url(props.get("website")),
        "direccion": props.get("address"),
        "descripcion": props.get("description"),
        "subcategoria": props.get("business_subcategory"),
        "whatsapp": props.get("whatsapp"),
        "instagram": props.get("instagram"),
        "google_place_id": props.get("google_place_id"),
        "precio_rango": _PRICE_RANGE_FROM_GHL.get(str(props.get("price_range") or "").lower()),
        "verificado": _as_bool(props.get("verified")),
        "destacado": _as_bool(props.get("featured")),
        "featured_badge": _as_bool(props.get("featured_badge")),
        "featured_desde": _parse_dt(props.get("featured_since")),
        "rating_google": props.get("google_rating"),
        "activo": activo,
        "destacado_nivel": props.get("featured_scope"),
        "destacado_zona_codigo": props.get("featured_zone_code"),
        "categoria": props.get("business_category"),
        "barrio_id": int(props["website_barrio_id"]) if str(props.get("website_barrio_id") or "").isdigit() else None,
    }
    # ponytail: `operating_hours` (jsonb horario) se omite — encoding dict→jsonb en
    # asyncpg es fiddly y es bajo valor; agregar con codec si GHL edita horarios.
    return {k: v for k, v in row.items() if v is not None}


async def _upsert_tienda_from_ghl(payload: dict) -> None:
    """Target: public.tiendas (GHL es la fuente del admin de negocios locales).

    Salida (push_tienda_to_ghl) ya existe y está wired (admin aprobar/editar →
    sync_tienda); esto es la ENTRADA. Identidad: `website_business_id` (nuestro id)
    si GHL lo trae; si no, `ghl_object_id` vía ghl_object_mapping (ese mapeo ya lo
    mantiene el push de salida); si tampoco, INSERT nuevo (negocio nacido en GHL).

    Loop-prevention: NO llama sync_tienda — entrada no re-emite salida."""
    props = payload.get("properties") or payload
    ghl_object_id = payload.get("ghl_object_id") or props.get("ghl_object_id") or payload.get("id")
    website_business_id = props.get("website_business_id") or payload.get("website_business_id")

    pool = get_pool()
    internal_id = None
    if str(website_business_id or "").isdigit():
        internal_id = int(website_business_id)
    elif ghl_object_id:
        internal_id = await pool.fetchval(
            "SELECT internal_object_id::int FROM public.ghl_object_mapping "
            "WHERE object_type = 'tienda' AND ghl_object_id = $1",
            str(ghl_object_id),
        )

    row = _tienda_payload_to_row(props)

    if internal_id:
        if row:
            sets = [f"{col} = ${i + 1}" for i, col in enumerate(row)]
            params = list(row.values()) + [internal_id]
            updated = await pool.fetchval(
                f"UPDATE public.tiendas SET {', '.join(sets)}, updated_at = NOW() "
                f"WHERE id = ${len(params)} RETURNING id",
                *params,
            )
            if updated is None:
                raise ValueError(f"tienda {internal_id} no existe")
        await _link_mapping(pool, "tienda", internal_id, ghl_object_id)
        return

    # INSERT — negocio nacido en GHL
    if not row.get("nombre"):
        raise ValueError("negocio nuevo requiere name")
    row.setdefault("activo", False)   # nace pendiente hasta aprobación
    cols = list(row)
    placeholders = [f"${i + 1}" for i in range(len(cols))]
    new_id = await pool.fetchval(
        f"INSERT INTO public.tiendas ({', '.join(cols)}) VALUES ({', '.join(placeholders)}) RETURNING id",
        *row.values(),
    )
    await _link_mapping(pool, "tienda", new_id, ghl_object_id)


# Estado de la aplicación de referido que GHL puede mandar. Aprobar y rechazar pasan por el MISMO
# servicio que usa la consola (aplicaciones_service): aprobar genera el código de referido, crea la
# cuenta afiliado/embajador y manda el correo; rechazar guarda el motivo y avisa. Antes el handler solo
# escribía `estado` en la fila: la persona quedaba «aprobada» sin código ni panel.
# Cualquier otro valor (p. ej. «pendiente») se ignora: los estados internos son
# nuevo/revisando/aprobado/rechazado, y pisar uno con otro sacaría la solicitud de la cola de la consola.
# La comisión/`referidos` (el pago) queda fuera por decisión. ASUMIDO el nombre del campo de status.
_ESTADO_FROM_GHL_REFERIDOR = {
    "approved": "aprobado", "aprobado": "aprobado",
    "rejected": "rechazado", "rechazado": "rechazado",
}
_GHL_ACTOR = "ghl"  # queda en aplicacion_referidor.revisado_por
_MOTIVO_GHL_DEFAULT = "Rechazada desde GHL"


async def _upsert_referidor_from_ghl(payload: dict) -> None:
    """Target: public.aplicacion_referidor — aprobar/rechazar la aplicación cuando el equipo la
    gestiona en GHL, con la misma lógica que la consola (código + cuenta + correo al aprobar;
    motivo + correo al rechazar). Idempotente: reenviar «aprobado» no regenera el código. La comisión
    (el pago al afiliado/embajador) NO entra acá a propósito.

    SOLO update: la aplicación nace en nuestros forms (/afiliados, /embajadores);
    GHL no la origina. Identidad: website_referidor_id (si lo mandamos) o email.
    Loop-prevention: NO llama sync_referidor. Conflictos de negocio (ya rechazada, barrio tomado)
    salen como 409/422 para que se vean en el log de webhooks de GHL."""
    from api.services import aplicaciones_service as apps

    props = payload.get("properties") or payload
    website_id = props.get("website_referidor_id") or payload.get("website_referidor_id")
    email = (props.get("email") or payload.get("email") or "").strip().lower()
    status_raw = str(props.get("status") or props.get("application_status") or props.get("estado") or "").strip().lower()
    estado = _ESTADO_FROM_GHL_REFERIDOR.get(status_raw)
    if not estado:
        logger.warning("ghl_webhook referidor: status %r no accionable — ignorado", status_raw or "—")
        return

    pool = get_pool()
    internal_id = None
    if str(website_id or "").isdigit():
        internal_id = int(website_id)
    elif email:
        internal_id = await pool.fetchval(
            "SELECT id FROM public.aplicacion_referidor WHERE lower(email) = $1 "
            "ORDER BY created_at DESC LIMIT 1", email)
    if not internal_id:
        logger.warning("ghl_webhook referidor: no resuelve (email=%s) — ignorado", email or "—")
        return

    try:
        if estado == "aprobado":
            res = await apps.aprobar_referidor(pool, internal_id, _GHL_ACTOR)
        else:
            motivo = str(props.get("motivo") or props.get("reason") or props.get("rejection_reason") or "").strip()
            res = await apps.rechazar_referidor(pool, internal_id, motivo[:500] or _MOTIVO_GHL_DEFAULT, _GHL_ACTOR)
    except HTTPException as e:
        logger.warning("ghl_webhook referidor #%s → %s rechazado por el servicio (%s): %s",
                       internal_id, estado, e.status_code, e.detail)
        raise
    logger.info("ghl_webhook referidor #%s → %s", internal_id, res.get("estado"))


async def _upsert_agent_from_ghl(payload: dict) -> None:
    """Target: public.agent. Agent = Contact (confirmado 2026-10-03). Entrada
    GHL→nosotros: refleja ediciones del Contact. SOLO los campos estándar que
    mandamos en upsert_contact (nombre/teléfono) — los custom fields agent_* (§4a)
    no se envían todavía, así que tampoco se reciben ("lo mismo que enviamos").

    email NO se escribe: es identidad y está ligado a usuarios — un cambio de email
    del lado GHL no debe reasignar la cuenta. SOLO update: el agente nace en el
    registro (usuario + estado); GHL no lo origina. Identidad: ghl_object_id
    (contact id) vía ghl_object_mapping, o email conocido. Loop-prevention: NO llama
    sync_agent."""
    props = payload.get("properties") or payload
    ghl_contact_id = payload.get("ghl_object_id") or props.get("ghl_object_id") or payload.get("id")
    email = (props.get("email") or payload.get("email") or "").strip().lower()
    first = (props.get("firstName") or props.get("first_name") or "").strip()
    last = (props.get("lastName") or props.get("last_name") or "").strip()
    nombre = (props.get("name") or props.get("fullName") or f"{first} {last}").strip() or None
    telefono = (props.get("phone") or "").strip() or None

    pool = get_pool()
    agent_id = None
    if ghl_contact_id:
        agent_id = await pool.fetchval(
            "SELECT internal_object_id FROM public.ghl_object_mapping "
            "WHERE object_type = 'agent' AND ghl_object_id = $1", str(ghl_contact_id))
    if not agent_id and email:
        agent_id = await pool.fetchval("SELECT id::text FROM public.agent WHERE lower(email) = $1", email)
    if not agent_id:
        raise ValueError("agent: no se pudo resolver (sin mapeo ni email conocido)")

    row = {k: v for k, v in (("nombre", nombre), ("telefono", telefono)) if v is not None}
    if row:
        sets = [f"{col} = ${i + 1}" for i, col in enumerate(row)]
        params = list(row.values()) + [agent_id]
        await pool.execute(
            f"UPDATE public.agent SET {', '.join(sets)}, updated_at = NOW() WHERE id = ${len(params)}::uuid",
            *params)
    await _link_mapping(pool, "agent", agent_id, ghl_contact_id)


# Reverse del push de visita (ghl_client._ESTADO_TO_APPT). ponytail: el shape del
# webhook de appointment (appointmentStatus/startTime/id) está ASUMIDO — confirmar
# contra un payload real (mismo marcador que en ghl_client).
_ESTADO_FROM_APPT = {
    "new": "pendiente", "confirmed": "confirmada", "showed": "realizada",
    "noshow": "no_asistio", "cancelled": "cancelada", "invalid": "cancelada",
}


def _parse_dt_tz(v):
    """ISO con offset → datetime AWARE (visita_solicitud.fecha_visita es
    timestamptz — a diferencia de eventos.fecha_* que es sin tz). Conservar el
    offset o la cita queda a la hora equivocada."""
    if not v:
        return None
    try:
        return datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None


async def _upsert_visita_from_ghl(payload: dict) -> None:
    """Target: public.visita_solicitud. Entrada GHL→nosotros: el comprador
    confirma/reprograma/cancela/atiende en el Calendar (appointment) → se refleja
    acá (estado + fecha_visita).

    SOLO update: los leads nacidos en GHL ya tienen su camino deduplicado
    (POST /api/v1/ghl/leads, idempotente por external_id) — NO se inserta acá para
    no duplicar ni crear filas sin ruteo. Si no resuelve a una visita conocida, se
    ignora (log). Identidad: website_visita_id → external_id → event_id vía
    ghl_object_mapping. Loop-prevention: NO llama sync_visita."""
    props = payload.get("properties") or payload
    event_id = payload.get("ghl_object_id") or props.get("ghl_object_id") or payload.get("id")
    website_visita_id = props.get("website_visita_id") or payload.get("website_visita_id")
    external_id = props.get("external_id") or payload.get("external_id")

    pool = get_pool()
    internal_id = str(website_visita_id) if website_visita_id else None
    if not internal_id and external_id:
        internal_id = await pool.fetchval(
            "SELECT id::text FROM public.visita_solicitud WHERE external_id = $1", str(external_id))
    if not internal_id and event_id:
        internal_id = await pool.fetchval(
            "SELECT internal_object_id FROM public.ghl_object_mapping "
            "WHERE object_type = 'visita' AND ghl_object_id = $1", str(event_id))
    if not internal_id:
        logger.warning("ghl_webhook visita: no resuelve (event=%s external=%s) — ignorada",
                       event_id, external_id)
        return

    row = {}
    estado = _ESTADO_FROM_APPT.get(str(props.get("appointmentStatus") or props.get("status") or "").lower())
    if estado:
        row["estado"] = estado
    fecha = _parse_dt_tz(props.get("startTime") or props.get("start_time"))
    if fecha:
        row["fecha_visita"] = fecha

    if row:
        try:
            previa = await pool.fetchrow(
                "SELECT estado, fecha_visita, agent_id FROM public.visita_solicitud WHERE id = $1::uuid",
                internal_id)
        except Exception:
            previa = None
        sets = [f"{col} = ${i + 1}" for i, col in enumerate(row)]
        params = list(row.values()) + [internal_id]
        updated = await pool.fetchval(
            f"UPDATE public.visita_solicitud SET {', '.join(sets)}, updated_at = NOW() "
            f"WHERE id = ${len(params)}::uuid RETURNING id",
            *params,
        )
        if updated is None:
            raise ValueError(f"visita {internal_id} no existe")
        await _campanita_visita_ghl(pool, internal_id, previa, row)
    await _link_mapping(pool, "visita", internal_id, event_id)


async def _campanita_visita_ghl(pool, visita_id: str, previa, cambio: dict) -> None:
    """El comprador canceló o movió la visita desde GHL → aviso al realtor."""
    if not previa or not previa["agent_id"]:
        return
    from api.services import notificaciones_service as notif
    if cambio.get("estado") == "cancelada" and previa["estado"] != "cancelada":
        await notif.notificar_agente(pool, previa["agent_id"], "visita_cancelada",
                                     "Te cancelaron una visita", "El comprador canceló. Ese espacio queda libre.",
                                     notif.URL_AGENDA, f"visita_cancelada:{visita_id}")
    elif (cambio.get("fecha_visita") and previa["fecha_visita"]
          and cambio["fecha_visita"] != previa["fecha_visita"] and cambio.get("estado") != "cancelada"):
        await notif.notificar_agente(pool, previa["agent_id"], "visita_movida",
                                     "Te movieron una visita",
                                     f"Nueva fecha: {notif.fmt_bogota(cambio['fecha_visita'])}.",
                                     notif.URL_AGENDA,
                                     f"visita_movida:{visita_id}:{cambio['fecha_visita'].isoformat()}")


async def _registrar_pago_huerfano(conn, pago_ref, agent_id, email, zona_nivel, zona_codigo, meses, motivo) -> None:
    """Cola para humano: pago cobrado sin slot. Idempotente por pago_ref; nunca rompe el webhook."""
    try:
        await conn.execute(
            "INSERT INTO realtor_pago_huerfano (pago_ref, agent_id, agent_email, zona_nivel, zona_codigo, meses, motivo) "
            "VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (pago_ref) DO UPDATE SET motivo = EXCLUDED.motivo",
            pago_ref, agent_id, email or None, zona_nivel, zona_codigo, meses, motivo)
    except Exception:
        logger.exception("no se pudo registrar pago huérfano pago_ref=%s", pago_ref)


async def _campanita_pago(agent_id, pago_ref: str, cuerpo: str) -> None:
    """Campanita del realtor: su pago quedó aplicado. Una vez por pago (dedupe pago_ref)."""
    from api.services import notificaciones_service as notif
    await notif.notificar_agente(get_pool(), agent_id, "pago", "Pago aprobado", cuerpo,
                                 notif.URL_CUENTA, f"pago:{pago_ref}")


def _pago_ref_invalido(pago_ref: str) -> bool:
    """Sin pago_ref real no hay idempotencia. GHL manda el texto 'null'/'undefined' (o deja la
    etiqueta '{{order.id}}' sin resolver) cuando el workflow corre sin una orden (Test workflow)."""
    r = (pago_ref or "").strip().lower()
    return not r or r in ("simulado", "null", "none", "undefined", "nan") or "{{" in r


def _texto_ghl(v) -> str:
    """Campo de contacto de GHL; 'null' o una etiqueta '{{...}}' sin resolver cuentan como vacío."""
    s = str(v or "").strip()
    return "" if s.lower() in ("null", "none", "undefined", "nan") or "{{" in s else s


async def _activar_slot_realtor_preferido(payload: dict) -> None:
    """Pago aprobado en Stripe (vía GHL) -> activa/renueva el slot de Realtor Preferido.

    Payload (workflow GHL "Pago aprobado"): {object_type:"realtor_slot", agent_email | agent_id,
    zona_nivel:"barrio"|"comuna", zona_codigo, pago_ref (id de la orden)}. Cada pago activa un mes.
    Idempotente por pago_ref: reenviar el mismo pago no extiende dos veces."""
    from api.services.realtor_preferido_service import (SlotError, marcar_intencion_slot, procesar_pago_slot,
                                                         resolver_zona_pago)

    props = payload.get("properties") or payload
    agent_id = props.get("agent_id")
    email = (props.get("agent_email") or "").strip().lower()
    # GHL manda la zona desde campos del contacto; si están vacíos se usa la que eligió en el sitio.
    zona_nivel = _texto_ghl(props.get("zona_nivel")).lower() or None
    zona_codigo = _texto_ghl(props.get("zona_codigo"))
    pago_ref = str(props.get("pago_ref") or "").strip()
    if _pago_ref_invalido(pago_ref):
        # Sin pago_ref real no hay idempotencia: un reenvío extendería el slot dos veces.
        raise HTTPException(status_code=400, detail="falta pago_ref (id de la orden)")
    if zona_nivel not in (None, "barrio", "comuna") or (not agent_id and not email):
        raise HTTPException(status_code=400, detail="zona_nivel inválido o falta agent_id/agent_email")
    if agent_id:
        try:
            agent_id = str(uuid.UUID(str(agent_id)))
        except ValueError:
            raise HTTPException(status_code=400, detail="agent_id inválido")
    try:
        int(props.get("meses") or 1)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="meses inválido")
    meses = 1  # GHL cobra la zona mes a mes: un pago = un mes, diga lo que diga el campo
    pool = get_pool()
    async with pool.acquire() as conn:
        if await conn.fetchval("SELECT estado FROM realtor_pago_huerfano WHERE pago_ref = $1", pago_ref) == "resuelto":
            return  # una persona ya resolvió este pago a mano: un reenvío no lo aplica otra vez
        if agent_id:
            agent_id = await conn.fetchval(
                "SELECT id::text FROM agent WHERE id = $1::uuid AND estado::text = 'activo'", agent_id)
        else:
            agent_id = await conn.fetchval(
                "SELECT id::text FROM agent WHERE lower(email) = $1 AND estado::text = 'activo'", email)
        if not agent_id:
            await _registrar_pago_huerfano(conn, pago_ref, None, email, zona_nivel or "", zona_codigo, meses,
                                           "agente activo no encontrado")
            raise HTTPException(status_code=404, detail="agente activo no encontrado")
    try:
        if not zona_nivel or not zona_codigo:
            async with pool.acquire() as conn:
                zona_nivel, zona_codigo = await resolver_zona_pago(conn, str(agent_id), zona_nivel, pago_ref,
                                                                   zona_codigo or None)
        r = await procesar_pago_slot(pool, str(agent_id), zona_nivel, zona_codigo, meses, pago_ref)
    except SlotError as e:
        # Dinero cobrado pero sin slot: requiere acción humana (reasignar o reembolsar).
        logger.error("realtor_slot PAGO SIN SLOT pago_ref=%s agent=%s zona=%s/%s: %s",
                     pago_ref, agent_id, zona_nivel, zona_codigo, e)
        async with pool.acquire() as conn:
            await _registrar_pago_huerfano(conn, pago_ref, str(agent_id), email, zona_nivel or "", zona_codigo, meses, str(e))
        raise HTTPException(status_code=409, detail=str(e))
    if r.get("accion") == "duplicado":
        return  # reenvío del mismo pago: ya procesado, nada que sincronizar
    try:
        async with pool.acquire() as conn:
            await marcar_intencion_slot(conn, str(agent_id), zona_nivel, zona_codigo, pago_ref)
    except Exception:  # noqa: BLE001 — el cupo ya quedó activo
        logger.exception("no se marcó la intención de zona pago_ref=%s", pago_ref)
    await _campanita_pago(agent_id, pago_ref, "Tu cupo de Realtor Preferido quedó activo.")
    from api.utils import ghl_client
    ghl_client.spawn(ghl_client.sync_agent_safe(agent_id))
    # Calendario propio del realtor (idempotente; best-effort, no frena el pago).
    ghl_client.spawn(ghl_client.ensure_agent_calendar(str(agent_id)))


async def _pago_agent_program(payload: dict) -> None:
    """Pago aprobado (GHL → Stripe) del Programa de agentes. Único producto cobrable:
    cert_cuota (certificación, $99 único) — registro y anuncios son gratis.

    Payload (workflow GHL "Pago aprobado"): {object_type:"agent_program",
    producto:"cert_cuota", agent_email | agent_id, pago_ref (id de la orden/factura)}.
    Idempotente por pago_ref."""
    from api.services.agent_program_service import ProgramError, procesar_pago

    props = payload.get("properties") or payload
    pool = get_pool()
    agent_id = props.get("agent_id")
    email = (props.get("agent_email") or "").strip().lower()
    producto = (props.get("producto") or "").strip()
    pago_ref = (props.get("pago_ref") or "").strip()
    listing_url = (props.get("listing_url") or "").strip() or None
    if not producto or not pago_ref or (not agent_id and not email):
        raise HTTPException(status_code=400, detail="falta producto, pago_ref o agent_id/agent_email")
    async with pool.acquire() as conn:
        if not agent_id:
            agent_id = await conn.fetchval(
                "SELECT id::text FROM agent WHERE lower(email) = $1 AND estado::text IN ('pendiente','activo')",
                email)
        if not agent_id:
            raise HTTPException(status_code=404, detail="agente no encontrado")
    try:
        r = await procesar_pago(pool, str(agent_id), producto, pago_ref, listing_url, props)
        logger.info("agent_program pago %s %s → %s", producto, pago_ref, r.get("accion"))
        if r.get("accion") != "duplicado":
            await _campanita_pago(agent_id, pago_ref, "Recibimos tu pago del programa de agentes.")
            # Comisión de quien refirió a este agente: lo que se cobró está en agent_program_pago.
            monto = await pool.fetchval("SELECT monto_usd FROM agent_program_pago WHERE pago_ref = $1", pago_ref)
            await acreditar_venta("certificacion", producto, pago_ref, float(monto) if monto else None,
                                  agent_id=str(agent_id))
    except ProgramError as e:
        logger.error("agent_program PAGO NO APLICADO pago_ref=%s agent=%s producto=%s: %s",
                     pago_ref, agent_id, producto, e)
        raise HTTPException(status_code=422, detail=str(e))


async def _pago_sponsorship(payload: dict) -> None:
    """Pago aprobado (GHL → Stripe) de una ZONA PATROCINADA exclusiva (barrio/comuna).
    Crea/extiende el `sponsorship` que rutea los leads de la zona al agente — sin admin.

    Payload (workflow GHL "Pago aprobado"): {object_type:"sponsorship", agent_email | agent_id,
    zona_nivel:"barrio"|"comuna", zona_codigo, meses (def. 1), pago_ref (id de la orden)}.
    Idempotente por pago_ref. 409 si la zona ya la tiene otra agencia (dinero cobrado
    sin zona → acción humana: reembolsar o reasignar)."""
    from api.services.zona_sponsor_service import ZonaOcupadaError, procesar_pago_zona

    props = payload.get("properties") or payload
    agent_id = props.get("agent_id")
    email = (props.get("agent_email") or "").strip().lower()
    zona_nivel, zona_codigo = props.get("zona_nivel"), str(props.get("zona_codigo") or "")
    pago_ref = str(props.get("pago_ref") or "").strip()
    if _pago_ref_invalido(pago_ref):
        raise HTTPException(status_code=400, detail="falta pago_ref (id de la orden)")
    if zona_nivel not in ("barrio", "comuna") or not zona_codigo or (not agent_id and not email):
        raise HTTPException(status_code=400, detail="falta zona_nivel/zona_codigo o agent_id/agent_email")
    try:
        meses = max(1, min(12, int(props.get("meses") or 1)))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="meses inválido")
    pool = get_pool()
    async with pool.acquire() as conn:
        if not agent_id:
            agent_id = await conn.fetchval(
                "SELECT id::text FROM agent WHERE lower(email) = $1 AND estado::text = 'activo'", email)
        if not agent_id:
            raise HTTPException(status_code=404, detail="agente activo no encontrado")
    try:
        sid = await procesar_pago_zona(pool, str(agent_id), zona_nivel, zona_codigo, meses, pago_ref)
        logger.info("sponsorship pago %s zona=%s/%s agent=%s → %s", pago_ref, zona_nivel, zona_codigo, agent_id, sid)
    except ZonaOcupadaError as e:
        logger.error("sponsorship PAGO ZONA OCUPADA pago_ref=%s agent=%s zona=%s/%s: %s",
                     pago_ref, agent_id, zona_nivel, zona_codigo, e)
        raise HTTPException(status_code=409, detail=str(e))
    await _campanita_pago(agent_id, pago_ref, "Tu zona patrocinada quedó activa. Los leads de la zona te llegan a ti.")
    # Comisión: monto del cobro si GHL lo manda (USD), si no el precio de la zona (COP) a la TRM de hoy.
    cobrado = props.get("monto_usd") or props.get("amount_usd")
    monto_usd = _monto_usd(cobrado) if cobrado else None
    if monto_usd is None and sid:
        precio_cop = await pool.fetchval("SELECT precio_mensual FROM sponsorship WHERE id = $1::uuid", sid)
        monto_usd = await usd_desde_cop(float(precio_cop) * meses) if precio_cop else None
    await acreditar_venta("zona_patrocinada", f"{zona_nivel}:{zona_codigo}", pago_ref, monto_usd,
                          agent_id=str(agent_id),
                          barrio_id=int(zona_codigo) if zona_nivel == "barrio" and zona_codigo.isdigit() else None)
    from api.utils import ghl_client
    ghl_client.spawn(ghl_client.sync_agent_safe(agent_id))


def _monto_usd(valor) -> float | None:
    """'$1,299.00', '29,00', '29.5', 29 → float. None si no es un número finito y positivo."""
    import math
    import re
    t = re.sub(r"[^0-9.,]", "", str(valor))
    if not t:
        return None
    if "," in t and "." in t:
        t = t.replace(",", "")                      # 1,299.00 → miles con coma
    elif "," in t:
        t = t.replace(",", ".") if re.fullmatch(r"\d+,\d{1,2}", t) else t.replace(",", "")  # 29,00 → decimal
    try:
        n = float(t)
    except ValueError:
        return None
    return n if math.isfinite(n) and n > 0 else None


async def _pago_listing_featured(payload: dict) -> None:
    """Pago aprobado (GHL → Stripe) de un INMUEBLE DESTACADO (listing featured).

    Payload: {object_type:"listing_featured", agent_email | agent_id, listing_id,
    nivel:"barrio"|"comuna"|"seccion", meses (def. 1), pago_ref (id de la orden o del cobro),
    suscripcion_id (id de la suscripción en GHL: casa las renovaciones mensuales con su inmueble),
    producto_nombre ("Featured Sale Listing" | "Featured Rental Listing"); listing_id es opcional,
    precio_nombre (nombre del precio comprado en GHL) y/o monto (USD cobrados)}.
    El nivel que se activa es el que la persona PAGÓ: precio_nombre manda sobre `nivel`
    (que viene del link y se puede alterar), y `monto` debe cubrir el precio del nivel.
    Idempotente por pago_ref. 409 si no queda cupo de pago en la zona (dinero cobrado
    sin destacar → acción humana: reembolsar o liberar)."""
    from api.services.listing_featured_service import (
        NIVEL_POR_PRECIO_GHL, NIVELES, OPERACION_POR_PRODUCTO_GHL, FeaturedError, marcar_intencion_usada,
        precio as precio_featured, procesar_pago_featured, resolver_listing_pago)

    props = payload.get("properties") or payload
    agent_id = props.get("agent_id")
    email = (props.get("agent_email") or "").strip().lower()
    listing_id = str(props.get("listing_id") or "").strip()
    nivel = props.get("nivel")
    pago_ref = str(props.get("pago_ref") or "").strip()
    if _pago_ref_invalido(pago_ref):
        raise HTTPException(status_code=400, detail="falta pago_ref (id de la orden)")
    precio_nombre = str(props.get("precio_nombre") or props.get("price_name") or "").strip().lower()
    if precio_nombre:
        if precio_nombre not in NIVEL_POR_PRECIO_GHL:
            raise HTTPException(status_code=400, detail=f"precio_nombre desconocido: {precio_nombre!r}")
        nivel = NIVEL_POR_PRECIO_GHL[precio_nombre]
    if nivel not in NIVELES or (not agent_id and not email):
        raise HTTPException(status_code=400, detail="falta nivel o agent_id/agent_email")
    # listing_id es opcional: el formulario de pago de GHL no lo devuelve. Sin él, el inmueble
    # sale de la intención de compra que el sitio guardó al dar el link (o de la renovación).
    if listing_id:
        try:
            listing_id = str(uuid.UUID(listing_id))
        except ValueError:
            raise HTTPException(status_code=400, detail="listing_id inválido")
    operacion = str(props.get("operacion") or "").strip().lower() or None
    producto = str(props.get("producto_nombre") or props.get("product_name") or "").strip().lower()
    if producto in OPERACION_POR_PRODUCTO_GHL:
        operacion = OPERACION_POR_PRODUCTO_GHL[producto]     # lo comprado manda sobre el link
    if operacion not in (None, "venta", "arriendo"):
        operacion = None
    suscripcion_id = str(props.get("suscripcion_id") or props.get("subscription_id") or "").strip()[:120] or None
    try:
        meses = max(1, min(12, int(props.get("meses") or 1)))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="meses inválido")
    pool = get_pool()
    monto_cobrado: float | None = None     # lo que GHL dice que se cobró (para la comisión de referidos)
    async with pool.acquire() as conn:
        if not agent_id:
            agent_id = await conn.fetchval(
                "SELECT id::text FROM agent WHERE lower(email) = $1 AND estado::text = 'activo'", email)
        if not agent_id:
            raise HTTPException(status_code=404, detail="agente activo no encontrado")
        # El workflow de GHL debe decir QUÉ se pagó: el nombre del precio y/o el monto. Sin eso el
        # nivel y los meses vendrían solo del link (alterable): no se destaca, lo revisa una persona.
        monto = props.get("monto") if props.get("monto") not in (None, "") else props.get("amount")
        if monto in (None, "") and not precio_nombre:
            logger.error("listing_featured SIN precio_nombre NI monto pago_ref=%s agent=%s", pago_ref, agent_id)
            raise HTTPException(status_code=400, detail="falta precio_nombre o monto (lo que se pagó)")
        if monto in (None, ""):
            meses = 1   # sin monto no se puede comprobar un pago de varios meses
        else:
            pagado = _monto_usd(monto)
            if pagado is None:
                raise HTTPException(status_code=400, detail="monto inválido")
            debe = await precio_featured(conn, nivel) * meses
            monto_cobrado = pagado
            if pagado + 0.01 < debe:
                logger.error("listing_featured MONTO INSUFICIENTE pago_ref=%s nivel=%s pagado=%s debe=%s",
                             pago_ref, nivel, pagado, debe)
                raise HTTPException(status_code=409, detail=f"el pago ({pagado}) no cubre el nivel {nivel} ({debe})")
        if not listing_id:
            try:
                listing_id = await resolver_listing_pago(conn, agent_id, nivel, operacion, pago_ref, suscripcion_id)
            except FeaturedError as e:
                logger.error("listing_featured PAGO SIN INMUEBLE pago_ref=%s agent=%s nivel=%s: %s", pago_ref, agent_id, nivel, e)
                raise HTTPException(status_code=409, detail=str(e))
    try:
        r = await procesar_pago_featured(pool, str(agent_id), listing_id, nivel, meses, pago_ref)
        if r.get("accion") != "duplicado":      # un reenvío no vuelve a consumir intenciones
            async with pool.acquire() as conn:
                await marcar_intencion_usada(conn, agent_id, listing_id, pago_ref, suscripcion_id)
        logger.info("listing_featured pago %s listing=%s nivel=%s agent=%s → %s",
                    pago_ref, listing_id, nivel, agent_id, r.get("accion"))
    except FeaturedError as e:
        logger.error("listing_featured PAGO SIN DESTACAR pago_ref=%s agent=%s listing=%s: %s",
                     pago_ref, agent_id, listing_id, e)
        raise HTTPException(status_code=409, detail=str(e))
    await sincronizar_destacados_en_cache(pool)
    if r.get("accion") != "duplicado":
        hasta = f" hasta el {r['fecha_fin']}" if r.get("fecha_fin") else ""
        await _campanita_pago(agent_id, pago_ref, f"Tu inmueble quedó destacado{hasta}.")
        # Comisión: lo cobrado según GHL, o el precio del nivel × meses si no vino el monto.
        if monto_cobrado is None:
            async with pool.acquire() as conn:
                monto_cobrado = await precio_featured(conn, nivel) * meses
        zona_f = str(r.get("zona_codigo") or "")
        await acreditar_venta("inmueble_destacado", listing_id, pago_ref, monto_cobrado, agent_id=str(agent_id),
                              barrio_id=int(zona_f) if nivel == "barrio" and zona_f.isdigit() else None)


# Estados que dicen SIN DUDA que no entró plata. Cualquier otro texto (p. ej. "processing" de un
# estado de despacho) no se interpreta: rechazar un pago real es peor que dejarlo pasar a revisión.
_TOUR3D_NO_PAGADO = {"pending", "failed", "unpaid", "declined", "canceled", "cancelled", "voided", "abandoned",
                     "draft", "refunded", "pendiente", "fallido", "rechazado", "cancelado", "reembolsado"}


def _tour3d_revisar_pago(payload: dict, props: dict) -> tuple[str, str] | None:
    """Contrato OPCIONAL del workflow de GHL para la vista 3D (campos en `properties` o en la raíz):
        payment_status / paymentStatus   estado del PAGO
        amount_usd                       monto cobrado, en dólares (no centavos)
    Devuelve None si no hay nada que objetar, ("no_pagado", motivo) si el evento dice que no entró
    plata, o ("revisar", motivo) si entró pero no cuadra: esa orden se anota para una persona y no
    da la vista. Campos ausentes o que no se entienden no rechazan nada (se comporta como antes)."""
    from decimal import Decimal, InvalidOperation

    from api.services.tour3d_service import PRECIO_EXTRA_USD

    def campo(*nombres):
        vistos = [d.get(n) for d in (props, payload) if isinstance(d, dict) for n in nombres if d.get(n) is not None and d.get(n) != ""]
        return vistos

    estados = {v.strip().lower() for v in campo("payment_status", "paymentStatus") if isinstance(v, str) and v.strip()}
    malos = estados & _TOUR3D_NO_PAGADO
    if malos:
        return "no_pagado", f"el evento dice que el pago no entró (payment_status={sorted(malos)[0]})"
    for v in campo("amount_usd"):
        if isinstance(v, bool):
            return "revisar", "amount_usd ilegible"
        try:
            monto = Decimal(str(v).strip())
        except InvalidOperation:
            return "revisar", "amount_usd ilegible"
        if not monto.is_finite() or monto < PRECIO_EXTRA_USD:
            return "revisar", f"monto distinto al precio de la vista (amount_usd={str(v).strip()[:20]})"
    return None


async def _pago_tour3d_extra(payload: dict) -> None:
    """Pago aprobado (GHL → Stripe) de una VISTA 3D adicional de un inmueble.

    Payload: {object_type:"tour3d_extra", agent_email | agent_id, listing_id, pago_ref (id de la orden)}.
    Idempotente por pago_ref (tabla listing_tour3d_pago). Si la plata entró pero el aviso no puede
    tener vista, la orden queda 'sin_aplicar' con su motivo y se responde 409 (acción humana:
    reembolsar o corregir el aviso); el reintento de GHL ya es 'duplicado'."""
    from api.services.tour3d_service import estado_pago, procesar_pago_extra, registrar_pago_sin_aplicar

    props = payload.get("properties") or payload
    agent_id = props.get("agent_id")
    email = props.get("agent_email")
    email = email.strip().lower() if isinstance(email, str) else ""
    listing_id = str(props.get("listing_id") or "").strip()
    pago_ref = str(props.get("pago_ref") or "").strip()
    if _pago_ref_invalido(pago_ref) or pago_ref.lower() == "admin":   # 'admin'/'simulado' no son órdenes
        raise HTTPException(status_code=400, detail="falta pago_ref (id de la orden)")
    # Defensa ante un workflow mal armado en GHL (ver _tour3d_revisar_pago).
    objecion = _tour3d_revisar_pago(payload, props)
    if objecion and objecion[0] == "no_pagado":
        logger.error("tour3d_extra evento rechazado pago_ref=%s: %s", pago_ref, objecion[1])
        raise HTTPException(status_code=400, detail=objecion[1])
    pool = get_pool()

    async def _aviso_duplicado():
        # Un reenvío NUNCA aplica solo una orden que quedó sin aplicar (podría estar reembolsada):
        # eso lo resuelve una persona. Pero no pasa en silencio: queda como error en el registro.
        try:
            estado = await estado_pago(pool, pago_ref)
        except Exception:
            estado = None
        if estado == "sin_aplicar":
            logger.error("tour3d_extra pago_ref=%s llegó de nuevo y SIGUE SIN APLICAR: requiere revisión manual", pago_ref)
        else:
            logger.info("tour3d_extra pago %s → duplicado", pago_ref)

    async def _sin_aplicar(status: int, motivo: str, lid=None):
        # La orden ya está cobrada: antes de rechazar queda en el libro, para reembolsarla.
        nuevo = await registrar_pago_sin_aplicar(
            pool, pago_ref, lid, motivo, f"agent_id={agent_id!r} email={email!r} listing_id={listing_id!r}")
        if not nuevo:      # reintento de una orden que ya está en el libro: no se vuelve a procesar
            await _aviso_duplicado()
            return
        logger.error("tour3d_extra PAGO SIN VISTA 3D (reembolsar) pago_ref=%s: %s", pago_ref, motivo)
        raise HTTPException(status_code=status, detail=motivo)

    try:
        listing_id = str(uuid.UUID(listing_id))
    except ValueError:
        return await _sin_aplicar(400, "listing_id inválido o ausente")
    if objecion:      # entró plata pero no cuadra: queda en el libro para una persona, sin dar la vista
        return await _sin_aplicar(409, objecion[1], listing_id)
    try:
        agent_id = str(uuid.UUID(str(agent_id))) if agent_id else None
    except ValueError:
        agent_id = None          # id mal formado: se intenta por correo
    async with pool.acquire() as conn:
        if not agent_id and email:
            agent_id = await conn.fetchval(
                "SELECT id::text FROM agent WHERE lower(email) = $1 AND estado::text = 'activo'", email)
    if not agent_id:
        return await _sin_aplicar(404, "agente activo no encontrado", listing_id)
    r = await procesar_pago_extra(pool, str(agent_id), listing_id, pago_ref)
    logger.info("tour3d_extra pago %s listing=%s agent=%s → %s", pago_ref, listing_id, agent_id, r.get("accion"))
    if r.get("accion") == "sin_aplicar":
        logger.error("tour3d_extra PAGO SIN VISTA 3D (reembolsar) pago_ref=%s agent=%s listing=%s: %s",
                     pago_ref, agent_id, listing_id, r.get("motivo"))
        raise HTTPException(status_code=409, detail=r.get("motivo") or "pago sin aplicar")
    if r.get("accion") == "duplicado":
        await _aviso_duplicado()
    else:
        await _campanita_pago(agent_id, pago_ref, "Tu inmueble ya tiene vista 3D.")
        from api.services.tour3d_service import PRECIO_EXTRA_USD
        monto = props.get("amount_usd") if props.get("amount_usd") not in (None, "") else payload.get("amount_usd")
        await acreditar_venta("vista_3d", listing_id, pago_ref,
                              _monto_usd(monto) if monto not in (None, "") else PRECIO_EXTRA_USD,
                              agent_id=str(agent_id))


async def _pago_plan(payload: dict) -> None:
    """Pago aprobado de un plan de /planes (Listing Member, Hot Spot, Deal, Business Pro).

    Payload: {object_type:"plan", producto:"listing_member"|"hot_spot"|"deal"|"business_pro",
    email | agent_id | tienda_id, meses (def. 1), pago_ref (id de la orden)}.
    Idempotente por pago_ref. 404 si no hay agente/negocio al cual aplicar el pago
    (dinero cobrado sin beneficio → acción humana: el admin recibe un email)."""
    from api.services.planes_pago_service import PlanError, procesar_pago_plan

    props = payload.get("properties") or payload
    producto = (props.get("producto") or props.get("plan") or "").strip()
    pago_ref = str(props.get("pago_ref") or "").strip()
    email = (props.get("email") or props.get("agent_email") or "").strip().lower()
    if _pago_ref_invalido(pago_ref):
        raise HTTPException(status_code=400, detail="falta pago_ref (id de la orden)")
    if not producto:
        raise HTTPException(status_code=400, detail="falta producto")
    try:
        meses = max(1, min(12, int(props.get("meses") or 1)))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="meses inválido")
    try:
        r = await procesar_pago_plan(get_pool(), producto=producto, pago_ref=pago_ref, email=email,
                                     agent_id=props.get("agent_id"), tienda_id=props.get("tienda_id"),
                                     meses=meses)
    except PlanError as e:
        logger.error("plan PAGO NO APLICADO pago_ref=%s producto=%s email=%s: %s", pago_ref, producto, email, e)
        if e.status == 404:
            from api.utils.email import ADMIN_EMAIL, _wrap, esc, send_email
            ghl_client.spawn(send_email(
                ADMIN_EMAIL, f"Pago de {producto} sin aplicar",
                _wrap(f"<p>Llegó un pago de <b>{esc(producto)}</b> (orden {esc(pago_ref)}, {esc(email)}) "
                      f"pero no se pudo aplicar: {esc(str(e))}. Revisar y activar a mano o reembolsar.</p>")))
        raise HTTPException(status_code=e.status, detail=str(e))
    # Un pago que estaba en espera se aplica con sus datos GUARDADOS: los avisos usan esos.
    producto, meses, email = r.get("producto") or producto, r.get("meses") or meses, r.get("email") or email
    logger.info("plan pago %s producto=%s → %s", pago_ref, producto, r.get("accion"))
    if r.get("accion") == "pendiente":
        # Pagó antes de tener negocio en el sitio: se aplica solo cuando lo cree con ese correo.
        if r.get("reintento"):
            return  # reenvío del mismo webhook: ya se avisó la primera vez
        from api.utils.email import ADMIN_EMAIL, _wrap, esc, send_email
        crear = os.getenv("APP_URL", "https://medellinsocial.com").rstrip("/") + "/negocios/crear"
        ghl_client.spawn(send_email(
            ADMIN_EMAIL, f"Pago de {producto} en espera de negocio",
            _wrap(f"<p>Llegó un pago de <b>{esc(producto)}</b> (orden {esc(pago_ref)}, {esc(email)}). Ese correo aún "
                  f"no tiene negocio en el sitio: el plan se activa solo cuando lo cree en {esc(crear)} con el mismo "
                  "correo. Si no lo hace, escribirle para ayudarle.</p>")))
        if email:
            ghl_client.spawn(send_email(
                email, "Recibimos tu pago · Falta un paso / We got your payment · One step left",
                _wrap("<p>¡Gracias! Recibimos tu pago en Medellín Social. Para activar tu plan, agrega tu negocio "
                      f"(2 minutos) con este mismo correo: <a href=\"{esc(crear)}\">{esc(crear)}</a></p>"
                      "<p>Thank you! We received your payment. To activate your plan, add your business "
                      f"(2 minutes) using this same email: <a href=\"{esc(crear)}\">{esc(crear)}</a></p>")))
        return
    if r.get("accion") != "duplicado":
        from api.utils.email import ADMIN_EMAIL, _wrap, esc, send_email
        ghl_client.spawn(send_email(
            ADMIN_EMAIL, f"Nuevo pago: {producto}",
            _wrap(f"<p>{esc(email or str(r.get('agent_id') or ''))} pagó <b>{esc(producto)}</b> "
                  f"({meses} mes(es), orden {esc(pago_ref)}). Activo hasta {esc(r.get('fecha_fin') or '')}.</p>"
                  + ("<p>Falta publicar el deal ligado a la suscripción "
                     f"#{esc(str(r.get('suscripcion_id')))}.</p>" if producto == "deal" else ""))))
        if r.get("agent_id"):
            hasta = f" hasta el {r['fecha_fin']}" if r.get("fecha_fin") else ""
            await _campanita_pago(r["agent_id"], pago_ref, f"Tu plan quedó activo{hasta}.")
            ghl_client.spawn(ghl_client.sync_agent_safe(r["agent_id"]))


async def _pago_suscripcion(payload: dict) -> None:
    """Evento de suscripción de usuario (pago/renovación/cancelación) desde GHL.
    Lógica en suscripciones.procesar_evento_ghl."""
    from api.routers.suscripciones import procesar_evento_ghl

    r = await procesar_evento_ghl(payload.get("properties") or payload)
    logger.info("suscripcion GHL → %s", r.get("accion"))


async def _pago_reembolso(payload: dict) -> None:
    """Reembolso de un pago desde GHL: descuenta la comisión de afiliado/embajador de ese pago.

    Props: `pago_ref` (el mismo de la venta), `monto_usd` opcional (reembolso parcial; sin él es total) y
    `motivo`. Idempotente: repetir el evento no descuenta dos veces. Un pago sin comisión (nadie lo refirió)
    es normal: no hay nada que descontar y responde 200."""
    from api.services import referido_pagos
    from api.services.comisiones_service import ComisionError

    props = payload.get("properties") or payload
    pago_ref = str(props.get("pago_ref") or "").strip()
    if _pago_ref_invalido(pago_ref):
        raise HTTPException(status_code=400, detail="pago_ref requerido")
    monto = None
    if props.get("monto_usd") not in (None, "", "null"):
        try:
            monto = float(props["monto_usd"])
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="monto_usd inválido")
    motivo = str(props.get("motivo") or "").strip() or "Reembolso desde GHL"
    if len(motivo) < 5:
        motivo = "Reembolso desde GHL"
    pool = get_pool()
    async with pool.acquire() as conn:
        try:
            r = await referido_pagos.reembolsar_venta(conn, pago_ref, motivo, monto, origen_evento="ghl")
        except ComisionError as e:
            raise HTTPException(status_code=e.status, detail=str(e))
    logger.info("reembolso GHL %s → filas=%s anuladas=%s ajustes=%s", pago_ref, r.get("filas"),
                r.get("anuladas"), r.get("ajustes"))


_HANDLERS = {
    "agent_program": _pago_agent_program,
    "sponsorship": _pago_sponsorship,
    "listing_featured": _pago_listing_featured,
    "tour3d_extra": _pago_tour3d_extra,
    "plan": _pago_plan,
    "suscripcion": _pago_suscripcion,
    "listing": _upsert_listing_from_ghl,
    "deal": _upsert_deal_from_ghl,
    "evento": _upsert_evento_from_ghl,
    "tienda": _upsert_tienda_from_ghl,
    "referidor": _upsert_referidor_from_ghl,
    "agent": _upsert_agent_from_ghl,
    "visita": _upsert_visita_from_ghl,
    "realtor_slot": _activar_slot_realtor_preferido,
    "reembolso": _pago_reembolso,
}


MAX_WEBHOOK_BYTES = 1_000_000


@router.post("/ghl")
@limiter.limit("120/minute")
async def recibir_webhook_ghl(request: Request):
    # 1) Authenticate from headers alone, BEFORE touching the body.
    try:
        ghl_client.autenticar_webhook(dict(request.headers))
    except ghl_client.WebhookNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except ghl_client.WebhookAuthError:
        raise HTTPException(status_code=401, detail="firma de webhook inválida")
    # 2) Bounded read: Content-Length precheck + running byte limit while streaming.
    cl = request.headers.get("content-length")
    if cl and cl.isdigit() and int(cl) > MAX_WEBHOOK_BYTES:
        raise HTTPException(status_code=413, detail="payload demasiado grande")
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > MAX_WEBHOOK_BYTES:
            raise HTTPException(status_code=413, detail="payload demasiado grande")
        chunks.append(chunk)
    try:
        event = ghl_client.parsear_evento(b"".join(chunks))
    except NotImplementedError as e:
        raise HTTPException(status_code=501, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    object_type = event.get("object_type")
    handler = _HANDLERS.get(object_type)
    if handler is None:
        raise HTTPException(status_code=400, detail=f"object_type desconocido: {object_type!r}")

    try:
        await handler(event)
    except NotImplementedError as e:
        raise HTTPException(status_code=501, detail=str(e))

    return {"ok": True}
