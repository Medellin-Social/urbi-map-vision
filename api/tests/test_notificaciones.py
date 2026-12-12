"""Campanita (sin DB): el helper nunca rompe al caller, deduplica, resuelve destino;
la lectura/marcado solo toca filas del usuario; textos de visitas y del cron."""
import importlib.util
import pathlib
import uuid
from datetime import date, datetime, timezone

import pytest

from api.services import notificaciones_service as svc


class _Tx:
    def __init__(self, conn):
        self.conn = conn

    async def __aenter__(self):
        self.conn.savepoints += 1

    async def __aexit__(self, *_a):
        return False


class _Conn:
    """Fake asyncpg: graba las llamadas; fetchval devuelve `ret` o lanza `boom`."""

    def __init__(self, ret="nuevo-id", boom=None, en_tx=False, rows=None, count=0, exec_ret="UPDATE 0"):
        self.ret, self.boom, self.en_tx = ret, boom, en_tx
        self.rows, self.count, self.exec_ret = rows or [], count, exec_ret
        self.calls, self.savepoints = [], 0

    def is_in_transaction(self):
        return self.en_tx

    def transaction(self):
        return _Tx(self)

    async def fetchval(self, sql, *args):
        self.calls.append((sql, args))
        if self.boom:
            raise self.boom
        return self.count if "count(*)" in sql else self.ret

    async def fetch(self, sql, *args):
        self.calls.append((sql, args))
        return self.rows

    async def execute(self, sql, *args):
        self.calls.append((sql, args))
        return self.exec_ret


# ── notificar ────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_notificar_inserta_con_dedupe_y_on_conflict():
    c = _Conn()
    assert await svc.notificar(c, "42", "pago", "Pago aprobado", "Listo", "/perfil", "pago:abc") is True
    sql, args = c.calls[0]
    assert "INSERT INTO public.notificacion" in sql and "ON CONFLICT (usuario_id, dedupe_key)" in sql
    assert args == (42, "pago", "Pago aprobado", "Listo", "/perfil", "pago:abc")  # usuario_id → int


@pytest.mark.asyncio
async def test_duplicado_devuelve_false():
    assert await svc.notificar(_Conn(ret=None), 1, "x", "t", dedupe_key="k") is False


@pytest.mark.asyncio
async def test_error_de_db_no_lanza():
    c = _Conn(boom=RuntimeError("db caída"))
    assert await svc.notificar_agente(c, uuid.uuid4(), "lead", "Hola") is False


@pytest.mark.asyncio
async def test_usuario_invalido_ni_consulta():
    c = _Conn()
    assert await svc.notificar(c, None, "x", "t") is False
    assert await svc.notificar(c, "abc", "x", "t") is False
    assert c.calls == []


@pytest.mark.asyncio
async def test_dentro_de_transaccion_usa_savepoint():
    c = _Conn(en_tx=True, boom=RuntimeError("violación"))
    assert await svc.notificar_owner(c, uuid.uuid4(), "x", "t") is False
    assert c.savepoints == 1  # el fallo queda en el savepoint, no aborta la tx del caller


@pytest.mark.asyncio
async def test_destinos_resuelven_por_tabla_y_pasan_texto():
    aid, lid = uuid.uuid4(), uuid.uuid4()
    c = _Conn()
    await svc.notificar_agente(c, aid, "a", "t")
    await svc.notificar_dueno_listing(c, lid, "b", "t")
    (sql_a, args_a), (sql_l, args_l) = c.calls
    assert "FROM agent a" in sql_a and args_a[0] == str(aid)
    assert "JOIN owner o ON o.id = l.owner_id" in sql_l and args_l[0] == str(lid)


@pytest.mark.asyncio
async def test_titulo_y_cuerpo_se_recortan_y_limpian():
    c = _Conn()
    await svc.notificar(c, 1, "x", "  muchos   espacios  ", "c" * 1000)
    _, args = c.calls[0]
    assert args[2] == "muchos espacios"
    assert len(args[3]) == 400 and args[3].endswith("…")


# ── lectura / marcado ────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_listar_devuelve_items_y_no_leidas():
    ts = datetime(2026, 12, 12, 15, 0, tzinfo=timezone.utc)
    c = _Conn(rows=[{"id": "1", "tipo": "pago", "titulo": "Pago aprobado", "cuerpo": None,
                     "url": "/perfil", "created_at": ts, "leida": False}], count=3)
    out = await svc.listar(c, 7)
    assert out["no_leidas"] == 3 and out["items"][0]["created_at"] == ts.isoformat()
    assert all(args[0] == 7 for _, args in c.calls)  # todo filtrado por el usuario


@pytest.mark.asyncio
async def test_marcar_todas_y_por_ids():
    c = _Conn(exec_ret="UPDATE 4")
    assert await svc.marcar_leidas(c, 7) == 4
    assert "id = ANY" not in c.calls[0][0]
    ids = [str(uuid.uuid4())]
    assert await svc.marcar_leidas(c, 7, ids) == 4
    sql, args = c.calls[1]
    assert "usuario_id = $1" in sql and args == (7, ids)
    assert await svc.marcar_leidas(c, 7, []) == 0 and len(c.calls) == 2


# ── aviso al comprador cuando el agente cambia su visita ─────────────────────

T1 = datetime(2026, 12, 15, 20, 30, tzinfo=timezone.utc)  # 3:30 pm Bogotá
T2 = datetime(2026, 12, 16, 14, 0, tzinfo=timezone.utc)


def _previa(estado="pendiente", fecha=T1, usuario=5):
    return {"estado": estado, "fecha_visita": fecha, "usuario_id": usuario}


def test_confirmada_avisa_con_hora_bogota():
    titulo, cuerpo, clave = svc.aviso_visita_comprador(_previa(), "confirmada", None)
    assert titulo == "El agente confirmó tu visita" and "15/12 a las 3:30 pm" in cuerpo and clave == "confirmada"


def test_nueva_hora_es_reprogramacion():
    titulo, cuerpo, _ = svc.aviso_visita_comprador(_previa("confirmada"), "confirmada", T2)
    assert titulo == "Tu visita cambió de hora" and "16/12 a las 9:00 am" in cuerpo


def test_cancelada_y_sin_cambio_y_sin_sesion():
    assert svc.aviso_visita_comprador(_previa(), "cancelada", None)[2] == "cancelada"
    assert svc.aviso_visita_comprador(_previa("confirmada"), "confirmada", T1) is None   # misma hora
    assert svc.aviso_visita_comprador(_previa("confirmada"), "realizada", None) is None
    assert svc.aviso_visita_comprador(_previa(usuario=None), "cancelada", None) is None  # sin sesión
    assert svc.aviso_visita_comprador(None, "cancelada", None) is None


def test_fecha_naive_se_compara_como_utc():
    naive = T1.replace(tzinfo=None)
    assert svc.aviso_visita_comprador(_previa("confirmada"), "confirmada", naive) is None


# ── cron de avisos por tiempo ────────────────────────────────────────────────

def _cron():
    path = pathlib.Path(__file__).resolve().parents[2] / "scripts" / "notificaciones_tiempo.py"
    spec = importlib.util.spec_from_file_location("notificaciones_tiempo", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_cron_textos_y_claves_estables():
    m, hoy = _cron(), date(2026, 12, 12)
    aid = uuid.uuid4()
    d, ident, tipo, titulo, cuerpo, url, clave = m.aviso_visitas_hoy({"agent_id": aid, "n": 2, "primera": T1}, hoy)
    assert (d, ident, tipo) == ("agente", aid, "visitas_hoy") and titulo == "Hoy tienes 2 visitas"
    assert "3:30 pm" in cuerpo and clave == "visitas_hoy:2026-12-12" and url == svc.URL_AGENDA

    fin = date(2026, 12, 14)
    z = m.aviso_zona({"ref": "sp1", "agent_id": aid, "fecha_fin": fin, "zona": "Laureles"}, hoy)
    assert z[3] == "Tu zona Laureles vence el 14/12" and z[6] == "vence_zona:sp1:2026-12-14"
    assert m.aviso_zona({"ref": "sp1", "agent_id": aid, "fecha_fin": fin, "zona": None}, hoy)[3] == \
        "Tu zona patrocinada vence el 14/12"

    b = m.aviso_fav_baja({"usuario_id": 9, "url": "u", "precio_anterior": 500_000_000,
                          "precio_nuevo": 450_000_000, "map_id": -1, "fav_id": 1}, hoy)
    assert b[0] == "usuario" and "$450.000.000 (10% menos)" in b[4] and b[5] == "/map?listing=-1"
    assert b[6] == "favorito_baja:u:450000000"


@pytest.mark.asyncio
async def test_cron_escribe_al_destino_correcto():
    m = _cron()
    c = _Conn()
    await m.escribir(c, ("usuario", 9, "favorito_vendido", "t", "c", "/perfil", "k"))
    await m.escribir(c, ("agente", uuid.uuid4(), "vence_plan", "t", "c", "/x", "k2"))
    assert "FROM public.usuarios" in c.calls[0][0] and "FROM agent a" in c.calls[1][0]
