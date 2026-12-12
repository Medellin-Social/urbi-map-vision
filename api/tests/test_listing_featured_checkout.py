"""Cómo se cobra un destacado según el entorno (sin DB): link real por nivel,
simulado solo en DEV sin link, y 'no_disponible' en vez de un 403 confuso."""

import pytest

from api.routers import listing_featured as lf

_VARS = ["GHL_FEATURED_CHECKOUT_URL", "GHL_FEATURED_CHECKOUT_URL_BARRIO",
         "GHL_FEATURED_CHECKOUT_URL_COMUNA", "ENABLE_SIMULATED_PAYMENTS"]


@pytest.fixture(autouse=True)
def _limpio(monkeypatch):
    for v in _VARS:
        monkeypatch.delenv(v, raising=False)


def test_sin_link_ni_simulacion_no_disponible():
    assert lf._modo_pago("barrio") == "no_disponible"
    assert lf._modo_pago("comuna") == "no_disponible"


def test_simulado_solo_sin_link(monkeypatch):
    monkeypatch.setenv("ENABLE_SIMULATED_PAYMENTS", "1")
    assert lf._modo_pago("barrio") == "simulado"
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL_COMUNA", "https://pay.example/comuna")
    # Con cualquier link real configurado no se simula (evita destacar gratis en prod).
    assert lf._modo_pago("comuna") == "ghl_stripe"
    assert lf._modo_pago("barrio") == "no_disponible"


def test_link_por_nivel_y_generico(monkeypatch):
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL", "https://pay.example/generico")
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL_BARRIO", "https://pay.example/barrio")
    assert lf._checkout_link("barrio", {"listing_id": "x"}).startswith("https://pay.example/barrio?")
    assert lf._checkout_link("comuna", {"listing_id": "x"}).startswith("https://pay.example/generico?")


def test_link_no_https_se_ignora(monkeypatch):
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL", "http://inseguro.example")
    assert lf._checkout_link("barrio", {}) is None
    assert lf._modo_pago("barrio") == "no_disponible"
