"""Comisiones de afiliados y embajadores: esquema 50% + 10%, UTM del enlace corto, códigos reservados,
acreditar cada venta, libro de la consola y perfil editable. Sin base de datos: un pool falso que
responde por fragmento de SQL y deja un registro de lo que se ejecutó."""
import json
import re
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from api.routers import afiliados
from api.services import (
    afiliado_service, comisiones_service, embajador_service, planes_pago_service, referido_comun, referido_perfil,
)
from api.services.comisiones_service import ComisionError

RAIZ = Path(__file__).resolve().parents[2]


# ---------- esquema de comisión ----------

def test_afiliado_gana_50_el_primer_pago_y_10_los_siguientes():
    assert referido_comun.calcular("afiliado", "primero", 99) == (50.0, 49.5)
    assert referido_comun.calcular("afiliado", "recurrente", 99) == (10.0, 9.9)


def test_embajador_directo_50_y_10_y_override_5():
    assert referido_comun.calcular("embajador", "primero", 200) == (50.0, 100.0)
    assert referido_comun.calcular("embajador", "recurrente", 200) == (10.0, 20.0)
    assert referido_comun.calcular("embajador", "override", 200) == (5.0, 10.0)


def test_sin_monto_la_comision_queda_en_none_pero_el_porcentaje_si_se_guarda():
    assert referido_comun.calcular("afiliado", "primero", None) == (50.0, None)
    assert referido_comun.calcular("embajador", "override", None) == (5.0, None)


def test_la_comision_se_redondea_a_centavos():
    assert referido_comun.calcular("afiliado", "recurrente", 33.33) == (10.0, 3.33)


def test_el_esquema_publico_lo_que_ven_los_paneles():
    assert referido_comun.esquema_publico("afiliado") == {"primero_pct": 50.0, "recurrente_pct": 10.0}
    assert referido_comun.esquema_publico("embajador") == {
        "primero_pct": 50.0, "recurrente_pct": 10.0, "override_pct": 5.0,
        "meses_tarifa_inicial": 24, "recurrente_despues_pct": 7.5, "override_despues_pct": 2.5}


# ---------- la bajada a los 24 meses (solo embajador) ----------

@pytest.mark.parametrize("meses, esperado", [(None, 10.0), (0, 10.0), (1, 10.0), (23, 10.0), (24, 7.5), (25, 7.5), (60, 7.5)])
def test_embajador_recurrente_baja_a_7_5_al_cumplir_24_meses(meses, esperado):
    assert referido_comun.porcentaje("embajador", "recurrente", meses) == esperado


@pytest.mark.parametrize("meses, esperado", [(None, 5.0), (0, 5.0), (23, 5.0), (24, 2.5), (48, 2.5)])
def test_override_baja_a_2_5_al_cumplir_24_meses_de_ese_negocio(meses, esperado):
    assert referido_comun.porcentaje("embajador", "override", meses) == esperado


def test_el_primer_pago_nunca_baja_ni_el_afiliado_baja():
    assert referido_comun.porcentaje("embajador", "primero", 99) == 50.0
    assert referido_comun.porcentaje("afiliado", "primero", 99) == 50.0
    assert referido_comun.porcentaje("afiliado", "recurrente", 99) == 10.0   # el afiliado queda fijo


def test_la_comision_usa_el_porcentaje_de_despues_de_24_meses():
    assert referido_comun.calcular("embajador", "recurrente", 200, 23) == (10.0, 20.0)
    assert referido_comun.calcular("embajador", "recurrente", 200, 24) == (7.5, 15.0)
    assert referido_comun.calcular("embajador", "override", 200, 30) == (2.5, 5.0)
    assert referido_comun.calcular("embajador", "recurrente", None, 30) == (7.5, None)


def test_meses_sql_cuenta_meses_calendario_completos():
    sql = referido_comun.meses_sql("primer_pago_at")
    assert "age(NOW(), primer_pago_at)" in sql and "* 12" in sql and "::int" in sql


# ---------- UTM / meta del enlace ----------

def test_limpiar_meta_deja_solo_claves_conocidas_y_valores_cortos():
    meta = referido_comun.limpiar_meta({
        "utm_source": "instagram", "utm_medium": "story", "utm_campaign": "vera-zuluaga",
        "otra_cosa": "x", "utm_term": {"a": 1}, "via": "x" * 500, "landing": "/barrio/laureles"})
    assert set(meta) == {"utm_source", "utm_medium", "utm_campaign", "via", "landing"}
    assert len(meta["via"]) == 200
    assert meta["landing"] == "/barrio/laureles"


def test_limpiar_meta_quita_caracteres_que_podrian_romper_algo():
    meta = referido_comun.limpiar_meta({"utm_source": "<script>alert(1)</script>", "utm_medium": "a;b'c\"d"})
    assert "<" not in meta["utm_source"] and ">" not in meta["utm_source"]
    assert not set(";'\"") & set(meta["utm_medium"])


@pytest.mark.parametrize("valor", [None, {}, [], "texto", {"x": 1}, {"utm_source": "  "}])
def test_limpiar_meta_vacia_o_invalida_es_none(valor):
    assert referido_comun.limpiar_meta(valor) is None


# ---------- códigos reservados (el enlace es medellinsocial.com/<codigo>) ----------

def _rutas_de_primer_nivel():
    nombres = set()
    for p in (RAIZ / "src" / "routes").iterdir():
        n = re.sub(r"\.(tsx|ts)$", "", p.name) if p.is_file() else p.name
        n = re.split(r"[._]", n)[0]
        if not n or n.startswith(("-", "$", "__")) or n == "index":
            continue
        nombres.add(n)
    return nombres


def test_ninguna_pagina_del_sitio_se_puede_usar_como_codigo():
    faltan = {n for n in _rutas_de_primer_nivel() if n not in referido_comun.RESERVADOS}
    assert not faltan, f"rutas nuevas sin reservar en referido_comun.RUTAS_SITIO: {sorted(faltan)}"


@pytest.mark.parametrize("c", ["planes", "BARRIO", " login ", "api", "admin", "consola"])
def test_codigos_reservados(c):
    assert referido_comun.codigo_reservado(c)


@pytest.mark.parametrize("c", ["vera-zuluaga", "emb-abc123", "juan"])
def test_codigos_normales_no_estan_reservados(c):
    assert not referido_comun.codigo_reservado(c)


def test_codigo_valido_apto_para_url():
    assert referido_comun.codigo_valido("vera-zuluaga") and referido_comun.codigo_valido("EMB-ABC123")
    for mal in ["ab", "con espacio", "ñandú", "a/b", "-guion", "x" * 31, "", None]:
        assert not referido_comun.codigo_valido(mal)


@pytest.mark.asyncio
async def test_un_codigo_reservado_no_se_puede_crear():
    class Conn:
        async def fetchval(self, *a):
            return None

    with pytest.raises(afiliado_service.CodigoTomado):
        await afiliado_service.crear_afiliado_con_codigo(Conn(), 1, "planes")
    assert not await embajador_service._codigo_libre(Conn(), "login")


# ---------- pool falso ----------

class _Tx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class FakePool:
    """Pool y conexión a la vez. `respuestas`: [(fragmento_sql, valor)]; gana el primero que coincida."""

    def __init__(self, respuestas):
        self.respuestas = respuestas
        self.log = []

    def _resp(self, sql):
        for frag, val in self.respuestas:
            if frag in sql:
                return val
        return None

    async def fetchval(self, sql, *a):
        self.log.append((sql, a))
        return self._resp(sql)

    async def fetchrow(self, sql, *a):
        self.log.append((sql, a))
        return self._resp(sql)

    async def fetch(self, sql, *a):
        self.log.append((sql, a))
        return self._resp(sql) or []

    async def execute(self, sql, *a):
        self.log.append((sql, a))

    def acquire(self):
        pool = self

        class _Acq:
            async def __aenter__(self):
                return pool

            async def __aexit__(self, *a):
                return False
        return _Acq()

    def transaction(self):
        return _Tx()

    def sql_con(self, fragmento):
        return [(s, a) for s, a in self.log if fragmento in s]


# ---------- el pago se acredita con monto, % y comisión ----------

@pytest.mark.asyncio
async def test_afiliado_primer_pago_50_por_ciento_con_monto(monkeypatch):
    pool = FakePool([("SELECT id, afiliado_id, estado", {"id": 7, "afiliado_id": 3, "estado": "pendiente"})])
    monkeypatch.setattr(afiliado_service, "get_pool", lambda: pool)
    await afiliado_service.confirmar_pago_usuario(9, "plan", "hot_spot", "ord-1", 99.0)
    (sql, args), = pool.sql_con("UPDATE public.afiliado_referido SET estado = 'pagado'")
    assert "pago_tipo = 'primero'" in sql and "liquidacion = 'por_pagar'" in sql
    assert args == (7, "plan", "hot_spot", "ord-1", 99.0, 50.0, 49.5)


@pytest.mark.asyncio
async def test_afiliado_pago_siguiente_10_por_ciento_fila_nueva(monkeypatch):
    pool = FakePool([("SELECT id, afiliado_id, estado", {"id": 7, "afiliado_id": 3, "estado": "pagado"})])
    monkeypatch.setattr(afiliado_service, "get_pool", lambda: pool)
    await afiliado_service.confirmar_pago_usuario(9, "plan", "hot_spot", "ord-2", 99.0)
    (sql, args), = pool.sql_con("INSERT INTO public.afiliado_referido")
    assert "'recurrente', 'por_pagar'" in sql
    assert args == (3, 9, "plan", "hot_spot", "ord-2", 99.0, 10.0, 9.9)


@pytest.mark.asyncio
async def test_pago_sin_monto_queda_con_comision_nula_para_completar_en_la_consola(monkeypatch):
    pool = FakePool([("SELECT id, afiliado_id, estado", {"id": 7, "afiliado_id": 3, "estado": "pendiente"})])
    monkeypatch.setattr(afiliado_service, "get_pool", lambda: pool)
    await afiliado_service.confirmar_pago_usuario(9, "plan", "listing_member", "ord-3")
    (_, args), = pool.sql_con("UPDATE public.afiliado_referido SET estado = 'pagado'")
    assert args[4:] == (None, 50.0, None)


@pytest.mark.asyncio
async def test_embajador_directo_50_y_luego_10(monkeypatch):
    pool = FakePool([("SELECT id, embajador_id, estado", {"id": 4, "embajador_id": 2, "estado": "pendiente"})])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool)
    await embajador_service.confirmar_pago_directo(9, "suscripcion", "plus", "p1", 20.0)
    (_, args), = pool.sql_con("UPDATE public.embajador_comision SET estado = 'pagado'")
    assert args == (4, "suscripcion", "plus", "p1", 20.0, 50.0, 10.0)

    pool2 = FakePool([("SELECT id, embajador_id, estado", {"id": 4, "embajador_id": 2, "estado": "pagado"})])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool2)
    await embajador_service.confirmar_pago_directo(9, "suscripcion", "plus", "p2", 20.0)
    (_, args), = pool2.sql_con("INSERT INTO public.embajador_comision")
    assert args == (2, 9, "suscripcion", "plus", "p2", 20.0, 10.0, 2.0)


@pytest.mark.asyncio
async def test_el_primer_pago_del_embajador_guarda_la_fecha_desde_la_que_cuentan_los_24_meses(monkeypatch):
    pool = FakePool([("SELECT id, embajador_id, estado", {"id": 4, "embajador_id": 2, "estado": "pendiente"})])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool)
    await embajador_service.confirmar_pago_directo(9, "suscripcion", "plus", "p1", 20.0)
    (sql, _), = pool.sql_con("UPDATE public.embajador_comision SET estado = 'pagado'")
    assert "primer_pago_at = COALESCE(primer_pago_at, NOW())" in sql


@pytest.mark.asyncio
@pytest.mark.parametrize("meses, pct, comision", [(0, 10.0, 2.0), (23, 10.0, 2.0), (24, 7.5, 1.5), (40, 7.5, 1.5)])
async def test_embajador_directo_baja_a_7_5_tras_24_meses_del_primer_pago(monkeypatch, meses, pct, comision):
    pool = FakePool([("SELECT id, embajador_id, estado",
                      {"id": 4, "embajador_id": 2, "estado": "pagado", "meses": meses})])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool)
    await embajador_service.confirmar_pago_directo(9, "suscripcion", "plus", "p-x", 20.0)
    (sql, args), = pool.sql_con("INSERT INTO public.embajador_comision")
    assert args == (2, 9, "suscripcion", "plus", "p-x", 20.0, pct, comision)


@pytest.mark.asyncio
async def test_si_no_se_sabe_desde_cuando_paga_la_tarifa_inicial(monkeypatch):
    # Fila vieja sin primer_pago_at: la consulta devuelve meses NULL. Ante la duda, 10%.
    pool = FakePool([("SELECT id, embajador_id, estado",
                      {"id": 4, "embajador_id": 2, "estado": "pagado", "meses": None})])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool)
    await embajador_service.confirmar_pago_directo(9, "suscripcion", "plus", "p-y", 20.0)
    (_, args), = pool.sql_con("INSERT INTO public.embajador_comision")
    assert args[-2:] == (10.0, 2.0)


@pytest.mark.asyncio
async def test_override_del_barrio_5_por_ciento(monkeypatch):
    pool = FakePool([("FROM public.embajadores WHERE barrio_id", {"id": 2, "usuario_id": 50})])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool)
    await embajador_service.confirmar_override(191, "realtor_slot", "barrio:191", "p9", 77, 200.0)
    (sql, args), = pool.sql_con("INSERT INTO public.embajador_comision")
    assert "'override', 'por_pagar'" in sql
    assert args == (2, "realtor_slot", "barrio:191", "p9", 191, 200.0, 5.0, 10.0, 77)   # 77 = el negocio que compró


@pytest.mark.asyncio
@pytest.mark.parametrize("meses, pct, comision", [(None, 5.0, 10.0), (0, 5.0, 10.0), (23, 5.0, 10.0), (24, 2.5, 5.0)])
async def test_override_baja_a_2_5_cuando_ese_negocio_lleva_24_meses_pagando_en_el_barrio(
        monkeypatch, meses, pct, comision):
    pool = FakePool([("FROM public.embajadores WHERE barrio_id", {"id": 2, "usuario_id": 50}),
                     ("AND cliente_usuario_id = $2", meses)])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool)
    await embajador_service.confirmar_override(191, "realtor_slot", "barrio:191", "p9", 77, 200.0)
    (_, args), = pool.sql_con("INSERT INTO public.embajador_comision")
    assert args[-3:] == (pct, comision, 77)
    (sql, args_m), = pool.sql_con("AND cliente_usuario_id = $2")
    assert args_m == (2, 77) and "pago_tipo = 'override'" in sql


@pytest.mark.asyncio
async def test_override_sin_comprador_conocido_no_consulta_antiguedad_y_paga_5(monkeypatch):
    pool = FakePool([("FROM public.embajadores WHERE barrio_id", {"id": 2, "usuario_id": 50})])
    monkeypatch.setattr(embajador_service, "get_pool", lambda: pool)
    await embajador_service.confirmar_override(191, "realtor_slot", "barrio:191", "p9", None, 200.0)
    assert pool.sql_con("AND cliente_usuario_id = $2") == []
    (_, args), = pool.sql_con("INSERT INTO public.embajador_comision")
    assert args[-3:] == (5.0, 10.0, None)


@pytest.mark.asyncio
async def test_atribuir_guarda_el_utm_ya_limpio(monkeypatch):
    pool = FakePool([
        ("FROM public.afiliados", {"id": 3, "usuario_id": 1}),
        ("INSERT INTO public.afiliado_referido", 77),
    ])
    res = await afiliado_service.atribuir_referido(
        pool, "vera", 9, manual=True,
        meta={"utm_source": "instagram", "utm_campaign": "vera", "basura": "x"})
    assert res["attributed"] is True
    (_, args), = pool.sql_con("INSERT INTO public.afiliado_referido")
    assert json.loads(args[2]) == {"utm_source": "instagram", "utm_campaign": "vera"}


@pytest.mark.asyncio
async def test_atribuir_sin_meta_guarda_null():
    pool = FakePool([("FROM public.afiliados", {"id": 3, "usuario_id": 1}),
                     ("INSERT INTO public.afiliado_referido", 77)])
    await afiliado_service.atribuir_referido(pool, "vera", 9, manual=True)
    (_, args), = pool.sql_con("INSERT INTO public.afiliado_referido")
    assert args[2] is None


# ---------- acreditar_venta: un solo punto para todo lo que se cobra ----------

@pytest.fixture
def llamadas(monkeypatch):
    reg = []

    async def afi(uid, tipo, ref, pago, monto):
        reg.append(("afiliado", uid, tipo, ref, pago, monto))

    async def emb(uid, tipo, ref, pago, monto):
        reg.append(("embajador", uid, tipo, ref, pago, monto))

    async def ovr(barrio, tipo, ref, pago, comprador, monto):
        reg.append(("override", barrio, tipo, ref, pago, comprador, monto))

    monkeypatch.setattr(afiliado_service, "confirmar_pago_usuario", afi)
    monkeypatch.setattr(embajador_service, "confirmar_pago_directo", emb)
    monkeypatch.setattr(embajador_service, "confirmar_override", ovr)
    return reg


@pytest.mark.asyncio
async def test_acreditar_venta_resuelve_al_comprador_por_agente_y_acredita_a_todos(monkeypatch, llamadas):
    pool = FakePool([("SELECT usuario_id FROM agent", 42)])
    monkeypatch.setattr(comisiones_service, "get_pool", lambda: pool)
    await comisiones_service.acreditar_venta("zona_patrocinada", "barrio:191", "ord-5", 120.5,
                                             agent_id="uuid-1", barrio_id=191)
    assert llamadas == [
        ("afiliado", 42, "zona_patrocinada", "barrio:191", "ord-5", 120.5),
        ("embajador", 42, "zona_patrocinada", "barrio:191", "ord-5", 120.5),
        ("override", 191, "zona_patrocinada", "barrio:191", "ord-5", 42, 120.5),
    ]


@pytest.mark.asyncio
async def test_acreditar_venta_sin_barrio_no_hay_override(monkeypatch, llamadas):
    pool = FakePool([("SELECT usuario_id FROM agent", 42)])
    monkeypatch.setattr(comisiones_service, "get_pool", lambda: pool)
    await comisiones_service.acreditar_venta("certificacion", "cert_cuota", "ord-6", 99, agent_id="uuid-1")
    assert [l[0] for l in llamadas] == ["afiliado", "embajador"]


@pytest.mark.asyncio
async def test_acreditar_venta_de_negocio_toma_dueno_y_barrio_de_la_tienda(monkeypatch, llamadas):
    pool = FakePool([("SELECT subido_por, barrio_id FROM tiendas", {"subido_por": 8, "barrio_id": 51})])
    monkeypatch.setattr(comisiones_service, "get_pool", lambda: pool)
    await comisiones_service.acreditar_venta("plan", "business_pro", "ord-7", 299.0, tienda_id=12)
    assert llamadas[0][:2] == ("afiliado", 8)
    assert llamadas[2][:2] == ("override", 51)


@pytest.mark.asyncio
async def test_acreditar_venta_por_correo_cuando_no_hay_mas(monkeypatch, llamadas):
    pool = FakePool([("FROM usuarios WHERE lower(email)", 5)])
    monkeypatch.setattr(comisiones_service, "get_pool", lambda: pool)
    await comisiones_service.acreditar_venta("plan", "listing_member", "ord-8", None, email="  Dana@Example.com ")
    assert llamadas[0] == ("afiliado", 5, "plan", "listing_member", "ord-8", None)


@pytest.mark.asyncio
async def test_monto_cero_o_negativo_se_trata_como_desconocido(monkeypatch, llamadas):
    monkeypatch.setattr(comisiones_service, "get_pool", lambda: FakePool([]))
    await comisiones_service.acreditar_venta("plan", "deal", "ord-9", 0, usuario_id=3)
    await comisiones_service.acreditar_venta("plan", "deal", "ord-10", -5, usuario_id=3)
    assert all(l[-1] is None for l in llamadas if l[0] != "override")


@pytest.mark.asyncio
async def test_acreditar_venta_nunca_rompe_el_pago(monkeypatch):
    def boom():
        raise RuntimeError("sin pool")

    monkeypatch.setattr(comisiones_service, "get_pool", boom)
    await comisiones_service.acreditar_venta("plan", "deal", "x", 10, usuario_id=3)  # no levanta


@pytest.mark.asyncio
async def test_usd_desde_cop_usa_la_trm_vigente(monkeypatch):
    async def trm(moneda):
        return 3200.0, "2026-12-26"

    import api.services.trm_service as t
    monkeypatch.setattr(t, "get_trm", trm)
    assert await comisiones_service.usd_desde_cop(320_000) == 100.0
    assert await comisiones_service.usd_desde_cop(None) is None
    assert await comisiones_service.usd_desde_cop(0) is None


# ---------- planes: se acredita lo aplicado, nada más ----------

@pytest.mark.asyncio
async def test_plan_aplicado_se_acredita_con_su_monto(monkeypatch):
    visto = []

    async def acreditar(tipo, ref, pago, monto, **kw):
        visto.append((tipo, ref, pago, monto, kw))

    monkeypatch.setattr(comisiones_service, "acreditar_venta", acreditar)

    async def aplicado(pool, **kw):
        return {"accion": "activado", "tienda_id": 12, "monto_usd": 149.0}

    monkeypatch.setattr(planes_pago_service, "_procesar_pago_plan", aplicado)
    await planes_pago_service.procesar_pago_plan(None, producto="deal", pago_ref="o1", email="a@b.co")
    assert visto == [("plan", "deal", "o1", 149.0, {"agent_id": None, "tienda_id": 12, "email": "a@b.co"})]


@pytest.mark.asyncio
@pytest.mark.parametrize("accion", ["duplicado", "pendiente"])
async def test_plan_duplicado_o_en_espera_no_se_acredita(monkeypatch, accion):
    visto = []

    async def acreditar(*a, **k):
        visto.append(1)

    monkeypatch.setattr(comisiones_service, "acreditar_venta", acreditar)

    async def r(pool, **kw):
        return {"accion": accion}

    monkeypatch.setattr(planes_pago_service, "_procesar_pago_plan", r)
    await planes_pago_service.procesar_pago_plan(None, producto="deal", pago_ref="o1")
    assert visto == []


@pytest.mark.asyncio
async def test_pagos_en_espera_aplicados_se_acreditan_con_los_datos_guardados(monkeypatch):
    visto = []

    async def acreditar(tipo, ref, pago, monto, **kw):
        visto.append((ref, pago, monto, kw["tienda_id"], kw["email"]))

    monkeypatch.setattr(comisiones_service, "acreditar_venta", acreditar)
    await planes_pago_service.acreditar_aplicados([
        {"accion": "activado", "producto": "hot_spot", "pago_ref": "o2", "monto_usd": 29.0, "tienda_id": 5,
         "email": "x@y.co"}])
    assert visto == [("hot_spot", "o2", 29.0, 5, "x@y.co")]


# ---------- libro de la consola ----------

def _fila(**kw):
    base = dict(
        fuente="afiliado", id=1, referidor_id=3, codigo="vera", referidor_nombre="Vera Zuluaga",
        referidor_email="vera@example.com", origen="directo", producto_tipo="plan", producto_ref="hot_spot",
        pago_ref="o1", pago_tipo="primero", monto_usd=None, comision_pct=50.0, comision_usd=None,
        liquidacion="por_pagar", liquidacion_nota=None, liquidada_at=None,
        liquidacion_id=None, reembolsado_at=None, ajusta_id=None,
        created_at=datetime(2026, 12, 20, tzinfo=timezone.utc), updated_at=None,
        cliente_nombre="Tienda Uno", cliente_email="t@u.co")
    base.update(kw)
    return base


@pytest.mark.asyncio
async def test_listar_resume_por_estado_y_por_persona():
    filas = [
        _fila(id=1, monto_usd=99.0, comision_usd=49.5),                                   # por pagar
        _fila(id=2, pago_tipo="recurrente", comision_pct=10.0),                           # sin monto
        _fila(id=3, monto_usd=100.0, comision_usd=50.0, liquidacion="pagada"),            # pagada
        _fila(id=4, monto_usd=10.0, comision_usd=5.0, liquidacion="anulada"),             # anulada
        _fila(id=5, monto_usd=-20.0, comision_pct=50.0, comision_usd=-10.0, pago_tipo="ajuste",
              ajusta_id=3, pago_ref="reembolso:o1:1"),                                   # reembolso: resta
    ]
    pool = FakePool([
        ("FROM public.afiliado_referido m", filas),
        ("FROM public.afiliados", [{"id": 3, "usuario_id": 30, "pago_metodo": "nequi",
                                    "pago_detalle": "3001234567"}]),
    ])
    out = await comisiones_service.listar(pool, tipo="afiliado")
    r = out["resumen"]
    assert (r["por_pagar_usd"], r["pagado_usd"], r["anulado_usd"], r["sin_monto"]) == (39.5, 50.0, 5.0, 1)
    assert r["ventas"] == 3 and r["ventas_usd"] == 199.0     # ni lo anulado ni el reembolso son ventas
    assert r["minimo_pago_usd"] == referido_comun.PAGO_MINIMO_USD
    (p,) = out["por_persona"]
    assert p["por_pagar_usd"] == 39.5 and p["pagado_usd"] == 50.0 and p["sin_monto"] == 1
    assert p["ventas_por_pagar"] == 2                        # el ajuste no es una venta por pagar
    assert (p["pago_metodo"], p["pago_detalle"]) == ("nequi", "3001234567")
    assert p["datos_fiscales"] == "incompletos"              # sin datos fiscales no se le puede pagar
    assert len(out["items"]) == 5


@pytest.mark.asyncio
async def test_listar_filtra_por_estado_y_sin_monto():
    filas = [_fila(id=1, monto_usd=99.0, comision_usd=49.5), _fila(id=2, comision_usd=None)]
    pool = FakePool([("FROM public.afiliado_referido m", filas)])
    sin = await comisiones_service.listar(pool, estado="sin_monto", tipo="afiliado")
    assert [i["id"] for i in sin["items"]] == [2]
    pagar = await comisiones_service.listar(pool, estado="por_pagar", tipo="afiliado")
    assert len(pagar["items"]) == 2
    with pytest.raises(ComisionError):
        await comisiones_service.listar(pool, estado="inventado")


def _mov(liq="por_pagar", monto=None, pct=50.0, comision=None, tipo="primero", liq_id=None, reemb=None):
    return {"id": 1, "liquidacion": liq, "liquidacion_id": liq_id, "reembolsado_at": reemb,
            "monto_usd": monto, "comision_pct": pct, "comision_usd": comision, "pago_tipo": tipo}


@pytest.mark.asyncio
async def test_completar_el_monto_recalcula_la_comision_con_el_pct_guardado():
    pool = FakePool([("FOR UPDATE", _mov(pct=10.0, tipo="recurrente")),
                     ("m.liquidacion IS NOT NULL", _fila(monto_usd=200.0, comision_usd=20.0))])
    out = await comisiones_service.actualizar(pool, "afiliado", 1, monto_usd=200.0)
    (_, args), = pool.sql_con("SET monto_usd = $2")
    assert args == (1, 200.0, 10.0, 20.0)
    assert out["comision_usd"] == 20.0


@pytest.mark.asyncio
async def test_se_puede_ajustar_el_pct_de_una_sola_venta():
    pool = FakePool([("FOR UPDATE", _mov(monto=100.0, comision=50.0)),
                     ("m.liquidacion IS NOT NULL", _fila())])
    await comisiones_service.actualizar(pool, "afiliado", 1, comision_pct=30.0)
    (_, args), = pool.sql_con("SET monto_usd = $2")
    assert args == (1, 100.0, 30.0, 30.0)


@pytest.mark.asyncio
async def test_pagar_venta_por_venta_ya_no_existe_se_paga_por_persona():
    pool = FakePool([("FOR UPDATE", _mov(monto=99.0, comision=49.5))])
    with pytest.raises(ComisionError) as e:
        await comisiones_service.actualizar(pool, "afiliado", 1, accion="pagar")
    assert e.value.status == 422 and "Registrar pago" in str(e.value)
    assert not pool.sql_con("SET liquidacion = 'pagada'")       # nada se marcó como pagado


@pytest.mark.asyncio
async def test_una_venta_pagada_no_se_edita_ni_se_anula_sin_reabrirla():
    pool = FakePool([("FOR UPDATE", _mov(liq="pagada", monto=99.0, comision=49.5))])
    with pytest.raises(ComisionError) as e:
        await comisiones_service.actualizar(pool, "afiliado", 1, monto_usd=10.0)
    assert e.value.status == 409
    with pytest.raises(ComisionError):
        await comisiones_service.actualizar(pool, "afiliado", 1, accion="anular")


@pytest.mark.asyncio
async def test_reabrir_y_anular():
    for accion, estado in (("reabrir", "por_pagar"), ("anular", "anulada")):
        liq = "pagada" if accion == "reabrir" else "por_pagar"
        pool = FakePool([("FOR UPDATE", _mov(liq=liq, monto=99.0, comision=49.5)),
                         ("m.liquidacion IS NOT NULL", _fila(liquidacion=estado))])
        out = await comisiones_service.actualizar(pool, "embajador", 1, accion=accion)
        assert out["liquidacion"] == estado
        assert pool.sql_con(f"SET liquidacion = '{estado}'")


@pytest.mark.asyncio
async def test_una_venta_dentro_de_un_pago_registrado_no_se_reabre_suelta():
    pool = FakePool([("FOR UPDATE", _mov(liq="pagada", monto=99.0, comision=49.5, liq_id=7))])
    with pytest.raises(ComisionError) as e:
        await comisiones_service.actualizar(pool, "afiliado", 1, accion="reabrir")
    assert e.value.status == 409 and "#7" in str(e.value)
    assert not pool.sql_con("SET liquidacion = 'por_pagar'")


@pytest.mark.asyncio
async def test_una_venta_reembolsada_no_se_reabre():
    pool = FakePool([("FOR UPDATE", _mov(liq="anulada", monto=99.0, comision=49.5,
                                         reemb=datetime(2026, 12, 30, tzinfo=timezone.utc)))])
    with pytest.raises(ComisionError) as e:
        await comisiones_service.actualizar(pool, "afiliado", 1, accion="reabrir")
    assert e.value.status == 409


@pytest.mark.asyncio
async def test_un_reembolso_no_se_edita_ni_se_reabre():
    pool = FakePool([("FOR UPDATE", _mov(monto=-20.0, comision=-10.0, tipo="ajuste"))])
    with pytest.raises(ComisionError) as e:
        await comisiones_service.actualizar(pool, "afiliado", 1, monto_usd=5.0)
    assert e.value.status == 409
    with pytest.raises(ComisionError):
        await comisiones_service.actualizar(pool, "afiliado", 1, accion="reabrir")


@pytest.mark.asyncio
async def test_venta_inexistente_o_fuente_invalida():
    with pytest.raises(ComisionError) as e:
        await comisiones_service.actualizar(FakePool([]), "afiliado", 99, accion="anular")
    assert e.value.status == 404
    with pytest.raises(ComisionError) as e:
        await comisiones_service.actualizar(FakePool([]), "otro", 1, accion="anular")
    assert e.value.status == 422
    with pytest.raises(ComisionError):
        await comisiones_service.actualizar(FakePool([]), "afiliado", 1, accion="regalar")
    with pytest.raises(ComisionError):
        await comisiones_service.actualizar(FakePool([]), "afiliado", 1, monto_usd=-3)


# ---------- perfil editable ----------

@pytest.mark.parametrize("entrada,esperado", [
    ("@vera_z", "vera_z"), ("vera.z", "vera.z"), ("https://www.instagram.com/vera_z/", "vera_z"),
    ("instagram.com/vera_z?igsh=abc", "vera_z"), ("  ", None), (None, None)])
def test_perfil_instagram_acepta_usuario_o_enlace(entrada, esperado):
    assert referido_perfil.PerfilIn(nombre="Vera", instagram=entrada).instagram == esperado


@pytest.mark.parametrize("campo,valor", [
    ("foto_url", "javascript:alert(1)"), ("foto_url", "http://localhost/x.png"), ("bio", "hola <script>"),
    ("instagram", "no es un usuario!"), ("pago_metodo", "bitcoin"), ("nombre", "  ")])
def test_perfil_rechaza_lo_peligroso_o_invalido(campo, valor):
    with pytest.raises(ValidationError):
        referido_perfil.PerfilIn(**{"nombre": "Vera", campo: valor} if campo != "nombre" else {"nombre": valor})


def test_perfil_del_embajador_valida_el_video_como_url_segura():
    ok = referido_perfil.PerfilEmbajadorIn(nombre="Ana", video_url="https://youtu.be/abc", pago_metodo="Nequi")
    assert ok.pago_metodo == "nequi"
    with pytest.raises(ValidationError):
        referido_perfil.PerfilEmbajadorIn(nombre="Ana", video_url="ftp://x.co/v")


@pytest.mark.asyncio
async def test_guardar_perfil_actualiza_persona_y_usuario():
    pool = FakePool([("RETURNING id", 3),
                     ("SELECT u.nombre, u.telefono", {"nombre": "Vera Z", "telefono": "300", "foto_url": None,
                                                      "bio": "hola", "instagram": "vera", "pago_metodo": "nequi",
                                                      "pago_detalle": "300"})])
    datos = referido_perfil.PerfilIn(nombre="Vera Z", telefono="300", bio="hola", instagram="@vera",
                                     pago_metodo="nequi", pago_detalle="300").model_dump()
    out = await referido_perfil.guardar(pool, "afiliado", 9, datos)
    assert out["bio"] == "hola"
    (_, args), = pool.sql_con("UPDATE public.afiliados SET")
    assert args == (9, None, "hola", "vera", "nequi", "300")
    assert pool.sql_con("UPDATE usuarios SET nombre")


@pytest.mark.asyncio
async def test_guardar_perfil_de_quien_no_es_afiliado_devuelve_none():
    pool = FakePool([("RETURNING id", None)])
    assert await referido_perfil.guardar(pool, "embajador", 9, referido_perfil.PerfilEmbajadorIn(nombre="Ana").model_dump()) is None
    assert not pool.sql_con("UPDATE usuarios SET nombre")


# ---------- resolver del enlace corto ----------

async def _resolver(pool, codigo):
    return await afiliados.resolver.__wrapped__(request=None, codigo=codigo, pool=pool)


@pytest.mark.asyncio
async def test_resolver_afiliado_y_embajador():
    pool = FakePool([("FROM public.afiliados a", {"codigo": "vera", "nombre": "Vera Zuluaga"})])
    assert await _resolver(pool, "VERA") == {"tipo": "afiliado", "codigo": "vera", "nombre": "Vera", "barrio_id": None}
    pool = FakePool([("FROM public.embajadores e", {"codigo": "ana-cand", "barrio_id": 191, "nombre": "Ana L"})])
    assert await _resolver(pool, "ana-cand") == {"tipo": "embajador", "codigo": "ana-cand", "nombre": "Ana", "barrio_id": 191}


@pytest.mark.asyncio
@pytest.mark.parametrize("codigo", ["no-existe", "ab", "con espacio", "x" * 40])
async def test_resolver_codigo_desconocido_o_malo_es_404(codigo):
    with pytest.raises(HTTPException) as e:
        await _resolver(FakePool([]), codigo)
    assert e.value.status_code == 404


# ---------- la migración ----------

def test_migracion_0187():
    m = (RAIZ / "alembic" / "versions" / "0187_comisiones_usd_liquidacion_utm_perfil.py").read_text(encoding="utf-8")
    assert 'revision = "0187"' in m and 'down_revision = "0186"' in m
    for col in ("monto_usd", "comision_pct", "comision_usd", "pago_tipo", "liquidacion", "atribucion_meta",
                "pago_metodo", "pago_detalle"):
        assert col in m
    assert "por_pagar" in m and "ADD COLUMN IF NOT EXISTS" in m


def test_el_correo_de_aprobacion_muestra_el_enlace_corto():
    from api.utils.email import _enlace_visible

    assert _enlace_visible("https://www.medellinsocial.com", "vera-zuluaga") == "medellinsocial.com/vera-zuluaga"
    assert _enlace_visible("http://localhost:5173/", "laura") == "localhost:5173/laura"
