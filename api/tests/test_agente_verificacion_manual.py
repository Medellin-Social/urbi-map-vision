"""Ser agente se aprueba a mano: el registro deja la solicitud en 'pendiente' y nunca activa la cuenta.

Sin base de datos: un pool falso registra el SQL que corre `registro_agente`.
"""
import inspect

import pytest

from api.routers import suscripciones
from api.routers.admin_agentes import _fila_cola
from api.routers.suscripciones import AgenteRegistroIn, registro_agente

USER = {"id": 7, "email": "ana@example.com"}


class _Tx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class _Conn:
    def __init__(self, log):
        self.log = log

    async def execute(self, sql, *a):
        self.log.append(sql)

    async def fetchval(self, sql, *a):
        self.log.append(sql)
        return 1 if "FROM agency_member" in sql else None   # ya tiene agencia: no crea ninguna

    def transaction(self):
        return _Tx()


class _Acquire:
    def __init__(self, conn):
        self.conn = conn

    async def __aenter__(self):
        return self.conn

    async def __aexit__(self, *a):
        return False


class _Pool:
    def __init__(self, *, estado_final="pendiente", previo=None, reenvio=False):
        self.log, self.estado_final, self.previo, self.reenvio = [], estado_final, previo, reenvio

    async def fetchrow(self, sql, *a):
        self.log.append(sql)
        if "INSERT INTO agent" in sql:
            return {"id": "agent-1", "estado": self.estado_final, "usuario_id": USER["id"]}
        return self.previo                                   # SELECT usuario_id FROM agent ...

    async def fetchval(self, sql, *a):
        self.log.append(sql)
        if "RETURNING id" in sql:                            # rechazado → pendiente
            return "agent-1" if self.reenvio else None
        return self.estado_final                             # SELECT estado::text FROM agent ...

    def acquire(self):
        return _Acquire(_Conn(self.log))


async def _registrar(monkeypatch, **kw):
    pool = _Pool(**kw)
    avisos = []
    monkeypatch.setattr(suscripciones, "get_pool", lambda: pool)

    def _spawn(coro):
        avisos.append(coro.cr_code.co_name)
        coro.close()

    monkeypatch.setattr(suscripciones.ghl_client, "spawn", _spawn)
    out = await registro_agente(AgenteRegistroIn(nombre="Ana", telefono="3001112233"), USER)
    return out, pool, avisos


def _activa_la_cuenta(pool):
    return any("estado = 'activo'" in s for s in pool.log)


async def test_solicitud_nueva_queda_pendiente_y_avisa_al_equipo(monkeypatch):
    out, pool, avisos = await _registrar(monkeypatch, previo=None)
    assert out["estado"] == "pendiente"
    assert not _activa_la_cuenta(pool)
    assert "notify_admin_new_agente" in avisos and "notify_agente_solicitud_recibida" in avisos


async def test_editar_el_perfil_estando_pendiente_no_vuelve_a_avisar(monkeypatch):
    out, pool, avisos = await _registrar(monkeypatch, previo={"usuario_id": USER["id"]})
    assert out["estado"] == "pendiente" and not _activa_la_cuenta(pool)
    assert "notify_admin_new_agente" not in avisos and "notify_agente_solicitud_recibida" not in avisos


async def test_reclamar_un_perfil_importado_entra_a_la_cola(monkeypatch):
    out, pool, avisos = await _registrar(monkeypatch, previo={"usuario_id": None})
    assert out["estado"] == "pendiente" and not _activa_la_cuenta(pool)
    assert "notify_admin_new_agente" in avisos


async def test_rechazado_que_corrige_y_reenvia_vuelve_a_la_cola(monkeypatch):
    out, pool, avisos = await _registrar(monkeypatch, previo={"usuario_id": USER["id"]}, reenvio=True)
    assert out["estado"] == "pendiente"
    assert any("SET estado = 'pendiente'" in s and "estado = 'rechazado'" in s for s in pool.log)
    assert "notify_admin_new_agente" in avisos


async def test_agente_activo_que_guarda_su_perfil_sigue_activo_sin_avisos(monkeypatch):
    out, pool, avisos = await _registrar(monkeypatch, estado_final="activo", previo={"usuario_id": USER["id"]})
    assert out["estado"] == "activo"
    assert "notify_admin_new_agente" not in avisos and "notify_agente_aprobado" not in avisos


def test_el_registro_no_contiene_ninguna_auto_activacion():
    src = inspect.getsource(registro_agente)
    assert "SET estado = 'activo'" not in src
    assert "notify_agente_aprobado" not in src          # ese correo solo sale cuando el admin aprueba


def test_la_cola_entrega_los_datos_para_verificar():
    fila = {
        "id": "a1", "nombre": "Ana", "email": "ana@example.com", "estado": "pendiente",
        "licencias": '["Lonja · 123", {"entidad": "RNA", "numero": "9"}]',
        "zonas_servicio": None, "idiomas": ["es"], "especialidades": None,
        "tiene_cuenta": True, "correo_verificado": False,
    }
    d = _fila_cola(fila)
    assert d["licencias"] == ["Lonja · 123", "RNA · 9"]
    assert d["zonas_servicio"] == [] and d["especialidades"] == [] and d["idiomas"] == ["es"]
    assert d["correo_verificado"] is False and d["tiene_cuenta"] is True


@pytest.mark.parametrize("raro", [None, "", "no-es-json", "[]"])
def test_licencias_raras_no_rompen_la_cola(raro):
    assert _fila_cola({"licencias": raro})["licencias"] == []
