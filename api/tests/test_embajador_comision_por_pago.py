"""Embajador — una comisión por PAGO, sin doble crédito (migración 0166). DB real.

Bugs que cubre:
1. Venta de barrio (override): desde la 2.ª venta en el mismo barrio se perdía (ref = "barrio:<id>").
2. Directo: solo contaba el 1.er pago del referido (renovaciones/compras siguientes no).
3. Doble crédito: el referido directo que compra en el barrio de su embajador daba directo + override.
"""
import uuid

import pytest
import pytest_asyncio

pytestmark = [pytest.mark.require_db, pytest.mark.asyncio]

PFX = "embpago-"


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
    await p.execute("DELETE FROM public.embajadores WHERE usuario_id IN "
                    "(SELECT id FROM usuarios WHERE email LIKE $1)", f"{PFX}%")
    await p.execute("DELETE FROM usuarios WHERE email LIKE $1", f"{PFX}%")


async def _barrio_libre(pool) -> int:
    """Barrio sin embajador activo ni slots activos (para no chocar con datos locales)."""
    return await pool.fetchval(
        "SELECT b.id FROM raw.barrios b WHERE NOT EXISTS "
        "(SELECT 1 FROM public.embajadores e WHERE e.barrio_id = b.id AND e.activo) "
        "AND NOT EXISTS (SELECT 1 FROM realtor_preferido_slot s WHERE s.zona_nivel = 'barrio' "
        "AND s.zona_codigo = b.id::text AND s.estado = 'activo') ORDER BY b.id LIMIT 1")


async def _usuario(pool) -> int:
    return await pool.fetchval(
        "INSERT INTO usuarios (email, password_hash, email_verificado) VALUES ($1,'x',TRUE) RETURNING id",
        f"{PFX}{uuid.uuid4().hex[:8]}@example.com")


async def _agente(pool, uid: int) -> str:
    email = await pool.fetchval("SELECT email FROM usuarios WHERE id = $1", uid)
    return await pool.fetchval(
        "INSERT INTO agent (email, nombre, telefono, estado, usuario_id, ciudad_id) "
        "VALUES ($1,'Emb Test','3000000000','activo'::agent_estado,$2,(SELECT ciudad_id FROM agent LIMIT 1)) "
        "RETURNING id::text", email, uid)


async def _embajador(pool, barrio: int):
    from api.services import embajador_service as es
    codigo = f"{PFX}{uuid.uuid4().hex[:6]}"
    async with pool.acquire() as conn:
        r = await es.registrar_embajador(conn, "Emb", f"{PFX}{uuid.uuid4().hex[:8]}@example.com", None, barrio, codigo)
    emb_id = await pool.fetchval("SELECT id FROM public.embajadores WHERE usuario_id = $1", r["usuario_id"])
    return emb_id, codigo, r["usuario_id"]


async def _filas(pool, emb_id, origen):
    return await pool.fetch("SELECT * FROM public.embajador_comision WHERE embajador_id = $1 AND origen = $2 "
                            "ORDER BY id", emb_id, origen)


async def test_override_cuenta_cada_pago_y_es_idempotente(pool):
    from api.services import realtor_preferido_service as svc
    barrio = await _barrio_libre(pool)
    emb_id, _, _ = await _embajador(pool, barrio)
    ag = await _agente(pool, await _usuario(pool))  # NO referido

    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, f"{PFX}ord-1")
    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, f"{PFX}ord-2")   # renovación
    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, f"{PFX}ord-2")   # reintento webhook
    assert len(await _filas(pool, emb_id, "override")) == 2

    # Simulado (DEV): cada pago cuenta aunque no traiga id real.
    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, "simulado")
    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, "simulado")
    assert len(await _filas(pool, emb_id, "override")) == 4
    assert await _filas(pool, emb_id, "directo") == []


async def test_referido_directo_cuenta_renovaciones_y_sin_override(pool):
    from api.services import embajador_service as es, realtor_preferido_service as svc
    barrio = await _barrio_libre(pool)
    emb_id, codigo, _ = await _embajador(pool, barrio)
    uid = await _usuario(pool)
    async with pool.acquire() as conn:
        assert (await es.atribuir_directo(conn, codigo, uid))["attributed"]
    ag = await _agente(pool, uid)

    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, f"{PFX}d-1")
    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, f"{PFX}d-2")
    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, f"{PFX}d-2")    # reintento

    directos = await _filas(pool, emb_id, "directo")
    assert [d["estado"] for d in directos] == ["pagado", "pagado"]
    assert sum(d["es_atribucion"] for d in directos) == 1
    assert await _filas(pool, emb_id, "override") == []  # nunca ambos en la misma cuenta

    async with pool.acquire() as conn:
        panel = await es.panel_embajador(conn, await pool.fetchval(
            "SELECT usuario_id FROM public.embajadores WHERE id = $1", emb_id))
    assert (panel["directos"]["total"], panel["directos"]["pagados"], panel["directos"]["pagos"]) == (1, 1, 2)


async def test_embajador_comprando_en_su_barrio_no_se_paga_override(pool):
    from api.services import realtor_preferido_service as svc
    barrio = await _barrio_libre(pool)
    emb_id, _, emb_uid = await _embajador(pool, barrio)
    ag = await _agente(pool, emb_uid)
    await svc.procesar_pago_slot(pool, ag, "barrio", str(barrio), 1, f"{PFX}self-1")
    assert await _filas(pool, emb_id, "override") == []


async def test_un_referido_se_atribuye_una_sola_vez(pool):
    from api.services import embajador_service as es
    barrio = await _barrio_libre(pool)
    _, codigo_a, _ = await _embajador(pool, barrio)
    barrio_b = await _barrio_libre(pool)
    _, codigo_b, _ = await _embajador(pool, barrio_b)
    uid = await _usuario(pool)
    async with pool.acquire() as conn:
        assert (await es.atribuir_directo(conn, codigo_a, uid))["attributed"]
        await es.confirmar_pago_directo(uid, "suscripcion", "plus", f"{PFX}sub-1")
        # ya pagó: la atribución sigue siendo de A
        assert (await es.atribuir_directo(conn, codigo_b, uid))["reason"] == "ya_atribuido"


async def test_suscripcion_renovacion_acredita_recurrente(pool):
    from api.services import embajador_service as es
    barrio = await _barrio_libre(pool)
    emb_id, codigo, _ = await _embajador(pool, barrio)
    uid = await _usuario(pool)
    async with pool.acquire() as conn:
        await es.atribuir_directo(conn, codigo, uid)
    for ref in ("m1", "m2", "m3", "m3"):
        await es.confirmar_pago_directo(uid, "suscripcion", "plus", f"{PFX}{ref}")
    assert len(await _filas(pool, emb_id, "directo")) == 3
