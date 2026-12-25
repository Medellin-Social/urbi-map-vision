"""GET /comunidad/barrio-page: embajador + historias destacadas + 2 realtors (no DB)."""
from datetime import datetime

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import limiter as lim
from api.db import get_pool
from api.routers import barrio_page


class FakePool:
    def __init__(self, emb=None, posts=(), realtors=(), destacados=(), falla_destacados=False):
        self.emb, self.posts, self.realtors = emb, list(posts), list(realtors)
        self.destacados, self.falla_destacados = list(destacados), falla_destacados
        self.calls = []
        self.sqls = []

    async def fetchrow(self, sql, *args):
        self.calls.append(args)
        return self.emb

    async def fetch(self, sql, *args):
        self.calls.append(args)
        self.sqls.append(sql)
        if "stg_listings_unificado" in sql:
            if self.falla_destacados:
                raise RuntimeError("boom")
            return self.destacados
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
    r = _client(FakePool()).get("/api/v1/comunidad/barrio-page?cd_comuna=14")
    assert r.status_code == 200
    assert r.json() == {"embajador": None, "historias": [], "realtors": [], "listings_destacados": []}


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


# ── Propiedades destacadas del barrio: solo lo que alguien destacó, con su alcance ──

def _dest(i, nivel, **o):
    return {"id": i, "foto_principal": None, "precio_cop": 500_000_000 + i, "habitaciones": 3,
            "barrio_nombre": "EL POBLADO", "barrio_display": "El Poblado",
            "tipo_operacion": "venta", "tipo_inmueble": "apartamento", "destacado_nivel": nivel, **o}


def test_devuelve_los_destacados_del_barrio_comuna_y_ciudad():
    pool = FakePool(destacados=[_dest(1, "barrio"), _dest(2, "comuna"), _dest(3, "seccion")])
    body = _client(pool).get("/api/v1/comunidad/barrio-page?cd_comuna=14&barrio_id=5").json()
    assert [d["destacado_nivel"] for d in body["listings_destacados"]] == ["seccion", "comuna", "barrio"]
    assert body["listings_destacados"][0]["barrio_display"] == "El Poblado"
    # La consulta recibe la comuna de la página y el barrio que se está viendo.
    assert ("14", "5") in pool.calls


def test_sin_barrio_id_el_nivel_barrio_no_aplica_a_nadie():
    pool = FakePool()
    _client(pool).get("/api/v1/comunidad/barrio-page?cd_comuna=14")
    assert ("14", None) in pool.calls


def test_sin_destacados_no_rellena_con_otros_inmuebles():
    body = _client(FakePool()).get("/api/v1/comunidad/barrio-page?cd_comuna=14&barrio_id=5").json()
    assert body["listings_destacados"] == []


def test_si_falla_la_consulta_de_destacados_la_pagina_sigue():
    r = _client(FakePool(falla_destacados=True)).get("/api/v1/comunidad/barrio-page?cd_comuna=14&barrio_id=5")
    assert r.status_code == 200
    assert r.json()["listings_destacados"] == []


def test_la_consulta_exige_destacado_publicado_vigente_y_alcance():
    sql = barrio_page._DESTACADOS_SQL
    assert "WHERE lo.destacado\n" in sql and "lo.estado = 'publicado'" in sql
    assert "destacado_fecha_fin IS NULL OR lo.destacado_fecha_fin >= CURRENT_DATE" in sql
    assert "destacado_nivel = 'seccion'" in sql
    assert "destacado_nivel = 'comuna' AND lo.destacado_zona_codigo = $1" in sql
    assert "destacado_nivel = 'barrio'" in sql and "lo.destacado_zona_codigo = $2::text" in sql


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
