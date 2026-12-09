"""Tests del asignador — zona y sponsorship mockeados, sin DB real."""
from types import SimpleNamespace

import pytest

import api.services.asignador_service as asig
from api.services.asignador_service import (
    AsignadorError, asignar_intake, tomar_del_pool,
)


# ── Pool mockeado ─────────────────────────────────────────────────────────────

class FakeConn:
    def __init__(self, fetchrow_result="__row__", fetchval_result="42"):
        self.executed = []
        self._fetchrow_result = fetchrow_result
        self._fetchval_result = fetchval_result

    async def execute(self, sql, *args):
        self.executed.append((sql, args))
        return "OK"

    def transaction(self):
        class _Tx:
            async def __aenter__(self_):
                return self_

            async def __aexit__(self_, *a):
                return False
        return _Tx()

    async def fetchrow(self, sql, *args):
        # UPDATE ... RETURNING id → row o None (carrera). Se registra como los execute.
        self.executed.append((sql, args))
        if self._fetchrow_result == "__row__":
            return {"id": args[1] if len(args) > 1 else "x"}
        return self._fetchrow_result

    async def fetchval(self, sql, *args):
        # tomar_del_pool lee intake.zona_codigo (zona_cubierta se mockea aparte)
        return self._fetchval_result


class FakePool:
    def __init__(self, conn):
        self._conn = conn

    def acquire(self):
        conn = self._conn

        class _Ctx:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, *a):
                return False

        return _Ctx()


def _intake(estado="nuevo", zona_codigo="42"):
    return SimpleNamespace(id="i-1", estado=estado, zona_nivel="barrio",
                           zona_codigo=zona_codigo, agent_id=None, geom="POINT(-75.5 6.2)")


@pytest.fixture
def patch_deps(monkeypatch):
    """Helper: mockea patrocinadores y owner activo.

    `agencies` = patrocinadores del BARRIO; `comuna_agencies` (opcional) = los de la
    COMUNA. Sin comuna_agencies el barrio "no tiene comuna" (como fuera de Medellín)
    → solo compite el nivel barrio. Preferentes: ninguno (siguiente_preferido → None).
    """
    def _apply(agencies, owner_map, comuna_agencies=None, turno=0):
        async def fake_patrocinadores(nivel, codigo, pool, hoy=None):
            return list(comuna_agencies or []) if nivel == "comuna" else list(agencies)

        async def fake_owner(agency_id, pool):
            return owner_map.get(agency_id)

        async def fake_comuna(conn, barrio_id):
            return "11" if comuna_agencies is not None else None

        async def fake_turno(conn, clave, barrio_id):
            fake_turno.llamadas.append(clave)
            return turno
        fake_turno.llamadas = []

        async def fake_preferido(conn, barrio_id):
            return None

        monkeypatch.setattr(asig, "patrocinadores_vigentes", fake_patrocinadores)
        monkeypatch.setattr(asig, "_owner_activo_de_agency", fake_owner)
        monkeypatch.setattr(asig, "comuna_de_barrio", fake_comuna)
        monkeypatch.setattr(asig, "avanzar_turno", fake_turno)
        monkeypatch.setattr(asig, "siguiente_preferido", fake_preferido)
        return fake_turno
    return _apply


# ── asignar_intake ────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_un_patrocinador_asigna(patch_deps):
    patch_deps(["ag-1"], {"ag-1": "agent-owner-1"})
    conn = FakeConn()
    res = await asignar_intake(_intake(), FakePool(conn))
    assert res["resultado"] == "asignado"
    assert res["agent_id"] == "agent-owner-1"
    assert res["agency_id"] == "ag-1"
    assert res["reparto"] is False
    upd = " ".join(s for s, _ in conn.executed)
    assert "estado = 'asignado'" in upd


@pytest.mark.asyncio
async def test_dos_patrocinadores_toma_el_mas_antiguo(patch_deps):
    """patrocinadores_vigentes ya devuelve ordenado por antigüedad → [0] gana."""
    patch_deps(["ag-viejo", "ag-nuevo"], {"ag-viejo": "owner-viejo", "ag-nuevo": "owner-nuevo"})
    res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["agency_id"] == "ag-viejo"    # el primero = más antiguo
    assert res["agent_id"] == "owner-viejo"
    assert res["reparto"] is True


@pytest.mark.asyncio
async def test_cero_patrocinadores_va_al_pool(patch_deps):
    patch_deps([], {})
    conn = FakeConn()
    res = await asignar_intake(_intake(), FakePool(conn))
    assert res["resultado"] == "en_pool"
    assert res["agent_id"] is None
    upd = " ".join(s for s, _ in conn.executed)
    assert "estado = 'en_pool'" in upd


@pytest.mark.asyncio
async def test_agency_sin_owner_activo_pasa_a_siguiente(patch_deps, caplog):
    """1ª agency sin owner activo → salta (con warning) → 2ª gana."""
    patch_deps(["ag-1", "ag-2"], {"ag-1": None, "ag-2": "owner-2"})
    import logging
    with caplog.at_level(logging.WARNING):
        res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["agency_id"] == "ag-2"
    assert res["agent_id"] == "owner-2"
    assert any("Sponsorship saltado" in r.message for r in caplog.records)
    assert any("ag-1" in r.message for r in caplog.records)


@pytest.mark.asyncio
async def test_todas_sin_owner_activo_va_al_pool(patch_deps):
    """Patrocinan pero ninguna tiene owner asignable → pool (degradación)."""
    patch_deps(["ag-1", "ag-2"], {"ag-1": None, "ag-2": None})
    res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["resultado"] == "en_pool"


@pytest.mark.asyncio
async def test_idempotente_sobre_asignado(patch_deps):
    """Sobre un intake ya 'asignado' devuelve estado sin reasignar."""
    patch_deps(["ag-1"], {"ag-1": "owner-1"})
    conn = FakeConn()
    res = await asignar_intake(_intake(estado="asignado"), FakePool(conn))
    assert res["resultado"] == "idempotente"
    assert res["estado"] == "asignado"
    assert conn.executed == []   # no tocó nada


# ── tomar_del_pool ────────────────────────────────────────────────────────────

@pytest.fixture
def _en_zona(monkeypatch):
    """Por defecto el intake cae en la zona del realtor (zona-lock OK)."""
    async def _cubierta(pool, barrio_id, agent_id=None):
        return True
    monkeypatch.setattr(asig, "zona_cubierta", _cubierta)


@pytest.mark.asyncio
async def test_tomar_del_pool_ok(_en_zona):
    conn = FakeConn(fetchrow_result="__row__")  # UPDATE afectó 1 fila
    agent = SimpleNamespace(id="agent-1", estado="activo")
    res = await tomar_del_pool("i-1", agent, FakePool(conn))
    assert res["resultado"] == "tomado"
    assert res["agent_id"] == "agent-1"


@pytest.mark.asyncio
async def test_tomar_concurrente_segundo_recibe_ya_tomado(_en_zona):
    """UPDATE condicional afecta 0 filas → 'ya_tomado', NO excepción."""
    conn = FakeConn(fetchrow_result=None)  # RETURNING vacío = ya no estaba en pool
    agent = SimpleNamespace(id="agent-2", estado="activo")
    res = await tomar_del_pool("i-1", agent, FakePool(conn))
    assert res["resultado"] == "ya_tomado"


@pytest.mark.asyncio
async def test_tomar_agente_no_activo_rechazado():
    """Usa ESTADOS_ASIGNABLES: inactivo/suspendido/pendiente no toman."""
    for estado in ("inactivo", "pendiente", "rechazado"):
        agent = SimpleNamespace(id="agent-x", estado=estado)
        with pytest.raises(AsignadorError, match="activo"):
            await tomar_del_pool("i-1", agent, FakePool(FakeConn()))


@pytest.mark.asyncio
async def test_carrera_no_reporta_asignado_ni_notifica(monkeypatch, patch_deps):
    """El UPDATE no escribió (otro lo movió antes): no se dice 'asignado' ni se notifica."""
    from api.services import asignador_service as svc
    avisos = []

    async def _notif(*a, **k):
        avisos.append(a)
    patch_deps(["ag-1"], {"ag-1": "owner-1"})
    monkeypatch.setattr(svc, "_notificar_lead_asignado", _notif)
    conn = FakeConn(fetchrow_result=None)  # el claim siempre pierde
    r = await svc.asignar_intake(_intake(), FakePool(conn))
    assert r["resultado"] == "idempotente"
    assert avisos == []


# ── Reparto comuna/barrio (regla 2:1, comuna primero) ─────────────────────────

from api.services.reparto_zona import nivel_del_turno  # noqa: E402


def test_regla_2_a_1_comuna_primero():
    """Con ambos niveles: de cada 3 turnos, 2 comuna (los primeros) y 1 barrio."""
    seq = [nivel_del_turno(t, True, True) for t in range(6)]
    assert seq == ["comuna", "comuna", "barrio", "comuna", "comuna", "barrio"]


def test_regla_un_solo_nivel_recibe_todo():
    assert {nivel_del_turno(t, True, False) for t in range(5)} == {"comuna"}
    assert {nivel_del_turno(t, False, True) for t in range(5)} == {"barrio"}
    assert nivel_del_turno(0, False, False) is None


@pytest.mark.asyncio
async def test_patrocinio_turno_de_comuna(patch_deps):
    """Comuna y barrio patrocinados; turno 0 → la COMUNA gana (antes ni se miraba)."""
    turno = patch_deps(["ag-barrio"], {"ag-barrio": "owner-b", "ag-comuna": "owner-c"},
                       comuna_agencies=["ag-comuna"], turno=0)
    res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["agent_id"] == "owner-c"
    assert res["nivel"] == "comuna"
    assert turno.llamadas == ["mix_patrocinio"]


@pytest.mark.asyncio
async def test_patrocinio_turno_de_barrio(patch_deps):
    """Tercer turno (2) → le toca al BARRIO."""
    patch_deps(["ag-barrio"], {"ag-barrio": "owner-b", "ag-comuna": "owner-c"},
               comuna_agencies=["ag-comuna"], turno=2)
    res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["agent_id"] == "owner-b"
    assert res["nivel"] == "barrio"


@pytest.mark.asyncio
async def test_solo_barrio_no_avanza_turno(patch_deps):
    """La comuna existe pero nadie la patrocina → barrio recibe todo, sin gastar turno."""
    turno = patch_deps(["ag-barrio"], {"ag-barrio": "owner-b"}, comuna_agencies=[], turno=0)
    res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["agent_id"] == "owner-b"
    assert turno.llamadas == []


@pytest.mark.asyncio
async def test_comuna_sin_owner_activo_cae_a_barrio(patch_deps):
    """Agency de comuna sin owner asignable no cuenta → el barrio recibe."""
    patch_deps(["ag-barrio"], {"ag-barrio": "owner-b", "ag-comuna": None},
               comuna_agencies=["ag-comuna"], turno=0)
    res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["agent_id"] == "owner-b"
    assert res["nivel"] == "barrio"


@pytest.mark.asyncio
async def test_preferido_gana_antes_que_patrocinio(patch_deps, monkeypatch):
    """Hay preferente (aquí de comuna) → se asigna a él, sin llegar a patrocinios."""
    patch_deps(["ag-barrio"], {"ag-barrio": "owner-b"})

    async def pref(conn, barrio_id):
        return ({"id": "realtor-c"}, "comuna")
    monkeypatch.setattr(asig, "siguiente_preferido", pref)
    res = await asignar_intake(_intake(), FakePool(FakeConn()))
    assert res["via"] == "realtor_preferido"
    assert res["agent_id"] == "realtor-c"
    assert res["nivel"] == "comuna"


@pytest.mark.asyncio
async def test_preferido_claim_perdido_es_idempotente(patch_deps, monkeypatch):
    """Si otro tomó el intake mientras rotábamos: idempotente, sin notificar."""
    patch_deps([], {})
    avisos = []

    async def pref(conn, barrio_id):
        return ({"id": "realtor-c"}, "comuna")

    async def _notif(*a, **k):
        avisos.append(a)
    monkeypatch.setattr(asig, "siguiente_preferido", pref)
    monkeypatch.setattr(asig, "_notificar_lead_asignado", _notif)
    res = await asignar_intake(_intake(), FakePool(FakeConn(fetchrow_result=None)))
    assert res["resultado"] == "idempotente"
    assert avisos == []


@pytest.mark.asyncio
async def test_tomar_fuera_de_zona_rechazado(monkeypatch):
    """Zona-lock: un realtor activo NO toma un intake fuera de su zona."""
    async def _no_cubierta(pool, barrio_id, agent_id=None):
        return False
    monkeypatch.setattr(asig, "zona_cubierta", _no_cubierta)
    agent = SimpleNamespace(id="agent-1", estado="activo")
    with pytest.raises(AsignadorError, match="zona"):
        await tomar_del_pool("i-1", agent, FakePool(FakeConn()))
