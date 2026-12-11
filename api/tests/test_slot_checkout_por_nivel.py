"""El link de pago del slot se elige por zona_nivel (funnel propio) con respaldo genérico."""
from api.routers import realtor_preferido as rp

P = {"zona_nivel": "x", "zona_codigo": "1", "meses": 1}


def test_url_por_nivel_con_respaldo(monkeypatch):
    for v in ("GHL_SLOT_CHECKOUT_URL", "GHL_SLOT_CHECKOUT_URL_BARRIO", "GHL_SLOT_CHECKOUT_URL_COMUNA"):
        monkeypatch.delenv(v, raising=False)
    assert rp._slot_checkout_link("barrio", P) is None
    assert not rp._slot_link_configurado()
    monkeypatch.setenv("GHL_SLOT_CHECKOUT_URL", "https://pay.test/generico")
    assert rp._slot_checkout_link("comuna", P).startswith("https://pay.test/generico?")
    monkeypatch.setenv("GHL_SLOT_CHECKOUT_URL_COMUNA", "https://pay.test/comuna")
    assert rp._slot_checkout_link("comuna", P).startswith("https://pay.test/comuna?")
    assert rp._slot_checkout_link("barrio", P).startswith("https://pay.test/generico?")
    assert rp._slot_link_configurado()
