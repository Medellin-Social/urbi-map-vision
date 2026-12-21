"""Reglas que salieron de la revisión crítica (2026-12-21): claves del plano, guardado con versión,
evento de pago que no es un pago, simulación apagada en producción."""
import pytest

from api.routers import tour3d as tour3d_router
from api.routers.ghl_webhook import _tour3d_revisar_pago
from api.routers.realtor import mezclar_tour3d, version_tour3d
from api.services.tour3d_service import claves_del_plano


def _plan(niveles):
    return {"floorplan": {"v": 2, "W": 8, "H": 8, "levels": [{"n": f"P{i + 1}", "rooms": r} for i, r in enumerate(niveles)]}}


def _r(t, n, w=2, h=2, **k):
    return {"t": t, "n": n, "x": 0, "y": 0, "w": w, "h": h, **k}


def test_claves_iguales_a_las_del_front():
    c = _plan([[_r("social", "Sala-comedor"), _r("wet", "Baño"), _r("wet", "Baño"), _r("wet", "Baño 2"),
                _r("hall", "Pasillo"), _r("closet", "Vestier"), _r("alc", "Habitación Niños"), _r("alc", "Plan")]])
    # tildes fuera, repetidos con sufijo sin chocar, pasillo y vestier sin punto, "plan" reservado
    assert claves_del_plano(c) == {"sala-comedor", "bano", "bano-2", "bano-2-2", "habitacion-ninos", "plan-2"}


def test_claves_por_nivel_y_grupos():
    c = _plan([[_r("social", "Sala")],
               [_r("alc", "Alcoba"), _r("social", "Estar", w=2, h=2, g="L"), _r("social", "Estar ala", w=4, h=3, g="L")]])
    # el segundo piso lleva prefijo; un espacio en L lleva un solo punto: el de su pieza más grande
    assert claves_del_plano(c) == {"sala", "p2--alcoba", "p2--estar-ala"}


def test_plano_viejo_sin_niveles_y_basura():
    assert claves_del_plano({"floorplan": {"W": 5, "H": 5, "rooms": [_r("alc", ""), "x", None]}}) == {"alc"}
    assert claves_del_plano(None) == set()
    assert claves_del_plano({"floorplan": "x"}) == set()


def test_version_cambia_con_las_fotos_no_con_el_estado():
    a = mezclar_tour3d(None, {"sala": "https://x/1.jpg"})
    v = version_tour3d(a)
    a["rooms"]["sala"]["estado"] = "generando"          # el generador avanza: no invalida al editor
    assert version_tour3d(a) == v
    assert version_tour3d(mezclar_tour3d(a, {"sala": "https://x/2.jpg"})) != v
    assert version_tour3d(None) == version_tour3d({"rooms": {}})


@pytest.mark.parametrize("payload,esperado", [
    ({"properties": {}}, None),                                              # workflow que no manda nada: como antes
    ({"properties": {"payment_status": "paid", "amount_usd": "25.00"}}, None),
    ({"properties": {"order_status": "processing", "status": "open"}}, None),  # no son el estado del pago
    ({"properties": {"amount": "USD 25", "total": 2500}}, None),             # sin unidad declarada: no se interpreta
    ({"properties": {"payment_status": "PENDING"}}, "no_pagado"),
    ({"properties": {}, "paymentStatus": "failed"}, "no_pagado"),            # en la raíz y en camelCase
    ({"properties": {"payment_status": "paid"}, "payment_status": "refunded"}, "no_pagado"),
    ({"properties": {"amount_usd": 5}}, "revisar"),
    ({"properties": {"amount_usd": "0,25"}}, "revisar"),                     # coma decimal: ilegible, a revisión
    ({"properties": {"amount_usd": "NaN"}}, "revisar"),
    ({"properties": {"amount_usd": "Infinity"}}, "revisar"),
    ({"properties": {"amount_usd": 40}}, None),
    ({"properties": {"payment_status": "paid", "amount_usd": False}}, "revisar"),   # un booleano no es un monto
    ({"properties": {"amount_usd": True}}, "revisar"),
])
def test_evento_de_pago(payload, esperado):
    r = _tour3d_revisar_pago(payload, payload["properties"])
    assert (r[0] if r else None) == esperado


def test_claves_como_readfloorplan():
    # nivel vacío descartado: el siguiente es el primero (sin prefijo), igual que en el front
    assert claves_del_plano({"floorplan": {"W": 5, "H": 5, "levels": [{"rooms": []}, {"rooms": [_r("social", "Sala")]}]}}) == {"sala"}
    # un cuarto sin geometría no existe para el front: no se queda con la clave sin sufijo
    assert claves_del_plano(_plan([[{"n": "Sala"}, _r("social", "Sala")]])) == {"sala"}
    # tipo desconocido = social; grupo no texto se ignora; grupos largos se comparan recortados a 16
    assert claves_del_plano(_plan([[_r("xx", ""), _r("alc", "A", g=["L"]),
                                    _r("alc", "B", g="abcdefghijklmnopA", w=3), _r("alc", "C", g="abcdefghijklmnopB")]])) == {"social", "a", "b"}
    # un emoji partido por el corte a 16 unidades sigue distinguiendo dos grupos, como en JS
    assert claves_del_plano(_plan([[_r("alc", "A", g="abcdefghijklmno"), _r("alc", "B", g="abcdefghijklmno\U0001F600")]])) == {"a", "b"}


def test_tope_y_generador_comparten_constantes():
    from api.services.tour3d_service import MAX_CLIPS_POR_VISTA, MAX_ESPACIOS
    from scripts import tour3d_videos
    assert tour3d_videos.MAX_CLIPS_POR_VISTA == MAX_CLIPS_POR_VISTA > MAX_ESPACIOS


def test_simulacion_apagada_en_produccion(monkeypatch):
    monkeypatch.setenv("ENABLE_SIMULATED_PAYMENTS", "true")
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "production")
    assert tour3d_router._simulacion_habilitada() is False
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "Medellin social DEV")
    assert tour3d_router._simulacion_habilitada() is True


def test_clip_fallido_no_vuelve_a_la_cola_sin_videos_disponibles():
    antes = {"rooms": {"sala": {"foto": "https://x/1.jpg", "estado": "error"}}}
    assert mezclar_tour3d(antes, {"sala": "https://x/1.jpg"})["rooms"]["sala"]["estado"] == "pendiente"
    assert mezclar_tour3d(antes, {"sala": "https://x/1.jpg"}, reintentar=False)["rooms"]["sala"]["estado"] == "error"
