"""G6 — webhook GHL→sitio `realtor_slot` de punta a punta (HTTP real, DB real).

El workflow de GHL «Payment approved → activate slot» llama a este endpoint; aquí se
prueba el contrato que ese prompt le exige a GHL: secreto, pago_ref único, idempotencia,
404/409 → cola de pagos huérfanos (tarea humana)."""
import uuid

import pytest
import pytest_asyncio

pytestmark = [pytest.mark.require_db, pytest.mark.asyncio]

SECRET = "g6-test-secret"
URL = "/api/v1/webhook/ghl"
H = {"X-Webhook-Secret": SECRET, "User-Agent": "Mozilla/5.0"}
ZONA = ("barrio", "2")


@pytest.fixture(autouse=True)
def _secret(monkeypatch):
    monkeypatch.setenv("GHL_WEBHOOK_SECRET", SECRET)
    # el sync a GHL es best-effort y aquí no se debe tocar GHL real
    from api.utils import ghl_client
    monkeypatch.setattr(ghl_client, "spawn", lambda coro: coro.close())


@pytest_asyncio.fixture(autouse=True)
async def _limpieza(client):
    yield
    from api.db import get_pool
    pool = get_pool()
    ids = [r["id"] for r in await pool.fetch("SELECT id FROM agent WHERE email LIKE 'g6-%@example.com'")]
    await pool.execute("DELETE FROM realtor_pago_huerfano WHERE pago_ref LIKE 'g6-%'")
    if ids:
        await pool.execute("DELETE FROM realtor_preferido_pago WHERE agent_id = ANY($1::uuid[])", ids)
        await pool.execute("DELETE FROM realtor_preferido_slot WHERE agent_id = ANY($1::uuid[])", ids)
        await pool.execute("DELETE FROM agent WHERE id = ANY($1::uuid[])", ids)
    await pool.execute("DELETE FROM usuarios WHERE email LIKE 'g6-%@example.com'")


async def _agente(estado="activo"):
    from api.db import get_pool
    pool = get_pool()
    email = f"g6-{uuid.uuid4().hex[:8]}@example.com"
    uid = await pool.fetchval(
        "INSERT INTO usuarios (email, password_hash, email_verificado) VALUES ($1,'x',TRUE) RETURNING id", email)
    aid = await pool.fetchval(
        "INSERT INTO agent (email, nombre, telefono, estado, usuario_id, ciudad_id) "
        "VALUES ($1,'G6 Agente','3000000000',$2::agent_estado,$3,(SELECT ciudad_id FROM agent LIMIT 1)) RETURNING id::text",
        email, estado, uid)
    return aid, email


def _body(email, ref, **kw):
    return {"object_type": "realtor_slot", "agent_email": email, "zona_nivel": ZONA[0],
            "zona_codigo": ZONA[1], "meses": 1, "pago_ref": ref, **kw}


async def test_secreto_y_contrato(client):
    assert (await client.post(URL, json=_body("x@x.co", "r"), headers={"User-Agent": "Mozilla/5.0"})).status_code == 401
    r = await client.post(URL, json=_body("x@x.co", ""), headers=H)
    assert r.status_code == 400  # pago_ref vacío: sin idempotencia no se activa
    r = await client.post(URL, json=_body("x@x.co", "{{order.id}}", zona_codigo=""), headers=H)
    assert r.status_code == 400  # plantilla GHL sin resolver
    r = await client.post(URL, json=_body("x@x.co", "g6-r", zona_nivel="ciudad"), headers=H)
    assert r.status_code == 400  # nivel desconocido


async def test_sin_zona_usa_la_elegida_en_el_sitio(client):
    """GHL manda la zona vacía (contacto sin esos campos): se activa la que el agente eligió."""
    from api.db import get_pool
    from api.services import realtor_preferido_service as svc
    pool = get_pool()
    aid, email = await _agente()
    ref = f"g6-int-{uuid.uuid4().hex[:8]}"
    async with pool.acquire() as conn:
        await svc.registrar_intencion_slot(conn, aid, *ZONA)
        await svc.registrar_intencion_slot(conn, aid, *ZONA)  # abrió el pago dos veces: misma zona
    cuerpo = _body(email, ref, zona_nivel="", zona_codigo="")
    assert (await client.post(URL, json=cuerpo, headers=H)).status_code == 200
    q = "SELECT zona_nivel, zona_codigo FROM realtor_preferido_slot WHERE agent_id=$1 AND estado='activo'"
    assert [tuple(x) for x in await pool.fetch(q, aid)] == [ZONA]
    assert (await client.post(URL, json=cuerpo, headers=H)).status_code == 200  # reenvío: sin duplicar
    assert len(await pool.fetch(q, aid)) == 1


async def test_sin_zona_y_sin_eleccion_clara_no_adivina(client):
    from api.db import get_pool
    from api.services import realtor_preferido_service as svc
    pool = get_pool()
    aid, email = await _agente()
    ref = f"g6-amb-{uuid.uuid4().hex[:8]}"
    r = await client.post(URL, json=_body(email, ref, zona_nivel="", zona_codigo=""), headers=H)
    assert r.status_code == 409
    async with pool.acquire() as conn:
        await svc.registrar_intencion_slot(conn, aid, *ZONA)
        await svc.registrar_intencion_slot(conn, aid, "barrio", "3")
    r = await client.post(URL, json=_body(email, ref + "b", zona_nivel="barrio", zona_codigo=""), headers=H)
    assert r.status_code == 409
    assert await pool.fetchval("SELECT count(*) FROM realtor_preferido_slot WHERE agent_id=$1", aid) == 0
    assert await pool.fetchval("SELECT count(*) FROM realtor_pago_huerfano WHERE pago_ref = ANY($1)", [ref, ref + "b"]) == 2


async def test_renovacion_sin_zona_no_activa_otra(client):
    """Mes 2 de A sin zona: renueva A. Si además abrió el pago de B sin pagar, no se adivina."""
    from api.db import get_pool
    from api.services import realtor_preferido_service as svc
    pool = get_pool()
    aid, email = await _agente()
    ref = f"g6-ren-{uuid.uuid4().hex[:8]}"
    vacia = {"zona_nivel": "", "zona_codigo": ""}
    async with pool.acquire() as conn:
        await svc.registrar_intencion_slot(conn, aid, *ZONA)
    assert (await client.post(URL, json=_body(email, ref + "1", **vacia), headers=H)).status_code == 200
    assert (await client.post(URL, json=_body(email, ref + "2", **vacia), headers=H)).status_code == 200
    q = "SELECT zona_nivel, zona_codigo, fecha_fin - CURRENT_DATE AS dias FROM realtor_preferido_slot WHERE agent_id=$1 AND estado='activo'"
    assert [tuple(x) for x in await pool.fetch(q, aid)] == [(*ZONA, 60)]
    async with pool.acquire() as conn:
        await svc.registrar_intencion_slot(conn, aid, "barrio", "3")
    assert (await client.post(URL, json=_body(email, ref + "3", **vacia), headers=H)).status_code == 409
    # Ya en revisión manual: no se resuelve solo aunque la otra elección venza.
    await pool.execute("DELETE FROM realtor_slot_intencion WHERE agent_id=$1 AND pago_ref IS NULL", aid)
    assert (await client.post(URL, json=_body(email, ref + "3", **vacia), headers=H)).status_code == 409
    assert [tuple(x) for x in await pool.fetch(q, aid)] == [(*ZONA, 60)]


async def test_un_pago_es_un_mes_y_texto_sin_resolver_es_vacio(client):
    from api.db import get_pool
    from api.services import realtor_preferido_service as svc
    aid, email = await _agente()
    async with get_pool().acquire() as conn:
        await svc.registrar_intencion_slot(conn, aid, *ZONA)
    r = await client.post(URL, headers=H, json=_body(email, f"g6-mes-{uuid.uuid4().hex[:8]}", meses=12,
                                                     zona_nivel="{{contact.zona_nivel}}", zona_codigo="null"))
    assert r.status_code == 200
    assert await get_pool().fetchval(
        "SELECT fecha_fin - CURRENT_DATE FROM realtor_preferido_slot WHERE agent_id=$1 AND estado='activo'", aid) == 30


async def test_pago_resuelto_a_mano_no_se_reaplica(client):
    from api.db import get_pool
    aid, email = await _agente()
    ref = f"g6-man-{uuid.uuid4().hex[:8]}"
    vacia = {"zona_nivel": "", "zona_codigo": ""}
    assert (await client.post(URL, json=_body(email, ref, **vacia), headers=H)).status_code == 409
    await get_pool().execute("UPDATE realtor_pago_huerfano SET estado='resuelto' WHERE pago_ref=$1", ref)
    assert (await client.post(URL, json=_body(email, ref), headers=H)).status_code == 200
    assert not await get_pool().fetchval("SELECT count(*) FROM realtor_preferido_slot WHERE agent_id=$1", aid)


async def test_codigo_sin_nivel_debe_coincidir(client):
    from api.db import get_pool
    from api.services import realtor_preferido_service as svc
    aid, email = await _agente()
    async with get_pool().acquire() as conn:
        await svc.registrar_intencion_slot(conn, aid, "barrio", "3")
    r = await client.post(URL, json=_body(email, f"g6-cod-{uuid.uuid4().hex[:8]}", zona_nivel="", zona_codigo="14"), headers=H)
    assert r.status_code == 409


async def test_pago_activa_slot_es_idempotente_y_no_duplica(client):
    from api.db import get_pool
    pool = get_pool()
    aid, email = await _agente()
    ref = f"g6-ord-{uuid.uuid4().hex[:8]}"
    r = await client.post(URL, json=_body(email.upper(), ref), headers=H)
    assert r.status_code == 200, r.text
    fin1 = await pool.fetchval(
        "SELECT fecha_fin FROM realtor_preferido_slot WHERE agent_id=$1 AND estado='activo' AND zona_nivel=$2 AND zona_codigo=$3",
        aid, *ZONA)
    assert fin1 is not None
    tipo, pref = await pool.fetchrow("SELECT tipo, pago_ref FROM realtor_preferido_slot WHERE agent_id=$1 AND estado='activo'", aid)
    assert (tipo, pref) == ("pago", ref)
    # reenvío del mismo pago (GHL reintenta): 200 y la fecha NO se extiende
    assert (await client.post(URL, json=_body(email, ref), headers=H)).status_code == 200
    fin2 = await pool.fetchval(
        "SELECT fecha_fin FROM realtor_preferido_slot WHERE agent_id=$1 AND estado='activo' AND zona_nivel=$2 AND zona_codigo=$3",
        aid, *ZONA)
    assert fin2 == fin1
    assert await pool.fetchval("SELECT count(*) FROM realtor_preferido_pago WHERE pago_ref=$1", ref) == 1
    # pago nuevo (renovación) sí extiende
    assert (await client.post(URL, json=_body(email, ref + "-b"), headers=H)).status_code == 200
    fin3 = await pool.fetchval(
        "SELECT fecha_fin FROM realtor_preferido_slot WHERE agent_id=$1 AND estado='activo' AND zona_nivel=$2 AND zona_codigo=$3",
        aid, *ZONA)
    assert fin3 > fin1


async def test_agente_inexistente_va_a_pagos_huerfanos(client):
    from api.db import get_pool
    ref = f"g6-huerf-{uuid.uuid4().hex[:8]}"
    r = await client.post(URL, json=_body("nadie-g6@example.com", ref), headers=H)
    assert r.status_code == 404
    row = await get_pool().fetchrow("SELECT motivo, estado FROM realtor_pago_huerfano WHERE pago_ref=$1", ref)
    assert row and "no encontrado" in row["motivo"]


async def test_agente_pendiente_no_recibe_slot(client):
    from api.db import get_pool
    aid, email = await _agente(estado="pendiente")
    ref = f"g6-pend-{uuid.uuid4().hex[:8]}"
    assert (await client.post(URL, json=_body(email, ref), headers=H)).status_code == 404
    assert await get_pool().fetchval("SELECT count(*) FROM realtor_preferido_slot WHERE agent_id=$1", aid) == 0
    assert await get_pool().fetchval("SELECT count(*) FROM realtor_pago_huerfano WHERE pago_ref=$1", ref) == 1
