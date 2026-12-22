"""Zona preferente: categorías y cupos iguales a los productos de GHL."""
from api.services import realtor_preferido_service as svc


def test_cupos_como_ghl():
    assert svc.CAPACIDAD == {"barrio": 2, "comuna": 4}


def test_27_comunas_con_precio():
    cat = svc.CATEGORIA_COMUNA
    assert len(cat) == 27
    assert list(cat.values()).count("A") == 5 and list(cat.values()).count("B") == 7
    assert cat["14"] == "A" and cat["101"] == "B" and cat["1"] == "C"
    assert {cat[c] for c in svc.COMUNAS_NUEVAS} == {"C"}


def test_barrio_usa_la_categoria_de_su_comuna():
    c = svc.categoria_barrio
    assert c("Granizal", "POPULAR", "MEDELLIN") == "C"
    assert c("Provenza", "EL POBLADO", "MEDELLIN") == "A"
    assert c("X", "BELÉN", "MEDELLÍN") == "A"
    assert c("B. Niquía", None, "BELLO") == "B"
    assert c("Zona Industrial Nº 1", None, "BELLO") == "B"


def test_veredas_usan_la_tarifa_de_su_municipio():
    c = svc.categoria_barrio
    assert c("Vereda Perico", None, "ENVIGADO") == "A"
    assert c("Vereda La María", None, "ITAGUI") == "B"
    assert c("Vereda El Plan", "SANTA ELENA", "MEDELLIN") == "C"
    assert c("San Antonio De Prado Centro", "SAN ANTONIO DE PRADO", "MEDELLIN") == "C"


def test_no_se_venden_como_barrio():
    c = svc.categoria_barrio
    assert c("Area En Desarrollo", None, "BELLO") is None
    assert c("Areas Sin Desarrollar", None, "BELLO") is None
    assert c("Zona Sin Desarrollar", None, "BELLO") is None
    assert c("Zona Caldas", None, "CALDAS") is None  # se vende como comuna


def test_zonas_nuevas_cerradas_hasta_que_ghl_las_liste(monkeypatch):
    monkeypatch.delenv("GHL_ZONAS_NUEVAS", raising=False)
    assert svc.comuna_en_checkout("14") and not svc.comuna_en_checkout("106")
    assert svc.barrio_en_checkout("Granizal", "POPULAR") and svc.barrio_en_checkout("Niquía", None)
    assert not svc.barrio_en_checkout("Vereda Perico", None)
    assert not svc.barrio_en_checkout("San Antonio De Prado Centro", "SAN ANTONIO DE PRADO")
    monkeypatch.setenv("GHL_ZONAS_NUEVAS", "1")
    assert svc.comuna_en_checkout("106") and svc.barrio_en_checkout("Vereda Perico", None)


def test_codigo_de_barrio_raro_no_rompe():
    import asyncio
    for cod in ("99999999999", "²", "abc", ""):
        assert asyncio.run(svc.nivel_zona(None, "barrio", cod)) is None


def test_rutas_filtran_las_zonas_cerradas():
    """/zona, /zonas y /checkout tienen que pasar por el filtro; si no, se ofrece algo que GHL no cobra."""
    import inspect
    from api.routers import realtor_preferido as r
    assert "zona_en_checkout" in inspect.getsource(r.zona)
    assert "zona_en_checkout" in inspect.getsource(r.checkout)
    fuente = inspect.getsource(r.zonas)
    assert fuente.count("comuna_en_checkout") == 2 and "barrio_en_checkout" in fuente
