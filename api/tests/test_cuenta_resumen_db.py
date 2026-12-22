"""GET /cuenta/resumen contra DB real. Corre con: pytest -m require_db"""
import asyncio
import os
import uuid
from datetime import date, timedelta

import asyncpg
import pytest

from api.routers.cuenta import resumen
from api.services import agent_program_service as svc

pytestmark = [pytest.mark.require_db]


async def _con_usuario(fn, agente=True):
    pool = await asyncpg.create_pool(os.environ["DATABASE_URL"], min_size=1, max_size=3)
    email = f"test-res-{uuid.uuid4().hex[:8]}@example.com"
    uid = await pool.fetchval(
        "INSERT INTO usuarios (email, password_hash, email_verificado) VALUES ($1, 'x', true) RETURNING id", email)
    try:
        aid = None
        if agente:
            aid = await pool.fetchval(
                "INSERT INTO agent (usuario_id, email, nombre, telefono, estado) "
                "VALUES ($1, $2, 'Test Res', '3000000000', 'activo') RETURNING id::text", uid, email)
        return await fn(pool, {"id": uid, "email": email}, aid)
    finally:
        await pool.execute("DELETE FROM suscripciones_negocio WHERE tienda_id IN (SELECT id FROM tiendas WHERE subido_por = $1)", uid)
        await pool.execute("DELETE FROM tiendas WHERE subido_por = $1", uid)
        await pool.execute("DELETE FROM agent WHERE email = $1", email)
        await pool.execute("DELETE FROM usuarios WHERE id = $1", uid)
        await pool.close()


def test_sin_agente_ni_negocio():
    r = asyncio.run(_con_usuario(lambda pool, u, _a: resumen(user=u, pool=pool), agente=False))
    assert r["agente"] is None and r["negocios"] == [] and r["destacados"] == []
    assert r["inmuebles"]["total"] == 0 and r["inmuebles"]["mejor"] is None


def test_inscripcion_pagada_muestra_curso_pero_no_insignia():
    async def fn(pool, u, aid):
        antes = await resumen(user=u, pool=pool)
        await svc.procesar_pago(pool, aid, "cert_cuota", f"res-{aid}")
        return antes, await resumen(user=u, pool=pool)
    antes, despues = asyncio.run(_con_usuario(fn))
    assert antes["agente"]["certificacion"]["inscrito_at"] is None
    assert antes["agente"]["certificacion"]["curso_url"] is None
    c = despues["agente"]["certificacion"]
    assert c["inscrito_at"] and c["curso_url"].startswith("https://")
    assert c["certificado"] is False and c["examen_estado"] is None


def test_plan_de_negocio_vigente_y_vencido():
    async def fn(pool, u, _aid):
        plan = await pool.fetchval("SELECT id FROM planes_negocio WHERE tipo::text = 'featured' LIMIT 1")
        for nombre, fin in (("Vigente", date.today() + timedelta(days=10)), ("Vencido", date.today() - timedelta(days=1))):
            t = await pool.fetchval(
                "INSERT INTO tiendas (nombre, categoria, subido_por, activo) VALUES ($1, 'otro', $2, true) RETURNING id",
                nombre, u["id"])
            await pool.execute(
                "INSERT INTO suscripciones_negocio (tienda_id, plan_id, estado, fecha_inicio, fecha_fin) "
                "VALUES ($1, $2, 'activo', CURRENT_DATE - 20, $3)", t, plan, fin)
            if nombre == "Vigente":  # cada Deal pagado es un cupo aparte
                deal = await pool.fetchval("SELECT id FROM planes_negocio WHERE tipo::text = 'deal' LIMIT 1")
                for i in range(3):
                    await pool.execute(
                        "INSERT INTO suscripciones_negocio (tienda_id, plan_id, estado, fecha_inicio, fecha_fin) "
                        "VALUES ($1, $2, 'activo', CURRENT_DATE, $3)", t, deal, fin + timedelta(days=5 * i))
        return await resumen(user=u, pool=pool)
    n = {x["nombre"]: x for x in asyncio.run(_con_usuario(fn))["negocios"]}
    assert [(p["tipo"], p["cantidad"]) for p in n["Vigente"]["planes"]] == [("featured", 1), ("deal", 1), ("deal", 1), ("deal", 1)]
    assert n["Vigente"]["planes"][0]["fecha_fin"]
    assert n["Vencido"]["planes"] == []
