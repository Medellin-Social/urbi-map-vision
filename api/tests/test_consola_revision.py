"""Consola: lo que llega al equipo para aprobar o rechazar.

Sin base de datos: pools falsos que registran el SQL, y revisión del código de las rutas donde un
fake costaría más que el valor del test.

Cubre:
  · dueño «directo» → listing en `en_revision` (ya no se publica solo) y aviso al equipo;
  · apagar / encender eventos y negocios (guardas del UPDATE, auditoría, 404 si no aplica);
  · la ficha del agente (`agente_ficha`) que ven agentes, certificaciones y vinculaciones;
  · la bandeja cuenta certificaciones y vinculaciones, y no cuenta lo que el equipo apagó;
  · «en manos de un agente»: cuándo pasa a revisión si nadie se lo queda.
"""
import inspect
import re
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

from api.routers import admin as admin_router
from api.routers import admin_operacion, listings_propios, moderacion
from api.services import agente_ficha
from api.services.pool_abierto import SIN_REALTOR_HORAS

ADMIN = {"id": 1, "email": "admin@test.local"}


# ── Dueño directo → revisión del equipo ───────────────────────────────────────

def _fuente_crear_listing() -> str:
    return inspect.getsource(listings_propios.crear_listing)


def test_directo_arranca_en_revision_y_no_en_publicado():
    src = _fuente_crear_listing()
    rama = re.search(r"elif directo:(.*?)(?:\n    elif |\n    else:)", src, re.S)
    assert rama, "falta la rama `elif directo:` del estado inicial"
    assert 'estado_inicial = "en_revision"' in rama.group(1)
    assert '"publicado"' not in rama.group(1)


def test_solo_el_agente_entra_al_mapa_al_instante():
    """El insert al cache del mapa y la respuesta «publicado» son del agente; el dueño directo espera aprobación."""
    src = _fuente_crear_listing()
    i_cache = src.index("insert_listing_into_cache(pool, listing_id)")
    bloque = src[src.rindex("\n    if ", 0, i_cache):i_cache]
    assert "if es_agente:" in bloque
    # La respuesta del dueño: en revisión, no publicado, y dice que es directo.
    cola = src[src.index("_MSG = {"):]
    assert '"publicado": False' in cola and '"directo": directo' in cola
    assert "Cuando la aprobemos sale en el mapa" in cola


def test_el_equipo_recibe_aviso_solo_si_el_listing_espera_su_decision():
    src = _fuente_crear_listing()
    aviso = src.index("await _notify_admin_new_listing(")
    condicion = src[src.rindex("\n    if ", 0, aviso):aviso]
    assert 'estado_inicial == "en_revision"' in condicion


# ── Apagar / encender eventos y negocios ──────────────────────────────────────

class _Pool:
    def __init__(self, fila=None):
        self.fila, self.sql, self.audit = fila, [], []

    async def fetchrow(self, sql, *a):
        self.sql.append((sql, a))
        return self.fila

    async def execute(self, sql, *a):
        self.audit.append(a)


class _Req:
    client = None
    headers: dict = {}


@pytest.fixture
def ghl(monkeypatch):
    llamados = []

    def _spawn(coro):
        llamados.append(coro.cr_code.co_name)
        coro.close()

    monkeypatch.setattr(admin_router.ghl_client, "spawn", _spawn)
    return llamados


async def test_apagar_solo_toca_lo_que_esta_encendido(ghl):
    pool = _Pool({"id": 5})
    out = await admin_router._apagar_o_encender(_Req(), ADMIN, pool, "eventos", "Evento", 5, False)
    sql = pool.sql[0][0]
    assert "SET activo = false, apagado_at = NOW()" in sql and "AND activo = true" in sql
    assert out == {"id": 5, "activo": False}
    assert pool.audit and pool.audit[0][1] == "apagar_evento"
    assert ghl == ["sync_evento"]


async def test_encender_solo_revierte_lo_que_el_equipo_apago(ghl):
    """Un pendiente se aprueba y un rechazado no vuelve por aquí: encender exige apagado_at y sin rechazo."""
    pool = _Pool({"id": 9})
    out = await admin_router._apagar_o_encender(_Req(), ADMIN, pool, "tiendas", "Negocio", 9, True)
    sql = pool.sql[0][0]
    assert "SET activo = true, apagado_at = NULL" in sql
    assert "activo = false AND apagado_at IS NOT NULL AND rechazado_at IS NULL" in sql
    assert out == {"id": 9, "activo": True}
    assert pool.audit[0][1] == "encender_tienda"
    assert ghl == ["sync_tienda"]


@pytest.mark.parametrize("encender,palabra", [(False, "apagado"), (True, "encendido")])
async def test_si_no_aplica_responde_404_y_no_audita(ghl, encender, palabra):
    pool = _Pool(None)
    with pytest.raises(HTTPException) as e:
        await admin_router._apagar_o_encender(_Req(), ADMIN, pool, "eventos", "Evento", 1, encender)
    assert e.value.status_code == 404 and palabra in e.value.detail
    assert not pool.audit and not ghl


def test_rutas_de_apagar_y_encender_existen():
    from api.main import app
    paths = app.openapi()["paths"]
    for ruta in ("eventos/{evento_id}", "tiendas/{tienda_id}"):
        for accion in ("apagar", "encender"):
            assert "post" in paths[f"/api/v1/admin/{ruta}/{accion}"]
    assert "/api/v1/admin/listings/en-manos-de-agente" in paths
    assert "/api/v1/admin/correo/estado" in paths


def test_aprobar_no_resucita_lo_apagado():
    """Aprobar es para pendientes: un evento/negocio apagado por el equipo no vuelve por la cola."""
    for fn in (admin_router.aprobar_evento, admin_router.aprobar_tienda):
        assert "apagado_at IS NULL" in inspect.getsource(fn)


# ── Bandeja ───────────────────────────────────────────────────────────────────

def test_bandeja_cuenta_certificaciones_y_vinculaciones_y_no_lo_apagado():
    colas = {c[0]: c for c in admin_operacion._COLAS}
    assert colas["certificaciones"][2] == "programa" and colas["representaciones"][2] == "programa"
    assert colas["reclamos"][2] == "programa"
    for clave in ("eventos", "tiendas"):
        assert "apagado_at IS NULL" in colas[clave][3]
    # Una certificación con ambas aprobadas, o con una rechazada, ya no espera al equipo.
    sql = colas["certificaciones"][3]
    assert "no_aprobado" in sql and "NOT (c.examen_estado = 'aprobado' AND c.revision_estado = 'aprobado')" in sql


async def test_estado_del_correo_refleja_el_transporte(monkeypatch):
    import api.utils.email as email_mod
    llamar = admin_operacion.estado_correo.__wrapped__
    monkeypatch.setattr(email_mod, "transporte_configurado", lambda: False)
    assert await llamar(None, ADMIN) == {"configurado": False}
    monkeypatch.setattr(email_mod, "transporte_configurado", lambda: True)
    assert await llamar(None, ADMIN) == {"configurado": True}


# ── Ficha del agente ──────────────────────────────────────────────────────────

def test_ficha_lleva_perfil_y_recorrido():
    sql = agente_ficha.FICHA_SELECT
    for col in ("a.telefono", "a.email", "cuenta_creada", "ultimo_ingreso", "listings_publicados",
                "zonas_activas", "anuncios_vinculados", "agencia_nit", "a.licencias", "a.bio"):
        assert col in sql, col
    assert sql.rstrip().endswith(") ag ON TRUE")                    # sin WHERE final: lo pone quien llama


def test_normalizar_licencias_y_listas():
    d = agente_ficha.normalizar({
        "licencias": '[{"numero": "RNA-123", "entidad": "Lonja", "vacio": ""}, "Otra"]',
        "zonas_servicio": None, "idiomas": ["es"], "especialidades": None, "nombre": "Ana",
    })
    assert d["licencias"] == ["RNA-123 · Lonja", "Otra"]
    assert d["zonas_servicio"] == [] and d["especialidades"] == [] and d["idiomas"] == ["es"]
    assert d["nombre"] == "Ana"


def test_normalizar_tolera_licencias_ausentes_o_corruptas():
    assert agente_ficha.normalizar({"licencias": None})["licencias"] == []
    assert agente_ficha.normalizar({"licencias": "no es json"})["licencias"] == []
    assert agente_ficha.normalizar({"licencias": [{"a": 1}]})["licencias"] == ["1"]


def test_ficha_para_certificacion_trae_el_recorrido_sin_el_contacto_duplicado():
    ficha = agente_ficha.normalizar({
        "id": "a1", "email": "a@x.co", "telefono": "300", "nombre": "Ana", "estado": "activo", "bio": "Hola",
        "licencias": None, "created_at": datetime(2026, 12, 1, tzinfo=timezone.utc),
        "listings_publicados": 2, "listings_total": 3,
    })
    out = agente_ficha.para_certificacion(ficha)
    assert out["listings_publicados"] == 2 and out["bio"] == "Hola" and out["estado"] == "activo"
    assert "telefono" not in out and "email" not in out          # la certificación ya trae su contacto
    assert agente_ficha.para_certificacion(None) is None


async def test_ficha_por_ids_sin_ids_no_consulta():
    class Conn:
        async def fetch(self, *a):
            raise AssertionError("no debe consultar")
    assert await agente_ficha.por_ids(Conn(), []) == {}
    assert await agente_ficha.por_ids(Conn(), [None, ""]) == {}


async def test_ficha_por_ids_indexa_por_id_y_normaliza():
    class Conn:
        async def fetch(self, sql, ids):
            assert "a.id = ANY($1::uuid[])" in sql and ids == ["a", "b"]
            return [{"id": "a", "licencias": None}, {"id": "b", "licencias": '["X"]'}]
    out = await agente_ficha.por_ids(Conn(), ["b", "a", "a"])
    assert set(out) == {"a", "b"} and out["b"]["licencias"] == ["X"]


# ── Listings en manos de un agente (solo lectura) ─────────────────────────────

class _PoolLista:
    def __init__(self, rows):
        self.rows = rows

    async def fetch(self, sql, *a):
        assert "l.estado = 'borrador' AND l.owner_id IS NOT NULL" in sql
        return self.rows


async def test_en_manos_de_agente_avisa_cuando_pasa_a_revision():
    sin_agente = {"id": "l1", "agente_id": None, "horas_esperando": 6.04}
    con_agente = {"id": "l2", "agente_id": "a1", "horas_esperando": 30}
    vencido = {"id": "l3", "agente_id": None, "horas_esperando": SIN_REALTOR_HORAS + 5}
    out = await moderacion.listar_en_manos_de_agente(admin=ADMIN, pool=_PoolLista([sin_agente, con_agente, vencido]))
    por_id = {o["id"]: o for o in out}
    assert por_id["l1"]["horas_esperando"] == 6.0
    assert por_id["l1"]["horas_para_revision"] == pytest.approx(SIN_REALTOR_HORAS - 6.0, abs=0.1)
    assert por_id["l2"]["horas_para_revision"] is None            # ya lo tiene un agente: nadie lo sube
    assert por_id["l3"]["horas_para_revision"] == 0.0             # nunca negativo
