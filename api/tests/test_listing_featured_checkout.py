"""Cómo se cobra un destacado según el entorno (sin DB): link real por nivel,
simulado solo en DEV sin link, y 'no_disponible' en vez de un 403 confuso."""

import pytest

from api.routers import listing_featured as lf

_VARS = ["GHL_FEATURED_CHECKOUT_URL", "GHL_FEATURED_CHECKOUT_URL_BARRIO",
         "GHL_FEATURED_CHECKOUT_URL_COMUNA", "ENABLE_SIMULATED_PAYMENTS"]


@pytest.fixture(autouse=True)
def _limpio(monkeypatch):
    for v in _VARS:
        monkeypatch.delenv(v, raising=False)


def test_sin_link_ni_simulacion_no_disponible():
    assert lf._modo_pago("barrio") == "no_disponible"
    assert lf._modo_pago("comuna") == "no_disponible"


def test_simulado_solo_sin_link(monkeypatch):
    monkeypatch.setenv("ENABLE_SIMULATED_PAYMENTS", "1")
    assert lf._modo_pago("barrio") == "simulado"
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL_COMUNA", "https://pay.example/comuna")
    # Con cualquier link real configurado no se simula (evita destacar gratis en prod).
    assert lf._modo_pago("comuna") == "ghl_stripe"
    assert lf._modo_pago("barrio") == "no_disponible"


def test_link_por_nivel_y_generico(monkeypatch):
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL", "https://pay.example/generico")
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL_BARRIO", "https://pay.example/barrio")
    assert lf._checkout_link("barrio", {"listing_id": "x"}).startswith("https://pay.example/barrio?")
    assert lf._checkout_link("comuna", {"listing_id": "x"}).startswith("https://pay.example/generico?")


def test_link_no_https_se_ignora(monkeypatch):
    monkeypatch.setenv("GHL_FEATURED_CHECKOUT_URL", "http://inseguro.example")
    assert lf._checkout_link("barrio", {}) is None
    assert lf._modo_pago("barrio") == "no_disponible"


# ── Productos GHL del 18-dic-2026: uno por operación, tres precios (nivel) cada uno ──

def test_link_por_operacion_y_nivel(monkeypatch):
    for v in ("GHL_FEATURED_SALE_CHECKOUT_URL", "GHL_FEATURED_RENTAL_CHECKOUT_URL", "GHL_FEATURED_SALE_CHECKOUT_URL_SECTION"):
        monkeypatch.delenv(v, raising=False)
    monkeypatch.setenv("GHL_FEATURED_SALE_CHECKOUT_URL", "https://pay.example/featured-sale")
    monkeypatch.setenv("GHL_FEATURED_RENTAL_CHECKOUT_URL", "https://pay.example/featured-rental")
    assert lf._checkout_link("comuna", {"nivel": "comuna"}, "venta").startswith("https://pay.example/featured-sale?")
    assert lf._checkout_link("seccion", {"nivel": "seccion"}, "arriendo").startswith("https://pay.example/featured-rental?")
    assert lf._modo_pago("seccion", "venta") == "ghl_stripe"
    # La página propia de un nivel gana sobre la de la operación.
    monkeypatch.setenv("GHL_FEATURED_SALE_CHECKOUT_URL_SECTION", "https://pay.example/sale-section")
    assert lf._checkout_link("seccion", {}, "venta").startswith("https://pay.example/sale-section")
    assert lf._checkout_link("barrio", {}, "venta").startswith("https://pay.example/featured-sale")


def test_precios_fijos_usd_y_nombres_de_precio_ghl():
    from api.services import listing_featured_service as svc
    assert svc._PRECIO_USD == {"barrio": 29, "comuna": 59, "seccion": 99} and svc.MONEDA == "USD"
    assert svc.NIVEL_POR_PRECIO_GHL["real estate section featured listing"] == "seccion"
    svc._validar_nivel("seccion")
    with pytest.raises(svc.FeaturedError):
        svc._validar_nivel("ciudad")


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_webhook_activa_el_nivel_que_se_pago(client, monkeypatch):
    """El nivel sale del precio comprado en GHL, y el monto debe cubrirlo: nadie paga el de
    Barrio ($29) y recibe el de la sección Real Estate ($99)."""
    import uuid
    from api.db import get_pool
    from api.services import listing_featured_service as svc
    monkeypatch.setenv("GHL_WEBHOOK_SECRET", "s3")
    pool = get_pool()
    async with pool.acquire() as conn:
        assert [await svc.precio(conn, n) for n in svc.NIVELES] == [29.0, 59.0, 99.0]
        assert await svc.zona_del_listing(conn, str(uuid.uuid4()), "seccion") == svc.ZONA_SECCION
        assert await svc.cupo_pago(conn, "seccion") == await svc.cap_total(conn, "seccion") > 0
    tag = uuid.uuid4().hex[:8]
    email = f"feat-{tag}@test.local"
    uid = await pool.fetchval("INSERT INTO usuarios (email, password_hash) VALUES ($1, 'x') RETURNING id", email)
    await pool.execute(
        "INSERT INTO agent (usuario_id, email, nombre, telefono, estado) VALUES ($1, $2, 'Feat Test', '3000000000', 'activo')",
        uid, email)
    base = {"object_type": "listing_featured", "agent_email": email, "listing_id": str(uuid.uuid4())}
    h = {"X-Webhook-Secret": "s3"}
    try:
        # Link alterado: pide 'seccion' pero pagó el precio de Barrio → manda lo pagado; monto 29 no cubre 99.
        r = await client.post("/api/v1/webhook/ghl", headers=h, json={**base, "nivel": "seccion", "monto": 29, "pago_ref": f"f1-{tag}"})
        assert r.status_code == 409 and "no cubre" in r.text
        r = await client.post("/api/v1/webhook/ghl", headers=h, json={
            **base, "nivel": "seccion", "precio_nombre": "Precio inventado", "pago_ref": f"f2-{tag}"})
        assert r.status_code == 400
        # Sin nombre de precio ni monto no hay cómo saber qué se pagó: no se destaca nada.
        r = await client.post("/api/v1/webhook/ghl", headers=h, json={**base, "nivel": "seccion", "pago_ref": f"f4-{tag}"})
        assert r.status_code == 400 and "lo que se pagó" in r.text
        # Coma decimal: "29,00" son 29 dólares, no 2900.
        r = await client.post("/api/v1/webhook/ghl", headers=h, json={**base, "nivel": "seccion", "monto": "29,00", "pago_ref": f"f5-{tag}"})
        assert r.status_code == 409 and "no cubre" in r.text
        # Precio real de la sección y monto correcto: pasa el control de pago (falla después: el inmueble no existe).
        r = await client.post("/api/v1/webhook/ghl", headers=h, json={
            **base, "nivel": "barrio", "precio_nombre": "Real Estate Section Featured Listing", "monto": "99.00", "pago_ref": f"f3-{tag}"})
        assert r.status_code == 409 and "no cubre" not in r.text
        assert await pool.fetchval("SELECT COUNT(*) FROM listing_featured_pago WHERE pago_ref LIKE $1", f"f_-{tag}") == 0
    finally:
        await pool.execute("DELETE FROM agent WHERE usuario_id = $1", uid)
        await pool.execute("DELETE FROM usuarios WHERE id = $1", uid)


def test_monto_usd_formatos():
    from api.routers.ghl_webhook import _monto_usd
    assert _monto_usd("$1,299.00") == 1299.0 and _monto_usd("29,00") == 29.0 and _monto_usd(59) == 59.0
    assert _monto_usd("99.00 USD") == 99.0
    for malo in ("NaN", "", "abc", "0", "inf", None):
        assert _monto_usd(malo) is None


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_intencion_de_compra_resuelve_el_inmueble(client, monkeypatch):
    """GHL no devuelve listing_id: el inmueble sale de la intención guardada al dar el link."""
    import uuid
    from api.db import get_pool
    pool = get_pool()
    from api.services import listing_featured_service as svc
    monkeypatch.setenv("GHL_WEBHOOK_SECRET", "s3")
    tag = uuid.uuid4().hex[:8]
    email = f"int-{tag}@test.local"
    uid = await pool.fetchval("INSERT INTO usuarios (email, password_hash) VALUES ($1, 'x') RETURNING id", email)
    aid = await pool.fetchval(
        "INSERT INTO agent (usuario_id, email, nombre, telefono, estado) VALUES ($1, $2, 'Int Test', '3000000001', 'activo') RETURNING id",
        uid, email)
    a, b, c = (str(uuid.uuid4()) for _ in range(3))
    try:
        async with pool.acquire() as conn:
            # Sin intención y sin destacado previo: no se adivina.
            with pytest.raises(svc.FeaturedError):
                await svc.resolver_listing_pago(conn, aid, "barrio", "venta", f"p0-{tag}")
            await svc.registrar_intencion(conn, aid, a, "barrio", "venta", 1)
            assert await svc.resolver_listing_pago(conn, aid, "comuna", "venta", f"p1-{tag}") == a   # pagó otro nivel: mismo inmueble
            # Otra operación no usa esa intención.
            with pytest.raises(svc.FeaturedError):
                await svc.resolver_listing_pago(conn, aid, "barrio", "arriendo", f"p1-{tag}")
            # Dos inmuebles en proceso: no se adivina (el nivel pagado no desempata: se puede cambiar al pagar).
            await svc.registrar_intencion(conn, aid, b, "seccion", "venta", 1)
            with pytest.raises(svc.FeaturedError):
                await svc.resolver_listing_pago(conn, aid, "seccion", "venta", f"p2-{tag}")
            # Pago casado con su intención (una sola fila): el reenvío devuelve el mismo inmueble,
            # y la renovación mensual (misma suscripción, otra orden) también.
            await svc.registrar_intencion(conn, aid, b, "seccion", "venta", 1)
            await svc.marcar_intencion_usada(conn, aid, b, f"p2-{tag}", f"sub-{tag}")
            assert await conn.fetchval("SELECT COUNT(*) FROM listing_featured_intencion WHERE agent_id = $1 AND listing_id = $2 AND pago_ref IS NULL", aid, b) == 1
            assert await svc.resolver_listing_pago(conn, aid, "comuna", "venta", f"p2-{tag}") == b
            assert await svc.resolver_listing_pago(conn, aid, "seccion", "venta", f"p9-{tag}", f"sub-{tag}") == b
            # Suscripción nueva con dos inmuebles pendientes (a y b): sigue sin adivinar.
            with pytest.raises(svc.FeaturedError):
                await svc.resolver_listing_pago(conn, aid, "barrio", "venta", f"p3-{tag}", f"otra-{tag}")
            # Una intención vieja ya no cuenta.
            await conn.execute("UPDATE listing_featured_intencion SET created_at = now() - interval '80 hours' WHERE agent_id = $1", aid)
            with pytest.raises(svc.FeaturedError):
                await svc.resolver_listing_pago(conn, aid, "barrio", "venta", f"p4-{tag}")
        # Webhook sin listing_id y sin intención vigente: 409, nada destacado.
        r = await client.post("/api/v1/webhook/ghl", headers={"X-Webhook-Secret": "s3"}, json={
            "object_type": "listing_featured", "agent_email": email, "pago_ref": f"p5-{tag}",
            "precio_nombre": "Barrio Featured Listing", "monto": "29.00", "producto_nombre": "Featured Sale Listing"})
        assert r.status_code == 409 and "inmueble" in r.text
        assert await pool.fetchval("SELECT COUNT(*) FROM listing_featured_pago WHERE pago_ref = $1", f"p5-{tag}") == 0
    finally:
        await pool.execute("DELETE FROM agent WHERE usuario_id = $1", uid)
        await pool.execute("DELETE FROM usuarios WHERE id = $1", uid)
