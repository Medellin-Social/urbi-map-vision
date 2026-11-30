"""Programa de agentes contra DB real. Registro y anuncios son gratis; el único
cobro es la certificación ($99 único). Corre con: pytest -m require_db"""
import asyncio
import os
import uuid

import asyncpg
import pytest

from api.services import agent_program_service as svc

pytestmark = [pytest.mark.require_db]


def run(c):
    return asyncio.run(c)


async def _with_agent(fn):
    # Un agente ACTIVO exige usuario_id (chk_agent_activo_requires_usuario, migr 0045),
    # así que creamos y enlazamos un usuario para poder activar la cuenta en los tests.
    pool = await asyncpg.create_pool(os.environ["DATABASE_URL"], min_size=1, max_size=2)
    email = f"test-prog-{uuid.uuid4().hex[:8]}@example.com"
    uid = None
    try:
        uid = await pool.fetchval(
            "INSERT INTO usuarios (email, password_hash, email_verificado) VALUES ($1, 'x', true) RETURNING id", email)
        aid = await pool.fetchval(
            "INSERT INTO agent (usuario_id, email, nombre, telefono) VALUES ($1, $2, 'Test Prog', '3000000000') RETURNING id::text",
            uid, email)
        return await fn(pool, aid)
    finally:
        await pool.execute("DELETE FROM agent WHERE email = $1", email)
        if uid is not None:
            await pool.execute("DELETE FROM usuarios WHERE id = $1", uid)
        await pool.close()


def test_cert_cuota_idempotente_por_pago_ref():
    async def fn(pool, aid):
        r1 = await svc.procesar_pago(pool, aid, "cert_cuota", "ref-cert-" + aid)
        r2 = await svc.procesar_pago(pool, aid, "cert_cuota", "ref-cert-" + aid)
        n = await pool.fetchval("SELECT count(*) FROM agent_program_pago WHERE agent_id = $1::uuid", aid)
        pagado = await pool.fetchval("SELECT cert_cuota_pagada_at IS NOT NULL FROM agent WHERE id = $1::uuid", aid)
        return r1["accion"], r2["accion"], n, pagado
    assert run(_with_agent(fn)) == ("aplicado", "duplicado", 1, True)


def test_pago_no_certifica_sin_evaluacion():
    # Pagar la cuota sin examen+revisión aprobados NO otorga la insignia.
    async def fn(pool, aid):
        r = await svc.procesar_pago(pool, aid, "cert_cuota", f"c-{aid}")
        return r["certificado"]
    assert run(_with_agent(fn)) is False


def test_certificado_con_cuota_y_evaluacion():
    # Examen + revisión aprobados + cuota pagada → insignia activa (sin plan mensual).
    async def fn(pool, aid):
        await pool.execute(
            "INSERT INTO agent_certificacion (agent_id, anios_experiencia, n_transacciones, examen_estado, "
            "revision_estado) VALUES ($1::uuid, 5, 20, 'aprobado', 'aprobado')", aid)
        r = await svc.procesar_pago(pool, aid, "cert_cuota", f"c-{aid}")
        return r["certificado"]
    assert run(_with_agent(fn)) is True


def test_registrado_con_cuenta_activa_sin_pago():
    # El registro es gratis: con la cuenta activa, mi_estado.registrado = True sin pagar nada.
    async def fn(pool, aid):
        await pool.execute("UPDATE agent SET estado = 'activo' WHERE id = $1::uuid", aid)
        async with pool.acquire() as conn:
            est = await svc.mi_estado(conn, aid)
        return est["registrado"]
    assert run(_with_agent(fn)) is True


def test_productos_removidos_invalidos():
    # Único producto cobrable: cert_cuota. Registro y anuncios son gratis.
    for p in ("gratis", "registro", "anuncio", "cert_mensual", "cert_ilimitado"):
        with pytest.raises(svc.ProgramError):
            svc.validar_producto(p)
    svc.validar_producto("cert_cuota")  # no lanza
