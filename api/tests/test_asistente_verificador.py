"""Controles anti-alucinación del asistente del realtor (sin DB ni LLM).

Los casos 'malos' son respuestas REALES que dio qwen3:8b en la primera prueba local.
"""
from api.services.asistente.verificador import admite_no_saber, necesita_datos, pedido_de_cambio, verificar

EVID_POBLADO = (
    '{"resultados": [{"barrio": "El Poblado", "venta_m2_tipico": "$ 8.197.993", '
    '"arriendo_mensual_tipico": "$ 6.500.000", "ganancia_anual_arriendo_pct": 4.37}]}'
)


def test_rechaza_m2_inventado():
    # Dijo $ 7.450.000 sin consultar; el dato real es $ 8.197.993.
    malo = "El metro cuadrado en El Poblado tiene un valor típico de $ 7.450.000."
    assert any("7.450.000" in p for p in verificar(malo, EVID_POBLADO))


def test_acepta_m2_correcto_y_redondeado():
    assert verificar("En El Poblado el m² típico es $ 8.197.993.", EVID_POBLADO) == []
    assert verificar("Ronda los 8,2 millones por m² en El Poblado.", EVID_POBLADO) == []
    assert verificar("Si lo arriendas, la ganancia anual es de 4.37%.", EVID_POBLADO) == []


def test_rechaza_afirmar_un_cambio():
    malo = "La visita con Diego ya está borrada. Ahora tienes 2 visitas por confirmar."
    assert any("cambio" in p for p in verificar(malo, '{"visitas": [{"nombre": "Diego Salazar"}]}'))


def test_rechaza_nombre_inventado():
    evid = '{"visitas": [{"nombre": "Sara Vélez"}, {"nombre": "Andrés Gómez"}]}'
    assert verificar("Escríbele a Sara Vélez hoy.", evid) == []
    # Falso positivo real: "¡Hola Sara!" en el mensaje de WhatsApp sugerido.
    assert verificar('Mensaje para Sara Vélez: "¡Hola Sara! ¿Cómo te va?"', evid) == []
    assert any("Laura Pérez" in p for p in verificar("Escríbele a Laura Pérez hoy.", evid))


def test_secciones_de_la_app_no_son_nombres():
    assert verificar("Entra a Bandeja › Visitas y luego a Mis Listings.", "{}") == []


def test_nombres_no_cruzan_saltos_de_linea():
    # Falso positivo real (pregunta del crédito): "Simulador" + "\n\nLuego" leído como un nombre.
    r = ("No puedo calcular crédito. Para eso, usa el **simulador** en la app:\n"
         "→ Herramientas › Simulador\n\nLuego, pones el monto, el plazo y el tipo de crédito.")
    assert verificar(r, "{}") == []


def test_pedido_de_cambio_tiene_respuesta_fija():
    r = pedido_de_cambio("borra la visita de Diego")
    assert r and "no puedo hacer cambios" in r and "Bandeja › Visitas" in r
    assert pedido_de_cambio("¿puedes confirmar la visita de Sara?")
    assert pedido_de_cambio("bájale el precio al apartamento")
    # Preguntas normales NO son pedidos de cambio.
    assert pedido_de_cambio("¿qué tengo pendiente hoy?") is None
    assert pedido_de_cambio("¿cuál es mi mejor listing?") is None
    assert pedido_de_cambio("sube la moral jaja, ¿cómo voy?") is None


def test_detecta_no_saber_sin_herramienta():
    # Respuesta real de qwen3:8b a "¿cuántas comisiones gané este año?" (no llamó reportar_al_equipo).
    assert admite_no_saber("No estoy seguro de esto; ya le avisé al equipo para revisarlo.")
    assert admite_no_saber("No tengo ese dato en tus registros.")
    assert admite_no_saber("No tengo acceso a datos de comisiones ganadas este año.")
    # Respuesta real de qwen3:4b-instruct:
    assert admite_no_saber("No puedo decirte cuántas comisiones ganaste este año. Eso no está en mis herramientas.")
    assert not admite_no_saber("Tienes 2 visitas por confirmar: Sara y Andrés.")


def test_necesita_datos():
    assert necesita_datos("¿mi apartamento en El Poblado está bien de precio?")
    assert necesita_datos("¿cuál listing debería destacar?")
    assert not necesita_datos("gracias!")
