"""/local-business: filtro de varias categorías a la vez (?categoria=plomeria,electricistas)."""
from api.routers.comunidad import _filtro_categorias


def test_una_categoria_queda_igual():
    assert _filtro_categorias(None, "plomeria") == (None, "plomeria")
    assert _filtro_categorias(None, None) == (None, None)


def test_varias_categorias_van_como_lista():
    assert _filtro_categorias(None, "plomeria, electricistas") == (["plomeria", "electricistas"], None)


def test_varias_categorias_respetan_el_grupo():
    cats, unica = _filtro_categorias("servicios_hogar", "plomeria,cafes")
    assert cats == ["plomeria"] and unica is None
    # Ninguna dentro del grupo → lista que no coincide con nada (no "todas").
    assert _filtro_categorias("servicios_hogar", "cafes,bares") == (["__ninguna__"], None)
