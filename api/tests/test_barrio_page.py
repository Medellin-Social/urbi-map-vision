"""GET /comunidad/barrio-page: embajador + historias destacadas + 2 realtors + propiedades (no DB)."""
from datetime import datetime

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import limiter as lim
from api.db import get_pool
from api.routers import barrio_page


class _FakeConn:
    def __init__(self, pool):
        self.pool = pool

    async def fetch(self, sql, *args):
        if "realtor_preferido_slot" in sql:          # slots_activos(conn, nivel, codigo)
            nivel, codigo = args
            self.pool.slot_calls.append((nivel, codigo))
            return [{"id": 1, "posicion": 1, "agent_id": a, "tipo": "pago", "fecha_fin": None}
                    for a in self.pool.slots.get((nivel, codigo), [])]
        return []


class _Acquire:
    def __init__(self, conn):
        self.conn = conn

    async def __aenter__(self):
        return self.conn

    async def __aexit__(self, *exc):
        return False


class FakePool:
    """Responde por SQL: las consultas de propiedades se reconocen por su constante en el módulo."""

    def __init__(self, emb=None, posts=(), realtors=(), destacados=(), preferentes=(), azar=(),
                 azar_ciudad=None, slots=None, barrios=(5, 6, 7),
                 falla_destacados=False, falla_preferentes=False):
        self.emb, self.posts, self.realtors = emb, list(posts), list(realtors)
        self.destacados, self.preferentes = list(destacados), list(preferentes)
        self.azar = list(azar)
        self.azar_ciudad = list(azar if azar_ciudad is None else azar_ciudad)
        self.slots, self.barrios = slots or {}, list(barrios)
        self.falla_destacados, self.falla_preferentes = falla_destacados, falla_preferentes
        self.calls = []           # args de las consultas de siempre (embajador, historias, realtors, destacados)
        self.slot_calls = []      # (nivel, codigo) de cada slots_activos
        self.preferentes_calls = []
        self.azar_calls = []
        self.consultas = []       # nombre de cada consulta de propiedades, en orden

    def acquire(self):
        return _Acquire(_FakeConn(self))

    async def fetchrow(self, sql, *args):
        self.calls.append(args)
        return self.emb

    async def fetch(self, sql, *args):
        if sql == barrio_page._DESTACADOS_SQL:
            self.calls.append(args)
            self.consultas.append("destacados")
            if self.falla_destacados:
                raise RuntimeError("boom")
            return self.destacados
        if sql == barrio_page._BARRIOS_ZONA_SQL:
            return [{"id": b} for b in self.barrios]
        if sql == barrio_page._PREFERENTES_SQL:
            self.preferentes_calls.append(args)
            self.consultas.append("preferentes")
            if self.falla_preferentes:
                raise RuntimeError("boom")
            return self.preferentes
        if sql == barrio_page._AZAR_SQL:
            self.azar_calls.append(args)
            self.consultas.append("azar")
            return self.azar if args[0] is not None else self.azar_ciudad
        self.calls.append(args)
        return self.posts if "comunidad_post" in sql else self.realtors


def _client(pool):
    app = FastAPI()
    app.state.limiter = lim.limiter
    app.include_router(barrio_page.router, prefix="/api/v1/comunidad/barrio-page")
    app.dependency_overrides[get_pool] = lambda: pool
    return TestClient(app)


def test_requiere_zona_valida():
    c = _client(FakePool())
    assert c.get("/api/v1/comunidad/barrio-page").status_code == 422
    assert c.get("/api/v1/comunidad/barrio-page?municipio=Bogota").status_code == 422


def test_zona_vacia_devuelve_listas_vacias():
    r = _client(FakePool(barrios=())).get("/api/v1/comunidad/barrio-page?cd_comuna=14")
    assert r.status_code == 200
    assert r.json() == {"embajador": None, "historias": [], "realtors": [],
                        "listings_destacados": [], "listings_origen": "ninguno"}


def test_arma_la_pagina():
    pool = FakePool(
        emb={"nombre": "Vale", "foto_url": None, "bio": "Local", "video_url": None, "post_id": 7},
        posts=[{"id": 7, "titulo": "Guía", "cuerpo": "Texto largo", "imagen_url": None, "enlace_url": None,
                "autor_nombre": "Vale", "created_at": datetime(2026, 10, 20), "destacado": True}],
        realtors=[{"id": "a1", "nombre": "Ana", "foto_url": None, "bio": None, "agencia_nombre": "Casa",
                   "rating_promedio": 4.8, "n_resenas": 12}],
    )
    body = _client(pool).get("/api/v1/comunidad/barrio-page?cd_comuna=14").json()
    assert body["embajador"]["nombre"] == "Vale"
    assert body["historias"][0]["destacado"] is True
    assert body["historias"][0]["created_at"].startswith("2026-10-20")
    assert body["realtors"][0]["n_resenas"] == 12
    assert all(c[0] == "14" for c in pool.calls)


def test_municipio_usa_pseudo_comuna():
    pool = FakePool()
    _client(pool).get("/api/v1/comunidad/barrio-page?municipio=Envigado")
    assert all(c[0] == "102" for c in pool.calls)
    assert ("102", "ENVIGADO") in pool.calls


# ── Propiedades destacadas del barrio ────────────────────────────────────────────
# 1) destacados (barrio / comuna / ciudad)  2) agentes preferentes de la comuna
# 3) agentes preferentes del barrio          4) al azar

URL = "/api/v1/comunidad/barrio-page?cd_comuna=14&barrio_id=5"


def _dest(i, nivel=None, **o):
    return {"id": i, "foto_principal": None, "precio_cop": 500_000_000 + i, "habitaciones": 3,
            "barrio_nombre": "EL POBLADO", "barrio_display": "El Poblado",
            "tipo_operacion": "venta", "tipo_inmueble": "apartamento", "destacado_nivel": nivel, **o}


def test_devuelve_los_destacados_del_barrio_comuna_y_ciudad():
    pool = FakePool(destacados=[_dest(1, "barrio"), _dest(2, "comuna"), _dest(3, "seccion")])
    body = _client(pool).get(URL).json()
    assert body["listings_origen"] == "destacados"
    assert [d["destacado_nivel"] for d in body["listings_destacados"]] == ["seccion", "comuna", "barrio"]
    assert body["listings_destacados"][0]["barrio_display"] == "El Poblado"
    # La consulta recibe la comuna de la página y el barrio que se está viendo.
    assert ("14", "5") in pool.calls


def test_con_destacados_no_se_consulta_el_respaldo():
    pool = FakePool(destacados=[_dest(1, "comuna")], preferentes=[_dest(9)], azar=[_dest(8)],
                    slots={("comuna", "14"): ["ag-1"]})
    _client(pool).get(URL)
    assert pool.consultas == ["destacados"]


def test_sin_barrio_id_el_nivel_barrio_no_aplica_a_nadie():
    pool = FakePool()
    _client(pool).get("/api/v1/comunidad/barrio-page?cd_comuna=14")
    assert ("14", None) in pool.calls


def test_sin_destacados_salen_los_de_agentes_preferentes_de_la_comuna():
    pool = FakePool(preferentes=[_dest(10), _dest(11)], slots={("comuna", "14"): ["ag-1", "ag-2"]}, azar=[_dest(99)])
    body = _client(pool).get(URL).json()
    assert body["listings_origen"] == "preferentes_comuna"
    assert [d["id"] for d in body["listings_destacados"]] == [10, 11]
    assert all(d["destacado_nivel"] is None for d in body["listings_destacados"])
    # Se piden los inmuebles de ESOS agentes, dentro de los barrios de la zona; sin pasar al azar.
    assert pool.preferentes_calls == [(["ag-1", "ag-2"], [5, 6, 7])]
    assert "azar" not in pool.consultas


def test_si_no_hay_preferentes_de_comuna_salen_los_de_barrio():
    pool = FakePool(preferentes=[_dest(20)], slots={("barrio", "5"): ["ag-9"]}, azar=[_dest(99)])
    body = _client(pool).get(URL).json()
    assert body["listings_origen"] == "preferentes_barrio"
    assert [d["id"] for d in body["listings_destacados"]] == [20]
    assert pool.preferentes_calls == [(["ag-9"], [5, 6, 7])]
    assert ("comuna", "14") in pool.slot_calls and ("barrio", "5") in pool.slot_calls


def test_agentes_de_comuna_sin_inmuebles_en_la_zona_pasa_al_siguiente_peldano():
    class P(FakePool):
        async def fetch(self, sql, *args):
            if sql == barrio_page._PREFERENTES_SQL:
                self.preferentes_calls.append(args)
                self.consultas.append("preferentes")
                return [] if args[0] == ["ag-comuna"] else [_dest(30)]
            return await super().fetch(sql, *args)
    pool = P(slots={("comuna", "14"): ["ag-comuna"], ("barrio", "5"): ["ag-barrio"]})
    body = _client(pool).get(URL).json()
    assert body["listings_origen"] == "preferentes_barrio"
    assert [d["id"] for d in body["listings_destacados"]] == [30]


def test_sin_preferentes_salen_inmuebles_al_azar_de_la_zona():
    pool = FakePool(azar=[_dest(41), _dest(42), _dest(43)])
    body = _client(pool).get(URL).json()
    assert body["listings_origen"] == "aleatorio"
    assert [d["id"] for d in body["listings_destacados"]] == [41, 42, 43]
    assert pool.azar_calls == [([5, 6, 7],)]       # primero la zona de la página
    assert "preferentes" not in pool.consultas


def test_si_la_zona_no_tiene_inmuebles_el_azar_es_de_toda_la_ciudad():
    pool = FakePool(azar=[], azar_ciudad=[_dest(50)])
    body = _client(pool).get(URL).json()
    assert body["listings_origen"] == "aleatorio"
    assert [d["id"] for d in body["listings_destacados"]] == [50]
    assert pool.azar_calls == [([5, 6, 7],), (None,)]


def test_sin_barrio_id_no_se_buscan_preferentes_de_barrio():
    pool = FakePool(azar=[_dest(60)])
    _client(pool).get("/api/v1/comunidad/barrio-page?cd_comuna=14")
    assert all(n != "barrio" for n, _ in pool.slot_calls)


def test_si_falla_la_consulta_de_preferentes_sigue_con_el_azar():
    pool = FakePool(slots={("comuna", "14"): ["ag-1"]}, falla_preferentes=True, azar=[_dest(70)])
    body = _client(pool).get(URL).json()
    assert body["listings_origen"] == "aleatorio"
    assert [d["id"] for d in body["listings_destacados"]] == [70]


def test_si_falla_la_consulta_de_destacados_la_pagina_sigue():
    r = _client(FakePool(falla_destacados=True)).get(URL)
    assert r.status_code == 200
    assert r.json()["listings_destacados"] == []
    assert r.json()["listings_origen"] == "ninguno"


def test_si_no_hay_nada_la_seccion_queda_vacia():
    body = _client(FakePool(barrios=())).get(URL).json()
    assert body["listings_destacados"] == [] and body["listings_origen"] == "ninguno"


def test_la_consulta_exige_destacado_publicado_vigente_y_alcance():
    sql = barrio_page._DESTACADOS_SQL
    assert "WHERE lo.destacado\n" in sql and "lo.estado = 'publicado'" in sql
    assert "destacado_fecha_fin IS NULL OR lo.destacado_fecha_fin >= CURRENT_DATE" in sql
    assert "destacado_nivel = 'seccion'" in sql
    assert "destacado_nivel = 'comuna' AND lo.destacado_zona_codigo = $1" in sql
    assert "destacado_nivel = 'barrio'" in sql and "lo.destacado_zona_codigo = $2::text" in sql


def test_las_consultas_de_respaldo_son_seguras():
    pref = barrio_page._PREFERENTES_SQL
    assert "lo.agent_id = ANY($1::uuid[])" in pref and "lo.estado = 'publicado'" in pref
    assert "s.barrio_id = ANY($2::int[])" in pref          # solo inmuebles de la zona de la página
    azar = barrio_page._AZAR_SQL
    assert "ORDER BY random()" in azar
    assert "s.fotos[1] IS NOT NULL" in azar                 # con foto
    assert "url_status = 'gone'" in azar                    # enlace vivo
    assert "($1::int[] IS NULL OR s.barrio_id = ANY($1::int[]))" in azar


def test_orden_ciudad_comuna_barrio_y_tope():
    filas = [_dest(i, "barrio") for i in range(30)] + [_dest(100, "comuna"), _dest(200, "seccion")]
    out = barrio_page.ordenar_destacados(filas, ahora=0)
    assert [r["destacado_nivel"] for r in out[:2]] == ["seccion", "comuna"]
    assert len(out) == barrio_page.MAX_DESTACADOS


def test_la_rotacion_reparte_el_primer_lugar_entre_los_del_mismo_nivel():
    from api.services.realtor_preferido_service import ROTACION_SEG
    filas = [_dest(i, "comuna") for i in range(3)]
    primeros = {barrio_page.ordenar_destacados(filas, ahora=v * ROTACION_SEG)[0]["id"] for v in range(3)}
    assert primeros == {0, 1, 2}
