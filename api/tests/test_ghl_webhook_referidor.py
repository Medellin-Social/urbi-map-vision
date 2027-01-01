"""Webhook GHL `referidor` (aprobar/rechazar desde GHL) y mapeo de objetos de GHL.

Sin DB: el pool y el servicio de aplicaciones van simulados."""
import importlib.util
import re
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from api.routers import ghl_webhook as w

ROOT = Path(__file__).resolve().parents[2]


class _Pool:
    def __init__(self, fetchval=None):
        self.fetchval = AsyncMock(return_value=fetchval)


def _patch(monkeypatch, fetchval=None, aprobar=None, rechazar=None):
    pool = _Pool(fetchval)
    monkeypatch.setattr(w, "get_pool", lambda: pool)
    apr = aprobar or AsyncMock(return_value={"id": 7, "estado": "aprobado", "codigo": "AFI-ABC123"})
    rec = rechazar or AsyncMock(return_value={"id": 7, "estado": "rechazado"})
    monkeypatch.setattr("api.services.aplicaciones_service.aprobar_referidor", apr)
    monkeypatch.setattr("api.services.aplicaciones_service.rechazar_referidor", rec)
    sync = AsyncMock()
    monkeypatch.setattr(w.ghl_client, "sync_referidor", sync)  # no debe llamarse (anti-bucle)
    return pool, apr, rec, sync


@pytest.mark.asyncio
async def test_aprobado_usa_la_aprobacion_real_de_la_consola(monkeypatch):
    pool, apr, rec, sync = _patch(monkeypatch)
    await w._upsert_referidor_from_ghl({"properties": {"website_referidor_id": "7", "status": "approved"}})
    apr.assert_awaited_once_with(pool, 7, "ghl")
    rec.assert_not_awaited()
    sync.assert_not_awaited()
    pool.fetchval.assert_not_awaited()  # con id directo no busca por correo


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["approved", "APROBADO", " aprobado "])
async def test_aprobado_resuelve_por_correo(monkeypatch, status):
    pool, apr, _, _ = _patch(monkeypatch, fetchval=7)
    await w._upsert_referidor_from_ghl({"email": " Ana@Correo.com ", "status": status})
    assert pool.fetchval.await_args.args[1] == "ana@correo.com"
    apr.assert_awaited_once_with(pool, 7, "ghl")


@pytest.mark.asyncio
async def test_rechazado_guarda_el_motivo_de_ghl(monkeypatch):
    pool, apr, rec, sync = _patch(monkeypatch)
    await w._upsert_referidor_from_ghl({"properties": {"website_referidor_id": 7, "estado": "rejected",
                                                         "motivo": "  No cumple el perfil  "}})
    rec.assert_awaited_once_with(pool, 7, "No cumple el perfil", "ghl")
    apr.assert_not_awaited()
    sync.assert_not_awaited()


@pytest.mark.asyncio
async def test_rechazado_sin_motivo_y_motivo_largo(monkeypatch):
    pool, _, rec, _ = _patch(monkeypatch)
    await w._upsert_referidor_from_ghl({"website_referidor_id": 7, "status": "rechazado"})
    assert rec.await_args.args[2] == w._MOTIVO_GHL_DEFAULT
    await w._upsert_referidor_from_ghl({"website_referidor_id": 7, "status": "rechazado", "reason": "x" * 900})
    assert len(rec.await_args.args[2]) == 500


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["pending", "pendiente", "", "otra-cosa"])
async def test_estados_no_accionables_se_ignoran(monkeypatch, status):
    """«pendiente» no es un estado interno: escribirlo sacaría la solicitud de la cola."""
    pool, apr, rec, _ = _patch(monkeypatch)
    await w._upsert_referidor_from_ghl({"website_referidor_id": 7, "status": status})
    apr.assert_not_awaited()
    rec.assert_not_awaited()
    pool.fetchval.assert_not_awaited()


@pytest.mark.asyncio
async def test_no_resuelve_la_aplicacion_se_ignora(monkeypatch):
    _, apr, rec, _ = _patch(monkeypatch, fetchval=None)
    await w._upsert_referidor_from_ghl({"email": "nadie@correo.com", "status": "approved"})
    await w._upsert_referidor_from_ghl({"status": "approved"})  # sin id ni correo
    apr.assert_not_awaited()
    rec.assert_not_awaited()


@pytest.mark.asyncio
async def test_conflicto_del_servicio_sale_como_http_no_500(monkeypatch):
    apr = AsyncMock(side_effect=HTTPException(409, "La aplicación ya fue rechazada"))
    _patch(monkeypatch, aprobar=apr)
    with pytest.raises(HTTPException) as e:
        await w._upsert_referidor_from_ghl({"website_referidor_id": 7, "status": "approved"})
    assert e.value.status_code == 409


def test_el_despacho_sigue_apuntando_al_handler():
    assert w._HANDLERS["referidor"] is w._upsert_referidor_from_ghl


# ── ghl_object_mapping: el CHECK admite todo lo que el cliente guarda ────────────────────────────
def _migracion_0192():
    ruta = next((ROOT / "alembic" / "versions").glob("0192_*.py"))
    spec = importlib.util.spec_from_file_location("mig0192", ruta)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_check_del_mapeo_cubre_cada_tipo_que_guarda_el_cliente():
    """Regresión: `referidor`, `negocio` y `owner_intake` se guardaban pero el CHECK no los admitía
    (el INSERT fallaba después de crear el Contact en GHL y el reintento duplicaba nota y oportunidad)."""
    mod = _migracion_0192()
    permitidos = set(re.findall(r"'(\w+)'", mod._NEW))
    fuente = (ROOT / "api" / "utils" / "ghl_client.py").read_text(encoding="utf-8")
    guardados = set(re.findall(r'_record_sync_result\(\s*"(\w+)"', fuente))
    assert {"referidor", "negocio", "owner_intake"} <= guardados
    assert guardados <= permitidos, guardados - permitidos
    assert mod.down_revision == "0191"
