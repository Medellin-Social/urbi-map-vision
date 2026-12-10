"""Tests del agente de visita (calendario + ruteo con la regla 2:1) — sin DB real."""
import pytest

import api.services.agente_visita as av
import api.services.realtor_preferido_service as rps


class FakeConn:
    """Responde según el SQL. `estado` describe la zona del inmueble de prueba."""

    def __init__(self, fijo=None, barrio="236", cd="14", patr_c=None, patr_b=None,
                 contador=0, elegibles=(), directo=False):
        self.directo = directo  # directo con el dueño
        self.fijo, self.barrio, self.cd = fijo, barrio, cd
        self.patr_c, self.patr_b = patr_c, patr_b
        self.contador = contador
        self.elegibles = set(elegibles)  # (agent_id, nivel)
        self.avances = 0

    async def fetchval(self, sql, *args):
        if "directo_dueno" in sql:                    # _DIRECTO_SQL
            return self.directo
        if "prioridad" in sql:                       # _FIJO_SQL
            return self.fijo
        if "FROM sponsorship s" in sql and "LIMIT 1" in sql and "v.agent_id" not in sql:
            return self.patr_c if args[0] == "comuna" else self.patr_b
        if "INSERT INTO realtor_preferido_rotacion" in sql:   # avanzar_turno
            self.avances += 1
            v = self.contador
            self.contador += 1
            return v
        if "SELECT contador FROM realtor_preferido_rotacion" in sql:  # peek
            return self.contador
        if "v.agent_id = $1::uuid" in sql:            # _ELEGIBLE_ZONA_SQL
            return 1 if (args[0], args[1]) in self.elegibles else None
        raise AssertionError(f"SQL inesperado: {sql[:60]}")

    async def fetchrow(self, sql, *args):
        if "barrios_cd" in sql:                       # _ZONA_SQL
            return {"barrio_id": self.barrio, "cd_comuna": self.cd} if self.barrio else None
        raise AssertionError(f"SQL inesperado: {sql[:60]}")


@pytest.fixture
def preferentes(monkeypatch):
    """Configura slots activos por nivel: {"comuna": ["c1"], "barrio": ["b1"]}."""
    def _apply(por_nivel):
        async def slots(conn, nivel, codigo):
            return [{"agent_id": a} for a in por_nivel.get(nivel, [])]

        async def actual(conn, nivel, codigo):
            ids = por_nivel.get(nivel, [])
            return {"id": ids[0]} if ids else None
        monkeypatch.setattr(rps, "slots_activos", slots)
        monkeypatch.setattr(rps, "actual_realtor", actual)
    return _apply


@pytest.mark.asyncio
async def test_agente_fijo_gana_sin_turno(preferentes):
    preferentes({"comuna": ["c1"], "barrio": ["b1"]})
    conn = FakeConn(fijo="rep-1")
    r = await av.resolver(conn, 1, avanzar=True)
    assert r == {"agent_id": "rep-1", "origen": "fijo", "nivel": None}
    assert conn.avances == 0


@pytest.mark.asyncio
async def test_preferentes_2_a_1_comuna_primero(preferentes):
    """Seis visitas seguidas con ambos niveles: c, c, b, c, c, b."""
    preferentes({"comuna": ["c1"], "barrio": ["b1"]})
    conn = FakeConn()
    niveles = [(await av.resolver(conn, 1, avanzar=True))["nivel"] for _ in range(6)]
    assert niveles == ["comuna", "comuna", "barrio", "comuna", "comuna", "barrio"]


@pytest.mark.asyncio
async def test_calendario_no_avanza_turno(preferentes):
    """avanzar=False (calendario) solo mira: el turno queda igual."""
    preferentes({"comuna": ["c1"], "barrio": ["b1"]})
    conn = FakeConn(contador=2)
    a = await av.resolver(conn, 1, avanzar=False)
    b = await av.resolver(conn, 1, avanzar=False)
    assert a == b and a["nivel"] == "barrio" and conn.avances == 0


@pytest.mark.asyncio
async def test_sin_preferentes_usa_patrocinio_2_a_1(preferentes):
    preferentes({})
    conn = FakeConn(patr_c="pc", patr_b="pb")
    agentes = [(await av.resolver(conn, 1, avanzar=True))["agent_id"] for _ in range(3)]
    assert agentes == ["pc", "pc", "pb"]


@pytest.mark.asyncio
async def test_solo_barrio_recibe_todo_sin_gastar_turno(preferentes):
    preferentes({"barrio": ["b1"]})
    conn = FakeConn()
    r = await av.resolver(conn, 1, avanzar=True)
    assert r["agent_id"] == "b1" and conn.avances == 0


@pytest.mark.asyncio
async def test_sin_nadie_va_al_buzon(preferentes):
    preferentes({})
    assert await av.resolver(FakeConn(), 1) is None


@pytest.mark.asyncio
async def test_asignar_respeta_al_que_vio_y_consume_turno(preferentes):
    """El comprador vio al que tocaba (c1) → visita para c1 y el turno avanza."""
    preferentes({"comuna": ["c1"], "barrio": ["b1"]})
    conn = FakeConn(elegibles={("c1", "comuna")})
    assert await av.asignar(conn, 1, "c1") == "c1"
    assert conn.avances == 1


@pytest.mark.asyncio
async def test_asignar_eleccion_manual_no_gasta_turno(preferentes):
    """Eligió a mano al de barrio (no era su turno) → se respeta sin mover el turno."""
    preferentes({"comuna": ["c1"], "barrio": ["b1"]})
    conn = FakeConn(elegibles={("b1", "barrio")})
    assert await av.asignar(conn, 1, "b1") == "b1"
    assert conn.avances == 0


@pytest.mark.asyncio
async def test_asignar_agente_ajeno_se_ignora(preferentes):
    """Un agent_id que no atiende la zona (cliente manipulado) → el que toca."""
    preferentes({"comuna": ["c1"], "barrio": ["b1"]})
    conn = FakeConn(elegibles=set())
    assert await av.asignar(conn, 1, "intruso") == "c1"


@pytest.mark.asyncio
async def test_inmueble_con_agente_fijo_solo_acepta_a_ese(preferentes):
    preferentes({"comuna": ["c1"]})
    conn = FakeConn(fijo="rep-1", elegibles={("c1", "comuna")})
    assert await av.elegible(conn, 1, "c1") is False
    assert await av.asignar(conn, 1, "c1") == "rep-1"


@pytest.mark.asyncio
async def test_directo_con_el_dueno_no_asigna_realtor(preferentes):
    """La zona tiene preferentes, pero el dueño eligió vender sin realtor."""
    preferentes({"comuna": ["c1"]})
    conn = FakeConn(elegibles={("c1", "comuna")}, directo=True)
    assert await av.resolver(conn, 1, avanzar=True) is None
    assert await av.asignar(conn, 1, "c1") is None
