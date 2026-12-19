"""Vista 3D: cupo de 3 incluidas por agencia, adicionales por pago, idempotencia. Conexión simulada (sin DB)."""
import asyncio

import pytest

from api.services import tour3d_service as t3

PLAN = {"v": 2, "W": 8, "H": 9, "ext": 0, "levels": [{"n": "Primer piso", "rooms": [{"t": "social", "n": "Sala", "x": 0, "y": 0, "w": 4, "h": 4}]}]}
AG, AGENCY = "agent-1", "agency-1"


def run(c):
    return asyncio.run(c)


class FakeTx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class FakeConn:
    """Guarda listing_tour3d y listing_tour3d_pago en memoria y responde las consultas del servicio por su texto."""

    def __init__(self, *, patrocinio=True, listings=None):
        self.patrocinio = patrocinio
        self.listings = listings or {}
        self.rows = {}      # listing_id -> {tipo, activa, pago_ref, agency_id}
        self.pagos = {}     # pago_ref -> {estado, motivo}

    def transaction(self):
        return FakeTx()

    async def fetchrow(self, sql, *a):
        if "FROM public.listing WHERE id" in sql:
            assert "FOR UPDATE" in sql          # el aviso queda bloqueado mientras se valida y se cobra el cupo
            return self.listings.get(a[0])
        if "FROM listing_tour3d WHERE listing_id" in sql:
            return self.rows.get(a[0])
        raise AssertionError(sql)

    async def fetchval(self, sql, *a):
        if "FROM sponsorship" in sql:
            return self.patrocinio
        if "count(*) FROM listing_tour3d" in sql:
            return sum(1 for r in self.rows.values() if r["tipo"] == "incluido" and r["agency_id"] == a[0])
        if sql.startswith("INSERT INTO listing_tour3d_pago"):
            assert "ON CONFLICT (pago_ref) DO NOTHING" in sql
            if a[0] in self.pagos:
                return None
            self.pagos[a[0]] = {"estado": "recibido", "motivo": None}
            return 1
        raise AssertionError(sql)

    async def execute(self, sql, *a):
        if "pg_advisory_xact_lock" in sql:
            return "SELECT 1"
        if sql.startswith("INSERT INTO listing_tour3d "):
            assert a[0] not in self.rows
            self.rows[a[0]] = {"tipo": "extra" if "'extra'" in sql else "incluido", "activa": True,
                               "pago_ref": a[3] if len(a) > 3 else None, "agency_id": a[1]}
            return "INSERT 0 1"
        if sql.startswith("UPDATE listing_tour3d_pago"):
            self.pagos[a[0]] = {"estado": "sin_aplicar" if "'sin_aplicar'" in sql else "aplicado",
                                "motivo": a[1] if len(a) > 1 else None}
            return "UPDATE 1"
        if "SET activa = TRUE" in sql:
            self.rows[a[0]]["activa"] = True
            return "UPDATE 1"
        if "SET activa = FALSE" in sql:
            assert "agency_id = $2" in sql
            r = self.rows.get(a[0])
            if r and r["activa"] and r["agency_id"] == a[1]:
                r["activa"] = False
                return "UPDATE 1"
            return "UPDATE 0"
        raise AssertionError(sql)


class FakePool:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        conn = self.conn

        class _A:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, *a):
                return False
        return _A()


def listing(agent=AG, estado="publicado", c=None, agency=AGENCY):
    return {"id": "x", "agent_id": agent, "agency_id": agency, "estado": estado,
            "caracteristicas": {"floorplan": PLAN, "mostrar_plano": True} if c is None else c}


def conn_con(n=5, **kw):
    return FakeConn(listings={f"L{i}": listing() for i in range(1, n + 1)}, **kw)


def test_tres_incluidas_una_por_una_y_la_cuarta_no():
    c = conn_con()
    assert run(t3.activar_incluida(c, AG, "L1")) == {"accion": "activada", "tipo": "incluido", "disponibles": 2}
    assert run(t3.activar_incluida(c, AG, "L3"))["disponibles"] == 1
    assert run(t3.activar_incluida(c, AG, "L5"))["disponibles"] == 0
    with pytest.raises(t3.Tour3DError, match="US\\$25"):
        run(t3.activar_incluida(c, AG, "L2"))
    assert set(c.rows) == {"L1", "L3", "L5"}


def test_repetir_el_mismo_inmueble_no_gasta_cupo():
    c = conn_con()
    run(t3.activar_incluida(c, AG, "L1"))
    assert run(t3.activar_incluida(c, AG, "L1")) == {"accion": "ya_activa", "tipo": "incluido"}
    assert run(t3.usadas(c, AGENCY)) == 1


def test_quitar_no_devuelve_el_cupo_y_reactivar_es_gratis():
    c = conn_con()
    for l in ("L1", "L2", "L3"):
        run(t3.activar_incluida(c, AG, l))
    assert run(t3.quitar(c, AG, "L1")) is True
    with pytest.raises(t3.Tour3DError):
        run(t3.activar_incluida(c, AG, "L4"))          # sigue sin cupo: la generación ya se hizo
    assert run(t3.activar_incluida(c, AG, "L1"))["accion"] == "ya_activa"
    assert c.rows["L1"]["activa"] is True


def test_sin_patrocinio_de_comuna_no_hay_vista_ni_incluida_ni_pagada():
    c = conn_con(patrocinio=False)
    with pytest.raises(t3.Tour3DError, match="patrocinio de comuna"):
        run(t3.activar_incluida(c, AG, "L1"))
    r = run(t3.procesar_pago_extra(FakePool(c), AG, "L1", "orden-1"))    # pagó sin patrocinio: reembolso, sin vista
    assert r["accion"] == "sin_aplicar" and "patrocinio de comuna" in r["motivo"]
    assert c.rows == {} and c.pagos["orden-1"]["estado"] == "sin_aplicar"


@pytest.mark.parametrize("car", [
    {},                                                         # sin plano
    {"floorplan": {**PLAN, "auto": True}},                      # plano estimado sin revisar
    {"floorplan": PLAN, "plano_url": "https://cdn.x/p.jpg"},    # el plano es una foto
])
def test_exige_plano_dibujado_y_revisado(car):
    c = FakeConn(listings={"L1": listing(c=car)})
    with pytest.raises(t3.Tour3DError, match="plano"):
        run(t3.activar_incluida(c, AG, "L1"))


def test_inmueble_ajeno_o_sin_publicar():
    c = FakeConn(listings={"L1": listing(agent="otro"), "L2": listing(estado="borrador")})
    with pytest.raises(t3.Tour3DError, match="no es tuyo"):
        run(t3.activar_incluida(c, AG, "L1"))
    with pytest.raises(t3.Tour3DError, match="publicados"):
        run(t3.activar_incluida(c, AG, "L2"))
    with pytest.raises(t3.Tour3DError, match="no encontrado"):
        run(t3.activar_incluida(c, AG, "nope"))


def test_extra_pagada_no_consume_incluidas_y_es_idempotente():
    c = conn_con()
    pool = FakePool(c)
    for l in ("L1", "L2", "L3"):
        run(t3.activar_incluida(c, AG, l))
    assert run(t3.procesar_pago_extra(pool, AG, "L4", "orden-9")) == {"accion": "activada", "tipo": "extra"}
    assert run(t3.procesar_pago_extra(pool, AG, "L4", "orden-9")) == {"accion": "duplicado"}   # reenvío del webhook
    assert c.rows["L4"] == {"tipo": "extra", "activa": True, "pago_ref": "orden-9", "agency_id": AGENCY}
    assert c.pagos["orden-9"]["estado"] == "aplicado"
    assert run(t3.usadas(c, AGENCY)) == 3


def test_pago_que_no_se_puede_aplicar_queda_registrado_para_reembolso():
    c = conn_con()
    pool = FakePool(c)
    for l in ("L1", "L2", "L3"):
        run(t3.activar_incluida(c, AG, l))
    run(t3.procesar_pago_extra(pool, AG, "L4", "orden-1"))
    # segunda orden pagada para el MISMO aviso (dos pestañas): la plata entró, no hay vista que dar
    r = run(t3.procesar_pago_extra(pool, AG, "L4", "orden-2"))
    assert r["accion"] == "sin_aplicar" and "ya tiene vista 3D" in r["motivo"]
    assert c.pagos["orden-2"] == {"estado": "sin_aplicar", "motivo": r["motivo"]}
    assert run(t3.procesar_pago_extra(pool, AG, "L4", "orden-2")) == {"accion": "duplicado"}
    assert c.rows["L4"]["pago_ref"] == "orden-1"


def test_no_se_cobra_una_adicional_mientras_queden_incluidas():
    c = conn_con()
    with pytest.raises(t3.Tour3DError, match="incluidas"):
        run(t3.validar_extra(c, AG, "L1"))
    r = run(t3.procesar_pago_extra(FakePool(c), AG, "L1", "orden-7"))      # si igual pagó: queda para reembolso
    assert r["accion"] == "sin_aplicar" and c.rows == {}
    with pytest.raises(t3.Tour3DError, match="incluidas"):                  # el simulado sí falla de frente
        run(t3.procesar_pago_extra(FakePool(c), AG, "L1", "simulado"))


def test_la_vista_es_de_la_agencia_que_la_asigno():
    c = conn_con()
    run(t3.activar_incluida(c, AG, "L1"))
    c.listings["L1"] = listing(agency="agency-2")          # el aviso pasó a otra agencia
    with pytest.raises(t3.Tour3DError, match="otra agencia"):
        run(t3.activar_incluida(c, AG, "L1"))
    c.listings["L2"] = listing(agency=None)                # aviso sin agencia: no hay patrocinio que valga
    with pytest.raises(t3.Tour3DError, match="patrocinio de comuna"):
        run(t3.activar_incluida(c, AG, "L2"))


@pytest.mark.parametrize("car,ok", [
    ({"floorplan": PLAN, "mostrar_plano": True}, True),
    ({"floorplan": PLAN}, True),                                              # aviso de antes de la casilla
    ({"floorplan": {"W": 8, "H": 9, "rooms": PLAN["levels"][0]["rooms"]}}, True),   # formato viejo: rooms arriba
    ({"floorplan": PLAN, "mostrar_plano": False}, False),                     # el público no lo vería
    ({"floorplan": {**PLAN, "levels": [{"n": "x", "rooms": []}]}, "mostrar_plano": True}, False),
    ({"floorplan": {**PLAN, "W": "8"}, "mostrar_plano": True}, False),
    ({"floorplan": {**PLAN, "levels": [{"n": "x", "rooms": [{"t": "social", "n": "Sala", "w": 4, "h": 4}]}]}}, False),  # sin x/y: el front lo descarta
    ("no-json", False),
])
def test_plan_listo_coincide_con_lo_que_el_publico_puede_ver(car, ok):
    assert t3.plan_listo(car) is ok


def test_orden_que_no_se_pudo_asociar_queda_en_el_libro():
    c = conn_con()
    assert run(t3.registrar_pago_sin_aplicar(FakePool(c), "orden-X", None, "agente activo no encontrado", "email='x@y.z'")) is True
    assert "orden-X" in c.pagos
    assert run(t3.registrar_pago_sin_aplicar(FakePool(c), "orden-X", None, "otra vez")) is False      # reintento del webhook


def test_quitar_solo_apaga_la_vista_de_la_agencia_actual():
    c = conn_con()
    run(t3.activar_incluida(c, AG, "L1"))
    c.listings["L1"] = listing(agency="agency-2")          # transferido: el nuevo agente no apaga la vista ajena
    assert run(t3.quitar(c, AG, "L1")) is False
    assert c.rows["L1"]["activa"] is True


def test_tope_de_espacios_sale_del_plano_guardado():
    plano = {"floorplan": {"W": 8, "H": 9, "levels": [
        {"n": "1", "rooms": [{"t": "social", "n": "Sala"}, {"t": "hall", "n": "Pasillo"}, {"t": "wet", "n": "Baño"}]},
        {"n": "2", "rooms": [{"t": "alc", "n": "Alcoba"}, {"t": "closet", "n": "Clóset"}, {"t": "stairs", "n": "Escalera"}]}]}}
    assert t3.espacios_del_plano(plano) == 3
    assert t3.espacios_del_plano({}) == 0 and t3.espacios_del_plano(None) == 0
