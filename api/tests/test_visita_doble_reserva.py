"""Doble reserva de visitas: el servidor re-valida franja y choque de horario (409)."""
import datetime as dt

import pytest
from fastapi import HTTPException

from api.routers import visitas as v

BOG = dt.timezone(dt.timedelta(hours=-5))


def franja(dow, ini, fin):
    return {"dia_semana": dow, "hora_inicio": dt.time(*ini), "hora_fin": dt.time(*fin)}


# 2026-12-11 es viernes (weekday 4)
VIE_10 = dt.datetime(2026, 12, 11, 10, 0, tzinfo=BOG)


def test_en_franja_dentro_y_en_grilla():
    f = [franja(4, (9, 0), (12, 0))]
    assert v._en_franja(f, VIE_10)
    assert v._en_franja(f, dt.datetime(2026, 12, 11, 11, 30, tzinfo=BOG))


def test_en_franja_fuera_de_horario_dia_o_grilla():
    f = [franja(4, (9, 0), (12, 0))]
    assert not v._en_franja(f, dt.datetime(2026, 12, 11, 12, 0, tzinfo=BOG))   # fin exclusivo
    assert not v._en_franja(f, dt.datetime(2026, 12, 11, 8, 30, tzinfo=BOG))   # antes
    assert not v._en_franja(f, dt.datetime(2026, 12, 12, 10, 0, tzinfo=BOG))   # sábado
    assert not v._en_franja(f, dt.datetime(2026, 12, 11, 10, 10, tzinfo=BOG))  # fuera de la grilla de 30


def test_en_franja_usa_hora_bogota_aunque_llegue_en_utc():
    f = [franja(4, (9, 0), (12, 0))]
    assert v._en_franja(f, dt.datetime(2026, 12, 11, 15, 0, tzinfo=dt.timezone.utc))  # 10:00 Bogotá


class Conn:
    def __init__(self, franjas, choque):
        self.franjas, self.choque, self.sql = franjas, choque, []

    async def execute(self, sql, *a):
        self.sql.append(sql)

    async def fetch(self, sql, *a):
        return self.franjas

    async def fetchval(self, sql, *a):
        return 1 if self.choque else None


@pytest.mark.asyncio
async def test_choque_con_otra_visita_del_mismo_agente_es_409():
    c = Conn([franja(4, (9, 0), (12, 0))], choque=True)
    with pytest.raises(HTTPException) as e:
        await v._validar_horario_agente(c, "ag-1", VIE_10)
    assert e.value.status_code == 409 and e.value.detail.startswith("Ese horario")
    assert "pg_advisory_xact_lock" in c.sql[0]  # serializa reservas del mismo agente


@pytest.mark.asyncio
async def test_fuera_de_franja_es_409_sin_consultar_choque():
    c = Conn([franja(4, (14, 0), (17, 0))], choque=False)
    with pytest.raises(HTTPException) as e:
        await v._validar_horario_agente(c, "ag-1", VIE_10)
    assert e.value.status_code == 409


@pytest.mark.asyncio
async def test_horario_libre_pasa_y_sin_franjas_configuradas_no_restringe():
    await v._validar_horario_agente(Conn([franja(4, (9, 0), (12, 0))], choque=False), "ag-1", VIE_10)
    await v._validar_horario_agente(Conn([], choque=False), "ag-1", VIE_10)
