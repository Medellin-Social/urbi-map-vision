"""E2E DEV 2026-12-10: alertas/favoritos con barrio inexistente o datos inválidos no deben dar 500/201."""
import asyncio
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from api.routers import alertas, favoritos
from api.routers.listings import _expand_neighbors


def test_alerta_rechaza_operacion_y_precio_invalidos():
    with pytest.raises(ValidationError):
        alertas.AlertaCreate(barrio_id=1, tipo_operacion="zzz")
    with pytest.raises(ValidationError):
        alertas.AlertaCreate(barrio_id=1, tipo_operacion="venta", precio_max=-5)
    assert alertas.AlertaCreate(barrio_id=1, tipo_operacion="venta", precio_max=10).precio_max == 10


def _pool_sin_barrio():
    pool = MagicMock()
    pool.fetchval = AsyncMock(return_value=None)
    pool.fetchrow = AsyncMock(return_value=None)
    pool.fetch = AsyncMock(return_value=[])
    return pool


def test_alerta_barrio_inexistente_404(monkeypatch):
    monkeypatch.setattr(alertas, "get_pool", _pool_sin_barrio)
    body = alertas.AlertaCreate(barrio_id=99999999, tipo_operacion="venta")
    with pytest.raises(HTTPException) as e:
        asyncio.run(alertas.crear_alerta(body, {"id": 1}))
    assert e.value.status_code == 404


def test_favorito_barrio_inexistente_404(monkeypatch):
    monkeypatch.setattr(favoritos, "get_pool", _pool_sin_barrio)
    req = favoritos.FavoritoRequest(barrio_id=99999999)
    with pytest.raises(HTTPException) as e:
        asyncio.run(favoritos.add_favorito.__wrapped__(MagicMock(), req, {"id": 1}))
    assert e.value.status_code == 404


def test_expand_neighbors_barrio_inexistente_no_revienta():
    pool = _pool_sin_barrio()
    pool.fetchval = AsyncMock(return_value=0)
    pool.fetch = AsyncMock(return_value=[{"id": 2, "nombre": "X"}])
    ids, names, _ = asyncio.run(_expand_neighbors(pool, 987654321))
    assert ids[0] == 987654321 and isinstance(names, list)
