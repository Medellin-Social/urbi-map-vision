"""Enrutador del asistente: qué datos consulta el CÓDIGO antes de llamar al modelo."""
import pytest

from api.services.asistente.agente import _barrio_de, _limpiar, _pendientes_texto, _rutas


@pytest.mark.parametrize("pregunta,barrio", [
    ("¿cuánto vale el m² en Laureles?", "Laureles"),
    ("¿cuánto cuesta el metro cuadrado en El Poblado?", "El Poblado"),
    ("precio del arriendo en Belén", "Belén"),
    ("¿mi apartamento en El Poblado está bien de precio?", None),   # es de SU listing
    ("¿cuánto vale el m² en mi zona?", None),
    ("¿qué tengo pendiente hoy?", None),
])
def test_barrio_de(pregunta, barrio):
    assert _barrio_de(pregunta) == barrio


def test_rutas():
    assert _rutas("¿qué tengo pendiente hoy?") == ["avisos_de_hoy"]
    assert "mis_listings" in _rutas("¿mi apartamento está bien de precio?")
    assert "mis_listings" in _rutas("¿cuál debería destacar?")
    assert "mis_visitas" in _rutas("Camilo hizo una oferta, ¿qué le escribo?")
    assert "mis_propietarios" in _rutas("¿cuántos propietarios tengo esperando?")


def test_pendientes_completos_y_exactos():
    avisos = [{"prioridad": "alta", "texto": f"Aviso {i}", "donde": "Bandeja"} for i in range(8)]
    t = _pendientes_texto(avisos)
    assert "Tienes 8 pendientes (8 urgentes)" in t
    assert "Aviso 0" in t and "Aviso 4" in t and "…y 3 más" in t
    assert "nada urgente" in _pendientes_texto([])


def test_limpiar_quita_nombres_internos():
    t = _limpiar("No tengo ese dato. Llama a reportar_al_equipo para que lo revisen. Ve a Herramientas › Simulador.")
    assert "reportar_al_equipo" not in t
    assert "Herramientas › Simulador" in t
