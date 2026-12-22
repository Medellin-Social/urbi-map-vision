"""Zona preferente: categorías y cupos iguales a los productos de GHL."""
from api.services import realtor_preferido_service as svc


def test_cupos_como_ghl():
    assert svc.CAPACIDAD == {"barrio": 2, "comuna": 4}


def test_21_comunas_a_la_venta():
    cat = svc.CATEGORIA_COMUNA
    assert len(cat) == 21
    assert sorted(cat.values()).count("A") == 5 and sorted(cat.values()).count("B") == 7
    assert cat["14"] == "A" and cat["101"] == "B" and cat["1"] == "C"
    assert not {"80", "90", "106", "107", "108", "109"} & set(cat)


def test_barrio_usa_la_categoria_de_su_comuna():
    c = svc.categoria_barrio
    assert c("Granizal", "POPULAR", "MEDELLIN") == "C"
    assert c("Provenza", "EL POBLADO", "MEDELLIN") == "A"
    assert c("X", "BELÉN", "MEDELLÍN") == "A"
    assert c("B. Niquía", None, "BELLO") == "B"
    assert c("Zona Industrial Nº 1", None, "BELLO") == "B"


def test_zonas_que_ghl_no_vende():
    c = svc.categoria_barrio
    assert c("Vereda Las Palmas", "EL POBLADO", "MEDELLIN") is None
    assert c("Vereda Perico", None, "ENVIGADO") is None
    assert c("Area En Desarrollo", None, "BELLO") is None
    assert c("Zona Sin Desarrollar", None, "BELLO") is None
    assert c("Zona Caldas", None, "CALDAS") is None
    assert c("San Antonio De Prado Centro", "SAN ANTONIO DE PRADO", "MEDELLIN") is None


def test_codigo_de_barrio_raro_no_rompe():
    import asyncio
    for cod in ("99999999999", "²", "abc", ""):
        assert asyncio.run(svc.nivel_zona(None, "barrio", cod)) is None
