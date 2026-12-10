"""Calendario GHL por realtor: creación idempotente + exposición en la API. GHL mockeado."""
import json

import httpx
import pytest

from api.utils import ghl_client as G

_Real = httpx.AsyncClient


class _Tx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class Pool:
    def __init__(self, row):
        self.row, self.updates, self.locks = row, [], []

    def acquire(self):
        return self

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    def transaction(self):
        return _Tx()

    async def fetchrow(self, sql, *a):
        return self.row

    async def execute(self, sql, *a):
        if "pg_advisory_xact_lock" in sql:
            self.locks.append(a)
            return
        self.updates.append(a)
        if self.row is not None:
            self.row["ghl_calendar_id"] = a[1]


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setattr(G, "_GHL_PRIVATE_TOKEN", "fake-token")
    monkeypatch.setattr(G, "_GHL_LOCATION_ID", "loc-fake")
    monkeypatch.setattr(G, "_RETRY_BACKOFF", 0)
    pool = Pool({"nombre": "Ana Realtor", "ghl_calendar_id": None})
    monkeypatch.setattr(G, "get_pool", lambda: pool)
    calls = []

    def factory(*a, **kw):
        def h(req):
            calls.append(req)
            return httpx.Response(200, json={"calendar": {"id": "cal-123"}})
        return _Real(transport=httpx.MockTransport(h))
    monkeypatch.setattr(G.httpx, "AsyncClient", factory)
    monkeypatch.setattr(G, "_client", None)
    return pool, calls


@pytest.mark.asyncio
async def test_crea_calendario_y_guarda_id_y_url(env):
    pool, calls = env
    assert await G.ensure_agent_calendar("11111111-1111-1111-1111-111111111111") == "cal-123"
    assert len(calls) == 1 and calls[0].method == "POST" and calls[0].url.path == "/calendars/"
    body = json.loads(calls[0].content)
    assert body["calendarType"] == "round_robin" and body["slotDuration"] == 30 and body["slotBuffer"] == 15
    assert pool.updates[0][1] == "cal-123" and pool.updates[0][2].endswith("/cal-123")
    assert pool.locks and "agent-calendar-" in pool.locks[0][0]  # lock en DB tomado antes de crear


@pytest.mark.asyncio
async def test_idempotente_si_ya_tiene_calendario(env):
    pool, calls = env
    pool.row["ghl_calendar_id"] = "cal-existente"
    assert await G.ensure_agent_calendar("a") == "cal-existente"
    assert calls == [] and pool.updates == []


@pytest.mark.asyncio
async def test_segunda_llamada_no_crea_otro(env):
    pool, calls = env
    await G.ensure_agent_calendar("a")
    await G.ensure_agent_calendar("a")
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_concurrentes_no_crean_dos_calendarios(env):
    import asyncio
    _, calls = env
    r = await asyncio.gather(*(G.ensure_agent_calendar("a") for _ in range(5)))
    assert set(r) == {"cal-123"} and len(calls) == 1


@pytest.mark.asyncio
async def test_falla_ghl_no_levanta_ni_guarda(env, monkeypatch):
    pool, _ = env

    def factory(*a, **kw):
        return _Real(transport=httpx.MockTransport(lambda r: httpx.Response(400, json={})))
    monkeypatch.setattr(G.httpx, "AsyncClient", factory)
    monkeypatch.setattr(G, "_client", None)
    assert await G.ensure_agent_calendar("a") is None
    assert pool.updates == []


@pytest.mark.asyncio
async def test_sin_config_no_hace_nada(monkeypatch):
    monkeypatch.setattr(G, "_GHL_PRIVATE_TOKEN", None)
    assert await G.ensure_agent_calendar("a") is None


@pytest.mark.asyncio
async def test_webhook_de_pago_dispara_alta_de_calendario(monkeypatch):
    from unittest.mock import AsyncMock, MagicMock
    from api.routers import ghl_webhook as g
    from api.services import realtor_preferido_service as svc

    monkeypatch.setattr(svc, "procesar_pago_slot", AsyncMock())
    conn = MagicMock()
    conn.fetchval = AsyncMock(return_value="agent-1")
    ctx = MagicMock()
    ctx.__aenter__ = AsyncMock(return_value=conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool = MagicMock()
    pool.acquire = lambda: ctx
    monkeypatch.setattr(g, "get_pool", lambda: pool)
    spawned = []
    monkeypatch.setattr(G, "spawn", lambda c: (spawned.append(c), c.close()))
    monkeypatch.setattr(G, "sync_agent_safe", lambda a: _noop())
    ensured = []
    monkeypatch.setattr(G, "ensure_agent_calendar", lambda a: (ensured.append(a), _noop())[1])
    await g._activar_slot_realtor_preferido(
        {"agent_email": "a@x.co", "zona_nivel": "barrio", "zona_codigo": "5", "pago_ref": "ord_1"})
    assert ensured == ["agent-1"] and len(spawned) == 2


async def _noop():
    return None


# ── Cita en GHL al pedirse la visita (push_visita_to_ghl de DEV + calendario del realtor) ──
import datetime as dt

FECHA = dt.datetime(2026, 12, 17, 15, 0, tzinfo=dt.timezone.utc)


class VPool:
    async def fetchrow(self, sql, *a):
        return None  # sin mapping previo → crea la cita


@pytest.fixture
def cita_env(monkeypatch):
    monkeypatch.setattr(G, "_GHL_PRIVATE_TOKEN", "fake-token")
    monkeypatch.setattr(G, "_GHL_LOCATION_ID", "loc-fake")
    monkeypatch.setattr(G, "_RETRY_BACKOFF", 0)
    monkeypatch.setattr(G, "_VISITAS_CALENDAR_ID", "cal-general")
    monkeypatch.setenv("GHL_CALENDAR_USER_ID", "user-1")
    monkeypatch.setattr(G, "get_pool", lambda: VPool())
    calls, seen = [], {}

    def factory(*a, **kw):
        def h(req):
            calls.append(req)
            return httpx.Response(200, json={"id": "appt-9"})
        return _Real(transport=httpx.MockTransport(h))
    monkeypatch.setattr(G.httpx, "AsyncClient", factory)
    monkeypatch.setattr(G, "_client", None)

    async def up(**kw):
        seen["tags"] = kw["tags"]
        return "c1"

    async def note(cid, body):
        seen["note"] = body
    monkeypatch.setattr(G, "upsert_contact", up)
    monkeypatch.setattr(G, "add_contact_note", note)
    monkeypatch.setattr(G, "upsert_opportunity", lambda *a, **k: _noop())
    monkeypatch.setattr(G, "resolve_push_failure", lambda *a: _noop())
    monkeypatch.setattr(G, "_record_sync_result", lambda *a, **k: _noop())
    return calls, seen


@pytest.mark.asyncio
async def test_cita_va_al_calendario_del_realtor_con_usuario_y_etiqueta(cita_env):
    calls, seen = cita_env
    r = await G.push_visita_to_ghl("v1", {
        "email": "b@x.co", "agent_id": "ag-1", "agente_nombre": "Carlos", "ghl_calendar_id": "cal-ana",
        "fecha_visita": FECHA, "listing_url": "u", "mensaje": "m"})
    assert r == "appt-9"
    body = json.loads(calls[0].content)
    assert calls[0].url.path == "/calendars/events/appointments"
    assert body["calendarId"] == "cal-ana" and body["contactId"] == "c1"
    assert body["assignedUserId"] == "user-1" and body["toNotify"] is False
    assert "agent-ag-1" in seen["tags"] and "visita-solicitada" in seen["tags"]
    assert "Carlos" in seen["note"]


@pytest.mark.asyncio
async def test_cita_cae_al_calendario_general_de_cuenta(cita_env):
    calls, _ = cita_env
    await G.push_visita_to_ghl("v1", {"email": "b@x.co", "fecha_visita": FECHA})
    assert json.loads(calls[0].content)["calendarId"] == "cal-general"


@pytest.mark.asyncio
async def test_sin_fecha_no_crea_cita(cita_env):
    calls, _ = cita_env
    assert await G.push_visita_to_ghl("v1", {"email": "b@x.co", "ghl_calendar_id": "cal-ana"}) == "c1"
    assert calls == []


@pytest.mark.asyncio
async def test_cita_creada_se_mapea_antes_de_nota_y_falla_nota_no_duplica(cita_env, monkeypatch):
    calls, _ = cita_env
    orden = []

    async def rec(*a, **k):
        orden.append("mapping")

    async def note(cid, body):
        orden.append("nota")
        raise RuntimeError("boom")
    monkeypatch.setattr(G, "_record_sync_result", rec)
    monkeypatch.setattr(G, "add_contact_note", note)
    assert await G.push_visita_to_ghl("v1", {"email": "b@x.co", "fecha_visita": FECHA}) == "appt-9"
    assert orden == ["mapping", "nota"] and len(calls) == 1


@pytest.mark.asyncio
async def test_fecha_naive_se_envia_con_offset_bogota_e_ignora_free_slot(cita_env, monkeypatch):
    calls, _ = cita_env
    monkeypatch.delenv("GHL_CALENDAR_USER_ID")
    await G.push_visita_to_ghl("v1", {"email": "b@x.co", "fecha_visita": dt.datetime(2026, 12, 17, 10, 0)})
    body = json.loads(calls[0].content)
    assert body["startTime"] == "2026-12-17T10:00:00-05:00" and body["endTime"] == "2026-12-17T11:00:00-05:00"
    assert body["ignoreFreeSlotValidation"] is True and "assignedUserId" not in body
