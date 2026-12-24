"""Subscription management — Pro and Agente plans."""
from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from api.limiter import limiter
from fastapi import APIRouter, Depends, Form, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from api.config.planes import PLANES
from api.db import get_pool
from api.dependencies import get_current_user
from api.utils.email import ADMIN_EMAIL, _wrap, esc, send_email
from api.utils import ghl_client, stripe_client

router = APIRouter()
log = logging.getLogger(__name__)

_FRONTEND_URL = os.getenv("FRONTEND_URL", "https://medellin.social")
_ADMIN_WHATSAPP = os.getenv("ADMIN_WHATSAPP", "")


# ── GET /planes ────────────────────────────────────────────────────────────────

@router.get("/planes")
async def get_planes(moneda: str = "COP"):
    """Public. Returns plan list. ?moneda=COP|USD toggles displayed price."""
    moneda = moneda.upper()
    if moneda not in ("COP", "USD"):
        moneda = "COP"

    result = []
    for key, p in PLANES.items():
        if key == "pro":
            continue  # Pro existe en la config pero NO se ofrece (inerte): no sale en el form de planes
        result.append({
            "id": key,
            "nombre": p["nombre"],
            "descripcion": p["descripcion"],
            "precio": p["precio_usd"] if moneda == "USD" else p["precio_cop"],
            "moneda": moneda,
            "precio_cop": p["precio_cop"],
            "precio_usd": p["precio_usd"],
            "features": p["features"],
            "requiere_verificacion": p.get("requiere_verificacion", False),
            "pago_disponible": bool(p.get("stripe_price_id_usd")) if moneda == "USD" else False,
        })
    return {"planes": result, "moneda": moneda}


# ── POST /iniciar ──────────────────────────────────────────────────────────────

@router.post("/iniciar")
async def iniciar_suscripcion(
    plan:   str = Form(...),
    moneda: str = Form("COP"),
    current_user: dict = Depends(get_current_user),
):
    if plan not in PLANES:
        raise HTTPException(400, "Plan inválido")
    if plan == "pro":
        raise HTTPException(400, "Plan no disponible")  # Pro inerte: no se puede comprar
    moneda = moneda.upper()
    if moneda not in ("COP", "USD"):
        raise HTTPException(400, "Moneda inválida")

    pool = get_pool()
    user_id = current_user["id"]

    # Agente plan: require verification first
    if plan == "agente":
        agente = await pool.fetchrow(
            "SELECT id FROM agent WHERE usuario_id = $1 AND estado = 'activo'",
            user_id,
        )
        if not agente:
            return {"requiere_verificacion": True, "redirect": "/agentes/registro"}

    success_url = f"{_FRONTEND_URL}/suscripcion/exito?plan={plan}"
    cancel_url  = f"{_FRONTEND_URL}/suscripcion/cancelada?plan={plan}"

    # GHL es la pasarela única (COP y USD); Stripe queda de respaldo solo para USD.
    checkout_url: Optional[str] = await ghl_client.crear_checkout_session(
        usuario_id=user_id,
        email=current_user["email"],
        plan=plan,
        success_url=success_url,
        cancel_url=cancel_url,
        moneda=moneda,
    )

    if not checkout_url and moneda == "USD":
        checkout_url = await stripe_client.crear_checkout_session(
            usuario_id=user_id,
            email=current_user["email"],
            plan=plan,
            success_url=success_url,
            cancel_url=cancel_url,
        )

    if not checkout_url:
        # Payment gateway not yet configured — manual flow
        plan_nombre = PLANES[plan]["nombre"]
        precio = PLANES[plan]["precio_cop"] if moneda == "COP" else PLANES[plan]["precio_usd"]
        precio_fmt = f"${precio:,} {moneda}"
        return {
            "checkout_url": None,
            "modo_manual": True,
            "mensaje": f"Para activar {plan_nombre} ({precio_fmt}/mes), contacta a nuestro equipo.",
            "whatsapp": _ADMIN_WHATSAPP,
            "admin_email": ADMIN_EMAIL,
        }

    # Create pending subscription record
    await pool.execute(
        """
        INSERT INTO public.suscripciones_usuario (usuario_id, plan, estado, moneda, precio)
        VALUES ($1, $2, 'pendiente', $3, $4)
        ON CONFLICT (usuario_id, plan) DO UPDATE
          SET estado = 'pendiente', moneda = EXCLUDED.moneda, precio = EXCLUDED.precio,
              updated_at = NOW()
        """,
        user_id, plan, moneda,
        PLANES[plan]["precio_cop"] if moneda == "COP" else PLANES[plan]["precio_usd"],
    )

    return {"checkout_url": checkout_url}


# ── POST /agente/registro ───────────────────────────────────────────────────────

class AgenteRegistroIn(BaseModel):
    nombre: str
    telefono: str
    # Programa de agentes (doc §Cómo inscribirte, paso 1): perfil profesional y agencia.
    # Estos campos alimentan el perfil público /agentes/{id} (mismos que muestra la ficha).
    bio: Optional[str] = Field(default=None, max_length=2000)
    titulo: Optional[str] = Field(default=None, max_length=160)
    foto_url: Optional[str] = Field(default=None, max_length=1000)
    anios_experiencia: Optional[int] = Field(default=None, ge=0, le=80)
    zonas_servicio: list[str] = Field(default_factory=list, max_length=20)
    idiomas: list[str] = Field(default_factory=list, max_length=10)
    especialidades: list[str] = Field(default_factory=list, max_length=10)
    licencias: list[str] = Field(default_factory=list, max_length=20)  # "Entidad · Nº", una por ítem
    agencia_tipo: Literal["independiente", "agencia"] = "independiente"
    agencia_nombre: Optional[str] = Field(default=None, max_length=160)
    agencia_nit: Optional[str] = Field(default=None, max_length=40)

    @field_validator("foto_url")
    @classmethod
    def _foto(cls, v: Optional[str]) -> Optional[str]:
        v = (v or "").strip()
        if not v:
            return None
        if not v.startswith("https://"):
            raise ValueError("La foto debe ser un enlace https://")
        return v


@router.post("/agente/registro")
async def registro_agente(
    body: AgenteRegistroIn,
    current_user: dict = Depends(get_current_user),
):
    """Solicitud de agente: el registro NO activa la cuenta. Queda en 'pendiente' hasta que el
    equipo verifique los datos y la apruebe a mano (admin_agentes.py: cola, aprobar, rechazar,
    suspender, reactivar). Solo un agente 'activo' publica, recibe asignaciones y puede pagar.
    Quien fue rechazado puede corregir y reenviar: vuelve a la cola. La agency 'independiente'
    se crea sola, más tarde, la primera vez que se le asigna una zona
    (zona_sponsor_service.get_or_create_agency) — no acá."""
    if not body.nombre.strip() or not body.telefono.strip():
        raise HTTPException(400, "Nombre y teléfono son obligatorios")

    # La verificación manual del admin es el filtro: quien reclama un perfil importado
    # (usuario_id NULL) del mismo correo también queda 'pendiente' y el equipo lo revisa.
    # El 409 de abajo protege contra reclamar el perfil de OTRO usuario.
    pool = get_pool()
    previo = await pool.fetchrow(
        "SELECT usuario_id FROM agent WHERE email = $1", current_user["email"])
    # Rechazado que corrige y reenvía: vuelve a la cola (el perfil solo se actualiza mientras está
    # 'pendiente'). Va antes del upsert para que nombre y teléfono también se actualicen.
    reenvio = await pool.fetchval(
        "UPDATE agent SET estado = 'pendiente', motivo_estado = NULL, updated_at = now() "
        "WHERE email = $1 AND usuario_id = $2 AND estado = 'rechazado' RETURNING id",
        current_user["email"], current_user["id"]) is not None
    # Never overwrite an existing usuario_id: a pre-existing (imported / invited)
    # agent row already linked to another account must not be re-pointed here.
    row = await pool.fetchrow(
        """
        INSERT INTO agent (usuario_id, email, nombre, telefono, slug)
        VALUES ($1, $2, $3, $4,
                trim(both '-' from regexp_replace(lower(trim($3)), '[^a-z0-9]+', '-', 'g'))
                || '-' || substr(gen_random_uuid()::text, 1, 6))
        ON CONFLICT (email) DO UPDATE
          SET usuario_id = COALESCE(agent.usuario_id, EXCLUDED.usuario_id),
              nombre = CASE WHEN agent.estado = 'pendiente' AND agent.usuario_id IS NOT DISTINCT FROM EXCLUDED.usuario_id
                            THEN EXCLUDED.nombre ELSE agent.nombre END,
              telefono = CASE WHEN agent.estado = 'pendiente' AND agent.usuario_id IS NOT DISTINCT FROM EXCLUDED.usuario_id
                              THEN EXCLUDED.telefono ELSE agent.telefono END
        RETURNING id, estado, usuario_id
        """,
        current_user["id"], current_user["email"], body.nombre.strip(), body.telefono.strip(),
    )
    if row["usuario_id"] != current_user["id"]:
        raise HTTPException(409, "Este correo ya está asociado a otro perfil de agente. Contacta a soporte.")
    if body.agencia_tipo == "agencia" and not (body.agencia_nombre or "").strip():
        raise HTTPException(422, "Indica el nombre de tu agencia")
    zonas = [z.strip()[:80] for z in body.zonas_servicio if z and z.strip()]
    idiomas = [s.strip()[:40] for s in body.idiomas if s and s.strip()]
    especialidades = [s.strip()[:40] for s in body.especialidades if s and s.strip()]
    licencias = [s.strip()[:200] for s in body.licencias if s and s.strip()]
    agency_id = None
    async with pool.acquire() as conn:
        async with conn.transaction():
            # Perfil: solo completa campos vacíos o mientras está pendiente (no pisa un perfil aprobado).
            await conn.execute(
                """UPDATE agent SET
                       bio = CASE WHEN estado = 'pendiente' OR bio IS NULL THEN COALESCE($2, bio) ELSE bio END,
                       anios_experiencia = CASE WHEN estado = 'pendiente' OR anios_experiencia IS NULL
                                                THEN COALESCE($3, anios_experiencia) ELSE anios_experiencia END,
                       zonas_servicio = CASE WHEN cardinality($4::text[]) > 0 THEN $4::text[] ELSE zonas_servicio END,
                       titulo = CASE WHEN estado = 'pendiente' OR titulo IS NULL THEN COALESCE($5, titulo) ELSE titulo END,
                       foto_url = CASE WHEN estado = 'pendiente' OR foto_url IS NULL THEN COALESCE($6, foto_url) ELSE foto_url END,
                       idiomas = CASE WHEN cardinality($7::text[]) > 0 THEN $7::text[] ELSE idiomas END,
                       especialidades = CASE WHEN cardinality($8::text[]) > 0 THEN $8::text[] ELSE especialidades END,
                       licencias = CASE WHEN jsonb_array_length($9::jsonb) > 0 THEN $9::jsonb ELSE licencias END,
                       updated_at = now()
                   WHERE id = $1""",
                row["id"], (body.bio or "").strip() or None, body.anios_experiencia, zonas,
                (body.titulo or "").strip() or None, body.foto_url,
                idiomas, especialidades, json.dumps(licencias))
            # Sin auto-activación: la cuenta pasa a 'activo' solo cuando el admin la aprueba.
            # Agencia declarada: se crea SIN verificar (el equipo la verifica). Nunca se une a una
            # agencia existente por nombre — eso permitiría reclamar la agencia de otro.
            ya = await conn.fetchval("SELECT 1 FROM agency_member WHERE agent_id = $1", row["id"])
            if not ya and body.agencia_tipo == "agencia":
                agency_id = await conn.fetchval(
                    "INSERT INTO agency (nombre, nit, tipo, verificada) VALUES ($1, $2, 'agencia', false) RETURNING id",
                    body.agencia_nombre.strip(), (body.agencia_nit or "").strip() or None)
                await conn.execute(
                    "INSERT INTO agency_member (agency_id, agent_id, rol) VALUES ($1, $2, 'owner')",
                    agency_id, row["id"])
    # Agencia nueva del registro (sin listings aún) → GHL como Business. Trigger
    # propio: sin esto una agencia sin anuncios nunca llegaba a GHL (sync_agency
    # solo se disparaba dentro de link_agency_to_listing). Best-effort, inerte sin creds.
    if agency_id:
        ghl_client.spawn(ghl_client.sync_agency(str(agency_id)))
    # 'pendiente' para una solicitud nueva o reenviada; un agente que ya estaba activo/inactivo/
    # rechazado conserva su estado (aquí solo completa datos del perfil).
    estado_final = await pool.fetchval("SELECT estado::text FROM agent WHERE id = $1", row["id"])
    # Realtor nuevo → GHL (Contact). Best-effort: hoy sync_agent levanta
    # (stub sin contrato) → se loguea y sigue, igual que afiliados/embajadores.
    try:
        ghl_client.spawn(ghl_client.sync_agent(row["id"]))
    except Exception:
        log.exception("sync_agent(%s) falló", row["id"])  # best-effort, no bloquea el registro
    app_url = os.getenv("APP_URL", "https://medellinsocial.com")
    # Solo se avisa cuando entra una solicitud a la cola (nueva, reclamo de un perfil importado o
    # reenvío tras un rechazo): editar el perfil estando pendiente no vuelve a avisar.
    if estado_final == "pendiente" and (previo is None or previo["usuario_id"] is None or reenvio):
        try:
            from api.utils.email import notify_admin_new_agente, notify_agente_solicitud_recibida
            ghl_client.spawn(notify_admin_new_agente(
                body.nombre.strip(), "—", current_user["email"], body.telefono.strip(), f"{app_url}/consola"))
            ghl_client.spawn(notify_agente_solicitud_recibida(current_user["email"], body.nombre.strip()))
        except Exception:
            log.exception("notify pendiente falló")
    return {"id": str(row["id"]), "estado": estado_final}


# ── GET /mi-plan ───────────────────────────────────────────────────────────────

@router.get("/mi-plan")
async def mi_plan(current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    user_id = current_user["id"]

    plan_actual = current_user.get("plan") or "free"

    sub = await pool.fetchrow(
        """
        SELECT plan, estado, moneda, precio, fecha_inicio, fecha_fin,
               cancelacion_solicitada, stripe_subscription_id
        FROM public.suscripciones_usuario
        WHERE usuario_id = $1 AND estado = 'activa'
        ORDER BY fecha_creacion DESC
        LIMIT 1
        """,
        user_id,
    )

    features = PLANES.get(plan_actual, {}).get("features", []) if plan_actual != "free" else [
        "Listings del MLS",
        "Mapa interactivo",
        "Filtros básicos",
        "Barrios de Medellín",
    ]

    return {
        "plan": plan_actual,
        "estado": sub["estado"] if sub else ("activa" if plan_actual != "free" else "free"),
        "fecha_fin": sub["fecha_fin"].isoformat() if sub and sub["fecha_fin"] else None,
        "cancelacion_solicitada": sub["cancelacion_solicitada"] if sub else False,
        "features": features,
        "precio": sub["precio"] if sub else None,
        "moneda": sub["moneda"] if sub else None,
    }


# ── POST /cancelar ─────────────────────────────────────────────────────────────

@router.post("/cancelar")
async def cancelar_suscripcion(current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    user_id = current_user["id"]

    sub = await pool.fetchrow(
        """
        SELECT id, stripe_subscription_id, ghl_subscription_id
        FROM public.suscripciones_usuario
        WHERE usuario_id = $1 AND estado = 'activa'
        ORDER BY fecha_creacion DESC LIMIT 1
        """,
        user_id,
    )
    if not sub:
        raise HTTPException(404, "Sin suscripción activa")

    if sub["stripe_subscription_id"]:
        await stripe_client.cancelar_suscripcion(sub["stripe_subscription_id"])
    elif sub["ghl_subscription_id"]:
        if not await ghl_client.cancelar_suscripcion(sub["ghl_subscription_id"], current_user.get("email")):
            # GHL no recibió la solicitud: el cobro seguiría corriendo → que lo cancele una persona.
            ghl_client.spawn(send_email(
                ADMIN_EMAIL, "Cancelar suscripción GHL a mano",
                _wrap(f"<p>El usuario {esc(current_user.get('email') or '')} pidió cancelar su suscripción "
                      f"(GHL {esc(sub['ghl_subscription_id'])}) y no se pudo avisar a GHL. Cancélala en GHL.</p>")))

    await pool.execute(
        """
        UPDATE public.suscripciones_usuario
        SET cancelacion_solicitada = true, updated_at = NOW()
        WHERE id = $1
        """,
        sub["id"],
    )
    return {"ok": True, "mensaje": "Tu plan seguirá activo hasta el final del período de facturación."}


# ── POST /webhook/stripe ───────────────────────────────────────────────────────

@router.post("/webhook/stripe", include_in_schema=False)
@limiter.limit("120/minute")
async def webhook_stripe(request: Request):
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")

    try:
        event = stripe_client.verificar_webhook(payload, sig)
    except Exception:
        # ValueError (bad payload / not configured) and stripe's
        # SignatureVerificationError both mean "reject", never a 500.
        raise HTTPException(400, "Webhook inválido")

    etype = event["type"]
    data  = event["data"]["object"]

    # Idempotency: Stripe retries and a captured request can be replayed inside
    # the signature tolerance window; process each event id once.
    event_id = event.get("id")
    if event_id:
        first_time = await get_pool().fetchval(
            """
            INSERT INTO public.stripe_events (event_id, tipo)
            VALUES ($1, $2)
            ON CONFLICT (event_id) DO NOTHING
            RETURNING event_id
            """,
            event_id, etype,
        )
        if first_time is None:
            return {"received": True, "duplicate": True}

    try:
        if etype == "checkout.session.completed":
            meta       = data.get("metadata", {})
            usuario_id = int(meta.get("usuario_id", 0))
            plan       = meta.get("plan", "")
            stripe_sub = data.get("subscription")
            customer   = data.get("customer")
            if usuario_id and plan:
                await _activar_plan(usuario_id, plan, "USD",
                                    stripe_sub_id=stripe_sub,
                                    stripe_customer_id=customer,
                                    pago_ref=data.get("id"))

        elif etype == "invoice.payment_succeeded":
            stripe_sub = data.get("subscription")
            if stripe_sub:
                # La 1.ª factura (subscription_create) es el mismo cobro que checkout.session.completed:
                # ya se acreditó ahí. Las siguientes son renovaciones → comisión recurrente.
                es_renovacion = data.get("billing_reason") != "subscription_create"
                await _renovar_suscripcion(stripe_sub_id=stripe_sub,
                                           pago_ref=data.get("id") if es_renovacion else None)

        elif etype in ("invoice.payment_failed", "customer.subscription.deleted"):
            stripe_sub = data.get("id") if etype == "customer.subscription.deleted" else data.get("subscription")
            if stripe_sub:
                await _marcar_vencida(stripe_sub_id=stripe_sub)
    except Exception:
        # La activación falló: liberar el event_id para que el reintento de Stripe
        # (que recibe 500) vuelva a procesarlo en vez de tomarlo por duplicado y
        # perder el plan pagado.
        if event_id:
            try:
                await get_pool().execute("DELETE FROM public.stripe_events WHERE event_id = $1", event_id)
            except Exception:
                log.exception("No se pudo liberar stripe_events %s", event_id)
        log.exception("Webhook Stripe %s (%s) falló; se pedirá reintento", event_id, etype)
        raise HTTPException(500, "Error procesando el evento")

    return {"received": True}


# ── DB helpers ─────────────────────────────────────────────────────────────────

async def _activar_plan(
    usuario_id: int,
    plan: str,
    moneda: str,
    stripe_sub_id: Optional[str] = None,
    stripe_customer_id: Optional[str] = None,
    ghl_sub_id: Optional[str] = None,
    pago_ref: Optional[str] = None,
) -> None:
    pool = get_pool()
    now = datetime.now(timezone.utc)
    fecha_fin = now + timedelta(days=31)

    await pool.execute(
        """
        INSERT INTO public.suscripciones_usuario
            (usuario_id, plan, estado, moneda, precio,
             stripe_subscription_id, stripe_customer_id,
             ghl_subscription_id,
             fecha_inicio, fecha_fin)
        VALUES ($1, $2, 'activa', $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (usuario_id, plan) DO UPDATE
          SET estado = 'activa',
              stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, suscripciones_usuario.stripe_subscription_id),
              stripe_customer_id     = COALESCE(EXCLUDED.stripe_customer_id, suscripciones_usuario.stripe_customer_id),
              ghl_subscription_id    = COALESCE(EXCLUDED.ghl_subscription_id, suscripciones_usuario.ghl_subscription_id),
              fecha_inicio = COALESCE(suscripciones_usuario.fecha_inicio, EXCLUDED.fecha_inicio),
              fecha_fin    = EXCLUDED.fecha_fin,
              cancelacion_solicitada = false,
              updated_at = NOW()
        """,
        usuario_id, plan, moneda,
        PLANES[plan]["precio_cop"] if moneda == "COP" else PLANES[plan]["precio_usd"],
        stripe_sub_id, stripe_customer_id,
        ghl_sub_id,
        now, fecha_fin,
    )
    # Promote plan on usuario
    await pool.execute(
        "UPDATE public.usuarios SET plan = $1 WHERE id = $2 AND (plan IS NULL OR plan = 'free' OR plan != 'agente' OR $1 = 'agente')",
        plan, usuario_id,
    )
    # Notify user
    user = await pool.fetchrow("SELECT email, nombre FROM public.usuarios WHERE id = $1", usuario_id)
    if user:
        await _email_bienvenida_plan(user["email"], user["nombre"], plan)

    # Atribución (best-effort): si este usuario fue referido (afiliado o embajador),
    # su suscripción confirma la comisión directa. Sin barrio → sin override. Nunca levanta.
    from api.services import afiliado_service, embajador_service
    await afiliado_service.confirmar_pago_usuario(usuario_id, "suscripcion", plan, pago_ref)
    await embajador_service.confirmar_pago_directo(usuario_id, "suscripcion", plan, pago_ref)


_SUB_ID_COL = {"stripe": "stripe_subscription_id", "ghl": "ghl_subscription_id"}


async def _renovar_suscripcion(stripe_sub_id: str, gateway: str = "stripe",
                               pago_ref: Optional[str] = None) -> bool:
    """Extiende la suscripción. Con `pago_ref` (un cobro de renovación real) acredita
    además la comisión recurrente del afiliado o embajador que refirió al usuario."""
    pool = get_pool()
    now = datetime.now(timezone.utc)
    fecha_fin = now + timedelta(days=31)
    rows = await pool.fetch(
        f"""
        UPDATE public.suscripciones_usuario
        SET fecha_fin = $1, estado = 'activa', updated_at = NOW()
        WHERE {_SUB_ID_COL[gateway]} = $2
        RETURNING usuario_id, plan
        """,
        fecha_fin, stripe_sub_id,
    )
    if rows and pago_ref:
        from api.services import afiliado_service, embajador_service
        uid, plan = rows[0]["usuario_id"], rows[0]["plan"]
        await afiliado_service.confirmar_pago_usuario(uid, "suscripcion", plan, pago_ref)
        await embajador_service.confirmar_pago_directo(uid, "suscripcion", plan, pago_ref)
    return bool(rows)


async def _marcar_vencida(stripe_sub_id: str, gateway: str = "stripe") -> None:
    pool = get_pool()
    row = await pool.fetchrow(
        f"UPDATE public.suscripciones_usuario SET estado = 'vencida', updated_at = NOW() "
        f"WHERE {_SUB_ID_COL[gateway]} = $1 RETURNING usuario_id",
        stripe_sub_id,
    )
    if row:
        await pool.execute(
            "UPDATE public.usuarios SET plan = 'free' WHERE id = $1", row["usuario_id"]
        )


# ── Webhook GHL (object_type "suscripcion") ─────────────────────────────────────

_EVENTOS_GHL = {"pago", "renovacion", "cancelada", "fallido"}


async def procesar_evento_ghl(props: dict) -> dict:
    """Evento de suscripción mandado por un workflow de GHL (ver ghl_webhook._HANDLERS).

    Payload: {object_type:"suscripcion", evento:"pago"|"renovacion"|"cancelada"|"fallido",
    usuario_id | email, plan, ghl_subscription_id, pago_ref (pago/renovacion), moneda}.
    pago/renovacion son idempotentes por pago_ref (libro ghl_pago). Levanta HTTPException."""
    evento = (props.get("evento") or "pago").strip().lower()
    if evento not in _EVENTOS_GHL:
        raise HTTPException(400, f"evento inválido: {evento!r}")
    sub_id = str(props.get("ghl_subscription_id") or "").strip()
    pago_ref = str(props.get("pago_ref") or "").strip()

    if evento in ("cancelada", "fallido"):
        if not sub_id:
            raise HTTPException(400, "falta ghl_subscription_id")
        await _marcar_vencida(sub_id, gateway="ghl")
        return {"accion": "vencida"}

    if not pago_ref or pago_ref == "simulado":
        raise HTTPException(400, "falta pago_ref (id de la orden)")
    plan = (props.get("plan") or "").strip()
    pool = get_pool()
    email = (props.get("email") or "").strip().lower()
    usuario_id = props.get("usuario_id")
    try:
        usuario_id = int(usuario_id) if usuario_id not in (None, "") else None
    except (TypeError, ValueError):
        raise HTTPException(400, "usuario_id inválido")
    if not usuario_id and email:
        usuario_id = await pool.fetchval("SELECT id FROM public.usuarios WHERE lower(email) = $1", email)

    nuevo = await pool.fetchval(
        "INSERT INTO public.ghl_pago (pago_ref, object_type, producto, email, usuario_id) "
        "VALUES ($1, 'suscripcion', $2, $3, $4) ON CONFLICT (pago_ref) DO NOTHING RETURNING 1",
        pago_ref, plan or evento, email or None, usuario_id)
    if not nuevo:
        return {"accion": "duplicado"}
    try:
        # Renovación de una suscripción que ya conocemos → solo extiende.
        if sub_id and await _renovar_suscripcion(sub_id, gateway="ghl", pago_ref=pago_ref):
            accion = "renovada"
        else:
            if plan not in PLANES or plan == "pro":
                raise HTTPException(400, f"plan inválido: {plan!r}")
            if not usuario_id:
                raise HTTPException(404, "usuario no encontrado (mandar usuario_id o email registrado)")
            moneda = (props.get("moneda") or "COP").upper()
            await _activar_plan(usuario_id, plan, moneda if moneda in ("COP", "USD") else "COP",
                                ghl_sub_id=sub_id or pago_ref, pago_ref=pago_ref)
            accion = "activada"
        await pool.execute("UPDATE public.ghl_pago SET resultado = $2::jsonb WHERE pago_ref = $1",
                           pago_ref, json.dumps({"accion": accion, "plan": plan}))
        if usuario_id:
            from api.services import notificaciones_service as notif
            await notif.notificar(
                pool, usuario_id, "pago", "Pago aprobado",
                "Tu plan se renovó." if accion == "renovada" else "Tu plan ya está activo.",
                notif.URL_PERFIL, f"pago:{pago_ref}",
            )
        return {"accion": accion}
    except BaseException:
        # No aplicado → liberar el pago_ref para que el reenvío de GHL lo reintente.
        await pool.execute("DELETE FROM public.ghl_pago WHERE pago_ref = $1", pago_ref)
        raise


async def _email_bienvenida_plan(email: str, nombre: str, plan: str) -> None:
    plan_data = PLANES[plan]
    features_html = "".join(
        f'<li style="padding:3px 0;color:#1A1208">{f}</li>'
        for f in plan_data["features"][:5]
    )
    html = _wrap(f"""
      <h3 style="color:#1D9E75">¡Bienvenido a {plan_data['nombre']}!</h3>
      <p style="font-size:14px;color:#1A1208">Hola <strong>{esc(nombre)}</strong>,</p>
      <p style="font-size:14px;color:#1A1208;margin-bottom:12px">
        Tu suscripción está activa. Ahora tienes acceso a:
      </p>
      <ul style="padding-left:18px;margin-bottom:16px">
        {features_html}
        <li style="padding:3px 0;color:#62736d">y más…</li>
      </ul>
      <a href="{_FRONTEND_URL}/map"
         style="display:inline-block;background:#1D9E75;color:#fff;padding:10px 22px;border-radius:6px;font-weight:700;text-decoration:none;font-size:13px">
        Ir al MLS →
      </a>
    """)
    await send_email(email, f"¡Tu plan {plan_data['nombre']} está activo!", html)
