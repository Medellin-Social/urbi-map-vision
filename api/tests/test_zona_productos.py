"""/zonas/productos: los dos productos de zona con su moneda, sin inventar precios."""
import pytest
from httpx import ASGITransport, AsyncClient

from api.db import get_pool
from api.main import app
from api.routers import zonas
from api.services import zona_productos as zp
from api.services.zona_sponsor_service import precio_para_nivel


def test_rango_basico():
    assert zp.rango([(750, "USD"), (1500, "USD"), (500, "USD")]) == {"desde": 500, "hasta": 1500, "moneda": "USD"}


def test_rango_sin_dato_es_none():
    assert zp.rango([]) is None
    assert zp.rango([(0, "USD"), (None, "USD")]) is None
    assert zp.rango([(100, None)]) is None


def test_rango_monedas_mezcladas_es_none():
    # COP y USD no se comparan: mejor "consúltanos" que un "desde" equivocado.
    assert zp.rango([(750, "USD"), (280000, "COP")]) is None


class _Conn:
    """Conn falso: niveles presentes por catálogo + tabla de precios del Preferido."""

    def __init__(self, niveles, precios, sin_tabla_niveles=False):
        self.niveles, self.precios, self.sin_tabla_niveles = niveles, precios, sin_tabla_niveles

    async def fetchval(self, sql, *a):
        assert "to_regclass" in sql
        return None if self.sin_tabla_niveles else "analytics.zonas_nivel_precio"

    async def fetch(self, sql, *a):
        if "realtor_preferido_precio" in sql:
            return self.precios
        # catálogo del Preferido incluye todos los municipios; el del patrocinio solo Medellín
        clave = "preferido" if "municipio IS NOT NULL" in sql else "patrocinio"
        return [{"zona_nivel": z, "nivel": n} for z, n in self.niveles[clave]]


PRECIOS = [
    {"zona_nivel": "barrio", "nivel": "A", "precio_mensual": 1500, "moneda": "USD", "es_ejemplo": False},
    {"zona_nivel": "barrio", "nivel": "C", "precio_mensual": 750, "moneda": "USD", "es_ejemplo": False},
    {"zona_nivel": "comuna", "nivel": "B", "precio_mensual": 2995, "moneda": "USD", "es_ejemplo": False},
    {"zona_nivel": "comuna", "nivel": "D", "precio_mensual": 995, "moneda": "USD", "es_ejemplo": False},
    # estimado (0160) y fila vieja en COP: nunca se anuncian
    {"zona_nivel": "barrio", "nivel": "D", "precio_mensual": 500, "moneda": "USD", "es_ejemplo": True},
    {"zona_nivel": "barrio", "nivel": "B", "precio_mensual": 900000, "moneda": "COP", "es_ejemplo": False},
]


async def test_resumen_usa_las_fuentes_de_verdad():
    conn = _Conn(
        niveles={
            "patrocinio": [("barrio", "A"), ("barrio", "D"), ("comuna", "C")],
            "preferido": [("barrio", "A"), ("barrio", "C"), ("comuna", "B"), ("comuna", "D")],
        },
        precios=PRECIOS,
    )
    out = await zp.resumen_productos(conn)
    pat = out["patrocinio_exclusivo"]
    assert pat["cupos_por_zona"] == {"barrio": 1, "comuna": 1}
    assert pat["precio_mensual"]["barrio"] == {
        "desde": precio_para_nivel("barrio", "D"), "hasta": precio_para_nivel("barrio", "A"), "moneda": "COP"}
    assert pat["precio_mensual"]["comuna"] == {
        "desde": precio_para_nivel("comuna", "C"), "hasta": precio_para_nivel("comuna", "C"), "moneda": "COP"}
    pref = out["realtor_preferido"]
    assert pref["cupos_por_zona"] == {"barrio": 4, "comuna": 8}
    assert pref["precio_mensual"]["barrio"] == {"desde": 750, "hasta": 1500, "moneda": "USD"}
    assert pref["precio_mensual"]["comuna"] == {"desde": 995, "hasta": 2995, "moneda": "USD"}
    assert pref["por_confirmar"] == {"barrio": False, "comuna": False}


async def test_preferido_ignora_estimados_y_otras_monedas():
    conn = _Conn(
        niveles={"patrocinio": [("barrio", "C")], "preferido": [("barrio", "A"), ("barrio", "B"), ("barrio", "D")]},
        precios=PRECIOS,
    )
    pref = (await zp.resumen_productos(conn))["realtor_preferido"]
    # D (estimado, $500) y B (COP) no cuentan: el rango es solo el confirmado de A.
    assert pref["precio_mensual"]["barrio"] == {"desde": 1500, "hasta": 1500, "moneda": "USD"}
    assert pref["por_confirmar"]["barrio"] is True


async def test_preferido_sin_precio_en_tabla_es_none():
    conn = _Conn(niveles={"patrocinio": [("barrio", "C")], "preferido": [("barrio", "B")]}, precios=PRECIOS)
    out = await zp.resumen_productos(conn)
    assert out["realtor_preferido"]["precio_mensual"]["barrio"] is None  # nivel B sin fila → consúltanos
    assert out["realtor_preferido"]["precio_mensual"]["comuna"] is None  # ninguna comuna en catálogo


class _Pool:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        conn = self.conn

        class _Ctx:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, *a):
                return False

        return _Ctx()


@pytest.mark.asyncio
async def test_endpoint_publico_sin_auth():
    zonas._productos_cache.clear()
    conn = _Conn(niveles={"patrocinio": [("barrio", "C")], "preferido": [("barrio", "C")]}, precios=PRECIOS)
    app.dependency_overrides[get_pool] = lambda: _Pool(conn)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            r = await ac.get("/api/v1/zonas/productos")
    finally:
        app.dependency_overrides.pop(get_pool, None)
        zonas._productos_cache.clear()
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["patrocinio_exclusivo"]["precio_mensual"]["barrio"]["moneda"] == "COP"
    assert body["realtor_preferido"]["precio_mensual"]["barrio"]["moneda"] == "USD"
