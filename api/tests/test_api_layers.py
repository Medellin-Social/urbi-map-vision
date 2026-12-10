"""Capas anti-abuso: tope global por IP, noindex, comodines y PII de agentes."""
import httpx
import pytest

from api.limiter import limiter
from api.main import app
from api.utils.global_limit import global_throttle
from api.utils.like_escape import escape_like


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


def test_escape_like():
    assert escape_like("50%_a\\b") == "50\\%\\_a\\\\b"


@pytest.mark.asyncio
async def test_noindex_header():
    async with _client() as c:
        r = await c.get("/")
    assert r.headers["X-Robots-Tag"] == "noindex, nofollow"


@pytest.mark.asyncio
async def test_global_limit_blocks_after_ceiling(monkeypatch):
    monkeypatch.setattr(limiter, "enabled", True)
    monkeypatch.setattr(global_throttle, "max_events", 3)
    global_throttle.reset()
    async with _client() as c:
        codes = [(await c.get("/")).status_code for _ in range(4)]
        health = await c.get("/health")
    global_throttle.reset()
    assert codes == [200, 200, 200, 429]
    assert health.status_code == 200


@pytest.mark.asyncio
async def test_agentes_para_contactar_requires_login():
    async with _client() as c:
        r = await c.get("/api/v1/listings-propios/agentes-para-contactar")
    assert r.status_code == 401
