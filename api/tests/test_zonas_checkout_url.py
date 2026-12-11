"""El checkout de zona elige el link GHL según zona_nivel (funnels barrio/comuna separados)."""
from api.routers import zonas

ENVS = ("GHL_ZONA_CHECKOUT_URL", "GHL_ZONA_CHECKOUT_URL_BARRIO", "GHL_ZONA_CHECKOUT_URL_COMUNA")


def _limpio(monkeypatch):
    for v in ENVS:
        monkeypatch.delenv(v, raising=False)


def test_url_por_nivel(monkeypatch):
    _limpio(monkeypatch)
    monkeypatch.setenv("GHL_ZONA_CHECKOUT_URL_BARRIO", "https://pay.example.com/barrio")
    monkeypatch.setenv("GHL_ZONA_CHECKOUT_URL_COMUNA", "https://pay.example.com/comuna")
    assert zonas._zona_checkout_link("barrio", {"zona_codigo": "1"}).startswith("https://pay.example.com/barrio?")
    assert zonas._zona_checkout_link("comuna", {"zona_codigo": "1"}).startswith("https://pay.example.com/comuna?")
    assert zonas._gateway_configurado()


def test_respaldo_generico(monkeypatch):
    _limpio(monkeypatch)
    monkeypatch.setenv("GHL_ZONA_CHECKOUT_URL", "https://pay.example.com/zona")
    assert zonas._zona_checkout_link("comuna", {"a": 1}).startswith("https://pay.example.com/zona?")
    assert zonas._gateway_configurado()


def test_sin_configurar(monkeypatch):
    _limpio(monkeypatch)
    assert zonas._zona_checkout_link("barrio", {}) is None
    assert not zonas._gateway_configurado()


def test_nivel_sin_url_no_usa_la_del_otro(monkeypatch):
    _limpio(monkeypatch)
    monkeypatch.setenv("GHL_ZONA_CHECKOUT_URL_BARRIO", "https://pay.example.com/barrio")
    assert zonas._zona_checkout_link("comuna", {}) is None
