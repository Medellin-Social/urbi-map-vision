"""Lógica pura de Listing Featured con conexión simulada (sin DB).

Foco: la regla free-vs-paid del cupo (ruta de dinero/garantía). El PAGO se capa en
cap_total − capacidad; el GRATIS siempre pasa (acotado por el estatus de preferente).
Verifica el escenario del advisor: tras llenar el cupo de PAGO, el gratis del
preferente igual pasa.
"""
import asyncio

import pytest

from api.services import listing_featured_service as feat
from api.services.realtor_preferido_service import CAPACIDAD


def run(c):
    return asyncio.run(c)


class FakeTx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class FakeConn:
    def __init__(self, *, listing_row, barrio_id=270, es_pref=True, cap_total=8,
                 paid_usados=0, ledger_new=1, gratis_previos=None, gratis_usado_id=None):
        self.listing_row = listing_row
        self.barrio_id = barrio_id
        self.es_pref = es_pref
        self.cap_total_v = cap_total
        self.paid_usados = paid_usados
        self.ledger_new = ledger_new
        self.gratis_previos = gratis_previos or []
        self.gratis_usado_id = gratis_usado_id
        self.set_calls = []     # (tipo, nivel, zona)
        self.quitar_calls = []  # listing_id bajado

    def transaction(self):
        return FakeTx()

    async def execute(self, q, *a):
        if "SET destacado = true" in q:
            self.set_calls.append((a[3], a[1], a[2]))  # tipo, nivel, zona
            return "UPDATE 1"
        if "destacado = false" in q and "AND destacado" in q:  # quitar()
            self.quitar_calls.append(a[0])
            return "UPDATE 1"
        return ""  # advisory lock, update ledger listing_id, etc.

    async def fetchval(self, q, *a):
        if "SELECT b.id FROM public.listing l JOIN raw.barrios b" in q:
            return self.barrio_id
        if "SELECT municipio FROM raw.barrios WHERE id" in q:
            return "MEDELLIN"
        if "cd_comuna FROM analytics.barrios_cd" in q:
            return 11
        if "FROM realtor_preferido_slot WHERE agent_id" in q:
            return 1 if self.es_pref else None
        if "INSERT INTO listing_featured_pago" in q:
            return self.ledger_new
        if "cap_total FROM listing_featured_cap" in q:
            return self.cap_total_v
        if "count(*) FROM public.listing WHERE destacado AND destacado_tipo = 'pago'" in q:
            return self.paid_usados
        if "id::text FROM public.listing WHERE agent_id = $1 AND destacado AND destacado_tipo = 'gratis'" in q:
            return self.gratis_usado_id
        return None

    async def fetchrow(self, q, *a):
        if "FROM public.listing WHERE id = $1 AND deleted_at IS NULL" in q:
            return self.listing_row
        return None

    async def fetch(self, q, *a):
        if "destacado_tipo = 'gratis'" in q and "id <> $4" in q:
            return self.gratis_previos
        return []


class FakeAcquire:
    def __init__(self, conn):
        self.conn = conn

    async def __aenter__(self):
        return self.conn

    async def __aexit__(self, *a):
        return False


class FakePool:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        return FakeAcquire(self.conn)


def _listing(agent="a1", estado="publicado", operacion="venta", destacado=False, tipo=None, nivel=None, zona=None, fin=None):
    return {"id": "L1", "agent_id": agent, "estado": estado, "operacion": operacion, "destacado": destacado,
            "destacado_tipo": tipo, "destacado_nivel": nivel, "destacado_zona_codigo": zona,
            "destacado_fecha_fin": fin}


# ── cupo_pago = cap_total − capacidad ─────────────────────────────────────────
def test_cupo_pago_reserva_la_capacidad_para_el_gratis():
    assert CAPACIDAD == {"barrio": 4, "comuna": 8}
    # Gratis = 1 venta + 1 arriendo por agente → se reserva capacidad × 2.
    c = FakeConn(listing_row=_listing(), cap_total=12)
    assert run(feat.cupo_pago(c, "barrio")) == 12 - 4 * 2   # barrio: 4 de pago
    c2 = FakeConn(listing_row=_listing(), cap_total=24)
    assert run(feat.cupo_pago(c2, "comuna")) == 24 - 8 * 2  # comuna: 8 de pago


def test_cupo_pago_fallback_sin_tabla():
    c = FakeConn(listing_row=_listing(), cap_total=None)  # tabla ausente en el env
    assert run(feat.cupo_pago(c, "barrio")) == feat.CAP_DEFAULT["barrio"] - CAPACIDAD["barrio"] * 2


def test_cupo_pago_nunca_negativo():
    c = FakeConn(listing_row=_listing(), cap_total=2)  # cap < capacidad (mal config)
    assert run(feat.cupo_pago(c, "barrio")) == 0  # no vende pago, pero el gratis sigue


# ── PAGO: se capa en el cupo de pago ──────────────────────────────────────────
def test_pago_rechaza_cuando_cupo_pago_lleno():
    # barrio cap_total 12 → cupo_pago 4; ya hay 4 pagos → el 5º pago se rechaza.
    conn = FakeConn(listing_row=_listing(), cap_total=12, paid_usados=4)
    with pytest.raises(feat.FeaturedError, match="cupos de pago"):
        run(feat.procesar_pago_featured(FakePool(conn), "a1", "L1", "barrio", 1, "ref-1"))
    assert conn.set_calls == []  # no destacó


def test_pago_ok_con_cupo_disponible():
    conn = FakeConn(listing_row=_listing(), cap_total=12, paid_usados=3)  # cupo 4, usados 3
    r = run(feat.procesar_pago_featured(FakePool(conn), "a1", "L1", "barrio", 1, "ref-2"))
    assert r["accion"] == "destacado" and r["tipo"] == "pago"
    assert conn.set_calls == [("pago", "barrio", "270")]


# ── GRATIS: siempre pasa, NO consulta el cupo de pago (escenario del advisor) ──
def test_gratis_pasa_aunque_el_cupo_de_pago_este_lleno():
    # El 9º agente preferente canjea su gratis con el pool de PAGO lleno → debe pasar.
    conn = FakeConn(listing_row=_listing(), cap_total=12, paid_usados=99, es_pref=True)
    r = run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))
    assert r["accion"] == "destacado" and r["tipo"] == "gratis"
    assert conn.set_calls == [("gratis", "barrio", "270")]


@pytest.mark.parametrize("operacion", ["venta", "arriendo"])
def test_gratis_uno_por_operacion(operacion):
    # Venta y arriendo tienen crédito propio: canjear uno NO baja el de la otra operación.
    # El "mover" filtra por la operación del listing (param $5) → solo pisa su misma operación.
    conn = FakeConn(listing_row=_listing(operacion=operacion), es_pref=True, gratis_previos=[{"id": "L0"}])
    seen = []
    orig = conn.fetch

    async def spy(q, *a):
        seen.append(a)
        return await orig(q, *a)

    conn.fetch = spy
    run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))
    assert seen and seen[0][-1] == operacion  # el SELECT del "mover" va acotado a su operación


def test_opciones_gratis_disponible_por_operacion():
    # El gratis de VENTA está usado en otro listing; un listing de ARRIENDO sigue con gratis libre.
    # (el SELECT de crédito usado recibe la operación del listing; el fake lo resuelve por ese arg)
    class C(FakeConn):
        async def fetchval(self, q, *a):
            if "id::text FROM public.listing WHERE agent_id = $1 AND destacado AND destacado_tipo = 'gratis'" in q:
                return "L0" if a[-1] == "venta" else None
            return await super().fetchval(q, *a)

        async def fetchrow(self, q, *a):
            return await super().fetchrow(q, *a)

    venta = run(feat.opciones(C(listing_row=_listing(operacion="venta")), "a1", "L1"))
    arriendo = run(feat.opciones(C(listing_row=_listing(operacion="arriendo")), "a1", "L1"))
    assert venta["operacion"] == "venta" and venta["niveles"]["barrio"]["gratis_disponible"] is False
    assert arriendo["operacion"] == "arriendo" and arriendo["niveles"]["barrio"]["gratis_disponible"] is True


def test_gratis_exige_ser_preferente():
    conn = FakeConn(listing_row=_listing(), es_pref=False)
    with pytest.raises(feat.FeaturedError, match="preferente"):
        run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))
    assert conn.set_calls == []


def test_gratis_mueve_el_credito_previo():
    # Ya tenía un gratis en otro listing de la misma zona → lo baja y mueve al nuevo.
    conn = FakeConn(listing_row=_listing(), es_pref=True, gratis_previos=[{"id": "L0"}])
    r = run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))
    assert conn.quitar_calls == ["L0"]           # bajó el previo
    assert conn.set_calls == [("gratis", "barrio", "270")]  # destacó el nuevo
    assert r["tipo"] == "gratis"


def test_gratis_rechaza_si_el_listing_ya_es_pago():
    conn = FakeConn(listing_row=_listing(destacado=True, tipo="pago", nivel="barrio", zona="270"))
    with pytest.raises(feat.FeaturedError, match="pago"):
        run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))


# ── Idempotencia + guardas de propiedad ───────────────────────────────────────
def test_pago_idempotente_por_pago_ref():
    conn = FakeConn(listing_row=_listing(), ledger_new=None)  # pago_ref ya visto
    r = run(feat.procesar_pago_featured(FakePool(conn), "a1", "L1", "barrio", 1, "dup"))
    assert r == {"accion": "duplicado"}
    assert conn.set_calls == []


def test_admin_pago_no_consume_ledger():
    # pago_ref='admin' NO va al ledger (PK): sin el carve-out, el 2º admin-pago
    # chocaría y devolvería "duplicado" sin asignar. ledger_new=None simula ese choque.
    conn = FakeConn(listing_row=_listing(), cap_total=12, paid_usados=0, ledger_new=None)
    r = run(feat.procesar_pago_featured(FakePool(conn), "a1", "L1", "barrio", 1, "admin"))
    assert r["accion"] == "destacado" and r["tipo"] == "pago"
    assert conn.set_calls == [("pago", "barrio", "270")]


def test_rechaza_inmueble_ajeno():
    conn = FakeConn(listing_row=_listing(agent="OTRO"))
    with pytest.raises(feat.FeaturedError, match="no es tuyo"):
        run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))


def test_rechaza_inmueble_sin_agente():
    conn = FakeConn(listing_row=_listing(agent=None))  # dueño directo, sin agente
    with pytest.raises(feat.FeaturedError, match="no es tuyo"):
        run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))


def test_rechaza_no_publicado():
    conn = FakeConn(listing_row=_listing(estado="borrador"))
    with pytest.raises(feat.FeaturedError, match="publicados"):
        run(feat.redimir_gratis(conn, "a1", "L1", "barrio"))


def test_sincronizar_destacados_no_tumba_el_pago():
    """El pago ya quedó aplicado: si la tabla del mapa falla, el webhook no puede devolver error."""
    from api.cache import sincronizar_destacados_en_cache

    class Pool:
        q = ""

        async def execute(self, q, *a):
            Pool.q = q
            raise RuntimeError("tabla en swap")

    run(sincronizar_destacados_en_cache(Pool()))
    assert "staging.stg_listings_unificado" in Pool.q and "'_ls'" in Pool.q
