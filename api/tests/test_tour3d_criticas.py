"""Reglas que salieron de la revisión crítica (2026-12-21): claves del plano, guardado con versión,
evento de pago que no es un pago, simulación apagada en producción."""
import pytest

from api.routers import tour3d as tour3d_router
from api.routers.ghl_webhook import _tour3d_pago_no_valido
from api.routers.realtor import Tour3DIn, mezclar_tour3d, version_tour3d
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


def test_tope_de_espacios_por_debajo_del_tope_de_clips():
    from scripts.tour3d_videos import MAX_CLIPS_POR_VISTA
    with pytest.raises(ValueError):
        Tour3DIn(rooms={f"e{i}": "https://x/1.jpg" for i in range(17)})
    assert len(Tour3DIn(rooms={f"e{i}": "https://x/1.jpg" for i in range(16)}).rooms) == 16 < MAX_CLIPS_POR_VISTA


@pytest.mark.parametrize("props,rechaza", [
    ({}, False),                                            # workflow que no manda estado ni monto: como antes
    ({"payment_status": "paid", "amount": "25.00", "currency": "usd"}, False),
    ({"status": "succeeded", "total": 2500}, False),        # centavos
    ({"payment_status": "pending"}, True),
    ({"status": "failed", "amount": 25}, True),
    ({"amount": "5"}, True),
    ({"amount": "abc"}, True),
    ({"currency": "COP", "amount": 100000}, True),
    ({"amount": True}, False),
])
def test_evento_que_no_es_un_pago(props, rechaza):
    assert bool(_tour3d_pago_no_valido(props)) is rechaza


def test_simulacion_apagada_en_produccion(monkeypatch):
    monkeypatch.setenv("ENABLE_SIMULATED_PAYMENTS", "true")
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "production")
    assert tour3d_router._simulacion_habilitada() is False
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "Medellin social DEV")
    assert tour3d_router._simulacion_habilitada() is True
