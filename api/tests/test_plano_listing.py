"""Plano del listing: visibilidad pública (mostrar_plano) y subida de la foto.

Los tests de endpoint corren contra la DB local dentro de una transacción con rollback.
"""
import json
import os
from contextlib import asynccontextmanager

import asyncpg
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from api.db import get_pool
from api.dependencies import get_current_user
from api.main import app
from api.routers import realtor
from api.utils.plano import sin_plano_oculto

DIBUJO = {"W": 8, "H": 10, "levels": []}
FOTO = "https://cdn.test/planos/a.jpg"
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32


@pytest.mark.parametrize("c,visible", [
    ({"floorplan": DIBUJO, "mostrar_plano": True}, True),
    ({"floorplan": DIBUJO, "mostrar_plano": False}, False),
    ({"plano_url": FOTO, "mostrar_plano": True}, True),
    ({"plano_url": FOTO, "mostrar_plano": False}, False),
    ({"floorplan": DIBUJO}, True),                       # confirmado antes de la casilla
    ({"floorplan": {**DIBUJO, "auto": True}}, False),    # estimado sin aprobar
    ({"floorplan": DIBUJO, "plano_url": FOTO}, False),
])
def test_sin_plano_oculto(c, visible):
    out = sin_plano_oculto({**c, "piso": 3})
    assert out["piso"] == 3
    assert ("floorplan" in out or "plano_url" in out) is visible


def test_sin_plano_oculto_none():
    assert sin_plano_oculto(None) is None


class _Pool:
    """Pool de una sola conexión: todo queda en la transacción del test."""
    def __init__(self, conn):
        self.conn, self.fetchval, self.execute, self.fetch = conn, conn.fetchval, conn.execute, conn.fetch

    @asynccontextmanager
    async def acquire(self):
        yield self.conn


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    dsn = os.getenv("DATABASE_URL", "").replace("postgresql+asyncpg://", "postgresql://")
    if "localhost" not in dsn and "127.0.0.1" not in dsn:
        pytest.skip("requiere la DB local")
    try:
        conn = await asyncpg.connect(dsn)
    except OSError:
        pytest.skip("DB local apagada")
    tx = conn.transaction()
    await tx.start()
    try:
        row = await conn.fetchrow(
            "SELECT l.id::text AS id, a.id AS agent_id, a.usuario_id FROM listing l JOIN agent a ON a.id = l.agent_id "
            "WHERE l.deleted_at IS NULL AND a.estado = 'activo' AND a.usuario_id IS NOT NULL "
            "AND (SELECT count(*) FROM agent x WHERE x.usuario_id = a.usuario_id) = 1 LIMIT 1")
        if not row:
            pytest.skip("sin listings con agente en la DB local")
        await conn.execute("UPDATE listing SET caracteristicas = $2::jsonb WHERE id = $1::uuid",
                           row["id"], json.dumps({"comision_pct": 3}))
        subidas = []

        async def _upload(data, filename, folder="x"):
            from api.utils.storage import validate_image_upload
            validate_image_upload(data)
            subidas.append(folder)
            return FOTO
        monkeypatch.setattr(realtor, "upload_file", _upload)
        monkeypatch.setattr(realtor.ghl_client, "spawn", lambda coro: coro.close())
        monkeypatch.setitem(app.dependency_overrides, get_pool, lambda: _Pool(conn))
        monkeypatch.setitem(app.dependency_overrides, get_current_user, lambda: {"id": row["usuario_id"]})
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
            async def caracs():
                return json.loads(await conn.fetchval(
                    "SELECT caracteristicas::text FROM listing WHERE id = $1::uuid", row["id"]))
            yield c, row["id"], conn, caracs, subidas
    finally:
        await tx.rollback()
        await conn.close()


@pytest.mark.asyncio
async def test_subir_mostrar_y_quitar(ctx):
    c, lid, conn, caracs, subidas = ctx
    url = f"/api/v1/realtor/listings/{lid}"
    media = await conn.fetchval("SELECT count(*) FROM listing_media WHERE listing_id = $1::uuid", lid)
    r = await c.post(f"{url}/plano", files={"plano": ("p.png", PNG, "image/png")})
    assert r.status_code == 201, r.text
    assert await caracs() == {"comision_pct": 3, "plano_url": FOTO}
    assert subidas == ["planos"]
    assert media == await conn.fetchval("SELECT count(*) FROM listing_media WHERE listing_id = $1::uuid", lid)

    r = await c.patch(url, json={"caracteristicas": {"mostrar_plano": True, "plano_url": "https://evil.test/x.png"}})
    assert r.status_code == 200, r.text
    assert await caracs() == {"comision_pct": 3, "plano_url": FOTO, "mostrar_plano": True}

    r = await c.patch(url, json={"caracteristicas": {"mostrar_plano": False, "plano_url": None}})
    assert r.status_code == 200, r.text
    assert await caracs() == {"comision_pct": 3, "plano_url": None, "mostrar_plano": False}


@pytest.mark.asyncio
async def test_rechaza_no_imagen_y_listing_ajeno(ctx):
    c, lid, conn, caracs, subidas = ctx
    r = await c.post(f"/api/v1/realtor/listings/{lid}/plano", files={"plano": ("p.png", b"<svg/>", "image/png")})
    assert r.status_code == 415
    await conn.execute("UPDATE listing SET agent_id = NULL WHERE id = $1::uuid", lid)
    r = await c.post(f"/api/v1/realtor/listings/{lid}/plano", files={"plano": ("p.png", PNG, "image/png")})
    assert r.status_code == 404
    assert subidas == [] and await caracs() == {"comision_pct": 3}


@pytest.mark.asyncio
async def test_foto_real_reemplaza_la_portada_perdida(ctx):
    """Sin almacenamiento se guardaba una URL inexistente como portada: la primera foto real la releva."""
    c, lid, conn, _, _ = ctx
    await conn.execute("DELETE FROM listing_media WHERE listing_id = $1::uuid", lid)
    await conn.execute(
        "INSERT INTO listing_media (listing_id, url, orden, es_portada) "
        "VALUES ($1::uuid, 'https://placeholder.s3.amazonaws.com/listings/x.jpg', 0, TRUE)", lid)
    archivos = [("fotos", ("a.png", PNG, "image/png")), ("fotos", ("b.png", PNG, "image/png"))]
    r = await c.post(f"/api/v1/realtor/listings/{lid}/fotos", files=archivos)
    assert r.status_code == 201, r.text
    filas = await conn.fetch(
        "SELECT url, orden, es_portada FROM listing_media WHERE listing_id = $1::uuid ORDER BY orden", lid)
    assert [(f["url"], f["orden"], f["es_portada"]) for f in filas] == [(FOTO, 0, True), (FOTO, 1, False)]
    r = await c.post(f"/api/v1/realtor/listings/{lid}/fotos", files=archivos[:1])
    assert r.status_code == 201
    assert await conn.fetchval(
        "SELECT count(*) FROM listing_media WHERE listing_id = $1::uuid AND es_portada", lid) == 1


@pytest.mark.asyncio
async def test_editar_fotos_portada_y_borrar(ctx):
    c, lid, conn, _, _ = ctx
    await conn.execute("DELETE FROM listing_media WHERE listing_id = $1::uuid", lid)
    for i in range(3):
        await conn.execute("INSERT INTO listing_media (listing_id, url, orden, es_portada) "
                           "VALUES ($1::uuid, $2, $3, $4)", lid, f"https://x/{i}.jpg", i, i == 0)
    base = f"/api/v1/realtor/listings/{lid}/fotos"

    async def urls():
        return [(f["url"][-5:], f["es_portada"]) for f in (await c.get(base)).json()]

    r = await c.get(base)
    assert r.status_code == 200, r.text
    fotos = r.json()
    assert (await c.post(f"{base}/{fotos[2]['id']}/portada")).status_code == 204
    assert await urls() == [("2.jpg", True), ("0.jpg", False), ("1.jpg", False)]
    # El mapa usa la de menor orden: tiene que ser la portada.
    assert (await conn.fetchval("SELECT url FROM listing_media WHERE listing_id = $1::uuid "
                                "ORDER BY orden LIMIT 1", lid)) == "https://x/2.jpg"
    # Borrar la portada: la siguiente la releva.
    assert (await c.delete(f"{base}/{fotos[2]['id']}")).status_code == 204
    assert await urls() == [("0.jpg", True), ("1.jpg", False)]
    assert (await c.delete(f"{base}/{fotos[2]['id']}")).status_code == 404
    ajeno = "00000000-0000-0000-0000-000000000000"
    assert (await c.get(f"/api/v1/realtor/listings/{ajeno}/fotos")).status_code == 404
    assert (await c.delete(f"/api/v1/realtor/listings/{ajeno}/fotos/{fotos[0]['id']}")).status_code == 404


@pytest.mark.asyncio
async def test_portada_nueva_queda_primera_en_el_mapa(ctx):
    """Portada perdida (orden 0) + foto real sin portada (orden 1): la nueva portada va de primera."""
    c, lid, conn, _, _ = ctx
    await conn.execute("DELETE FROM listing_media WHERE listing_id = $1::uuid", lid)
    for url, orden, portada in (("https://placeholder.s3.amazonaws.com/listings/x.jpg", 0, True), ("https://x/vieja.jpg", 1, False)):
        await conn.execute("INSERT INTO listing_media (listing_id, url, orden, es_portada) VALUES ($1::uuid, $2, $3, $4)",
                           lid, url, orden, portada)
    r = await c.post(f"/api/v1/realtor/listings/{lid}/fotos", files=[("fotos", ("a.png", PNG, "image/png"))])
    assert r.status_code == 201, r.text
    filas = await conn.fetch("SELECT url, es_portada FROM listing_media WHERE listing_id = $1::uuid ORDER BY orden", lid)
    assert [(f["url"], f["es_portada"]) for f in filas] == [(FOTO, True), ("https://x/vieja.jpg", False)]
