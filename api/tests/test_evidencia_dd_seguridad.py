"""Evidencia de due diligence: sin XSS almacenado y horas de disponibilidad válidas."""
import asyncio
import io
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException, UploadFile
from pydantic import ValidationError

from api.routers import intake
from api.routers.realtor import Franja


def test_subida_rechaza_html():
    up = UploadFile(file=io.BytesIO(b"<script>1</script>"), filename="x.html",
                    headers={"content-type": "text/html"})
    intake._dd_item_de_agente = AsyncMock()
    with pytest.raises(HTTPException) as e:
        asyncio.run(intake.subir_evidencia_dd("1", up, {}, None))
    assert e.value.status_code == 415


@pytest.mark.parametrize("h", ["99:99", "25:00", "10:61"])
def test_franja_hora_invalida(h):
    with pytest.raises(ValidationError):
        Franja(dia_semana=1, hora_inicio=h, hora_fin="23:00")


def test_franja_valida():
    Franja(dia_semana=1, hora_inicio="08:00", hora_fin="23:30")
