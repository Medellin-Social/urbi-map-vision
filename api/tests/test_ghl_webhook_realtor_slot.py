import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from api.routers import ghl_webhook as w

AID = str(uuid.uuid4())


class _Conn:
    def __init__(self, val):
        self.fetchval = AsyncMock(return_value=val)


class _Pool:
    def __init__(self, val):
        self.conn = _Conn(val)

    def acquire(self):
        p = self

        class _Ctx:
            async def __aenter__(self_):
                return p.conn

            async def __aexit__(self_, *a):
                return False
        return _Ctx()


def _patch(monkeypatch, agent=AID, accion="asignado"):
    monkeypatch.setattr(w, "get_pool", lambda: _Pool(agent))
    proc = AsyncMock(return_value={"accion": accion})
    monkeypatch.setattr("api.services.realtor_preferido_service.procesar_pago_slot", proc)
    spawn = MagicMock(side_effect=lambda c: c.close())
    monkeypatch.setattr(w.ghl_client, "spawn", spawn)
    monkeypatch.setattr(w.ghl_client, "sync_agent_safe", AsyncMock())
    monkeypatch.setattr(w.ghl_client, "ensure_agent_calendar", AsyncMock())
    return proc, spawn


def _p(**kw):
    d = {"agent_id": AID, "zona_nivel": "barrio", "zona_codigo": "1", "meses": 1, "pago_ref": "ord_1"}
    d.update(kw)
    return {"properties": d}


@pytest.mark.asyncio
async def test_activa_y_sincroniza(monkeypatch):
    proc, spawn = _patch(monkeypatch)
    await w._activar_slot_realtor_preferido(_p())
    proc.assert_awaited_once()
    assert spawn.call_count == 2


@pytest.mark.asyncio
async def test_duplicado_no_resincroniza(monkeypatch):
    _, spawn = _patch(monkeypatch, accion="duplicado")
    await w._activar_slot_realtor_preferido(_p())
    spawn.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("kw", [{"pago_ref": ""}, {"pago_ref": "simulado"}, {"zona_nivel": "x"},
                                {"agent_id": "no-uuid"}, {"meses": "abc"}])
async def test_payload_invalido_400(monkeypatch, kw):
    proc, _ = _patch(monkeypatch)
    with pytest.raises(HTTPException) as e:
        await w._activar_slot_realtor_preferido(_p(**kw))
    assert e.value.status_code == 400
    proc.assert_not_awaited()


@pytest.mark.asyncio
async def test_agente_inactivo_404(monkeypatch):
    proc, _ = _patch(monkeypatch, agent=None)
    with pytest.raises(HTTPException) as e:
        await w._activar_slot_realtor_preferido(_p())
    assert e.value.status_code == 404
    proc.assert_not_awaited()
