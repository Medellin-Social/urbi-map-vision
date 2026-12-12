"""Ficha completa de un lead asignado / del pool (sin DB): se ve todo para decidir,
pero el contacto y la dirección exacta solo cuando el realtor ya lo aceptó."""
import uuid

import pytest

from api.services import pool_abierto as pa

YO, OTRO = uuid.uuid4(), uuid.uuid4()


def _fila(**over):
    base = {
        "id": str(uuid.uuid4()), "agent_id": YO, "intake_estado": "asignado", "abierto": False, "zona_codigo": "123",
        "titulo": "Apto", "descripcion": "Con balcón", "direccion": "Cra 1 #2-3", "nombre_edificio": None,
        "area_m2": 84, "area_lote_m2": None, "habitaciones": 3, "banos": 2, "parqueaderos": 1, "estrato": 4,
        "antiguedad_anios": 10, "administracion": 300000, "amoblado": False, "mascotas": True, "permite_airbnb": None,
        "amenidades": ["Balcón"], "caracteristicas": "{}", "tour_url": None, "video_url": None,
        "matricula_inmobiliaria": "001-1", "cedula_catastral": "x", "nombre_contacto": "Ana", "telefono": "300",
        "email_contacto": "a@x.com", "horario_contacto": None, "lat": 6.249991, "lon": -75.6, "declaraciones": '{"notas_owner": "a nombre de mi mamá"}',
        "fotos": ["f1"], "tiene_acceso": True, "urbanizacion_cerrada": True, "llaves_porteria": False,
        "contacto_nombre": "Portero", "contacto_telefono": "301", "contacto_relacion": "otro",
        "horario": None, "indicaciones": "Torre 2",
    }
    return {**base, **over}


class _Conn:
    def __init__(self, row):
        self.row = row

    async def fetchrow(self, *_a):
        return self.row


@pytest.mark.asyncio
async def test_asignado_sin_aceptar_ve_todo_menos_contacto():
    d = await pa.ficha_lead(_Conn(_fila()), str(uuid.uuid4()), YO)
    assert d["descripcion"] == "Con balcón" and d["fotos"] == ["f1"] and d["area_m2"] == 84.0
    assert d["telefono"] is None and d["direccion"] is None and d["matricula_inmobiliaria"] is None
    assert d["acceso"]["contacto_telefono"] is None and d["lat"] == 6.25
    assert d["ubicacion_aproximada"] is True
    assert "notas_owner" not in d["declaraciones"]


@pytest.mark.asyncio
async def test_aceptado_ve_contacto_y_direccion():
    d = await pa.ficha_lead(_Conn(_fila(intake_estado="aceptado")), str(uuid.uuid4()), YO)
    assert d["telefono"] == "300" and d["direccion"] == "Cra 1 #2-3"
    assert d["acceso"]["contacto_telefono"] == "301" and d["ubicacion_aproximada"] is False
    assert d["declaraciones"]["notas_owner"] == "a nombre de mi mamá"


@pytest.mark.asyncio
async def test_lead_de_otro_fuera_de_mi_zona_403(monkeypatch):
    async def no_atiende(*_a):
        return False
    monkeypatch.setattr(pa, "atiende", no_atiende)
    with pytest.raises(pa.PoolError) as e:
        await pa.ficha_lead(_Conn(_fila(agent_id=OTRO, intake_estado="en_pool")), str(uuid.uuid4()), YO)
    assert e.value.status == 403
