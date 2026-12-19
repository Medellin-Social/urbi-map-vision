"""Webhook del pago de una vista 3D adicional: toda orden aprobada queda en el libro antes de rechazar."""
import asyncio

import pytest
from fastapi import HTTPException

from api.routers import ghl_webhook as wh
from api.services import tour3d_service as t3

LID = "20405417-5629-4610-a758-bd612f2439d6"
AID = "9b0f3c1e-7a50-4e39-8d0c-3f6f1f1b2a11"


class _Conn:
    def __init__(self, agente):
        self.agente = agente

    async def fetchval(self, sql, *a):
        assert "FROM agent WHERE lower(email)" in sql
        return self.agente


class _Pool:
    def __init__(self, agente=None):
        self.conn = _Conn(agente)

    def acquire(self):
        conn = self.conn

        class A:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, *a):
                return False
        return A()


@pytest.fixture
def mundo(monkeypatch):
    m = {"libro": [], "pagos": [], "campanita": [], "resultado": {"accion": "activada", "tipo": "extra"}, "nuevo": True}

    async def registrar(pool, pago_ref, listing_id, motivo, detalle=None):
        m["libro"].append((pago_ref, listing_id, motivo))
        return m["nuevo"]

    async def procesar(pool, agent_id, listing_id, pago_ref):
        m["pagos"].append((agent_id, listing_id, pago_ref))
        return m["resultado"]

    async def campanita(agent_id, pago_ref, msg):
        m["campanita"].append(agent_id)

    monkeypatch.setattr(t3, "registrar_pago_sin_aplicar", registrar)
    monkeypatch.setattr(t3, "procesar_pago_extra", procesar)
    monkeypatch.setattr(wh, "_campanita_pago", campanita)
    monkeypatch.setattr(wh, "get_pool", lambda: _Pool(m.get("agente")))
    return m


def run(payload):
    return asyncio.run(wh._pago_tour3d_extra(payload))


def test_pago_bueno_activa_y_avisa(mundo):
    run({"agent_id": AID, "listing_id": LID, "pago_ref": "ord-1"})
    assert mundo["pagos"] == [(AID, LID, "ord-1")] and mundo["campanita"] == [AID] and mundo["libro"] == []


@pytest.mark.parametrize("ref", ["", "null", "{{order.id}}", "simulado", "admin", "ADMIN"])
def test_sin_id_de_orden_real_no_hay_nada_que_registrar(mundo, ref):
    with pytest.raises(HTTPException) as e:
        run({"agent_id": AID, "listing_id": LID, "pago_ref": ref})
    assert e.value.status_code == 400 and mundo["pagos"] == [] and mundo["libro"] == []


def test_agente_no_resuelto_queda_en_el_libro_y_el_reintento_no_vuelve_a_alertar(mundo):
    with pytest.raises(HTTPException) as e:
        run({"agent_email": "x@y.z", "listing_id": LID, "pago_ref": "ord-2"})
    assert e.value.status_code == 404 and mundo["libro"] == [("ord-2", LID, "agente activo no encontrado")]
    mundo["nuevo"] = False                                  # GHL reintenta la misma orden
    assert run({"agent_email": "x@y.z", "listing_id": LID, "pago_ref": "ord-2"}) is None
    assert mundo["pagos"] == []


def test_datos_mal_formados_no_saltan_el_libro(mundo):
    with pytest.raises(HTTPException) as e:                 # correo que no es texto + sin agent_id
        run({"agent_email": {"x": 1}, "listing_id": LID, "pago_ref": "ord-3"})
    assert e.value.status_code == 404
    with pytest.raises(HTTPException) as e:                 # listing_id basura
        run({"agent_id": AID, "listing_id": "no-uuid", "pago_ref": "ord-4"})
    assert e.value.status_code == 400
    assert [x[0] for x in mundo["libro"]] == ["ord-3", "ord-4"] and mundo["libro"][1][1] is None
    mundo["agente"] = AID                                   # agent_id basura: se resuelve por correo
    run({"agent_id": "no-uuid", "agent_email": "A@B.co", "listing_id": LID, "pago_ref": "ord-5"})
    assert mundo["pagos"] == [(AID, LID, "ord-5")]


def test_pago_que_no_se_puede_aplicar_responde_409_y_el_duplicado_200(mundo):
    mundo["resultado"] = {"accion": "sin_aplicar", "motivo": "Este inmueble ya tiene vista 3D"}
    with pytest.raises(HTTPException) as e:
        run({"agent_id": AID, "listing_id": LID, "pago_ref": "ord-6"})
    assert e.value.status_code == 409 and mundo["campanita"] == []
    mundo["resultado"] = {"accion": "duplicado"}
    assert run({"agent_id": AID, "listing_id": LID, "pago_ref": "ord-6"}) is None and mundo["campanita"] == []
