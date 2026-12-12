"""Solicitudes de visita a un listing — POST público desde el drawer del mapa."""
import asyncio
import json
import logging
import os
import re
import smtplib
import uuid
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from api.db import get_pool
from api.dependencies import get_optional_user
from api.limiter import limiter
from api.utils import ghl_client

router = APIRouter()
log = logging.getLogger(__name__)

_BOGOTA = timezone(timedelta(hours=-5))  # Colombia, sin DST
_SLOT_MIN = 30  # granularidad de los slots de visita (ver listings.get_slots)


def _parse_fecha(raw: str) -> datetime:
    """ISO 8601 → datetime aware en Bogotá. Sin zona (naive) se interpreta como hora de
    Bogotá — `astimezone` sobre un naive usaría la zona del servidor (UTC) y correría 5 h.
    Trunca a minuto: la franja/choque razonan en minutos, no en segundos."""
    d = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if d.tzinfo is None:
        d = d.replace(tzinfo=_BOGOTA)
    return d.replace(second=0, microsecond=0)


def _es_uuid(s: Optional[str]) -> bool:
    try:
        uuid.UUID(str(s))
        return True
    except (ValueError, TypeError):
        return False


def _fmt_bogota(d: datetime) -> str:
    """Hora de Bogotá para emails (asyncpg devuelve timestamptz en UTC)."""
    return d.astimezone(_BOGOTA).strftime("%Y-%m-%d %H:%M")


def _en_franja(franjas, fecha: datetime) -> bool:
    """¿`fecha` cae dentro de alguna franja semanal (dia_semana, hora_inicio, hora_fin)
    del agente? Hora local de Bogotá; el slot debe empezar en la grilla de 30 min desde
    el inicio de la franja. Sin franjas configuradas no se restringe (el caller no llama)."""
    b = fecha.astimezone(_BOGOTA)
    t = (b.hour, b.minute)
    for f in franjas:
        if f["dia_semana"] != b.weekday():
            continue
        ini, fin = (f["hora_inicio"].hour, f["hora_inicio"].minute), (f["hora_fin"].hour, f["hora_fin"].minute)
        if ini <= t < fin and ((t[0] * 60 + t[1]) - (ini[0] * 60 + ini[1])) % _SLOT_MIN == 0:
            return True
    return False


async def _validar_horario_agente(conn, agent_id, fecha: datetime) -> None:
    """Re-valida en el servidor lo que el modal ya filtra (el cliente no es de fiar y dos
    compradores pueden abrir el mismo horario a la vez). Debe llamarse DENTRO de una
    transacción: el advisory lock serializa las reservas del mismo agente hasta el commit.
    409 si el horario está fuera de su disponibilidad o ya lo tiene otra visita."""
    await conn.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"visita-agente-{agent_id}")
    franjas = await conn.fetch(
        "SELECT dia_semana, hora_inicio, hora_fin FROM agent_disponibilidad WHERE agent_id = $1", agent_id)
    if franjas and not _en_franja(franjas, fecha):
        raise HTTPException(status_code=409, detail="Ese horario no está disponible. Elige otro.")
    choque = await conn.fetchval(
        "SELECT 1 FROM visita_solicitud WHERE agent_id = $1 AND fecha_visita IS NOT NULL "
        "AND estado IN ('pendiente', 'confirmada') "
        "AND fecha_visita > $2::timestamptz - make_interval(mins => $3) "
        "AND fecha_visita < $2::timestamptz + make_interval(mins => $3) LIMIT 1",
        agent_id, fecha, _SLOT_MIN)
    if choque:
        raise HTTPException(status_code=409, detail="Ese horario ya fue reservado. Elige otro.")

# Buzón interno para visitas de inmuebles SIN agente patrocinador de la zona.
RENTAL_INQUIRIES_TO = os.getenv("RENTAL_INQUIRIES_TO", "rentalinquiries@medellinsocial.com")


def _send_visita_email(req: "VisitaRequest", fecha: Optional[datetime]) -> None:
    """Envía la solicitud al buzón interno vía SMTP. Si SMTP no está configurado,
    solo loguea (la fila ya quedó en DB, así que no se pierde nada). Nunca lanza."""
    host = os.getenv("SMTP_HOST")
    if not host:
        log.warning("SMTP no configurado; visita sin agente NO enviada por email: %s", req.listing_url)
        return
    remitente = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "noreply@medellinsocial.com"
    cuando = _fmt_bogota(fecha) if fecha else "sin fecha propuesta"
    msg = EmailMessage()
    msg["Subject"] = " ".join(f"Nueva solicitud de visita — {req.listing_url}".split())  # no CR/LF
    msg["From"] = remitente
    msg["To"] = RENTAL_INQUIRIES_TO
    msg.set_content(
        f"Nueva solicitud de visita (inmueble sin agente de zona).\n\n"
        f"Inmueble: {req.listing_url}\n"
        f"Nombre:   {req.nombre or '—'}\n"
        f"Teléfono: {req.telefono or '—'}\n"
        f"Fecha:    {cuando}\n"
        f"Mensaje:  {req.mensaje or '—'}\n"
    )
    try:
        port = int(os.getenv("SMTP_PORT", "587"))
        with smtplib.SMTP(host, port, timeout=10) as srv:
            srv.starttls()
            user, pw = os.getenv("SMTP_USER"), os.getenv("SMTP_PASS")
            if user and pw:
                srv.login(user, pw)
            srv.send_message(msg)
        log.info("Visita sin agente enviada a %s (%s)", RENTAL_INQUIRIES_TO, req.listing_url)
    except Exception:  # noqa: BLE001 — email es best-effort; la fila ya está en DB
        log.exception("Falló envío de email de visita para %s", req.listing_url)


async def notificar_visita_al_realtor(agent_id: str, visita_id: str, pool) -> None:
    """Email al realtor: te llegó un lead de COMPRADOR (visita). Espejo de
    `_notificar_lead_asignado` (que cubre los intakes/owner). Best-effort — jamás
    tumba la creación de la visita. Reusado por crear_visita y POST /ghl/leads."""
    try:
        from api.utils.email import esc, send_email  # import tardío: evita ciclo
        from api.utils.pii import mask_email

        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT a.email, a.nombre AS agente,
                       v.nombre AS comprador, v.telefono, v.fecha_visita,
                       v.intencion, v.presupuesto, v.listing_url
                FROM agent a, visita_solicitud v
                WHERE a.id = $1::uuid AND v.id = $2::uuid
                """,
                agent_id, visita_id,
            )
        if not row:
            return
        cuando = _fmt_bogota(row["fecha_visita"]) if row["fecha_visita"] else "sin fecha propuesta"
        from api.services import notificaciones_service as notif
        es_contacto = str(row["listing_url"] or "").startswith("agente:")
        await notif.notificar_agente(
            pool, agent_id, "visita_nueva",
            (f"{row['comprador'] or 'Alguien'} te escribió" if es_contacto
             else f"{row['comprador'] or 'Un comprador'} quiere ver un inmueble"),
            ("Respóndele pronto: el primero que contesta se queda el cliente." if es_contacto
             else (f"Para el {notif.fmt_bogota(row['fecha_visita'])}. Confírmala o propón otra hora."
                   if row["fecha_visita"] else "Sin fecha propuesta. Llámalo para cuadrar la hora.")),
            notif.URL_AGENDA, f"visita_nueva:{visita_id}:{agent_id}",
        )
        if not row["email"]:
            return
        app_url = os.getenv("APP_URL", "https://medellin.social")
        calif = " · ".join(filter(None, [row["intencion"], row["presupuesto"]]))
        await send_email(
            row["email"],
            f"Nuevo lead de visita — {row['comprador'] or 'un comprador'}",
            f"""
            <h3 style="color:#1D9E75">Te llegó un lead de comprador</h3>
            <p>Hola {esc(row['agente'])}, alguien quiere ver un inmueble de tu zona:</p>
            <p><strong>{esc(row['comprador'] or 'Un comprador')}</strong>{(' · ' + esc(row['telefono'])) if row['telefono'] else ''}</p>
            <p>Fecha propuesta: <strong>{esc(cuando)}</strong>{(' · ' + esc(calif)) if calif else ''}</p>
            <p><a href="{app_url}/realtor/dashboard?tab=agenda" style="color:#085041;font-weight:600">Abrir mi agenda →</a></p>
            """,
        )
        log.info("Visita %s: notificación enviada a %s", visita_id, mask_email(row["email"]))
    except Exception:
        log.exception("Visita %s: notificación al agente %s falló", visita_id, agent_id)


class VisitaRequest(BaseModel):
    listing_url: str = Field(min_length=1, max_length=600)
    nombre: Optional[str] = Field(None, max_length=120)
    telefono: Optional[str] = Field(None, max_length=30)
    fecha_visita: Optional[str] = Field(None, max_length=40)  # ISO datetime
    mensaje: Optional[str] = Field(None, max_length=1000)
    # True cuando el inmueble no tiene agente patrocinador de zona → va al buzón interno.
    sin_agente: bool = False
    # Realtor Preferido que el comprador aceptó (id mostrado por la rotación).
    agent_id: Optional[str] = Field(None, pattern=r"^[0-9a-fA-F-]{36}$")
    # Calificación del lead (modelo Zillow paso 2) — todos opcionales: el form los
    # pide sin obligar para no frenar la conversión. Literal valida en el boundary.
    intencion: Optional[Literal["vivir", "invertir"]] = None
    presupuesto: Optional[Literal["<200M", "200-500M", "500-1000M", ">1000M"]] = None
    plazo: Optional[Literal["ya", "1-3m", "3-6m", "explorando"]] = None
    credito: Optional[Literal["contado", "aprobado", "en_tramite", "no"]] = None
    # Autorización de tratamiento de datos: obligatoria si no hay sesión (la cuenta ya la firmó al registrarse).
    habeas_data: bool = False

    @field_validator("telefono")
    @classmethod
    def _telefono_valido(cls, v: Optional[str]) -> Optional[str]:
        """Vacío → None; si viene, solo dígitos y + ( ) - . espacio, 7–15 dígitos (E.164)."""
        v = (v or "").strip()
        if not v:
            return None
        if not re.fullmatch(r"\+?[\d\s().-]+", v) or not 7 <= sum(c.isdigit() for c in v) <= 15:
            raise ValueError("teléfono inválido")
        return v


@router.post("", status_code=201)
@limiter.limit("5/minute")
async def crear_visita(
    request: Request,
    req: VisitaRequest = Body(...),
    user: Optional[dict] = Depends(get_optional_user),
    pool=Depends(get_pool),
):
    if not user:
        from api.consent import exigir_habeas
        exigir_habeas(req.habeas_data)
        from api.consent import registrar_consentimiento
        await registrar_consentimiento(pool, f"tel:{(req.telefono or '').strip()}", 'visita')
    fecha = None
    if req.fecha_visita:
        try:
            fecha = _parse_fecha(req.fecha_visita)
        except ValueError:
            raise HTTPException(status_code=400, detail="fecha_visita inválida (ISO 8601)")
        if fecha <= datetime.now(timezone.utc):
            raise HTTPException(status_code=409, detail="Ese horario ya pasó. Elige otro.")
    if not (req.telefono or "").strip() and not user:
        raise HTTPException(status_code=422, detail="Se requiere un teléfono o iniciar sesión para contactarte")
    async with pool.acquire() as conn:
        # La URL debe ser un inmueble real (listing propio o scrapeado): evita visitas
        # fantasma y que el cliente dispare emails/pushes con URLs inventadas.
        existe = await conn.fetchval(
            "SELECT EXISTS (SELECT 1 FROM listing WHERE id::text = $1) "
            "OR EXISTS (SELECT 1 FROM staging.stg_listings_unificado WHERE url = $1)",
            req.listing_url,
        )
        if not existe:
            raise HTTPException(status_code=404, detail="Inmueble no encontrado")
        # Dedup: mismo inmueble + mismo contacto en la última hora → misma solicitud.
        contacto = (req.telefono or "").strip() or (str(user["id"]) if user else "")
        if contacto:
            previa = await conn.fetchrow(
                "SELECT id FROM visita_solicitud WHERE listing_url = $1 "
                "AND COALESCE(telefono, usuario_id::text, '') = $2 "
                "AND created_at > NOW() - INTERVAL '1 hour' LIMIT 1",
                req.listing_url, contacto,
            )
            if previa:
                return {"id": str(previa["id"]), "estado": "pendiente"}
        # Auto-populate agent_id if listing.id::text matches the url (new listing model)
        agent_id = await conn.fetchval(
            "SELECT agent_id FROM listing WHERE id::text = $1",
            req.listing_url,
        )
        # Fuente única con el calendario (GET /listings/{id}/slots): agente fijo del
        # inmueble, o la zona con la regla 2:1 comuna/barrio (api/services/agente_visita).
        # `req.agent_id` = el agente que el comprador VIO en el modal (cuyo calendario
        # usó): se honra si atiende la zona → agenda de A ⇒ visita para A. El turno
        # solo avanza aquí, al crear la visita (en el calendario solo se mira).
        if agent_id is None:
            from api.services import agente_visita as av
            lid = await av.listing_id_de_url(conn, req.listing_url)
        async with conn.transaction():
            if agent_id is None:
                # Honra al agente que vio el comprador si es elegible (agente fijo del
                # inmueble o atiende su comuna/barrio); si no, el que toca por turno.
                asignado = await av.asignar(conn, lid, req.agent_id)
                agent_id = uuid.UUID(asignado) if asignado else None
            if agent_id is not None and fecha is not None:
                await _validar_horario_agente(conn, agent_id, fecha)
            row = await conn.fetchrow(
                """
                INSERT INTO visita_solicitud
                    (listing_url, usuario_id, nombre, telefono, fecha_visita, mensaje, agent_id,
                     intencion, presupuesto, plazo, credito)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                RETURNING id
                """,
                req.listing_url,
                user["id"] if user else None,
                req.nombre or (user or {}).get("nombre"),
                req.telefono,
                fecha,
                req.mensaje,
                agent_id,
                req.intencion,
                req.presupuesto,
                req.plazo,
                req.credito,
            )
        # Lead (capa 4 del funnel): la visita agendada es la señal de lead más
        # fuerte. event_type='visit_request' (no termina en _click/_save → no se
        # confunde con Intención). Ver docs/FUNNEL_B2B.md.
        try:
            await conn.execute(
                """INSERT INTO public.user_events
                       (usuario_id, session_id, event_type, entity_type, entity_id, metadata)
                   VALUES ($1, $2, 'visit_request', 'listing', $3, $4::jsonb)""",
                user["id"] if user else None,
                f"visit-{row['id']}",
                req.listing_url,
                json.dumps({"intencion": req.intencion} if req.intencion else {}),
            )
        except Exception:
            log.warning("visit_request event insert falló (listing=%s)", req.listing_url, exc_info=True)
    # Lead ruteado a un realtor de zona → avisarle que le llegó un comprador
    # (best-effort, fuera de la transacción). Antes el lead solo aparecía en su
    # dashboard si refrescaba; ahora recibe el aviso.
    if agent_id:
        ghl_client.spawn(notificar_visita_al_realtor(str(agent_id), str(row["id"]), pool))
    # Propietario (inmueble publicado en la plataforma): alguien quiere ver su inmueble.
    if _es_uuid(req.listing_url):
        from api.services import notificaciones_service as notif
        await notif.notificar_dueno_listing(
            pool, req.listing_url, "dueno_visita", "Alguien quiere visitar tu inmueble",
            "Una persona pidió una visita. Míralo en Mis propiedades.",
            notif.URL_MIS_PROPIEDADES, f"dueno_visita:{row['id']}",
        )
    # Sin agente de zona → notificar al buzón interno (hilo aparte; best-effort).
    # sin_agente lo decide el servidor: solo si no hay agente resuelto (no se confía en el cliente).
    if req.sin_agente and agent_id is None:
        ghl_client.spawn(asyncio.to_thread(_send_visita_email, req, fecha))
    # Push best-effort a GHL como Contact (+ nota). Las visitas también salen por
    # PULL (/api/v1/ghl/leads); un fallo aquí queda en ghl_push_failures y no
    # rompe la solicitud.
    ghl_client.spawn(ghl_client.sync_visita(row["id"]))
    return {"id": str(row["id"]), "estado": "pendiente"}
