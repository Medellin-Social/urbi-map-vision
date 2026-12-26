"""Embajadores: alta visible en su barrio, y un solo referidor por usuario entre afiliados y embajadores.

Sin base de datos (conexión de mentira que responde por fragmentos de SQL), así que corre en CI y en
cualquier venv. Bugs que cubre:
1. Los embajadores nuevos nunca salían en la página del barrio: barrio_page exige `activo AND verificado`
   y el alta no ponía `verificado` (migración 0185 arregla los que ya existían).
2. Un afiliado podía registrar el mismo código que un embajador (el chequeo solo iba en un sentido) y, como
   /atribuir mira primero a los afiliados, le quitaba los referidos al embajador.
3. Un usuario atribuido a un afiliado podía escribir después el código de un embajador (o al revés) y quedar
   con DOS referidores: cada pago acreditaba a los dos.
"""
from pathlib import Path

import pytest

from api.services import afiliado_service as af
from api.services import embajador_service as es

ROOT = Path(__file__).resolve().parents[2]


class FakeConn:
    """Responde fetchval/fetchrow por fragmento de SQL (el primero que coincida); todo lo demás -> None."""

    def __init__(self, vals=None, rows=None):
        self.vals, self.rows = vals or {}, rows or {}
        self.calls = []

    def _buscar(self, tabla, sql):
        for frag, valor in tabla.items():
            if frag in sql:
                return valor
        return None

    async def fetchval(self, sql, *args):
        self.calls.append(("fetchval", sql, args))
        return self._buscar(self.vals, sql)

    async def fetchrow(self, sql, *args):
        self.calls.append(("fetchrow", sql, args))
        return self._buscar(self.rows, sql)

    async def execute(self, sql, *args):
        self.calls.append(("execute", sql, args))

    def hizo(self, fragmento):
        return any(fragmento in sql for _, sql, _ in self.calls)


# ── 1) el embajador nuevo se ve en su barrio ─────────────────────────────────────────────
async def test_alta_de_embajador_queda_verificada():
    conn = FakeConn(vals={"INSERT INTO usuarios": 5})
    r = await es.registrar_embajador(conn, "Ana", "ana@example.com", None, 236, "ana-poblado")
    assert r == {"usuario_id": 5, "codigo": "ana-poblado", "nuevo": True}
    insert = next(sql for k, sql, _ in conn.calls if k == "execute" and "INSERT INTO public.embajadores" in sql)
    assert "activo, verificado" in insert and "TRUE, TRUE" in insert


def test_la_pagina_de_barrio_sigue_exigiendo_verificado_y_la_migracion_lo_sube():
    from api.routers import barrio_page
    assert "e.activo AND e.verificado" in barrio_page._EMBAJADOR_SQL
    mig = (ROOT / "alembic" / "versions" / "0185_embajador_verificado_al_aplicar.py").read_text(encoding="utf-8")
    assert 'down_revision = "0184"' in mig
    assert "UPDATE public.embajadores SET verificado = TRUE WHERE activo AND NOT verificado" in mig


# ── 2) un código no puede ser de un afiliado y de un embajador a la vez ──────────────────
async def test_afiliado_no_puede_tomar_el_codigo_de_un_embajador():
    conn = FakeConn(vals={"FROM public.embajadores WHERE lower(codigo)": 1})
    with pytest.raises(af.CodigoTomado):
        await af.crear_afiliado_con_codigo(conn, 9, "Poblado-Pro")
    assert not conn.hizo("INSERT INTO public.afiliados")


async def test_afiliado_con_codigo_libre_se_crea_normal():
    conn = FakeConn(vals={"INSERT INTO public.afiliados": "mi-codigo"})
    assert await af.crear_afiliado_con_codigo(conn, 9, "Mi-Codigo") == "mi-codigo"


# ── 3) un referido tiene UN referidor entre afiliados y embajadores ─────────────────────
async def test_embajador_no_atribuye_a_quien_ya_tiene_afiliado():
    conn = FakeConn(
        rows={"FROM public.embajadores WHERE lower(codigo)": {"id": 1, "usuario_id": 2}},
        vals={"created_at > NOW()": True, "FROM public.afiliado_referido": 1})
    res = await es.atribuir_directo(conn, "poblado", 77)
    assert res == {"attributed": False, "reason": "ya_atribuido"}
    assert not conn.hizo("INSERT INTO public.embajador_comision")


async def test_afiliado_no_atribuye_a_quien_ya_tiene_embajador():
    conn = FakeConn(
        rows={"FROM public.afiliados": {"id": 1, "usuario_id": 2}},
        vals={"created_at > NOW()": True, "FROM public.embajador_comision": 1})
    res = await af.atribuir_referido(conn, "juan", 77)
    assert res == {"attributed": False, "reason": "ya_atribuido"}
    assert not conn.hizo("INSERT INTO public.afiliado_referido")


async def test_sin_otro_referidor_la_atribucion_sigue_funcionando():
    emb = FakeConn(
        rows={"FROM public.embajadores WHERE lower(codigo)": {"id": 1, "usuario_id": 2}},
        vals={"created_at > NOW()": True, "INSERT INTO public.embajador_comision": 41})
    assert (await es.atribuir_directo(emb, "poblado", 77)) == {"attributed": True, "reason": "ok", "comision_id": 41}
    afil = FakeConn(
        rows={"FROM public.afiliados": {"id": 1, "usuario_id": 2}},
        vals={"created_at > NOW()": True, "INSERT INTO public.afiliado_referido": 12})
    assert (await af.atribuir_referido(afil, "juan", 77))["attributed"] is True


async def test_codigo_invalido_o_autoreferido_se_siguen_rechazando_antes_del_cruce():
    assert (await es.atribuir_directo(FakeConn(), "nadie", 77))["reason"] == "codigo_invalido"
    emb = FakeConn(rows={"FROM public.embajadores WHERE lower(codigo)": {"id": 1, "usuario_id": 77}})
    assert (await es.atribuir_directo(emb, "poblado", 77))["reason"] == "auto_referido"
    assert (await af.atribuir_referido(FakeConn(), "nadie", 77))["reason"] == "codigo_invalido"
