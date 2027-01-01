"""Hot Spots: lo pide el dueño con cupo pagado, lo aprueba el equipo y sale en Descubre."""
import pytest

from api.tests.test_descubre_consumidor import ADMIN, API, DUENO, OTRO, _admin, _setup  # noqa: F401

pytestmark = [pytest.mark.require_db, pytest.mark.asyncio]
CUERPO = {"categoria": "happy_hour", "descripcion": "Cócteles 2x1 de 5 a 7 p. m."}


async def _publicos(client):
    r = await client.get(f"{API}/descubre/hotspots")
    assert r.status_code == 200, r.text
    return {x["id"]: x for x in r.json()}


async def _cupo(pool, tienda):
    plan = await pool.fetchval("SELECT id FROM planes_negocio WHERE tipo::text = 'hotspot'")
    if plan is None:
        plan = await pool.fetchval("INSERT INTO planes_negocio (nombre, tipo, precio_usd) VALUES ('Hotspot','hotspot',29) RETURNING id")
    return await pool.fetchval("INSERT INTO suscripciones_negocio (tienda_id, plan_id, estado, fecha_inicio, fecha_fin) "
                               "VALUES ($1, $2, 'activo', CURRENT_DATE, CURRENT_DATE + 30) RETURNING id", tienda, plan)


async def test_ciclo_completo(client):
    pool, h, _, cafe = await _setup()
    base = f"{API}/business/mi-negocio/{cafe}/hotspots"
    assert (await client.post(base, json=CUERPO, headers=h[DUENO])).status_code == 402   # el cupo de Deal no sirve
    sus = await _cupo(pool, cafe)
    assert (await client.post(base, json=CUERPO, headers=h[OTRO])).status_code == 404
    assert (await client.post(base, json={**CUERPO, "categoria": "lo_que_sea"}, headers=h[DUENO])).status_code == 422
    assert (await client.post(base, json={**CUERPO, "descripcion": "<b>hola amigos</b>"}, headers=h[DUENO])).status_code == 422
    r = await client.post(base, json=CUERPO, headers=h[DUENO])
    assert r.status_code == 201, r.text
    hid = r.json()["id"]
    assert (await client.post(base, json={**CUERPO, "categoria": "musica_en_vivo"}, headers=h[DUENO])).status_code == 402
    assert hid not in await _publicos(client)
    assert hid in {x["id"] for x in (await client.get(f"{API}/admin/hotspots/pendientes", headers=h[ADMIN])).json()}
    assert (await client.post(f"{API}/admin/hotspots/{hid}/aprobar", headers=h[DUENO])).status_code in (401, 403)
    assert (await client.post(f"{API}/admin/hotspots/{hid}/aprobar", headers=h[ADMIN])).status_code == 200
    assert (await client.post(f"{API}/admin/hotspots/{hid}/aprobar", headers=h[ADMIN])).status_code == 404
    pub = (await _publicos(client))[hid]
    assert (pub["negocio"], pub["categoria"]) == ("DSC Café", "happy_hour")

    await _cupo(pool, cafe)   # segundo cupo: la misma categoría no se repite, otra sí
    assert (await client.post(base, json=CUERPO, headers=h[DUENO])).status_code == 409
    otro = (await client.post(base, json={**CUERPO, "categoria": "cafe_networking"}, headers=h[DUENO])).json()["id"]
    assert (await client.post(f"{API}/admin/hotspots/{otro}/rechazar", json={"motivo": "No hay wifi"}, headers=h[ADMIN])).status_code == 200
    mio = (await client.get(base, headers=h[DUENO])).json()
    assert (mio["cupos"], mio["libres"]) == (2, 1)
    assert {x["id"]: x["estado"] for x in mio["hotspots"]} == {hid: "publicado", otro: "rechazado"}

    await pool.execute("UPDATE suscripciones_negocio SET fecha_fin = CURRENT_DATE - 2 WHERE id = $1", sus)
    assert hid not in await _publicos(client)


async def test_retirar_libera_el_cupo_y_negocio_apagado_no_sale(client):
    pool, h, _, cafe = await _setup()
    await _cupo(pool, cafe)
    base = f"{API}/business/mi-negocio/{cafe}/hotspots"
    hid = (await client.post(base, json=CUERPO, headers=h[DUENO])).json()["id"]
    await client.post(f"{API}/admin/hotspots/{hid}/aprobar", headers=h[ADMIN])
    await pool.execute("UPDATE tiendas SET activo = FALSE WHERE id = $1", cafe)
    assert hid not in await _publicos(client)
    await pool.execute("UPDATE tiendas SET activo = TRUE WHERE id = $1", cafe)
    assert hid in await _publicos(client)
    assert (await client.post(f"{base}/{hid}/retirar", headers=h[OTRO])).status_code == 404
    assert (await client.post(f"{base}/{hid}/retirar", headers=h[DUENO])).status_code == 200
    assert hid not in await _publicos(client)
    assert (await client.get(base, headers=h[DUENO])).json()["libres"] == 1


async def test_plan_vencido_futuro_o_cambiado_no_sale_en_ninguna_lista(client):
    pool, h, _, cafe = await _setup()
    sus = await _cupo(pool, cafe)
    base = f"{API}/business/mi-negocio/{cafe}/hotspots"
    hid = (await client.post(base, json=CUERPO, headers=h[DUENO])).json()["id"]
    pend = lambda r: hid in {x["id"] for x in r.json()}  # noqa: E731
    await client.post(f"{API}/admin/hotspots/{hid}/aprobar", headers=h[ADMIN])
    ciudad = await pool.fetchval("SELECT ciudad_id FROM hotspots WHERE id = $1", hid)

    async def visto():
        r = await client.get(f"{API}/business/hotspots?ciudad_id={ciudad}")
        assert r.status_code == 200, r.text
        return hid in {x["id"] for x in r.json()["hotspots"]}, hid in await _publicos(client)

    assert await visto() == (True, True)
    for cambio in ("fecha_fin = CURRENT_DATE - 2", "fecha_fin = NULL, fecha_inicio = CURRENT_DATE + 2", "fecha_inicio = CURRENT_DATE, estado = 'cancelado'"):
        await pool.execute(f"UPDATE suscripciones_negocio SET {cambio} WHERE id = $1", sus)
        assert await visto() == (False, False), cambio
    await pool.execute("UPDATE suscripciones_negocio SET estado = 'activo' WHERE id = $1", sus)
    assert await visto() == (True, True)
    otro = await pool.fetchval("SELECT id FROM planes_negocio WHERE tipo::text <> 'hotspot' LIMIT 1")
    if otro:
        plan = await pool.fetchval("SELECT plan_id FROM suscripciones_negocio WHERE id = $1", sus)
        await pool.execute("UPDATE suscripciones_negocio SET plan_id = $2 WHERE id = $1", sus, otro)
        assert await visto() == (False, False)
        await pool.execute("UPDATE suscripciones_negocio SET plan_id = $2 WHERE id = $1", sus, plan)
    await pool.execute("UPDATE tiendas SET activo = FALSE WHERE id = $1", cafe)
    assert await visto() == (False, False)
    await pool.execute("UPDATE tiendas SET activo = TRUE WHERE id = $1", cafe)

    # Vencido: el dueño aún puede retirarlo, y lo pendiente sin plan no llega a la cola del equipo.
    await pool.execute("UPDATE suscripciones_negocio SET fecha_fin = CURRENT_DATE - 2 WHERE id = $1", sus)
    assert (await client.post(f"{base}/{hid}/retirar", headers=h[DUENO])).status_code == 200
    s2 = await _cupo(pool, cafe)
    hid = (await client.post(base, json=CUERPO, headers=h[DUENO])).json()["id"]
    assert pend(await client.get(f"{API}/admin/hotspots/pendientes", headers=h[ADMIN]))
    await pool.execute("UPDATE suscripciones_negocio SET fecha_fin = CURRENT_DATE - 2 WHERE id = $1", s2)
    assert not pend(await client.get(f"{API}/admin/hotspots/pendientes", headers=h[ADMIN]))
