"""Descubre: qué ve un consumidor, qué guarda, y qué maneja el dueño de un negocio."""
from datetime import date, timedelta

import pytest

pytestmark = [pytest.mark.require_db, pytest.mark.asyncio]

ADMIN, DUENO, OTRO = "dsc-admin@example.com", "dsc-dueno@example.com", "dsc-otro@example.com"
API = "/api/v1"


@pytest.fixture(autouse=True)
def _admin(monkeypatch):
    import api.routers.admin as admin_mod
    monkeypatch.setattr(admin_mod, "ADMIN_EMAIL", ADMIN)
    monkeypatch.setenv("ADMIN_EMAIL", ADMIN)


def _h(uid):
    from api.routers.auth import _make_token
    return {"Authorization": f"Bearer {_make_token(uid)}"}


async def _setup(cupos=1):
    from api.db import get_pool
    pool = get_pool()
    await pool.execute("DELETE FROM public.throttle_hits")
    await pool.execute("DELETE FROM public.deals WHERE tienda_id IN (SELECT id FROM tiendas WHERE nombre LIKE 'DSC %')")
    await pool.execute("DELETE FROM suscripciones_negocio WHERE tienda_id IN (SELECT id FROM tiendas WHERE nombre LIKE 'DSC %')")
    await pool.execute("DELETE FROM public.tiendas WHERE nombre LIKE 'DSC %'")
    await pool.execute("DELETE FROM public.eventos WHERE titulo LIKE 'DSC %'")
    await pool.execute("DELETE FROM public.embajadores WHERE codigo = 'dsc-emb'")
    await pool.execute("DELETE FROM public.usuarios WHERE email = ANY($1)", [ADMIN, DUENO, OTRO])
    h = {}
    ids = {}
    for e in (ADMIN, DUENO, OTRO):
        ids[e] = await pool.fetchval(
            "INSERT INTO usuarios (email, password_hash, email_verificado) VALUES ($1,'x',TRUE) RETURNING id", e)
        h[e] = _h(ids[e])
    cafe = await pool.fetchval(
        "INSERT INTO tiendas (nombre, categoria, telefono, subido_por, activo, en_descubre) "
        "VALUES ('DSC Café', 'cafes', '3001234567', $1, TRUE, TRUE) RETURNING id", ids[DUENO])
    plan = await pool.fetchval("SELECT id FROM planes_negocio WHERE tipo::text = 'deal'")
    if plan is None:
        plan = await pool.fetchval("INSERT INTO planes_negocio (nombre, tipo, precio_usd) VALUES ('Deal','deal',29) RETURNING id")
    for _ in range(cupos):
        await pool.execute("INSERT INTO suscripciones_negocio (tienda_id, plan_id, estado, fecha_inicio, fecha_fin) "
                           "VALUES ($1, $2, 'activo', CURRENT_DATE, CURRENT_DATE + 30)", cafe, plan)
    return pool, h, ids, cafe


async def _ids(client, **params):
    r = await client.get(f"{API}/descubre/negocios", params={"limit": 48, "q": "DSC", **params})
    assert r.status_code == 200, r.text
    return {n["nombre"] for n in r.json()["negocios"]}


OFERTA = {"tipo": "2x1", "descripcion": "Dos capuchinos por uno", "codigo": "capu21"}


async def test_descubre_solo_muestra_lo_encendido_y_no_toca_local_business(client):
    pool, h, _, cafe = await _setup()
    await pool.execute("INSERT INTO tiendas (nombre, categoria, telefono, activo) VALUES ('DSC Importado','bares','1',TRUE)")
    await pool.execute("INSERT INTO tiendas (nombre, categoria, telefono, activo) VALUES ('DSC Plomero','plomeria','1',TRUE)")
    assert await _ids(client, modo="visita") == {"DSC Café"}
    assert await _ids(client, modo="residente") == {"DSC Café", "DSC Plomero"}
    assert await _ids(client, modo="visita", grupo="comer") == set()
    assert await _ids(client, modo="visita", grupo="no-existe") == set()
    imp = await pool.fetchval("SELECT id FROM tiendas WHERE nombre = 'DSC Importado'")
    r = await client.post(f"{API}/admin/descubre/negocios", json={"ids": [imp], "mostrar": True}, headers=h[OTRO])
    assert r.status_code in (401, 403)
    r = await client.post(f"{API}/admin/descubre/negocios", json={"ids": [imp], "mostrar": True}, headers=h[ADMIN])
    assert r.json() == {"cambiados": 1}
    assert await _ids(client, modo="visita") == {"DSC Café", "DSC Importado"}
    pub = await client.get(f"{API}/comunidad/todos/tiendas", params={"limit": 500})
    assert not {"DSC Café", "DSC Importado"} & {t["nombre"] for t in pub.json()["tiendas"]}


async def test_negocio_de_consumo_se_registra_y_sale_al_aprobarlo(client):
    pool, h, _, _ = await _setup()
    barrio = await pool.fetchval("SELECT id FROM raw.barrios WHERE geometry IS NOT NULL ORDER BY id LIMIT 1")
    r = await client.post(f"{API}/business/mi-negocio", headers=h[OTRO],
                          json={"nombre": "DSC Bar", "categoria": "bares", "barrio_id": barrio, "telefono": "3001234567"})
    assert r.status_code == 201, r.text
    assert "DSC Bar" not in await _ids(client)
    assert (await client.post(f"{API}/admin/tiendas/{r.json()['id']}/aprobar", headers=h[ADMIN])).status_code == 200
    assert "DSC Bar" in await _ids(client)


async def test_oferta_ciclo_completo_codigo_privado_y_un_cupo(client):
    pool, h, _, cafe = await _setup()
    base = f"{API}/business/mi-negocio/{cafe}/ofertas"
    assert (await client.post(base, json=OFERTA, headers=h[OTRO])).status_code == 404   # no es suyo
    assert (await client.post(base, json={**OFERTA, "descripcion": "<b>hola amigos</b>"}, headers=h[DUENO])).status_code == 422
    r = await client.post(base, json=OFERTA, headers=h[DUENO])
    assert r.status_code == 201, r.text
    oid = r.json()["id"]
    assert (await client.post(base, json=OFERTA, headers=h[DUENO])).status_code == 402  # el cupo está ocupado

    async def publicas():
        return {o["id"]: o for o in (await client.get(f"{API}/descubre/ofertas", params={"limit": 48})).json()}
    assert oid not in await publicas()
    assert (await client.put(f"{API}/cuenta/guardados/oferta/{oid}", headers=h[OTRO])).status_code == 404
    assert oid in {o["id"] for o in (await client.get(f"{API}/admin/ofertas/pendientes", headers=h[ADMIN])).json()}
    assert (await client.post(f"{API}/admin/ofertas/{oid}/aprobar", headers=h[DUENO])).status_code in (401, 403)
    assert (await client.post(f"{API}/admin/ofertas/{oid}/aprobar", headers=h[ADMIN])).status_code == 200
    pub = (await publicas())[oid]
    assert pub["tiene_codigo"] is True and "CAPU21" not in str(pub)

    assert (await client.post(f"{API}/cuenta/guardados/oferta/{oid}/usar", headers=h[OTRO])).status_code == 404
    assert (await client.put(f"{API}/cuenta/guardados/oferta/{oid}", headers=h[OTRO])).status_code == 200
    g = (await client.get(f"{API}/cuenta/guardados", headers=h[OTRO])).json()
    assert g[0]["datos"]["codigo"] == "CAPU21" and g[0]["datos"]["vigente"] is True
    assert (await client.post(f"{API}/cuenta/guardados/oferta/{oid}/usar", headers=h[OTRO])).status_code == 200
    m = (await client.get(base, headers=h[DUENO])).json()
    assert (m["cupos"], m["libres"], m["ofertas"][0]["guardadas"], m["ofertas"][0]["usadas"]) == (1, 0, 1, 1)
    assert m["ofertas"][0]["estado"] == "publicada"

    assert (await client.post(f"{base}/{oid}/retirar", headers=h[DUENO])).status_code == 200
    assert oid not in await publicas()
    g = (await client.get(f"{API}/cuenta/guardados", headers=h[OTRO])).json()
    assert g[0]["datos"]["vigente"] is False and g[0]["datos"]["codigo"] is None
    assert (await client.get(base, headers=h[DUENO])).json()["libres"] == 1


async def test_oferta_programada_o_con_cupo_vencido_no_se_ve(client):
    pool, h, _, cafe = await _setup(cupos=2)
    base = f"{API}/business/mi-negocio/{cafe}/ofertas"
    manana = (date.today() + timedelta(days=2)).isoformat()
    a = (await client.post(base, json={**OFERTA, "fecha_inicio": manana}, headers=h[DUENO])).json()["id"]
    b = (await client.post(base, json=OFERTA, headers=h[DUENO])).json()["id"]
    for o in (a, b):
        assert (await client.post(f"{API}/admin/ofertas/{o}/aprobar", headers=h[ADMIN])).status_code == 200

    async def vistas():
        d = {o["id"] for o in (await client.get(f"{API}/descubre/ofertas", params={"limit": 48})).json()}
        inicio = {o["id"] for o in (await client.get(f"{API}/business/deals")).json()["deals"]}
        return a in d or a in inicio, b in d
    assert await vistas() == (False, True)
    estados = {o["id"]: o["estado"] for o in (await client.get(base, headers=h[DUENO])).json()["ofertas"]}
    assert estados[a] == "programada"
    await pool.execute("UPDATE suscripciones_negocio SET fecha_fin = CURRENT_DATE - 3 WHERE tienda_id = $1", cafe)
    assert await vistas() == (False, False)


async def test_ficha_contacto_ya_y_lo_demas_con_revision(client):
    pool, h, _, cafe = await _setup()
    url = f"{API}/business/mi-negocio/{cafe}"
    ficha = {"nombre": "DSC Café Nuevo", "telefono": "3009999999", "descripcion": "Café de origen"}
    assert (await client.patch(url, json=ficha, headers=h[OTRO])).status_code == 404
    assert (await client.patch(url, json={"nombre": "DSC Café"}, headers=h[DUENO])).status_code == 422  # sin contacto
    r = await client.patch(url, json=ficha, headers=h[DUENO])
    assert r.json()["en_revision"] is True
    t = await pool.fetchrow("SELECT nombre, telefono, activo FROM tiendas WHERE id = $1", cafe)
    assert (t["nombre"], t["telefono"], t["activo"]) == ("DSC Café", "3009999999", True)
    pend = [f for f in (await client.get(f"{API}/admin/fichas/pendientes", headers=h[ADMIN])).json() if f["id"] == cafe][0]
    assert {c["campo"] for c in pend["cambios"]} == {"nombre", "descripcion"}
    # El dueño cambia algo después de que el equipo abrió la cola: no se aprueba a ciegas.
    await client.patch(url, json={**ficha, "nombre": "DSC Otro"}, headers=h[DUENO])
    ap = f"{API}/admin/fichas/{cafe}/aprobar"
    assert (await client.post(ap, json={"version": pend["version"]}, headers=h[ADMIN])).status_code == 409
    pend = [f for f in (await client.get(f"{API}/admin/fichas/pendientes", headers=h[ADMIN])).json() if f["id"] == cafe][0]
    assert (await client.post(ap, json={"version": pend["version"]}, headers=h[ADMIN])).status_code == 200
    assert await pool.fetchval("SELECT nombre FROM tiendas WHERE id = $1", cafe) == "DSC Otro"


async def test_ficha_rechazada_se_corrige_y_vuelve_a_la_cola_pero_la_apagada_no(client):
    pool, h, _, cafe = await _setup()
    url = f"{API}/business/mi-negocio/{cafe}"
    ficha = {"nombre": "DSC Café B", "telefono": "3001112222"}
    await pool.execute("UPDATE tiendas SET activo = FALSE, rechazado_at = NOW(), motivo_rechazo = 'x' WHERE id = $1", cafe)
    assert (await client.patch(url, json=ficha, headers=h[DUENO])).status_code == 200
    assert await pool.fetchval("SELECT rechazado_at IS NULL AND NOT activo FROM tiendas WHERE id = $1", cafe)
    await pool.execute("UPDATE tiendas SET apagado_at = NOW() WHERE id = $1", cafe)
    assert (await client.patch(url, json=ficha, headers=h[DUENO])).status_code == 409


async def test_guardados_y_preferencias_son_de_cada_quien(client):
    pool, h, _, cafe = await _setup()
    g = f"{API}/cuenta/guardados/negocio/{cafe}"
    assert (await client.put(g)).status_code == 401
    assert (await client.put(g, json={"fecha_plan": "2027-01-05"}, headers=h[OTRO])).json()["fecha_plan"] == "2027-01-05"
    assert (await client.get(f"{API}/cuenta/guardados", headers=h[DUENO])).json() == []
    assert (await client.delete(g, headers=h[DUENO])).status_code == 204
    assert len((await client.get(f"{API}/cuenta/guardados", headers=h[OTRO])).json()) == 1
    await pool.execute("UPDATE tiendas SET activo = FALSE WHERE id = $1", cafe)
    assert (await client.get(f"{API}/cuenta/guardados", headers=h[OTRO])).json() == []
    p = f"{API}/cuenta/preferencias"
    assert (await client.get(p, headers=h[OTRO])).json() is None
    malo = {"modo": "visita", "viaje_desde": "2027-01-10", "viaje_hasta": "2027-01-05"}
    assert (await client.put(p, json=malo, headers=h[OTRO])).status_code == 422
    assert (await client.put(p, json={**malo, "viaje_hasta": "2027-01-12"}, headers=h[OTRO])).status_code == 200
    assert (await client.get(p, headers=h[OTRO])).json()["viaje_hasta"] == "2027-01-12"


async def test_mis_eventos_editar_vuelve_a_revision_y_cancelar_lo_baja(client):
    pool, h, ids, _ = await _setup()
    ev = await pool.fetchval("INSERT INTO eventos (titulo, fecha_inicio, gratuito, fuente, subido_por, activo) "
                             "VALUES ('DSC Feria', '2027-02-01 10:00', TRUE, 'interno', $1, TRUE) RETURNING id", ids[DUENO])
    url = f"{API}/cuenta/eventos/{ev}"
    cuerpo = {"titulo": "DSC Feria 2", "fecha_inicio": "2027-02-02T11:00:00"}
    assert (await client.patch(url, json=cuerpo, headers=h[OTRO])).status_code == 404
    assert (await client.patch(url, json=cuerpo, headers=h[DUENO])).json()["estado"] == "en_revision"
    assert (await client.get(f"{API}/cuenta/eventos", headers=h[DUENO])).json()[0]["estado"] == "en_revision"
    assert (await client.post(f"{url}/cancelar", headers=h[OTRO])).status_code == 404
    assert (await client.post(f"{url}/cancelar", headers=h[DUENO])).status_code == 200
    assert (await client.patch(url, json=cuerpo, headers=h[DUENO])).status_code == 404


async def test_visitas_y_articulos_responden_sin_datos_ajenos(client):
    pool, h, ids, _ = await _setup()
    for ruta in ("visitas", "visitas-recibidas", "articulos"):
        r = await client.get(f"{API}/cuenta/{ruta}", headers=h[OTRO])
        assert (r.status_code, r.json()) == (200, []), ruta
        assert (await client.get(f"{API}/cuenta/{ruta}")).status_code == 401
    await pool.execute("INSERT INTO comunidad_post (autor_nombre, autor_email, titulo, cuerpo, estado) "
                       "VALUES ('x', $1, 'DSC post', 'cuerpo de prueba', 'pendiente')", OTRO)
    try:
        assert len((await client.get(f"{API}/cuenta/articulos", headers=h[OTRO])).json()) == 1
        await pool.execute("UPDATE usuarios SET email_verificado = FALSE WHERE id = $1", ids[OTRO])
        assert (await client.get(f"{API}/cuenta/articulos", headers=h[OTRO])).json() == []
    finally:
        await pool.execute("DELETE FROM comunidad_post WHERE titulo = 'DSC post'")


async def test_no_se_aprueba_lo_que_cambio_mientras_se_revisaba(client):
    """El dueño cambia el negocio o el evento con la revisión abierta: aprobar la versión vieja da 409."""
    pool, h, ids, cafe = await _setup()
    await pool.execute("UPDATE tiendas SET activo = FALSE, updated_at = NOW() - INTERVAL '1 hour' WHERE id = $1", cafe)
    ev = await pool.fetchval("INSERT INTO eventos (titulo, fecha_inicio, gratuito, fuente, subido_por, activo, updated_at) "
                             "VALUES ('DSC Feria', '2027-02-01 10:00', TRUE, 'interno', $1, FALSE, NOW() - INTERVAL '1 hour') RETURNING id",
                             ids[DUENO])
    casos = (("tiendas", cafe, f"{API}/business/mi-negocio/{cafe}", {"nombre": "DSC Otro", "telefono": "3001234567"}),
             ("eventos", ev, f"{API}/cuenta/eventos/{ev}", {"titulo": "DSC Otra", "fecha_inicio": "2027-02-02T11:00:00"}))
    for tabla, id_, editar, cambio in casos:
        async def version():
            r = await client.get(f"{API}/admin/{tabla}/pendientes", headers=h[ADMIN])
            return next(x["version"] for x in r.json() if x["id"] == id_)
        vieja = await version()
        assert (await client.patch(editar, json=cambio, headers=h[DUENO])).status_code == 200
        aprobar = f"{API}/admin/{tabla}/{id_}/aprobar"
        assert (await client.post(aprobar, json={"version": vieja}, headers=h[ADMIN])).status_code == 409, tabla
        assert not await pool.fetchval(f"SELECT activo FROM {tabla} WHERE id = $1", id_)
        r = await client.post(aprobar, json={"version": await version()}, headers=h[ADMIN])
        assert r.status_code == 200, r.text


async def test_evento_cancelado_por_su_organizador_no_lo_enciende_el_equipo(client):
    pool, h, ids, _ = await _setup()
    ev = await pool.fetchval("INSERT INTO eventos (titulo, fecha_inicio, gratuito, fuente, subido_por, activo) "
                             "VALUES ('DSC Feria', '2027-02-01 10:00', TRUE, 'interno', $1, FALSE) RETURNING id", ids[DUENO])
    assert (await client.post(f"{API}/cuenta/eventos/{ev}/cancelar", headers=h[DUENO])).status_code == 200
    r = await client.get(f"{API}/admin/eventos", params={"estado": "apagados"}, headers=h[ADMIN])
    assert ev not in {e["id"] for e in r.json()["eventos"]}
    assert (await client.post(f"{API}/admin/eventos/{ev}/encender", headers=h[ADMIN])).status_code == 404


async def test_oferta_vencida_o_fuera_de_su_cupo_no_se_aprueba(client):
    pool, h, _, cafe = await _setup()
    url = f"{API}/business/mi-negocio/{cafe}/ofertas"
    lejos = (date.today() + timedelta(days=60)).isoformat()
    assert (await client.post(url, json={**OFERTA, "fecha_inicio": lejos}, headers=h[DUENO])).status_code == 422
    of = (await client.post(url, json=OFERTA, headers=h[DUENO])).json()["id"]
    cola = lambda: client.get(f"{API}/admin/ofertas/pendientes", headers=h[ADMIN])  # noqa: E731
    assert of in {o["id"] for o in (await cola()).json()}
    await pool.execute("UPDATE deals SET fecha_fin = CURRENT_DATE - 2 WHERE id = $1", of)
    assert of not in {o["id"] for o in (await cola()).json()}
    assert (await client.post(f"{API}/admin/ofertas/{of}/aprobar", headers=h[ADMIN])).status_code == 404


async def test_el_plan_sigue_al_evento_si_cambia_de_fecha_y_business_deals_respeta_el_cupo(client):
    pool, h, ids, cafe = await _setup()
    ev = await pool.fetchval("INSERT INTO eventos (titulo, fecha_inicio, gratuito, fuente, subido_por, activo) "
                             "VALUES ('DSC Feria', '2027-02-01 10:00', TRUE, 'interno', $1, TRUE) RETURNING id", ids[DUENO])
    assert (await client.put(f"{API}/cuenta/guardados/evento/{ev}", json={}, headers=h[OTRO])).status_code == 200
    await pool.execute("UPDATE eventos SET fecha_inicio = '2027-02-05 10:00' WHERE id = $1", ev)
    g = (await client.get(f"{API}/cuenta/guardados", headers=h[OTRO])).json()
    assert [x["fecha_plan"] for x in g] == ["2027-02-05"]

    of = (await client.post(f"{API}/business/mi-negocio/{cafe}/ofertas", json=OFERTA, headers=h[DUENO])).json()["id"]
    assert (await client.post(f"{API}/admin/ofertas/{of}/aprobar", headers=h[ADMIN])).status_code == 200
    from api.utils.negocios import SQL_OFERTA_VIGENTE
    vigente = f"SELECT 1 FROM deals d JOIN tiendas t ON t.id = d.tienda_id WHERE d.id = $1 AND {SQL_OFERTA_VIGENTE}"
    assert await pool.fetchval(vigente, of)
    r = await client.get(f"{API}/business/deals")
    assert r.status_code == 200, r.text
    await pool.execute("UPDATE suscripciones_negocio SET estado = 'cancelado' WHERE tienda_id = $1", cafe)
    assert not await pool.fetchval(vigente, of)
    r = await client.get(f"{API}/business/deals")
    assert of not in {d["id"] for d in r.json()["deals"]}


async def test_aprobar_un_negocio_sin_categoria_no_falla(client):
    pool, h, _, cafe = await _setup()
    await pool.execute("UPDATE tiendas SET activo = FALSE, en_descubre = FALSE, categoria = NULL WHERE id = $1", cafe)
    r = await client.post(f"{API}/admin/tiendas/{cafe}/aprobar", headers=h[ADMIN])
    assert r.status_code == 200, r.text
    assert await pool.fetchval("SELECT activo AND NOT en_descubre FROM tiendas WHERE id = $1", cafe)


# ── Conexiones entre perfiles (0190) ──────────────────────────────────────────

async def _oferta_publicada(client, h, cafe):
    o = (await client.post(f"{API}/business/mi-negocio/{cafe}/ofertas", json=OFERTA, headers=h[DUENO])).json()["id"]
    assert (await client.post(f"{API}/admin/ofertas/{o}/aprobar", headers=h[ADMIN])).status_code == 200
    return o


async def _cupon(client, h, o):
    g = (await client.get(f"{API}/cuenta/guardados", headers=h[OTRO])).json()
    return next(x["datos"] for x in g if x["tipo"] == "oferta" and x["id"] == o)


async def test_cupon_lo_valida_solo_el_dueno_y_una_vez(client):
    _, h, _, cafe = await _setup()
    o = await _oferta_publicada(client, h, cafe)
    await client.put(f"{API}/cuenta/guardados/oferta/{o}", json={}, headers=h[OTRO])
    cod = (await _cupon(client, h, o))["cupon"]
    assert len(cod) == 8
    assert (await client.get(f"{API}/business/cupones/{cod}")).status_code == 401
    assert (await client.post(f"{API}/business/cupones/{cod}/validar", headers=h[OTRO])).status_code == 404
    r = await client.get(f"{API}/business/cupones/{cod.lower()}", headers=h[DUENO])
    assert r.json()["negocio"] == "DSC Café" and r.json()["validado_at"] is None and "usuario_id" not in r.json()
    assert (await client.post(f"{API}/business/cupones/{cod}/validar", headers=h[DUENO])).status_code == 200
    assert (await client.post(f"{API}/business/cupones/{cod}/validar", headers=h[DUENO])).status_code == 409
    # Quitar y volver a guardar no entrega otro cupón.
    await client.delete(f"{API}/cuenta/guardados/oferta/{o}", headers=h[OTRO])
    await client.put(f"{API}/cuenta/guardados/oferta/{o}", json={}, headers=h[OTRO])
    d = await _cupon(client, h, o)
    assert d["cupon"] == cod and d["validado_at"]
    m = (await client.get(f"{API}/business/mi-negocio/{cafe}/ofertas", headers=h[DUENO])).json()["ofertas"][0]
    assert m["canjeadas"] == 1


async def test_cupon_de_oferta_retirada_no_se_valida(client):
    pool, h, _, cafe = await _setup()
    o = await _oferta_publicada(client, h, cafe)
    await client.put(f"{API}/cuenta/guardados/oferta/{o}", json={}, headers=h[OTRO])
    cod = (await _cupon(client, h, o))["cupon"]
    await client.post(f"{API}/business/mi-negocio/{cafe}/ofertas/{o}/retirar", headers=h[DUENO])
    assert (await client.post(f"{API}/business/cupones/{cod}/validar", headers=h[DUENO])).status_code == 409


async def test_seguir_avisa_una_vez_de_la_oferta(client):
    pool, h, ids, cafe = await _setup()
    b = await pool.fetchval("SELECT min(id) FROM raw.barrios")
    await pool.execute("UPDATE tiendas SET barrio_id = $2 WHERE id = $1", cafe, b)
    for tipo, i in (("negocio", cafe), ("barrio", b)):
        assert (await client.put(f"{API}/cuenta/seguidos/{tipo}/{i}", headers=h[OTRO])).status_code == 200
    assert (await client.put(f"{API}/cuenta/seguidos/negocio/999999999", headers=h[OTRO])).status_code == 404
    await _oferta_publicada(client, h, cafe)
    n = await pool.fetch("SELECT titulo, url FROM notificacion WHERE usuario_id = $1 AND tipo = 'seguido'", ids[OTRO])
    assert [tuple(x) for x in n] == [("2x1 en DSC Café", f"/negocio/{cafe}")]
    assert await pool.fetchval("SELECT count(*) FROM notificacion WHERE usuario_id = $1 AND tipo = 'oferta'", ids[DUENO]) == 1


async def test_pagina_de_negocio_y_orden_por_cercania(client):
    pool, h, _, cafe = await _setup()
    lejos = await pool.fetchval("INSERT INTO tiendas (nombre, categoria, telefono, activo, en_descubre, lat, lon) "
                                "VALUES ('DSC Lejos','cafes','1',TRUE,TRUE,6.34,-75.55) RETURNING id")
    r = await client.put(f"{API}/business/mi-negocio/{cafe}/ubicacion", json={"lat": 6.2442, "lon": -75.5896}, headers=h[DUENO])
    assert r.status_code == 200
    assert (await client.put(f"{API}/business/mi-negocio/{cafe}/ubicacion", json={"lat": 40, "lon": -3}, headers=h[DUENO])).status_code == 422
    assert (await client.put(f"{API}/business/mi-negocio/{cafe}/ubicacion", json={"lat": 6.2, "lon": -75.5}, headers=h[OTRO])).status_code == 404
    r = await client.get(f"{API}/descubre/negocios", params={"q": "DSC", "lat": 6.244, "lon": -75.589})
    assert [n["nombre"] for n in r.json()["negocios"]] == ["DSC Café", "DSC Lejos"]
    o = await _oferta_publicada(client, h, cafe)
    p = (await client.get(f"{API}/descubre/negocios/{cafe}")).json()
    assert p["ofertas"] == 1 and p["lista_ofertas"][0]["id"] == o and p["ubicacion_aprox"] is False
    await pool.execute("UPDATE tiendas SET en_descubre = FALSE WHERE id = $1", lejos)
    assert (await client.get(f"{API}/descubre/negocios/{lejos}")).status_code == 404


async def test_reel_pasa_por_el_equipo(client):
    pool, h, ids, cafe = await _setup()
    await pool.execute("DELETE FROM reels WHERE video_id = 'aqz-KE-bpKQ'")
    malo = {"url": "https://evil.example/video/1", "titulo": "Nada"}
    assert (await client.post(f"{API}/cuenta/reels", json=malo, headers=h[OTRO])).status_code == 422
    body = {"url": "https://youtube.com/shorts/aqz-KE-bpKQ?si=x", "titulo": "Una tarde en Laureles", "tienda_id": cafe}
    r = await client.post(f"{API}/cuenta/reels", json=body, headers=h[OTRO])
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert (await client.post(f"{API}/cuenta/reels", json=body, headers=h[DUENO])).status_code == 409
    ver = lambda: client.get(f"{API}/descubre/reels", params={"tienda_id": cafe})  # noqa: E731
    assert (await ver()).json() == []
    assert (await client.post(f"{API}/admin/reels/{rid}/aprobar", headers=h[OTRO])).status_code in (401, 403)
    assert (await client.post(f"{API}/admin/reels/{rid}/aprobar", headers=h[ADMIN])).status_code == 200
    v = (await ver()).json()
    assert v[0]["video_id"] == "aqz-KE-bpKQ" and v[0]["negocio"] == "DSC Café" and v[0]["embajador"] is None
    await client.delete(f"{API}/cuenta/reels/{rid}", headers=h[DUENO])
    assert len((await ver()).json()) == 1
    await client.delete(f"{API}/cuenta/reels/{rid}", headers=h[OTRO])
    assert (await ver()).json() == []


async def test_prospectos_solo_del_barrio_del_embajador(client):
    pool, h, ids, _ = await _setup()
    assert (await client.get(f"{API}/embajadores/panel/prospectos", headers=h[OTRO])).status_code == 404
    b = await pool.fetchval("SELECT b.id FROM raw.barrios b WHERE NOT EXISTS (SELECT 1 FROM embajadores e WHERE e.barrio_id = b.id) ORDER BY b.id LIMIT 1")
    await pool.execute("INSERT INTO embajadores (usuario_id, barrio_id, codigo, activo) VALUES ($1, $2, 'dsc-emb', TRUE)", ids[OTRO], b)
    mio = await pool.fetchval("INSERT INTO tiendas (nombre, categoria, telefono, activo, barrio_id) VALUES ('DSC Prospecto','bares','1',TRUE,$1) RETURNING id", b)
    ajeno = await pool.fetchval("INSERT INTO tiendas (nombre, categoria, telefono, activo) VALUES ('DSC Ajeno','bares','1',TRUE) RETURNING id")
    u = f"{API}/embajadores/panel/prospectos"
    assert (await client.put(f"{u}/{ajeno}", json={"estado": "contactado"}, headers=h[OTRO])).status_code == 404
    assert (await client.put(f"{u}/{mio}", json={"estado": "interesado", "nota": "Volver el martes"}, headers=h[OTRO])).status_code == 200
    p = next(x for x in (await client.get(u, headers=h[OTRO])).json() if x["id"] == mio)
    assert p["estado"] == "interesado" and p["nota"] == "Volver el martes"
    await pool.execute("DELETE FROM embajadores WHERE codigo = 'dsc-emb'")


async def test_precio_zona_solo_para_el_dueno(client, monkeypatch):
    import api.routers.consumidor as mod
    pool, h, ids, _ = await _setup()

    async def estimador(barrio_id, **kw):
        return {"n": 12, "nivel": "barrio", "con_banda": True, "p25": 400, "p50": 500, "p75": 600, "interno": "no sale"}
    monkeypatch.setattr(mod, "get_barrio_estimador", estimador)
    await pool.execute("DELETE FROM listing WHERE slug = 'dsc-apto'")
    await pool.execute("DELETE FROM owner WHERE email = $1", DUENO)
    o = await pool.fetchval("INSERT INTO owner (usuario_id, nombre, email, telefono) VALUES ($1, 'DSC', $2, '3000000000') RETURNING id", ids[DUENO], DUENO)
    barrio = await pool.fetchval(
        "SELECT nombre FROM raw.barrios GROUP BY nombre HAVING count(*) = 1 ORDER BY nombre LIMIT 1")
    if barrio is None:
        pytest.skip("la base de prueba no tiene barrios")
    lid = await pool.fetchval(
        "INSERT INTO listing (slug, owner_id, geom, barrio, operacion, precio, tipo_inmueble) "
        "VALUES ('dsc-apto', $1, ST_SetSRID(ST_MakePoint(-70, 1), 4326), $2, 'venta', 550, 'apartamento') RETURNING id::text", o, barrio)
    try:
        r = await client.get(f"{API}/cuenta/precio-zona/{lid}", headers=h[DUENO])
        assert r.status_code == 200, r.text
        assert r.json() == {"precio": 550, "n": 12, "nivel": "barrio", "con_banda": True, "p25": 400, "p50": 500, "p75": 600}
        assert (await client.get(f"{API}/cuenta/precio-zona/{lid}", headers=h[OTRO])).status_code == 404
        assert (await client.get(f"{API}/cuenta/precio-zona/no-existe", headers=h[DUENO])).status_code == 404
    finally:
        await pool.execute("DELETE FROM listing WHERE slug = 'dsc-apto'")
        await pool.execute("DELETE FROM owner WHERE email = $1", DUENO)


async def test_oferta_de_negocio_apagado_no_se_ve_ni_se_guarda(client):
    pool, h, _, cafe = await _setup()
    o = await _oferta_publicada(client, h, cafe)
    cerca = {"lat": 6.2442, "lon": -75.5896, "limit": 48}
    assert o in [x["id"] for x in (await client.get(f"{API}/descubre/ofertas", params=cerca)).json()]
    await pool.execute("UPDATE tiendas SET en_descubre = FALSE WHERE id = $1", cafe)
    assert o not in [x["id"] for x in (await client.get(f"{API}/descubre/ofertas", params=cerca)).json()]
    assert (await client.put(f"{API}/cuenta/guardados/oferta/{o}", json={}, headers=h[OTRO])).status_code == 404


async def test_sin_cuenta_que_valide_no_hay_cupon(client):
    pool, h, _, cafe = await _setup()
    o = await _oferta_publicada(client, h, cafe)
    await pool.execute("UPDATE tiendas SET subido_por = NULL WHERE id = $1", cafe)
    assert (await client.put(f"{API}/cuenta/guardados/oferta/{o}", json={}, headers=h[OTRO])).status_code == 200
    assert await pool.fetchval("SELECT count(*) FROM cupones WHERE oferta_id = $1", o) == 0


async def test_oferta_programada_se_anuncia_el_dia_que_empieza(client):
    from api.services.seguidores_service import anunciar_programadas
    pool, h, ids, cafe = await _setup()
    assert (await client.put(f"{API}/cuenta/seguidos/negocio/{cafe}", headers=h[OTRO])).status_code == 200
    o = await _oferta_publicada(client, h, cafe)
    await pool.execute("DELETE FROM notificacion WHERE usuario_id = $1", ids[OTRO])
    contar = lambda: pool.fetchval("SELECT count(*) FROM notificacion WHERE usuario_id = $1 AND tipo = 'seguido'", ids[OTRO])  # noqa: E731
    await pool.execute("UPDATE deals SET fecha_inicio = (now() AT TIME ZONE 'America/Bogota')::date + 1, aprobado_at = now() - interval '3 days' WHERE id = $1", o)
    await anunciar_programadas(pool)
    assert await contar() == 0
    await pool.execute("UPDATE deals SET fecha_inicio = (now() AT TIME ZONE 'America/Bogota')::date WHERE id = $1", o)
    await anunciar_programadas(pool)
    await anunciar_programadas(pool)
    assert await contar() == 1


async def test_negocio_pausado_no_muestra_su_oferta_guardada_ni_deja_aprobar_ni_mover_el_pin(client):
    pool, h, _, cafe = await _setup(cupos=2)
    o = await _oferta_publicada(client, h, cafe)
    await client.put(f"{API}/cuenta/guardados/oferta/{o}", json={}, headers=h[OTRO])
    otra = (await client.post(f"{API}/business/mi-negocio/{cafe}/ofertas", json=OFERTA, headers=h[DUENO])).json()["id"]
    await pool.execute("UPDATE tiendas SET activo = FALSE, apagado_at = now() WHERE id = $1", cafe)
    assert (await client.get(f"{API}/cuenta/guardados", headers=h[OTRO])).json() == []
    assert (await client.post(f"{API}/admin/ofertas/{otra}/aprobar", headers=h[ADMIN])).status_code == 409
    assert (await client.put(f"{API}/business/mi-negocio/{cafe}/ubicacion", json={"lat": 6.2442, "lon": -75.5896}, headers=h[DUENO])).status_code == 409
    e = {x["id"]: x["estado"] for x in (await client.get(f"{API}/business/mi-negocio/{cafe}/ofertas", headers=h[DUENO])).json()["ofertas"]}
    assert e == {o: "pausada", otra: "en_revision"}


async def test_oferta_con_cupo_vencido_no_figura_publicada_para_el_dueno(client):
    pool, h, _, cafe = await _setup()
    await _oferta_publicada(client, h, cafe)
    await pool.execute("UPDATE suscripciones_negocio SET estado = 'cancelado' WHERE tienda_id = $1", cafe)
    r = (await client.get(f"{API}/business/mi-negocio/{cafe}/ofertas", headers=h[DUENO])).json()
    assert r["ofertas"][0]["estado"] == "terminada"


async def test_topes_cuentan_lo_visible_y_repetir_no_falla(client, monkeypatch):
    import api.routers.consumidor as mod
    pool, h, ids, cafe = await _setup()
    monkeypatch.setattr(mod, "MAX_GUARDADOS", 1)
    oculto = await pool.fetchval("INSERT INTO tiendas (nombre, categoria, telefono, activo) VALUES ('DSC Oculto','bares','1',FALSE) RETURNING id")
    await pool.execute("INSERT INTO guardados (usuario_id, tipo, ref_id) VALUES ($1, 'negocio', $2)", ids[OTRO], oculto)
    assert (await client.put(f"{API}/cuenta/guardados/negocio/{cafe}", json={}, headers=h[OTRO])).status_code == 200
    # 200 seguidos justos: volver a seguir uno que ya tiene no falla; uno nuevo sí.
    await pool.execute("WITH n AS (INSERT INTO tiendas (nombre, categoria, telefono, activo, en_descubre) SELECT 'DSC Relleno ' || i, 'bares', '1', TRUE, TRUE "
                       "FROM generate_series(1, 200) i RETURNING id) INSERT INTO seguidos (usuario_id, tipo, ref_id) SELECT $1, 'negocio', id FROM n", ids[OTRO])
    assert await pool.fetchval("SELECT count(*) FROM seguidos WHERE usuario_id = $1", ids[OTRO]) == 200
    b = await pool.fetchval("SELECT min(ref_id) FROM seguidos WHERE usuario_id = $1", ids[OTRO])
    assert (await client.put(f"{API}/cuenta/seguidos/negocio/{b}", headers=h[OTRO])).status_code == 200
    assert (await client.put(f"{API}/cuenta/seguidos/negocio/{cafe}", headers=h[OTRO])).status_code == 409


async def test_ubicacion_aproximada_no_gana_por_cercania(client):
    pool, *_ = await _setup()
    await pool.execute("INSERT INTO tiendas (nombre, categoria, telefono, activo, en_descubre, lat, lon, ubicacion_aprox) VALUES "
                       "('DSC Aprox','cafes','1',TRUE,TRUE,6.244,-75.589,TRUE), ('DSC Exacto','cafes','1',TRUE,TRUE,6.25,-75.58,FALSE)")
    r = await client.get(f"{API}/descubre/negocios", params={"q": "DSC", "lat": 6.244, "lon": -75.589})
    assert r.json()["negocios"][0]["nombre"] == "DSC Exacto"


async def test_no_se_avisa_una_oferta_que_ya_retiraron(client):
    from api.services.seguidores_service import anunciar_oferta
    pool, h, ids, cafe = await _setup()
    await client.put(f"{API}/cuenta/seguidos/negocio/{cafe}", headers=h[OTRO])
    o = (await client.post(f"{API}/business/mi-negocio/{cafe}/ofertas", json=OFERTA, headers=h[DUENO])).json()["id"]
    dato = {"oferta_id": o, "tipo_deal": "2x1", "nombre": "DSC Café", "id": cafe, "barrio_id": None, "subido_por": ids[DUENO]}
    assert await anunciar_oferta(pool, dato) == 0
    await client.post(f"{API}/admin/ofertas/{o}/aprobar", headers=h[ADMIN])
    assert await pool.fetchval("SELECT count(*) FROM notificacion WHERE usuario_id = $1 AND tipo = 'seguido'", ids[OTRO]) == 1


async def test_un_telefono_viejo_incompleto_no_bloquea_la_edicion(client):
    pool, h, _, cafe = await _setup()
    url = f"{API}/business/mi-negocio/{cafe}"
    await pool.execute("UPDATE tiendas SET telefono = '4441234', whatsapp = NULL WHERE id = $1", cafe)
    r = await client.patch(url, json={"nombre": "DSC Café", "telefono": "4441234", "descripcion": "Nueva"}, headers=h[DUENO])
    assert r.status_code == 200
    r = await client.patch(url, json={"nombre": "DSC Café", "telefono": "4441235"}, headers=h[DUENO])
    assert r.status_code == 422 and "10 dígitos" in r.json()["detail"]


async def test_primero_ordena_sin_filtrar_ofertas(client):
    await _setup()
    base = {d["id"] for d in (await client.get(f"{API}/business/deals")).json()["deals"]}
    r = await client.get(f"{API}/business/deals", params={"primero": 1})
    assert r.status_code == 200 and {d["id"] for d in r.json()["deals"]} == base


async def test_el_cupo_solo_vale_para_su_negocio_su_plan_y_sus_fechas(client):
    pool, h, ids, cafe = await _setup()
    url = f"{API}/business/mi-negocio/{cafe}/ofertas"
    # Un cupo que empieza dentro de un mes todavía no sirve.
    await pool.execute("UPDATE suscripciones_negocio SET fecha_inicio = CURRENT_DATE + 20 WHERE tienda_id = $1", cafe)
    assert (await client.post(url, json=OFERTA, headers=h[DUENO])).status_code == 402
    await pool.execute("UPDATE suscripciones_negocio SET fecha_inicio = CURRENT_DATE WHERE tienda_id = $1", cafe)
    lejos = (date.today() + timedelta(days=90)).isoformat()
    of = (await client.post(url, json={**OFERTA, "fecha_fin": lejos}, headers=h[DUENO])).json()["id"]
    assert (await client.post(f"{API}/admin/ofertas/{of}/aprobar", headers=h[ADMIN])).status_code == 200
    # Al público y al dueño se les dice hasta cuándo sirve de verdad: el fin del cupo pagado.
    fin = str(await pool.fetchval("SELECT fecha_fin FROM suscripciones_negocio WHERE tienda_id = $1", cafe))
    mio = (await client.get(url, headers=h[DUENO])).json()["ofertas"][0]
    assert (mio["fecha_fin"], mio["estado"]) == (fin, "publicada")
    pub = (await client.get(f"{API}/descubre/negocios/{cafe}")).json()
    assert fin in str(pub) and lejos not in str(pub)
    # El cupo de otro negocio no la sostiene.
    otro = await pool.fetchval("INSERT INTO tiendas (nombre, categoria, telefono, subido_por, activo, en_descubre) "
                               "VALUES ('DSC Otro', 'cafes', '3001234567', $1, TRUE, TRUE) RETURNING id", ids[DUENO])
    await pool.execute("UPDATE suscripciones_negocio SET tienda_id = $2 WHERE tienda_id = $1", cafe, otro)
    assert (await client.get(url, headers=h[DUENO])).json()["ofertas"][0]["estado"] == "terminada"
    assert of not in {d["id"] for d in (await client.get(f"{API}/business/deals")).json()["deals"]}


async def test_oferta_en_revision_sale_de_la_cola_si_se_vence_su_cupo(client):
    pool, h, _, cafe = await _setup()
    url = f"{API}/business/mi-negocio/{cafe}/ofertas"
    of = (await client.post(url, json=OFERTA, headers=h[DUENO])).json()["id"]
    await pool.execute("UPDATE suscripciones_negocio SET fecha_fin = CURRENT_DATE - 2 WHERE tienda_id = $1", cafe)
    assert of not in {o["id"] for o in (await client.get(f"{API}/admin/ofertas/pendientes", headers=h[ADMIN])).json()}
    assert (await client.get(url, headers=h[DUENO])).json()["ofertas"][0]["estado"] == "terminada"
