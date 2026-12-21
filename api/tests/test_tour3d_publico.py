"""Vista 3D pública: solo agencias con patrocinio de comuna, y solo con plano dibujado visible."""
from api.utils.plano import con_tour3d, sin_plano_oculto

PLAN = {"v": 2, "W": 8, "H": 9, "ext": 0, "levels": [{"n": "Primer piso", "rooms": []}]}
MEDIA = {"rooms": {"sala": {"foto": "https://cdn.x/a.jpg", "video": "https://cdn.x/a.mp4", "estado": "listo"},
                   "mala": {"video": "javascript:alert(1)"}, "rara": "x"}}


def test_sin_beneficio_no_sale_tour3d():
    c = {"floorplan": PLAN, "mostrar_plano": True, "tour3d": MEDIA}
    out = con_tour3d(sin_plano_oculto(c), False)
    assert "tour3d" not in out and out["floorplan"] == PLAN


def test_con_beneficio_sale_encendido_y_saneado():
    c = {"floorplan": PLAN, "mostrar_plano": True, "tour3d": MEDIA}
    out = con_tour3d(sin_plano_oculto(c), True)
    assert out["tour3d"] == {"on": True, "rooms": {"sala": {"foto": "https://cdn.x/a.jpg", "video": "https://cdn.x/a.mp4"}}}


def test_con_beneficio_sin_medios_igual_hay_vista_3d():
    out = con_tour3d({"floorplan": PLAN, "mostrar_plano": True}, True)
    assert out["tour3d"] == {"on": True, "rooms": {}}


def test_plano_oculto_o_en_foto_no_tiene_3d():
    oculto = con_tour3d(sin_plano_oculto({"floorplan": PLAN, "mostrar_plano": False, "tour3d": MEDIA}), True)
    assert "tour3d" not in oculto and "floorplan" not in oculto
    foto = con_tour3d(sin_plano_oculto({"plano_url": "https://cdn.x/p.jpg", "mostrar_plano": True, "tour3d": MEDIA}), True)
    assert "tour3d" not in foto


def test_no_muta_la_entrada_y_tolera_none():
    c = {"floorplan": PLAN, "mostrar_plano": True, "tour3d": MEDIA}
    con_tour3d(c, False)
    assert "tour3d" in c
    assert con_tour3d(None, True) is None
