"""Suscripción .ics de las visitas del realtor (sin DB)."""
from datetime import datetime, timezone

from api.services.calendario_ics import construir_ics

F = datetime(2026, 12, 15, 15, 0, tzinfo=timezone.utc)  # 10:00 a. m. en Bogotá


def _v(**kw):
    base = {"id": "v1", "estado": "confirmada", "fecha_visita": F, "nombre": "Ana Gómez",
            "listing_titulo": "Apto en Laureles", "telefono": "3001234567", "email": "ana@x.com",
            "direccion": "Cra 70 #1-2", "barrio": "Laureles", "mensaje": "Voy con mi esposo, ¿sí?"}
    return {**base, **kw}


def test_confirmada_y_pendiente_entran_canceladas_no():
    ics = construir_ics([_v(), _v(id="v2", estado="pendiente"), _v(id="v3", estado="cancelada"),
                         _v(id="v4", fecha_visita=None)], "Daniela")
    assert ics.count("BEGIN:VEVENT") == 2
    assert "UID:visita-v1@medellinsocial" in ics and "UID:visita-v2@medellinsocial" in ics
    assert "STATUS:CONFIRMED" in ics and "STATUS:TENTATIVE" in ics
    assert "SUMMARY:Por confirmar · Visita: Ana Gómez" in ics


def test_hora_utc_y_una_hora_de_duracion():
    ics = construir_ics([_v()], "Daniela")
    assert "DTSTART:20261215T150000Z" in ics and "DTEND:20261215T160000Z" in ics


def test_escapa_y_pliega_segun_rfc():
    ics = construir_ics([_v(mensaje="a; b, c\nd" + "x" * 200)], "Daniela")
    assert "a\\; b\\, c\\nd" in ics.replace("\r\n ", "")
    assert all(len(l.encode()) <= 75 for l in ics.split("\r\n"))
    assert ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n")


def test_fecha_naive_es_utc():
    ics = construir_ics([_v(fecha_visita=datetime(2026, 12, 15, 15, 0))], "D")
    assert "DTSTART:20261215T150000Z" in ics
