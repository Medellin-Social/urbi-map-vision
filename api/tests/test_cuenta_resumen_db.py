"""GET /cuenta/resumen contra DB real. Corre con: pytest -m require_db"""
import asyncio
import os
import uuid
from datetime import date, timedelta

import asyncpg
import pytest

from api.routers.cuenta import resumen
from api.routers.realtor import PerfilPatchRequest, editar_perfil, perfil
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
        await pool.execute("DELETE FROM listing WHERE owner_id IN (SELECT id FROM owner WHERE usuario_id = $1)", uid)
        await pool.execute("DELETE FROM owner WHERE usuario_id = $1", uid)
        await pool.execute("DELETE FROM embajadores WHERE usuario_id = $1", uid)
        await pool.execute("DELETE FROM afiliados WHERE usuario_id = $1", uid)
        await pool.execute("DELETE FROM aplicacion_referidor WHERE email = $1", email)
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


def test_programas_sin_nada_en_revision_y_activos():
    async def fn(pool, u, _aid):
        vacio = await resumen(user=u, pool=pool)
        await pool.execute(
            "INSERT INTO aplicacion_referidor (tipo, nombre, email) VALUES ('embajador', 'Test', $1)", u["email"])
        espera = await resumen(user=u, pool=pool)
        barrio = await pool.fetchrow("SELECT id, nombre FROM raw.barrios ORDER BY id DESC LIMIT 1")
        await pool.execute(
            "INSERT INTO embajadores (usuario_id, barrio_id, codigo, activo) VALUES ($1, $2, $3, false)",
            u["id"], barrio["id"] if barrio else None, f"e{u['id']}")
        await pool.execute(
            "INSERT INTO afiliados (usuario_id, codigo_referido, activo) VALUES ($1, $2, true)", u["id"], f"a{u['id']}")
        return vacio, espera, await resumen(user=u, pool=pool), barrio
    vacio, espera, activo, barrio = asyncio.run(_con_usuario(fn, agente=False))
    assert vacio["embajador"] is None and vacio["afiliado"] is None
    assert espera["embajador"]["estado"] == "en_revision" and espera["afiliado"] is None
    assert activo["embajador"] == {"estado": "pausado", "barrio": barrio["nombre"] if barrio else None}
    assert activo["afiliado"]["estado"] == "activo"


@pytest.mark.parametrize("agente", [True, False])
def test_como_dueno_no_cuenta_los_que_lleva_como_agente(agente):
    async def fn(pool, u, aid):
        oid = await pool.fetchval(
            "INSERT INTO owner (usuario_id, email, nombre, telefono) VALUES ($1, $2, 'Test', '3000000000') RETURNING id", u["id"], u["email"])
        for agent_id in {None, aid}:
            await pool.execute(
                "INSERT INTO listing (slug, geom, operacion, precio, tipo_inmueble, owner_id, agent_id) VALUES "
                "($1, ST_SetSRID(ST_MakePoint(-75.57, 6.21), 4326), 'venta', 1, 'apartamento', $2, $3::uuid)",
                f"test-res-{uuid.uuid4().hex[:10]}", oid, agent_id)
        return await resumen(user=u, pool=pool)
    r = asyncio.run(_con_usuario(fn, agente=agente))
    # Los números del agente y los del propietario nunca se suman.
    assert r["inmuebles"]["total"] == (1 if agente else 0) and r["inmuebles"]["como_dueno"] == 1
    assert r["propietario"]["inmuebles"]["total"] == 1 and r["propietario"]["inmuebles"]["contactos_30d"] == 0


def test_perfil_profesional_del_agente_se_guarda_y_se_lee():
    async def fn(pool, u, _aid):
        await editar_perfil(PerfilPatchRequest(
            titulo="Asesora", anios_experiencia=7, idiomas=["Español", "Inglés"],
            especialidades=["venta", "inventada"]), user=u, pool=pool)
        return await perfil(user=u, pool=pool)
    r = asyncio.run(_con_usuario(fn))
    assert (r["titulo"], r["anios_experiencia"]) == ("Asesora", 7)
    assert r["idiomas"] == ["Español", "Inglés"] and r["especialidades"] == ["venta"]
