"""Guía paso a paso del asistente ("¿cómo hago X?") y limpieza de ofrecimientos."""
import pytest

from api.services.asistente import guia
from api.services.asistente.agente import _limpiar


@pytest.mark.parametrize("pregunta,guia_id", [
    ("pregunta, si quiero calcular un credito, como lo puedo hacer?", "credito"),  # pregunta real del usuario
    ("¿Cómo calculo un crédito?", "credito"),
    ("¿cómo calculo la cuota del banco?", "credito"),
    ("¿cómo simulo la rentabilidad de un Airbnb?", "simulador"),
    ("¿cómo comparo dos apartamentos?", "comparar_inmuebles"),
    ("Como puedo comparr entre inmuebles?", "comparar_inmuebles"),   # pregunta real (con typo)
    ("como puedo comparar por barrio?", "comparar_barrios"),         # pregunta real
    ("¿cómo comparo Laureles con Belén? son barrios", "comparar_barrios"),
    ("¿cómo comparo zonas?", "comparar_barrios"),
    ("¿cómo tomo un propietario del pool?", "propietarios"),
    ("¿cómo confirmo una visita?", "visitas"),
])
def test_guia_correcta(pregunta, guia_id):
    assert guia.es_como_hacer(pregunta), pregunta
    g = guia.buscar(pregunta)
    assert g is not None and g.id == guia_id


def test_preguntas_de_datos_no_son_como_hacer():
    # Tienen "cómo" pero piden datos, no pasos.
    assert not guia.es_como_hacer("¿cómo voy con mis listings?")
    assert not guia.es_como_hacer("¿cómo están mis visitas?")
    assert not guia.es_como_hacer("¿qué tengo pendiente hoy?")


def test_pasos_del_credito_son_los_de_la_pantalla():
    t = guia.texto(guia.buscar("¿cómo calculo un crédito?"))
    for campo in ("Herramientas", "Simulador", "Con crédito", "Cuota inicial", "Tasa del crédito", "Plazo"):
        assert campo in t
    assert t.splitlines()[1].startswith("1. ")


def test_se_borran_mensajes_redactados():
    # Respuesta real de qwen3:4b-instruct pese a la instrucción del prompt.
    t = _limpiar('Bandeja › Visitas › En seguimiento\nEscribe: "Oferta recibida. Confirmo $590M, deja la cocina."\n'
                 "Responde el mismo día.")
    assert "Oferta recibida" not in t
    assert "Bandeja › Visitas" in t and "Responde el mismo día." in t


def test_borradores_con_otros_verbos_y_titulos_intactos():
    t = _limpiar('Bandeja › Visitas › Por confirmar\nResponde rápido: "Sara, gracias por pedir visita. ¿Te confirmo el sábado?"')
    assert "gracias por pedir visita" not in t and "Bandeja › Visitas" in t
    # Un título de listing entre «» no es un borrador.
    assert _limpiar("Tu mejor listing: «Apartamento QA en El Poblado».") == "Tu mejor listing: «Apartamento QA en El Poblado»."


def test_ficha_de_oferta_con_datos_reales_y_sin_borradores():
    from datetime import datetime, timedelta, timezone
    from api.services.asistente.acciones import _armar
    hace = datetime.now(timezone.utc) - timedelta(days=16)
    v = {"nombre": "Camilo Ruiz", "inmueble": "Apartamento QA en El Poblado", "etapa": "seguimiento",
         "resultado": "oferta", "estado": "realizada", "telefono": "3001234567", "credito": "aprobado",
         "presupuesto": None, "plazo": None, "mensaje": "Ofrezco 590M si dejan la cocina", "nota_realtor": None,
         "fecha_visita": hace, "created_at": hace, "updated_at": hace}
    t = _armar(v)
    assert "hizo una oferta" in t and "16 días" in t
    assert "Teléfono: 3001234567" in t and "Crédito: aprobado" in t and "590M" in t
    assert "1. " in t and "propietario" in t
    assert '"' not in t  # nada de mensajes para copiar


def test_boton_inventado_se_bloquea():
    from api.services.asistente.verificador import verificar
    assert any("no existe" in p for p in verificar("Abre la visita y marca 'oferta confirmada'.", "{}"))
    assert verificar("Toca **Con crédito** y llena la **Cuota inicial**.", "{}") == []
    assert verificar("Abre uno y toca «Contactar al propietario».", "{}") == []


def test_se_recortan_ofrecimientos_finales():
    t = _limpiar("Entra a Herramientas › Simulador. Si necesitas, te mando un mensaje listo. ¿Quieres que te lo haga?")
    assert t == "Entra a Herramientas › Simulador."
    # Una pregunta en medio que no es ofrecimiento final no se toca.
    assert _limpiar("¿Laureles o Belén? Laureles es más caro.") == "¿Laureles o Belén? Laureles es más caro."
