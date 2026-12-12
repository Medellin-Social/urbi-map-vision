"""Pagos GHL de /planes (object_type "plan"), suscripciones ("suscripcion") y checkout de zona.

Unitarios: validación de payload y armado de links (sin DB).
require_db: el webhook real POST /api/v1/webhook/ghl contra la DB → efecto real
(tiendas.plan, suscripciones_negocio, agent.listing_member_hasta, suscripciones_usuario)
+ idempotencia por pago_ref + vencimiento del cron.
"""
import uuid
from datetime import date, timedelta
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio

from api.routers import ghl_webhook as g
from api.routers import suscripciones as s
from api.utils import ghl_client


# ── Unitarios ───────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
@pytest.mark.parametrize("ref", [None, "", "simulado"])
async def test_plan_sin_pago_ref_real_da_400(ref):
    with pytest.raises(g.HTTPException) as ei:
        await g._pago_plan({"producto": "hot_spot", "email": "a@b.co", "pago_ref": ref})
    assert ei.value.status_code == 400


@pytest.mark.asyncio
async def test_plan_sin_producto_da_400():
    with pytest.raises(g.HTTPException) as ei:
        await g._pago_plan({"email": "a@b.co", "pago_ref": "x1"})
    assert ei.value.status_code == 400


@pytest.mark.asyncio
async def test_suscripcion_evento_invalido_y_sin_pago_ref():
    with pytest.raises(s.HTTPException) as ei:
        await s.procesar_evento_ghl({"evento": "regalo"})
    assert ei.value.status_code == 400
    with pytest.raises(s.HTTPException) as ei:
        await s.procesar_evento_ghl({"evento": "pago", "plan": "agente", "email": "a@b.co"})
    assert ei.value.status_code == 400
    with pytest.raises(s.HTTPException) as ei:
        await s.procesar_evento_ghl({"evento": "cancelada"})
    assert ei.value.status_code == 400


def test_checkout_link(monkeypatch):
    monkeypatch.delenv("GHL_X_URL", raising=False)
    assert ghl_client.checkout_link("GHL_X_URL", {"email": "a@b.co"}) is None
    monkeypatch.setenv("GHL_X_URL", "http://inseguro.com/pay")
    assert ghl_client.checkout_link("GHL_X_URL", {"email": "a@b.co"}) is None
    monkeypatch.setenv("GHL_X_URL", "https://link.msgsndr.com/pay?x=1")
    url = ghl_client.checkout_link("GHL_X_URL", {"email": "a@b.co", "meses": 2, "vacio": None})
    assert url == "https://link.msgsndr.com/pay?x=1&email=a%40b.co&meses=2"


@pytest.mark.asyncio
async def test_crear_checkout_session_usa_link_por_plan(monkeypatch):
    monkeypatch.delenv("GHL_SUB_CHECKOUT_URL_AGENTE", raising=False)
    assert await ghl_client.crear_checkout_session(1, "a@b.co", "agente", "s", "c") is None
    monkeypatch.setenv("GHL_SUB_CHECKOUT_URL_AGENTE", "https://link.msgsndr.com/agente")
    url = await ghl_client.crear_checkout_session(7, "a@b.co", "agente", "s", "c", moneda="USD")
    assert url.startswith("https://link.msgsndr.com/agente?") and "usuario_id=7" in url and "moneda=USD" in url


@pytest.mark.asyncio
async def test_cancelar_suscripcion_sin_ghl_devuelve_false():
    # Sin credenciales GHL no se puede avisar → False (el router avisa al admin).
    if ghl_client.is_configured():
        pytest.skip("GHL configurado en este entorno")
    assert await ghl_client.cancelar_suscripcion("sub_1", "a@b.co") is False


# ── Integración (DB real) ───────────────────────────────────────────────────────

SECRET = "test-ghl-secret"


@pytest.fixture
def ghl_env(monkeypatch):
    monkeypatch.setenv("GHL_WEBHOOK_SECRET", SECRET)
    import api.utils.email as email_mod
    monkeypatch.setattr(email_mod, "send_email", AsyncMock())
    monkeypatch.setattr(s, "_email_bienvenida_plan", AsyncMock())
    monkeypatch.setattr(ghl_client, "spawn", lambda coro: coro.close())


async def _hook(client, payload):
    return await client.post("/api/v1/webhook/ghl", json=payload, headers={"X-Webhook-Secret": SECRET})


@pytest_asyncio.fixture
async def datos(client):
    from api.db import get_pool
    pool = get_pool()
    tag = uuid.uuid4().hex[:8]
    email = f"planes-{tag}@test.local"
    uid = await pool.fetchval(
        "INSERT INTO usuarios (email, password_hash, nombre) VALUES ($1, 'x', 'Planes Test') RETURNING id", email)
    tid = await pool.fetchval(
        "INSERT INTO tiendas (nombre, categoria, subido_por) VALUES ($1, 'cafes', $2) RETURNING id", f"Café {tag}", uid)
    aid = await pool.fetchval(
        "INSERT INTO agent (usuario_id, email, nombre, telefono, estado) VALUES ($1, $2, 'Agente Planes', '3000000000', 'activo') "
        "RETURNING id::text", uid, email)
    d = {"pool": pool, "tag": tag, "email": email, "uid": uid, "tid": tid, "aid": aid}
    try:
        yield d
    finally:
        await pool.execute("DELETE FROM ghl_pago WHERE pago_ref LIKE $1", f"%{tag}%")
        await pool.execute("DELETE FROM deals WHERE tienda_id = $1", tid)
        await pool.execute("DELETE FROM suscripciones_negocio WHERE tienda_id = $1", tid)
        await pool.execute("DELETE FROM suscripciones_usuario WHERE usuario_id = $1", uid)
        await pool.execute("DELETE FROM tiendas WHERE id = $1", tid)
        await pool.execute("DELETE FROM agent WHERE id = $1::uuid", aid)
        await pool.execute("DELETE FROM usuarios WHERE id = $1", uid)


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_hot_spot_activa_negocio_y_es_idempotente(client, ghl_env, datos):
    p, tag = datos["pool"], datos["tag"]
    body = {"object_type": "plan", "producto": "hot_spot", "email": datos["email"], "meses": 2, "pago_ref": f"hs-{tag}"}
    r = await _hook(client, body)
    assert r.status_code == 200, r.text
    fin = date.today() + timedelta(days=60)
    assert await p.fetchval("SELECT plan FROM tiendas WHERE id = $1", datos["tid"]) == "hotspot"
    assert await p.fetchval(
        "SELECT fecha_fin FROM suscripciones_negocio WHERE tienda_id = $1 AND estado = 'activo'", datos["tid"]) == fin
    # Reenvío del mismo pago → no extiende de nuevo.
    assert (await _hook(client, body)).status_code == 200
    assert await p.fetchval("SELECT count(*) FROM suscripciones_negocio WHERE tienda_id = $1", datos["tid"]) == 1
    assert await p.fetchval("SELECT max(fecha_fin) FROM suscripciones_negocio WHERE tienda_id = $1", datos["tid"]) == fin
    # Renovación con otra orden → extiende la misma suscripción.
    assert (await _hook(client, {**body, "meses": 1, "pago_ref": f"hs2-{tag}"})).status_code == 200
    assert await p.fetchval("SELECT max(fecha_fin) FROM suscripciones_negocio WHERE tienda_id = $1",
                            datos["tid"]) == fin + timedelta(days=30)


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_business_pro_y_deal(client, ghl_env, datos):
    p, tag = datos["pool"], datos["tag"]
    r = await _hook(client, {"object_type": "plan", "producto": "business_pro", "tienda_id": datos["tid"],
                             "email": datos["email"], "pago_ref": f"bp-{tag}"})
    assert r.status_code == 200, r.text
    row = await p.fetchrow("SELECT plan, featured_badge, destacado, destacado_nivel FROM tiendas WHERE id = $1", datos["tid"])
    assert row["plan"] == "featured" and row["featured_badge"] is True
    # Business Pro se ve en la página: sale en "Servicios destacados" (sin barrio → toda la ciudad).
    assert row["destacado"] is True and row["destacado_nivel"] == "ciudad"
    for i in range(2):  # cada deal pagado es un cupo nuevo
        assert (await _hook(client, {"object_type": "plan", "producto": "deal", "email": datos["email"],
                                     "pago_ref": f"deal{i}-{tag}"})).status_code == 200
    assert await p.fetchval(
        "SELECT count(*) FROM suscripciones_negocio s JOIN planes_negocio pn ON pn.id = s.plan_id "
        "WHERE s.tienda_id = $1 AND pn.tipo = 'deal'", datos["tid"]) == 2
    # Deal no cambia el plan del negocio.
    assert await p.fetchval("SELECT plan FROM tiendas WHERE id = $1", datos["tid"]) == "featured"


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_listing_member_activa_agente(client, ghl_env, datos):
    r = await _hook(client, {"object_type": "plan", "producto": "listing_member", "email": datos["email"],
                             "pago_ref": f"lm-{datos['tag']}"})
    assert r.status_code == 200, r.text
    assert await datos["pool"].fetchval(
        "SELECT listing_member_hasta FROM agent WHERE id = $1::uuid", datos["aid"]) == date.today() + timedelta(days=30)


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_pago_sin_destinatario_404_y_no_queda_registrado(client, ghl_env, datos):
    ref = f"nadie-{datos['tag']}"
    r = await _hook(client, {"object_type": "plan", "producto": "hot_spot", "email": f"nadie-{datos['tag']}@x.co",
                             "pago_ref": ref})
    assert r.status_code == 404
    # La transacción se revirtió → el reenvío (tras crear el negocio) puede aplicarse.
    assert await datos["pool"].fetchval("SELECT 1 FROM ghl_pago WHERE pago_ref = $1", ref) is None


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_vencer_baja_negocio_a_free(client, ghl_env, datos):
    from api.services import planes_pago_service as svc
    p = datos["pool"]
    assert (await _hook(client, {"object_type": "plan", "producto": "hot_spot", "email": datos["email"],
                                 "pago_ref": f"v-{datos['tag']}"})).status_code == 200
    await p.execute("UPDATE suscripciones_negocio SET fecha_fin = CURRENT_DATE - 1 WHERE tienda_id = $1", datos["tid"])
    async with p.acquire() as conn:
        r = await svc.vencer(conn)
    assert r["suscripciones"] >= 1
    assert await p.fetchval("SELECT plan FROM tiendas WHERE id = $1", datos["tid"]) == "free"


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_business_pro_destaca_en_su_comuna_y_al_vencer_deja_de_destacar(client, ghl_env, datos):
    from api.services import planes_pago_service as svc
    p = datos["pool"]
    barrio = await p.fetchval(
        "SELECT b.id FROM raw.barrios b JOIN analytics.barrios_cd c ON c.barrio_id = b.id "
        "WHERE b.municipio = 'MEDELLIN' ORDER BY b.id LIMIT 1")
    if barrio is None:
        pytest.skip("sin barrios de Medellín con comuna en esta DB")
    await p.execute("UPDATE tiendas SET barrio_id = $2 WHERE id = $1", datos["tid"], barrio)
    cd = await p.fetchval("SELECT cd_comuna::text FROM analytics.barrios_cd WHERE barrio_id = $1", barrio)
    assert (await _hook(client, {"object_type": "plan", "producto": "business_pro", "tienda_id": datos["tid"],
                                 "email": datos["email"], "pago_ref": f"bpc-{datos['tag']}"})).status_code == 200
    row = await p.fetchrow("SELECT destacado, destacado_nivel, destacado_zona_codigo FROM tiendas WHERE id = $1", datos["tid"])
    assert (row["destacado"], row["destacado_nivel"], row["destacado_zona_codigo"]) == (True, "comuna", cd)
    await p.execute("UPDATE suscripciones_negocio SET fecha_fin = CURRENT_DATE - 1 WHERE tienda_id = $1", datos["tid"])
    async with p.acquire() as conn:
        await svc.vencer(conn)
    row = await p.fetchrow("SELECT plan, destacado, destacado_nivel FROM tiendas WHERE id = $1", datos["tid"])
    assert (row["plan"], row["destacado"], row["destacado_nivel"]) == ("free", False, None)


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_suscripcion_ghl_pago_renovacion_cancelacion(client, ghl_env, datos):
    p, tag, uid = datos["pool"], datos["tag"], datos["uid"]
    sub = f"sub-{tag}"
    base = {"object_type": "suscripcion", "email": datos["email"], "plan": "agente", "ghl_subscription_id": sub}
    r = await _hook(client, {**base, "evento": "pago", "pago_ref": f"s1-{tag}"})
    assert r.status_code == 200, r.text
    row = await p.fetchrow("SELECT estado, ghl_subscription_id FROM suscripciones_usuario WHERE usuario_id = $1", uid)
    assert row["estado"] == "activa" and row["ghl_subscription_id"] == sub
    assert await p.fetchval("SELECT plan FROM usuarios WHERE id = $1", uid) == "agente"
    # Duplicado y renovación.
    assert (await _hook(client, {**base, "evento": "pago", "pago_ref": f"s1-{tag}"})).status_code == 200
    assert (await _hook(client, {**base, "evento": "renovacion", "pago_ref": f"s2-{tag}"})).status_code == 200
    assert await p.fetchval("SELECT count(*) FROM ghl_pago WHERE pago_ref LIKE $1", f"s_-{tag}") == 2
    # Cancelación → vencida + usuario a free.
    assert (await _hook(client, {**base, "evento": "cancelada"})).status_code == 200
    assert await p.fetchval("SELECT estado FROM suscripciones_usuario WHERE usuario_id = $1", uid) == "vencida"
    assert await p.fetchval("SELECT plan FROM usuarios WHERE id = $1", uid) == "free"
