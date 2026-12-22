"""Fotos: el bucket es privado y nunca se finge una subida."""
import asyncio

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from api.routers import media
from api.utils import storage

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20
KEY = "listings/" + "a" * 32 + ".png"


@pytest.fixture
def cliente():
    app = FastAPI()
    app.include_router(media.router, prefix="/api/v1/media")
    return TestClient(app, follow_redirects=False)


@pytest.fixture
def bucket(monkeypatch):
    monkeypatch.setattr(storage, "_BUCKET", "b")
    monkeypatch.setattr(storage, "_ENDPOINT_URL", "https://s3.example.com")
    monkeypatch.setattr(storage, "_PUBLIC_URL", "https://api.example.com/api/v1/media")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "k")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "s")
    storage._client.cache_clear()
    yield
    storage._client.cache_clear()


def test_sin_bucket_la_subida_falla_claro(monkeypatch):
    monkeypatch.setattr(storage, "_BUCKET", "")
    with pytest.raises(HTTPException) as e:
        asyncio.run(storage.upload_file(PNG, "f.png", folder="listings"))
    assert e.value.status_code == 503


def test_la_url_guardada_es_la_que_sirve_la_api(monkeypatch, bucket, cliente):
    class Fake:
        def put_object(self, **kw): pass
    real = storage._client
    monkeypatch.setattr(storage, "_client", lambda: Fake())
    url = asyncio.run(storage.upload_file(PNG, "f.png", folder="listings"))
    monkeypatch.setattr(storage, "_client", real)
    r = cliente.get(url.replace("https://api.example.com", ""))
    assert r.status_code == 302
    assert "X-Amz-Signature" in r.headers["location"]


def test_solo_llaves_de_fotos(bucket, cliente):
    assert cliente.get(f"/api/v1/media/{KEY}").status_code == 302
    for mala in ("backups/db.sql", "listings/../secreto.png", "listings/x.png", KEY + ".sql"):
        assert cliente.get(f"/api/v1/media/{mala}").status_code == 404


def test_sin_bucket_404(monkeypatch, cliente):
    monkeypatch.setattr(storage, "_BUCKET", "")
    assert cliente.get(f"/api/v1/media/{KEY}").status_code == 404


def test_bucket_sin_url_publica_no_guarda_enlace_muerto(monkeypatch, bucket):
    monkeypatch.setattr(storage, "_PUBLIC_URL", "")
    with pytest.raises(HTTPException) as e:
        asyncio.run(storage.upload_file(PNG, "f.png", folder="listings"))
    assert e.value.status_code == 503
