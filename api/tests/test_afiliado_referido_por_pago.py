"""Afiliado — una fila por PAGO del referido (migración 0168). DB real.

Antes: UNIQUE(referido_usuario_id) → solo el 1.er pago contaba; renovaciones se perdían.
"""
import uuid

import pytest
import pytest_asyncio

pytestmark = [pytest.mark.require_db, pytest.mark.asyncio]

PFX = "afipago-"


@pytest_asyncio.fixture
async def pool(client):  # `client` crea/cierra el pool
    from api.db import get_pool
    p = get_pool()
    yield p
    ids = [r["id"] for r in await p.fetch("SELECT id FROM agent WHERE email LIKE $1", f"{PFX}%")]
    if ids:
        await p.execute("DELETE FROM realtor_preferido_pago WHERE agent_id = ANY($1::uuid[])", ids)
        await p.execute("DELETE FROM realtor_preferido_slot WHERE agent_id = ANY($1::uuid[])", ids)
        await p.execute("DELETE FROM agent WHERE id = ANY($1::uuid[])", ids)
    await p.execute("DELETE FROM public.afiliados WHERE usuario_id IN "
                    "(SELECT id FROM usuarios WHERE email LIKE $1)", f"{PFX}%")
    await p.execute("DELETE FROM usuarios WHERE email LIKE $1", f"{PFX}%")


async def _usuario(pool) -> int:
    return await pool.fetchval(
        "INSERT INTO usuarios (email, password_hash, email_verificado) VALUES ($1,'x',TRUE) RETURNING id",
        f"{PFX}{uuid.uuid4().hex[:8]}@example.com")


async def _afiliado(pool):
    from api.services import afiliado_service as af
    codigo = f"{PFX}{uuid.uuid4().hex[:6]}"
    async with pool.acquire() as conn:
        r = await af.registrar_afiliado(conn, "Afi", f"{PFX}{uuid.uuid4().hex[:8]}@example.com", None, codigo)
    afi_id = await pool.fetchval("SELECT id FROM public.afiliados WHERE usuario_id = $1", r["usuario_id"])
    return afi_id, codigo, r["usuario_id"]


async def _filas(pool, afi_id):
    return await pool.fetch("SELECT * FROM public.afiliado_referido WHERE afiliado_id = $1 ORDER BY id", afi_id)


async def test_cada_pago_de_suscripcion_cuenta_una_vez(pool):
    from api.services import afiliado_service as af
    afi_id, codigo, _ = await _afiliado(pool)
    uid = await _usuario(pool)
    async with pool.acquire() as conn:
        assert (await af.atribuir_referido(conn, codigo, uid))["attributed"]
    for ref in ("m1", "m2", "m3", "m3"):  # m3 dos veces = reintento del webhook
        await af.confirmar_pago_usuario(uid, "suscripcion", "plus", f"{PFX}{ref}")
    filas = await _filas(pool, afi_id)
    assert [f["estado"] for f in filas] == ["pagado"] * 3
    assert sum(f["es_atribucion"] for f in filas) == 1


async def test_slot_renovado_cuenta_cada_pago_incluido_simulado(pool):
    from api.services import afiliado_service as af, realtor_preferido_service as svc
    afi_id, codigo, _ = await _afiliado(pool)
    uid = await _usuario(pool)
    async with pool.acquire() as conn:
        await af.atribuir_referido(conn, codigo, uid)
    email = await pool.fetchval("SELECT email FROM usuarios WHERE id = $1", uid)
    ag = await pool.fetchval(
        "INSERT INTO agent (email, nombre, telefono, estado, usuario_id, ciudad_id) "
        "VALUES ($1,'Afi Test','3000000000','activo'::agent_estado,$2,(SELECT ciudad_id FROM agent LIMIT 1)) "
        "RETURNING id::text", email, uid)
    await svc.procesar_pago_slot(pool, ag, "comuna", "3", 1, f"{PFX}s-1")
    await svc.procesar_pago_slot(pool, ag, "comuna", "3", 1, f"{PFX}s-1")  # reintento
    await svc.procesar_pago_slot(pool, ag, "comuna", "3", 1, "simulado")
    await svc.procesar_pago_slot(pool, ag, "comuna", "3", 1, "simulado")
    assert len(await _filas(pool, afi_id)) == 3


async def test_atribucion_unica_y_panel(pool):
    from api.services import afiliado_service as af
    afi_id, codigo, afi_uid = await _afiliado(pool)
    _, codigo_b, _ = await _afiliado(pool)
    uid = await _usuario(pool)
    async with pool.acquire() as conn:
        assert (await af.atribuir_referido(conn, codigo, uid))["attributed"]
        await af.confirmar_pago_usuario(uid, "suscripcion", "plus", f"{PFX}p1")
        await af.confirmar_pago_usuario(uid, "suscripcion", "plus", f"{PFX}p2")
        # ya pagó dos veces: sigue siendo de A, no se re-atribuye a B
        assert (await af.atribuir_referido(conn, codigo_b, uid))["reason"] == "ya_atribuido"
        panel = await af.panel_afiliado(conn, afi_uid)
    assert (panel["total"], panel["pendientes"], panel["pagados"], panel["pagos"]) == (1, 0, 1, 2)
