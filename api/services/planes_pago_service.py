"""Pagos GHL de los planes de /planes (Listing Member, Hot Spot, Deal, Business Pro).

El checkout vive en GHL (link estático por plan, VITE_GHL_*_URL en el front). Tras el
pago, un workflow de GHL llama a POST /api/v1/webhook/ghl con object_type "plan" →
procesar_pago_plan(): registra el pago (idempotente por pago_ref en `ghl_pago`) y
activa el beneficio que existe en la app. Lo demás que promete el plan (CRM, IA,
website, WhatsApp) se entrega dentro de GHL.

Beneficio por plan:
  listing_member → agent.listing_member_hasta (+30 días × meses)
  hot_spot       → suscripción de negocio 'hotspot' + tiendas.plan='hotspot'
  business_pro   → suscripción de negocio 'featured' + tiendas.plan='featured' + badge
                   + tiendas.destacado en su comuna (sale en "Servicios destacados")
  deal           → suscripción de negocio 'deal' (habilita publicar 1 deal ligado a ella)

Pago antes del negocio (botones "Pagar ahora" del sitio: el checkout de GHL no exige tener
cuenta): si el pago de un plan de negocio llega y ese correo aún no tiene negocio, queda
registrado como {"accion": "pendiente"} y se aplica solo cuando ese correo crea su negocio
(aplicar_pendientes, llamado desde POST /business/mi-negocio) o cuando GHL reenvía el webhook.

featured_realtor NO pasa por aquí: tiene su propio flujo (/realtor-preferido/checkout →
webhook object_type "realtor_slot").

Comisiones: cada pago aplicado (nuevo, renovado o que estaba en espera) se acredita al afiliado/
embajador que refirió al comprador y al embajador del barrio del negocio (comisiones_service),
con el monto = precio del plan × meses. Listing Member no tiene precio en la base: queda 'falta
monto' y se completa en la consola.

vencer() lo corre el cron diario (scripts/run_realtor_slots.py).
"""
from __future__ import annotations

import json
from datetime import date, timedelta
from typing import Optional

PLANES_NEGOCIO = {"hot_spot": "hotspot", "business_pro": "featured", "deal": "deal"}
PLANES_AGENTE = {"listing_member"}
PRODUCTOS = set(PLANES_NEGOCIO) | PLANES_AGENTE
DIAS_POR_MES = 30


class PlanError(Exception):
    def __init__(self, msg: str, status: int = 422):
        super().__init__(msg)
        self.status = status


async def _registrar(conn, pago_ref: str, producto: str, email: Optional[str], meses: int) -> Optional[dict]:
    """Inserta el pago en el libro. Devuelve None si es nuevo, o el resultado previo si ya existía.
    La fila existente queda BLOQUEADA (FOR UPDATE) hasta el fin de la transacción: dos reenvíos
    simultáneos del mismo pago no pueden activarlo dos veces."""
    nuevo = await conn.fetchval(
        "INSERT INTO ghl_pago (pago_ref, object_type, producto, email, meses) "
        "VALUES ($1, 'plan', $2, $3, $4) ON CONFLICT (pago_ref) DO NOTHING RETURNING 1",
        pago_ref, producto, email or None, meses)
    if nuevo:
        return None
    fila = await conn.fetchrow(
        "SELECT resultado, producto, email, meses FROM ghl_pago WHERE pago_ref = $1 FOR UPDATE", pago_ref)
    prev = fila["resultado"] if fila else None
    prev = json.loads(prev) if isinstance(prev, str) else (prev or {})
    if prev.get("accion") == "pendiente":
        # Pagado sin negocio todavía: se reintenta con los datos GUARDADOS del pago original,
        # nunca con los del reenvío.
        return {**prev, "_guardado": {"producto": fila["producto"], "email": fila["email"], "meses": fila["meses"]}}
    return {**prev, "accion": "duplicado"}


async def _negocio_verificado_de(conn, email: Optional[str], tienda_id: Optional[int] = None) -> Optional[int]:
    """Negocio al que se le puede aplicar SOLO un pago en espera de `email`: el dueño debe tener
    ese correo VERIFICADO (enlace de verificación o Google). Sin eso, cualquiera podría registrarse
    con el correo de quien pagó y quedarse con su plan; ese caso lo aplica un admin a mano."""
    email = (email or "").strip().lower()
    if not email:
        return None
    if tienda_id is not None:
        return await conn.fetchval(
            "SELECT t.id FROM tiendas t JOIN usuarios u ON u.id = t.subido_por "
            "WHERE t.id = $2 AND lower(u.email) = $1 AND u.email_verificado", email, tienda_id)
    # Sin negocio indicado solo se aplica si ese correo tiene UNO: con varios no se adivina a cuál
    # iba el pago (lo decide un admin).
    ids = await conn.fetch(
        "SELECT t.id FROM tiendas t JOIN usuarios u ON u.id = t.subido_por "
        "WHERE lower(u.email) = $1 AND u.email_verificado LIMIT 2", email)
    return ids[0]["id"] if len(ids) == 1 else None


async def _aplicar_pendientes_conn(conn, email: Optional[str], tienda_id: Optional[int] = None) -> dict:
    """Dentro de una transacción: aplica los pagos en espera de `email` a su negocio.
    {"aplicados": [...], "en_revision": n}; en_revision = pagos que siguen en espera porque el
    correo de la cuenta no está verificado (o aún no hay negocio)."""
    email = (email or "").strip().lower()
    out: dict = {"aplicados": [], "en_revision": 0}
    if not email:
        return out
    filas = await conn.fetch(
        "SELECT pago_ref, producto, meses FROM ghl_pago "
        "WHERE object_type = 'plan' AND lower(email) = $1 AND resultado->>'accion' = 'pendiente' "
        "AND producto = ANY($2::text[]) ORDER BY created_at FOR UPDATE",
        email, list(PLANES_NEGOCIO))
    if not filas:
        return out
    tid = await _negocio_verificado_de(conn, email, tienda_id)
    if tid is None:
        out["en_revision"] = len(filas)
        return out
    for f in filas:
        out["aplicados"].append(await _aplicar_fila(conn, f["pago_ref"], f["producto"], f["meses"], email, tid))
    return out


async def _aplicar_fila(conn, pago_ref: str, producto: str, meses, email: Optional[str], tid: int) -> dict:
    """Activa UN pago en espera (su fila ya está bloqueada) en el negocio `tid` y lo deja asentado.
    El resultado lleva el producto y los meses REALES del pago, para los avisos."""
    r = await _activar_negocio(conn, producto, tid, meses or 1)
    usuario_id = await conn.fetchval("SELECT subido_por FROM tiendas WHERE id = $1", tid)
    await conn.execute(
        "UPDATE ghl_pago SET resultado = $2::jsonb, usuario_id = $3, tienda_id = $4 WHERE pago_ref = $1",
        pago_ref, json.dumps(r), usuario_id, tid)
    return {**r, "producto": producto, "meses": meses or 1, "email": email, "pago_ref": pago_ref}


async def _tienda_de(conn, tienda_id, email: Optional[str]) -> int:
    if tienda_id not in (None, ""):
        try:
            tid = int(tienda_id)
        except (TypeError, ValueError):
            raise PlanError("tienda_id inválido", 400)
        if not await conn.fetchval("SELECT 1 FROM tiendas WHERE id = $1", tid):
            raise PlanError("negocio no encontrado", 404)
        return tid
    if email:
        tid = await conn.fetchval(
            "SELECT t.id FROM tiendas t JOIN usuarios u ON u.id = t.subido_por "
            "WHERE lower(u.email) = $1 ORDER BY t.activo DESC NULLS LAST, t.created_at DESC LIMIT 1",
            email)
        if tid:
            return tid
    raise PlanError("negocio no encontrado para ese email (registrarlo en /negocios o mandar tienda_id)", 404)


async def _activar_negocio(conn, producto: str, tienda_id: int, meses: int) -> dict:
    tipo = PLANES_NEGOCIO[producto]
    # Un negocio, una activación a la vez: dos pagos simultáneos no leen la misma fecha de fin
    # (se perdería un mes pagado). Siempre es el último candado que se toma → sin interbloqueos.
    await conn.execute("SELECT pg_advisory_xact_lock(7421, $1)", tienda_id)
    plan = await conn.fetchrow(
        "SELECT id, precio_usd FROM planes_negocio WHERE tipo = $1 ORDER BY activo DESC, id LIMIT 1", tipo)
    if not plan:
        raise PlanError(f"plan de negocio '{tipo}' no existe en planes_negocio", 500)
    hoy = date.today()
    dias = DIAS_POR_MES * meses

    # Hot Spot / Business Pro son recurrentes → renovar extiende la suscripción vigente.
    # Deal es "por deal activo" → cada pago es un cupo nuevo.
    existente = None
    if tipo != "deal":
        existente = await conn.fetchrow(
            "SELECT id, fecha_fin FROM suscripciones_negocio WHERE tienda_id = $1 AND plan_id = $2 "
            "AND estado = 'activo' ORDER BY fecha_fin DESC NULLS LAST LIMIT 1", tienda_id, plan["id"])
    if existente:
        fin = max(existente["fecha_fin"] or hoy, hoy) + timedelta(days=dias)
        await conn.execute(
            "UPDATE suscripciones_negocio SET fecha_fin = $1, updated_at = NOW() WHERE id = $2", fin, existente["id"])
        sid, accion = existente["id"], "renovado"
    else:
        fin = hoy + timedelta(days=dias)
        sid = await conn.fetchval(
            "INSERT INTO suscripciones_negocio (tienda_id, plan_id, barrio_id, estado, precio_pagado_usd, "
            "fecha_inicio, fecha_fin, renovacion_automatica) "
            "SELECT $1, $2, barrio_id, 'activo', $3, $4, $5, $6 FROM tiendas WHERE id = $1 RETURNING id",
            tienda_id, plan["id"], plan["precio_usd"], hoy, fin, tipo != "deal")
        accion = "activado"

    if tipo == "featured":
        await conn.execute(
            "UPDATE tiendas SET plan = 'featured', featured_badge = TRUE, "
            "featured_desde = COALESCE(featured_desde, CURRENT_DATE), updated_at = NOW() WHERE id = $1", tienda_id)
        # Lo que el cliente ve: "Servicios destacados" + primero en la lista de SU comuna
        # (/local-business filtra por tiendas.destacado + alcance). Sin barrio → toda la ciudad.
        # No pisa un destacado que el admin ya haya configurado a mano.
        from api.routers.admin import _resolve_own_zona_codigo
        zona = await _resolve_own_zona_codigo(conn, "tiendas", tienda_id, "comuna")
        await conn.execute(
            "UPDATE tiendas SET destacado = TRUE, destacado_nivel = $2, destacado_zona_codigo = $3 "
            "WHERE id = $1 AND destacado IS NOT TRUE",
            tienda_id, "comuna" if zona else "ciudad", zona)
    elif tipo == "hotspot":
        # No bajar a un negocio que ya es featured.
        await conn.execute(
            "UPDATE tiendas SET plan = 'hotspot', updated_at = NOW() "
            "WHERE id = $1 AND COALESCE(plan, 'free') = 'free'", tienda_id)
    monto = round(float(plan["precio_usd"]) * meses, 2) if plan["precio_usd"] else None
    return {"accion": accion, "tienda_id": tienda_id, "suscripcion_id": sid, "fecha_fin": fin.isoformat(),
            "monto_usd": monto}


async def _activar_agente(conn, agent_id, email: Optional[str], meses: int) -> dict:
    if not agent_id and email:
        agent_id = await conn.fetchval(
            "SELECT id::text FROM agent WHERE lower(email) = $1 AND estado::text IN ('pendiente','activo') "
            "ORDER BY (estado::text = 'activo') DESC LIMIT 1", email)
    if not agent_id:
        raise PlanError("agente no encontrado (registrarse como agente antes de pagar Listing Member)", 404)
    fin = await conn.fetchval(
        "UPDATE agent SET listing_member_hasta = GREATEST(COALESCE(listing_member_hasta, CURRENT_DATE), CURRENT_DATE) "
        "+ $2::int WHERE id = $1::uuid RETURNING listing_member_hasta", str(agent_id), DIAS_POR_MES * meses)
    if fin is None:
        raise PlanError("agente no encontrado", 404)
    return {"accion": "activado", "agent_id": str(agent_id), "fecha_fin": fin.isoformat(), "monto_usd": None}


async def _acreditar(r: dict, pago_ref: str, producto: str, email: Optional[str]) -> None:
    """Acredita a quien corresponda un pago que quedó APLICADO (nuevo, renovado o que estaba en espera).
    Va después del commit y es best-effort: nunca rompe el pago."""
    if r.get("accion") not in ("activado", "renovado"):
        return
    from api.services.comisiones_service import acreditar_venta
    await acreditar_venta("plan", producto, pago_ref, r.get("monto_usd"),
                          agent_id=r.get("agent_id"), tienda_id=r.get("tienda_id"), email=email)


async def acreditar_aplicados(aplicados: list[dict]) -> None:
    """Acredita los pagos en espera que se acaban de aplicar (lista `aplicados` de aplicar_pendientes /
    barrer_pendientes). Necesita el pool de la API iniciado (en el cron, db.create_pool() antes)."""
    for a in aplicados:
        await _acreditar(a, a["pago_ref"], a.get("producto") or "", a.get("email"))


async def procesar_pago_plan(pool, *, producto: str, pago_ref: str, email: Optional[str] = None,
                             agent_id: Optional[str] = None, tienda_id=None, meses: int = 1) -> dict:
    """procesar_pago + acreditar la comisión de quien refirió al comprador (ver `_procesar_pago_plan`)."""
    r = await _procesar_pago_plan(pool, producto=producto, pago_ref=pago_ref, email=email,
                                  agent_id=agent_id, tienda_id=tienda_id, meses=meses)
    await _acreditar(r, pago_ref, r.get("producto") or producto, r.get("email") or email)
    return r


async def _procesar_pago_plan(pool, *, producto: str, pago_ref: str, email: Optional[str] = None,
                              agent_id: Optional[str] = None, tienda_id=None, meses: int = 1) -> dict:
    """Punto único donde un plan de /planes se activa tras pago verificado (webhook GHL).
    Idempotente por pago_ref. Todo en una transacción: si la activación falla, el pago
    NO queda registrado y el reenvío del webhook lo reintenta. Única excepción: plan de
    negocio pagado con un correo que aún no tiene negocio → queda "pendiente" (ver módulo)."""
    if producto not in PRODUCTOS:
        raise PlanError(f"producto desconocido: {producto!r}", 400)
    email = (email or "").strip().lower() or None
    async with pool.acquire() as conn:
        async with conn.transaction():
            previo = await _registrar(conn, pago_ref, producto, email, meses)
            if previo is not None:
                if previo.get("accion") != "pendiente":
                    return previo
                # Reenvío de un pago en espera: se intenta de nuevo con los datos guardados.
                # Solo ESTE pago (su fila es el único candado que se tiene: sin interbloqueos con otros
                # reenvíos del mismo correo). Los demás en espera los aplica su reenvío o el barrido.
                g = previo["_guardado"]
                tid = await _negocio_verificado_de(conn, g["email"])
                if tid is None:
                    # "reintento" no se guarda: solo le dice al webhook que no vuelva a avisar.
                    return {"accion": "pendiente", "motivo": previo.get("motivo"), "reintento": True}
                return await _aplicar_fila(conn, pago_ref, g["producto"], g["meses"], g["email"], tid)
            if producto in PLANES_AGENTE:
                r = await _activar_agente(conn, agent_id, email, meses)
            else:
                try:
                    tid = await _tienda_de(conn, tienda_id, email)
                except PlanError as e:
                    # Solo se espera al negocio cuando hay un correo con el cual casarlo después y
                    # no mandaron un tienda_id (un tienda_id que no existe sigue siendo un error).
                    if e.status != 404 or tienda_id not in (None, "") or not email:
                        raise
                    tid = None
                if tid is None:
                    r = {"accion": "pendiente", "motivo": "sin_negocio"}
                    await conn.execute("UPDATE ghl_pago SET resultado = $2::jsonb WHERE pago_ref = $1",
                                       pago_ref, json.dumps(r))
                else:
                    r = await _activar_negocio(conn, producto, tid, meses)
            if r.get("accion") != "pendiente":
                usuario_id = await conn.fetchval("SELECT id FROM usuarios WHERE lower(email) = $1", email) if email else None
                await conn.execute(
                    "UPDATE ghl_pago SET resultado = $2::jsonb, usuario_id = $3, agent_id = $4::uuid, tienda_id = $5 "
                    "WHERE pago_ref = $1",
                    pago_ref, json.dumps(r), usuario_id, r.get("agent_id"), r.get("tienda_id"))
        if r.get("accion") == "pendiente":
            # Carrera: el negocio pudo crearse mientras este pago se guardaba (su búsqueda de pagos
            # en espera corrió antes de este commit). Segunda pasada, ya con el pago visible.
            async with conn.transaction():
                res = await _aplicar_pendientes_conn(conn, email)
            mio = next((a for a in res["aplicados"] if a["pago_ref"] == pago_ref), None)
            if mio:
                return mio
            # ¿Lo aplicó el alta del negocio justo entre las dos pasadas? Entonces ya se avisó allá.
            ahora = await conn.fetchval("SELECT resultado FROM ghl_pago WHERE pago_ref = $1", pago_ref)
            ahora = json.loads(ahora) if isinstance(ahora, str) else (ahora or {})
            if ahora.get("accion") != "pendiente":
                return {**ahora, "accion": "duplicado"}
    return r


async def aplicar_pendientes(pool, email: Optional[str], tienda_id: Optional[int] = None) -> dict:
    """Al crear un negocio: aplica los pagos de plan de negocio que ese correo hizo ANTES de
    tenerlo (quedaron "pendiente"). Cada pago se aplica una sola vez (fila bloqueada + cambia de
    estado en la misma transacción) y solo si el correo de la cuenta está verificado.
    Devuelve {"aplicados": [...], "en_revision": n}."""
    async with pool.acquire() as conn:
        async with conn.transaction():
            res = await _aplicar_pendientes_conn(conn, email, tienda_id)
    await acreditar_aplicados(res["aplicados"])
    return res


async def barrer_pendientes(conn) -> dict:
    """Cron diario: reintenta los pagos en espera (p. ej. si falló la aplicación al crear el
    negocio, o si el dueño verificó su correo después). No acredita comisiones (el cron trabaja con una
    conexión suelta, sin el pool): el que llama usa `acreditar_aplicados(res["aplicados"])`."""
    correos = await conn.fetch(
        "SELECT DISTINCT lower(email) AS email FROM ghl_pago WHERE object_type = 'plan' "
        "AND resultado->>'accion' = 'pendiente' AND email IS NOT NULL")
    aplicados: list[dict] = []
    for c in correos:
        async with conn.transaction():
            aplicados += (await _aplicar_pendientes_conn(conn, c["email"]))["aplicados"]
    return {"en_espera": len(correos), "aplicados": aplicados}


async def pendientes_admin(conn) -> list[dict]:
    """Pagos en espera, con los negocios que tiene ese correo (para aplicarlos a mano)."""
    filas = await conn.fetch(
        "SELECT g.pago_ref, g.producto, g.email, g.meses, g.created_at, "
        "  (SELECT u.email_verificado FROM usuarios u WHERE lower(u.email) = lower(g.email)) AS correo_verificado, "
        "  COALESCE((SELECT json_agg(json_build_object('id', t.id, 'nombre', t.nombre, 'activo', t.activo)) "
        "            FROM tiendas t JOIN usuarios u ON u.id = t.subido_por WHERE lower(u.email) = lower(g.email)), '[]'::json) AS negocios "
        "FROM ghl_pago g WHERE g.object_type = 'plan' AND g.resultado->>'accion' = 'pendiente' ORDER BY g.created_at")
    out = []
    for f in filas:
        d = dict(f)
        d["negocios"] = json.loads(d["negocios"]) if isinstance(d["negocios"], str) else d["negocios"]
        d["created_at"] = d["created_at"].isoformat() if d.get("created_at") else None
        out.append(d)
    return out


async def aplicar_pendiente_admin(pool, pago_ref: str, tienda_id: int) -> dict:
    """Un admin confirma a quién pertenece un pago en espera y lo aplica a ese negocio."""
    async with pool.acquire() as conn:
        async with conn.transaction():
            fila = await conn.fetchrow(
                "SELECT producto, email, meses, resultado FROM ghl_pago "
                "WHERE pago_ref = $1 AND object_type = 'plan' FOR UPDATE", pago_ref)
            if not fila:
                raise PlanError("pago no encontrado", 404)
            res = fila["resultado"]
            res = json.loads(res) if isinstance(res, str) else (res or {})
            if res.get("accion") != "pendiente" or fila["producto"] not in PLANES_NEGOCIO:
                raise PlanError("ese pago no está en espera", 409)
            if not await conn.fetchval("SELECT 1 FROM tiendas WHERE id = $1", tienda_id):
                raise PlanError("negocio no encontrado", 404)
            r = await _aplicar_fila(conn, pago_ref, fila["producto"], fila["meses"], fila["email"], tienda_id)
    await acreditar_aplicados([r])
    return r


async def vencer(conn) -> dict:
    """Cron diario: vence suscripciones de negocio y devuelve las tiendas sin plan vigente a 'free'.
    Listing Member no necesita vencerse: vale mientras listing_member_hasta >= hoy."""
    vencidas = await conn.fetch(
        "UPDATE suscripciones_negocio SET estado = 'cancelado', updated_at = NOW() "
        "WHERE estado = 'activo' AND fecha_fin IS NOT NULL AND fecha_fin < CURRENT_DATE RETURNING id, tienda_id")
    # Deals ligados a una suscripción vencida dejan de mostrarse.
    deals = await conn.execute(
        "UPDATE deals SET activo = FALSE WHERE activo AND suscripcion_id = ANY($1::int[])",
        [r["id"] for r in vencidas])
    tiendas = {r["tienda_id"] for r in vencidas if r["tienda_id"]}
    bajadas = 0
    for tid in tiendas:
        vigente = await conn.fetchval(
            "SELECT p.tipo FROM suscripciones_negocio s JOIN planes_negocio p ON p.id = s.plan_id "
            "WHERE s.tienda_id = $1 AND s.estado = 'activo' AND p.tipo IN ('featured','hotspot') "
            "ORDER BY (p.tipo = 'featured') DESC LIMIT 1", tid)
        if vigente != "featured":
            # Se acabó Business Pro → deja de salir como destacado.
            await conn.execute(
                "UPDATE tiendas SET destacado = FALSE, destacado_nivel = NULL, destacado_zona_codigo = NULL "
                "WHERE id = $1 AND plan = 'featured'", tid)
        r = await conn.execute(
            "UPDATE tiendas SET plan = $2, featured_badge = ($2 = 'featured'), updated_at = NOW() "
            "WHERE id = $1 AND plan IS DISTINCT FROM $2", tid, vigente or "free")
        bajadas += int(r.split()[-1])
    return {"suscripciones": len(vencidas), "deals": int(deals.split()[-1]), "tiendas": bajadas}
