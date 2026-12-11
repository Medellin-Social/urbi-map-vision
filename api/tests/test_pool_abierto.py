"""Pool de propietarios: formulario de acceso y flujo contactar → permiso → un solo realtor.

    pytest api/tests/test_pool_abierto.py                    # reglas puras
    pytest -m require_db api/tests/test_pool_abierto.py      # flujo HTTP + DB
"""
import asyncio
import json
import os
import uuid

import asyncpg
import pytest
import pytest_asyncio
from pydantic import ValidationError

from api.services import pool_abierto as pa

CONTACTO = {"urbanizacion_cerrada": False, "contacto_nombre": "Marta", "contacto_telefono": "300 123 4567",
            "contacto_relacion": "vecino", "horario": "Tardes", "indicaciones": "Timbre 2"}


# ── Reglas puras ──────────────────────────────────────────────────────────────

def test_llaves_en_porteria_no_pide_contacto_ni_guarda_terceros():
    a = pa.Acceso(urbanizacion_cerrada=True, llaves_porteria=True, contacto_nombre="X", contacto_telefono="3001234567")
    assert a.contacto_nombre is None and a.contacto_telefono is None


@pytest.mark.parametrize("datos", [
    {},                                                                    # sin responder
    {"urbanizacion_cerrada": False, "llaves_porteria": True},              # no hay portería
    {"urbanizacion_cerrada": False},                                       # falta quién abre
    {"urbanizacion_cerrada": True, "llaves_porteria": False},              # cerrada, sin llaves → contacto
    {**CONTACTO, "contacto_nombre": "  "},
    {**CONTACTO, "contacto_telefono": "123"},
])
def test_acceso_incompleto_se_rechaza(datos):
    with pytest.raises(ValidationError):
        pa.Acceso(**datos)


# ── Flujo completo ────────────────────────────────────────────────────────────

PREF = "pytest_pool_"
EMAILS = {k: f"{PREF}{k}@example.com" for k in ("owner", "ana", "beto", "carla", "fuera")}
DECL = {"en_propiedad_horizontal": False, "al_dia_predial": True, "tiene_hipoteca": False,
        "tiene_escritura": True, "servicios_al_dia": True, "notas_owner": "Nota privada"}


async def _limpiar(db):
    correos = list(EMAILS.values())
    ids = [r["id"] for r in await db.fetch(
        "SELECT l.id FROM listing l JOIN owner o ON o.id = l.owner_id JOIN usuarios u ON u.id = o.usuario_id "
        "WHERE u.email = ANY($1)", correos)]
    urls = [str(i) for i in ids]
    await db.execute("DELETE FROM visita_solicitud WHERE listing_url = ANY($1)", urls)
    await db.execute("DELETE FROM staging.stg_listings_unificado WHERE url = ANY($1)", urls)
    await db.execute("DELETE FROM propiedad_evento WHERE listing_id = ANY($1)", ids)
    await db.execute("DELETE FROM listing_moderacion WHERE listing_id = ANY($1)", ids)
    await db.execute("DELETE FROM intake WHERE listing_id = ANY($1)", ids)
    await db.execute("DELETE FROM listing WHERE id = ANY($1)", ids)
    await db.execute("DELETE FROM realtor_preferido_slot WHERE agent_id IN (SELECT id FROM agent WHERE email = ANY($1))", correos)
    await db.execute("DELETE FROM agent WHERE email = ANY($1)", correos)
    await db.execute("DELETE FROM owner WHERE usuario_id IN (SELECT id FROM usuarios WHERE email = ANY($1))", correos)
    await db.execute("DELETE FROM usuarios WHERE email = ANY($1)", correos)


@pytest_asyncio.fixture
async def db():
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    await _limpiar(conn)
    yield conn
    await _limpiar(conn)
    await conn.close()


@pytest_asyncio.fixture
async def mundo(client, db, monkeypatch):
    """Barrio sin realtors reales + Ana y Beto (comuna), Carla (barrio) y uno de otra zona."""
    from api.routers import listings_propios as LP
    from api.services.intake_service import get_or_create_owner
    from api.db import get_pool
    from api.utils import email as em, ghl_client

    correos = []

    async def _email(to, subject, html):
        correos.append((to, subject))

    async def _foto(*a, **k):
        return "https://example.com/foto.jpg"

    async def _nada(*a, **k):
        return None
    monkeypatch.setattr(em, "send_email", _email)
    for mod in ("listings_propios", "realtor"):
        monkeypatch.setattr(f"api.routers.{mod}.send_email", _email)
    monkeypatch.setattr(LP, "upload_file", _foto)
    monkeypatch.setattr(ghl_client, "enabled", lambda: False, raising=False)
    for f in ("sync_listing", "sync_visita", "sync_owner_intake"):
        monkeypatch.setattr(ghl_client, f, _nada)

    zona = await db.fetchrow(
        "SELECT b.id, bc.cd_comuna::text AS comuna, ST_Y(p) AS lat, ST_X(p) AS lon FROM raw.barrios b "
        "JOIN analytics.barrios_cd bc ON bc.barrio_id = b.id, LATERAL (SELECT ST_PointOnSurface(b.geometry) AS p) g "
        "WHERE NOT EXISTS (SELECT 1 FROM realtor_preferido_slot s WHERE s.estado = 'activo' "
        "  AND ((s.zona_nivel = 'comuna' AND s.zona_codigo = bc.cd_comuna::text) OR (s.zona_nivel = 'barrio' AND s.zona_codigo = b.id::text))) "
        "AND NOT EXISTS (SELECT 1 FROM sponsorship s WHERE s.estado = 'activa' "
        "  AND ((s.zona_nivel = 'comuna' AND s.zona_codigo = bc.cd_comuna::text) OR (s.zona_nivel = 'barrio' AND s.zona_codigo = b.id::text))) "
        "ORDER BY b.id LIMIT 1")
    h, ag = {}, {}
    for k, correo in EMAILS.items():
        await client.post("/api/v1/auth/register", json={"email": correo, "password": "Test1234!", "nombre": k, "apellido": "T", "habeas_data": True})
        await db.execute("UPDATE usuarios SET email_verificado = TRUE WHERE email = $1", correo)
        r = await client.post("/api/v1/auth/login", json={"email": correo, "password": "Test1234!"})
        assert r.status_code == 200, r.text
        h[k] = {"Authorization": f"Bearer {r.json()['token']}"}
        client.cookies.clear()
        if k != "owner":
            ag[k] = await db.fetchval(
                "INSERT INTO agent (usuario_id, email, nombre, telefono, estado) SELECT id, email, $2, '3000000000', 'activo' "
                "FROM usuarios WHERE email = $1 RETURNING id", correo, k.capitalize())
    for k, nivel, cod, pos in (("ana", "comuna", zona["comuna"], 1), ("beto", "comuna", zona["comuna"], 2), ("carla", "barrio", str(zona["id"]), 1)):
        await db.execute(
            "INSERT INTO realtor_preferido_slot (zona_nivel, zona_codigo, posicion, agent_id, tipo, precio_mensual, fecha_inicio) "
            "VALUES ($1, $2, $3, $4, 'gratis', 0, CURRENT_DATE)", nivel, cod, pos, ag[k])
    u = await db.fetchrow("SELECT id, email, nombre FROM usuarios WHERE email = $1", EMAILS["owner"])
    oid = await get_or_create_owner(dict(u), get_pool())
    await db.execute("UPDATE owner SET telefono_verificado = TRUE WHERE id = $1::uuid", oid)

    async def publicar(acceso=CONTACTO, **extra):
        data = {"tipo_operacion": "venta", "tipo_inmueble": "apartamento", "precio_cop": "400000000", "area_m2": "77",
                "habitaciones": "3", "banos": "2", "barrio_id": str(zona["id"]), "direccion": "Calle 1 # 2-3",
                "lat": str(zona["lat"]), "lon": str(zona["lon"]), "descripcion": "x" * 60, "nombre_contacto": "Dueña",
                "telefono": "3110000000", "email_contacto": EMAILS["owner"], "declaraciones": json.dumps(DECL),
                "caracteristicas": json.dumps({"comision_pct": 3}), "acepta_terminos": "true",
                "acepta_propietario": "true", "acepta_realtores": "true", **extra}
        if acceso is not None:
            data["acceso"] = json.dumps(acceso)
        return await client.post("/api/v1/listings-propios/", data=data, headers=h["owner"],
                                 files={"fotos": ("f.jpg", b"123", "image/jpeg")})

    async def lista(k):
        r = await client.get("/api/v1/realtor/abiertos", headers=h[k])
        assert r.status_code == 200, r.text
        return r.json()
    from types import SimpleNamespace
    return SimpleNamespace(h=h, ag=ag, zona=zona, publicar=publicar, lista=lista, correos=correos)


PERMISO = {"permiso_propietario": True, "datos_correctos": True}


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_flujo_completo(client, db, mundo):
    m = mundo
    # El formulario de acceso es obligatorio si pidió realtor.
    assert (await m.publicar(acceso=None)).status_code == 400
    assert (await m.publicar(acepta_realtores="false")).status_code == 400

    r = await m.publicar()
    assert r.status_code in (200, 201), r.text
    assert r.json()["estado"] == "borrador"
    lid = r.json()["id"]
    await asyncio.sleep(0.3)
    avisados = {c for c, asunto in m.correos if "busca realtor" in asunto}
    assert avisados == {EMAILS["ana"], EMAILS["beto"], EMAILS["carla"]}

    ACCESO = ("300 123 4567", "Marta", "Timbre", "Calle 1", "Nota privada")
    # Les aparece a TODOS los de la zona, con la ficha pero sin datos privados.
    for k in ("ana", "beto", "carla"):
        [it] = await m.lista(k)
        assert it["listing_id"] == lid and it["mi_estado"] is None
        assert it["descripcion"] and it["fotos"] and it["comision_pct"] == 3
        texto = json.dumps(it)
        for secreto in (*ACCESO, "3110000000", EMAILS["owner"]):
            assert secreto not in texto
    assert await m.lista("fuera") == []
    iid = it["id"]

    async def post(k, accion, body=None):
        return await client.post(f"/api/v1/realtor/abiertos/{iid}/{accion}", json=body, headers=m.h[k])

    async def mi_label():
        return (await client.get("/api/v1/listings-propios/mis-listings", headers=m.h["owner"])).json()[0]["verificacion_label"]

    assert (await post("fuera", "responder", {"interesa": True})).status_code == 403
    assert (await post("ana", "quedarme", PERMISO)).status_code == 403          # primero contactar
    # El dueño no se salta el proceso.
    r = await client.patch(f"/api/v1/listings-propios/{lid}", data={"estado": "publicado"}, headers=m.h["owner"])
    assert r.status_code == 409

    # Ana y Carla lo contactan; Beto no quiere. Ven el teléfono del dueño, no cómo se entra.
    assert (await post("ana", "responder", {"interesa": True})).status_code == 200
    assert (await post("carla", "responder", {"interesa": True})).status_code == 200
    assert (await post("beto", "responder", {"interesa": False})).status_code == 200
    [a] = await m.lista("ana")
    assert a["mi_estado"] == "contactando" and a["telefono"] == "3110000000" and a["n_otros"] == 1
    assert not any(x in json.dumps(a) for x in ACCESO)
    [b] = await m.lista("beto")
    assert b["mi_estado"] == "descartado" and b["telefono"] is None
    assert await mi_label() == "2 realtors interesados · dale permiso a uno"
    # Contactar no da control del inmueble ni mueve el puntaje.
    assert (await client.patch(f"/api/v1/realtor/listings/{lid}", json={"area_m2": 1}, headers=m.h["ana"])).status_code == 404
    assert await db.fetchval("SELECT count(*) FROM intake WHERE agent_id = ANY($1)", list(m.ag.values())) == 0

    # El dueño le da permiso a Ana → es suyo, publicado, y el dueño se entera.
    assert (await post("ana", "quedarme", {**PERMISO, "permiso_propietario": False})).status_code == 400
    r = await post("ana", "quedarme", PERMISO)
    assert r.status_code == 200 and r.json() == {"listing_id": lid, "estado": "publicado", "nuevo": True}
    assert (await post("ana", "quedarme", PERMISO)).json()["nuevo"] is False     # doble toque
    await asyncio.sleep(0.3)
    assert [c for c, asunto in m.correos if "Ya tienes realtor" in asunto] == [EMAILS["owner"]]
    [mio] = (await client.get("/api/v1/listings-propios/mis-listings", headers=m.h["owner"])).json()
    # El dueño ve a su realtor en una fila propia (con enlace al perfil) y la etiqueta dice dónde va.
    assert mio["realtor"]["nombre"] == "Ana" and mio["realtor"]["id"] == str(m.ag["ana"])
    assert mio["verificacion_label"] == ("En el mapa" if mio["estado"] == "publicado" else "Tu realtor lo está preparando")
    [a] = await m.lista("ana")
    assert a["mi_estado"] == "mio" and a["direccion"] == "Calle 1 # 2-3" and a["acceso"]["contacto_telefono"] == "300 123 4567"
    assert a["verificado"] is False  # el sello lo dan los documentos
    assert lid in {x["id"] for x in (await client.get("/api/v1/realtor/listings", headers=m.h["ana"])).json()}
    assert (await client.get("/api/v1/realtor/asignados", headers=m.h["ana"])).json() == []

    # Nadie más se lo puede quedar; a Carla se le cuenta, sin datos del dueño.
    assert (await post("carla", "quedarme", PERMISO)).status_code == 409
    assert (await post("beto", "responder", {"interesa": True})).status_code == 409
    assert (await post("carla", "soltar")).status_code == 409
    [c] = await m.lista("carla")
    assert c["mi_estado"] == "tomado" and c["telefono"] is None
    assert await m.lista("beto") == []

    # En el mapa sale SOLO Ana aunque la zona rote, y las visitas son suyas.
    map_id = a["map_id"]
    for _ in range(4):
        await client.get(f"/api/v1/realtor-preferido/siguiente?zona_nivel=comuna&zona_codigo={m.zona['comuna']}")
        ag = (await client.get(f"/api/v1/listings/{map_id}/agente")).json()
        assert ag["representante"]["nombre"] == "Ana" and not ag["comuna"] and not ag["barrio"]
    r = await client.post("/api/v1/visitas", json={"listing_url": lid, "nombre": "Comprador", "telefono": "3009998877",
                                                   "agent_id": str(m.ag["carla"]), "habeas_data": True})
    assert r.status_code == 201, r.text
    assert await db.fetchval("SELECT agent_id FROM visita_solicitud WHERE listing_url = $1", lid) == m.ag["ana"]
    [v] = (await client.get("/api/v1/realtor/agenda", headers=m.h["ana"])).json()["visitas"]
    assert v["acceso"]["contacto_nombre"] == "Marta"

    # Documentos y edición: solo Ana.
    dd = (await client.get(f"/api/v1/intake/{iid}/due-diligence", headers=m.h["ana"])).json()["items"]
    assert dd
    assert (await client.get(f"/api/v1/intake/{iid}/due-diligence", headers=m.h["carla"])).status_code == 403
    assert (await client.patch(f"/api/v1/realtor/listings/{lid}", json={"area_m2": 78}, headers=m.h["ana"])).status_code == 200

    # Ana lo suelta → vuelve al pool y Carla se lo puede quedar.
    assert (await post("ana", "soltar")).status_code == 200
    assert [x["mi_estado"] for x in await m.lista("ana")] == ["descartado"]
    assert (await post("carla", "quedarme", PERMISO)).status_code == 200
    assert (await client.get(f"/api/v1/listings/{map_id}/agente")).json()["representante"]["nombre"] == "Carla"

    cierre = {"precio_cierre": 390000000, "matricula_inmobiliaria": "001-123"}
    assert (await client.post(f"/api/v1/realtor/listings/{lid}/cerrar", json=cierre, headers=m.h["ana"])).status_code == 404
    assert (await client.post(f"/api/v1/realtor/listings/{lid}/cerrar", json=cierre, headers=m.h["carla"])).status_code == 200
    assert await m.lista("carla") == [] and await m.lista("beto") == []


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_dos_a_la_vez_solo_uno_se_lo_queda(client, db, mundo):
    from api.db import get_pool
    lid = (await mundo.publicar()).json()["id"]
    iid = (await mundo.lista("ana"))[0]["id"]
    for k in ("ana", "carla"):
        await client.post(f"/api/v1/realtor/abiertos/{iid}/responder", json={"interesa": True}, headers=mundo.h[k])
    res = await asyncio.gather(*(pa.quedarse(get_pool(), iid, mundo.ag[k]) for k in ("ana", "carla")), return_exceptions=True)
    perdio = [r for r in res if isinstance(r, pa.PoolError)]
    assert len(perdio) == 1 and perdio[0].status == 409, res
    ganador = mundo.ag["ana" if isinstance(res[1], Exception) else "carla"]
    assert await db.fetchval("SELECT agent_id FROM listing WHERE id = $1::uuid", lid) == ganador


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_sin_realtor_pasa_al_equipo_y_sigue_en_el_pool(client, db, mundo):
    from api.db import get_pool
    lid = uuid.UUID((await mundo.publicar()).json()["id"])
    # Vencer SOLO este inmueble: la función barre toda la tabla, así que va en rollback.
    async with get_pool().acquire() as conn:
        tx = conn.transaction()
        await tx.start()
        try:
            await conn.execute("UPDATE intake SET created_at = now() - interval '25 hours' WHERE listing_id = $1", lid)
            assert await pa.escalar_sin_realtor(conn) >= 1
            assert await conn.fetchval("SELECT estado::text FROM listing WHERE id = $1", lid) == "en_revision"
            assert str(lid) in {x["listing_id"] for x in await pa.listar(conn, mundo.ag["ana"])}
        finally:
            await tx.rollback()


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_directo_con_el_dueno_nunca_lleva_realtor(client, db, mundo):
    from api.services import agente_visita as av
    r = await mundo.publicar(acceso=None, acepta_realtores="false", directo_dueno="true")
    assert r.json()["estado"] == "publicado", r.text
    map_id = r.json()["map_id"]
    assert await mundo.lista("ana") == []
    assert await av.resolver(db, map_id) is None
    assert await av.elegible(db, map_id, str(mundo.ag["ana"])) is False


@pytest.mark.require_db
@pytest.mark.asyncio
async def test_cola_del_equipo_trae_la_ficha_completa(client, db, mundo):
    from api.dependencies import get_current_user  # noqa: F401
    from api.main import app
    from api.routers.admin import require_admin
    lid = (await mundo.publicar()).json()["id"]
    await db.execute("UPDATE listing SET estado = 'en_revision' WHERE id = $1::uuid", lid)
    app.dependency_overrides[require_admin] = lambda: {"id": 0, "email": "a@a"}
    try:
        r = await client.get("/api/v1/admin/listings/en-revision")
    finally:
        app.dependency_overrides.pop(require_admin, None)
    assert r.status_code == 200, r.text
    it = next(x for x in r.json() if x["id"] == lid)
    assert it["descripcion"] and it["direccion"] == "Calle 1 # 2-3" and it["lat"] and it["area_m2"] == 77
    assert it["acceso"]["contacto_nombre"] == "Marta" and isinstance(it["duplicados"], list)
