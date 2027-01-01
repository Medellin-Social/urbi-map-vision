"""Pagos a afiliados y embajadores: registrar un pago (lote), revertirlo, reembolsos, datos fiscales,
conteo de personas y aceptación de términos. Sin base de datos: una conexión falsa responde por fragmento
de SQL y deja un registro de lo que se ejecutó."""
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from api import consent, legal
from api.routers import afiliados, embajadores
from api.services import referido_comun, referido_detalle, referido_fiscal, referido_pagos
from api.services.comisiones_service import ComisionError

RAIZ = Path(__file__).resolve().parents[2]
AHORA = datetime(2027, 1, 1, 12, 0, tzinfo=timezone.utc)


class _Tx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class FakeConn:
    """`respuestas`: [(fragmento_sql, valor o función(*args))]; gana el primero que coincida."""

    def __init__(self, respuestas):
        self.respuestas = respuestas
        self.log = []

    def _resp(self, sql, a):
        for frag, val in self.respuestas:
            if frag in sql:
                return val(*a) if callable(val) else val
        return None

    async def fetchval(self, sql, *a):
        self.log.append((sql, a))
        return self._resp(sql, a)

    async def fetchrow(self, sql, *a):
        self.log.append((sql, a))
        return self._resp(sql, a)

    async def fetch(self, sql, *a):
        self.log.append((sql, a))
        return self._resp(sql, a) or []

    async def execute(self, sql, *a):
        self.log.append((sql, a))

    def transaction(self):
        return _Tx()

    def sql_con(self, fragmento):
        return [(s, a) for s, a in self.log if fragmento in s]

    def escribio(self):
        """True si se ejecutó algún INSERT/UPDATE/DELETE (un SELECT … FOR UPDATE no cuenta)."""
        return any(s.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE", "WITH")) for s, _ in self.log)


@pytest.fixture
def avisos(monkeypatch):
    """Registra las notificaciones en vez de escribirlas."""
    enviados = []

    async def _notificar(db, usuario_id, tipo, titulo, cuerpo=None, url=None, dedupe_key=None):
        enviados.append({"usuario_id": usuario_id, "titulo": titulo, "cuerpo": cuerpo, "url": url,
                         "dedupe": dedupe_key})
        return True

    monkeypatch.setattr(referido_pagos, "notificar", _notificar)
    return enviados


# ---------- datos fiscales ----------

def _fiscal(**kw):
    base = dict(tipo_persona="natural", pais="CO", tipo_documento="CC", numero_documento="1037000111",
                razon_social=None, direccion="Calle 10 # 20-30", ciudad="Medellín", banco="Bancolombia",
                tipo_cuenta="ahorros", numero_cuenta="123456789", titular="Vera Z", verificado_at=None,
                verificado_por=None)
    base.update(kw)
    return base


def test_sin_datos_fiscales_falta_todo_y_estan_incompletos():
    assert "numero_documento" in referido_fiscal.faltan(None, "nequi")
    assert referido_fiscal.estado(None, "nequi") == "incompletos"


def test_datos_completos_y_verificados():
    assert referido_fiscal.faltan(_fiscal(), "nequi") == []
    assert referido_fiscal.estado(_fiscal(), "nequi") == "completos"
    assert referido_fiscal.estado(_fiscal(verificado_at=AHORA), "nequi") == "verificados"


def test_persona_juridica_pide_razon_social():
    assert referido_fiscal.faltan(_fiscal(tipo_persona="juridica", tipo_documento="NIT"), "nequi") == ["razon_social"]
    assert referido_fiscal.faltan(
        _fiscal(tipo_persona="juridica", tipo_documento="NIT", razon_social="Vera SAS"), "nequi") == []


def test_sin_forma_de_cobro_ni_cuenta_falta_como_cobrar():
    assert referido_fiscal.faltan(_fiscal(numero_cuenta=None), None) == ["forma_de_cobro"]
    assert referido_fiscal.faltan(_fiscal(numero_cuenta=None), "paypal") == []     # eligió cómo cobrar
    assert referido_fiscal.faltan(_fiscal(), None) == []                           # o dejó una cuenta


def test_la_mascara_solo_deja_los_ultimos_cuatro():
    assert referido_fiscal.mascara("1037000111") == "••••0111"
    assert referido_fiscal.mascara("123") == "••••"
    assert referido_fiscal.mascara(None) is None and referido_fiscal.mascara("") is None


def test_el_formulario_fiscal_valida_pais_y_documento():
    ok = referido_fiscal.DatosFiscalesIn(tipo_persona="natural", pais="co", tipo_documento="CC",
                                         numero_documento="1.037.000-111")
    assert ok.pais == "CO"
    with pytest.raises(ValidationError):
        referido_fiscal.DatosFiscalesIn(tipo_persona="natural", pais="COL", tipo_documento="CC")
    with pytest.raises(ValidationError):
        referido_fiscal.DatosFiscalesIn(tipo_persona="natural", tipo_documento="CC", numero_documento="12;DROP")
    with pytest.raises(ValidationError):
        referido_fiscal.DatosFiscalesIn(tipo_persona="natural", tipo_documento="CC", ciudad="<script>x</script>")
    with pytest.raises(ValidationError):
        referido_fiscal.DatosFiscalesIn(tipo_persona="otra", tipo_documento="CC")


_PERSONA_AFI = {"pago_metodo": "nequi", "pago_detalle": "3001234567"}


@pytest.mark.asyncio
async def test_guardar_datos_de_quien_no_es_afiliado_ni_embajador_se_rechaza():
    conn = FakeConn([])
    d = referido_fiscal.DatosFiscalesIn(tipo_persona="natural", tipo_documento="CC", numero_documento="1037000111")
    with pytest.raises(referido_fiscal.FiscalError) as e:
        await referido_fiscal.guardar(conn, 5, d)
    assert e.value.status == 403 and not conn.sql_con("INSERT INTO")


@pytest.mark.asyncio
async def test_guardar_sin_numero_de_documento_y_sin_uno_previo_se_rechaza():
    conn = FakeConn([("FROM public.afiliados WHERE usuario_id", _PERSONA_AFI)])
    d = referido_fiscal.DatosFiscalesIn(tipo_persona="natural", tipo_documento="CC")
    with pytest.raises(referido_fiscal.FiscalError) as e:
        await referido_fiscal.guardar(conn, 5, d)
    assert e.value.status == 422


@pytest.mark.asyncio
async def test_cambiar_el_documento_quita_la_verificacion_pero_dejarlo_vacio_conserva_todo():
    previo = _fiscal(verificado_at=AHORA, verificado_por="admin@x.co")
    conn = FakeConn([("FROM public.afiliados WHERE usuario_id", _PERSONA_AFI),
                     ("FROM public.referido_datos_fiscales WHERE usuario_id", previo)])
    # Mismo documento y cuenta (vacíos = los de antes): la verificación se conserva.
    await referido_fiscal.guardar(conn, 5, referido_fiscal.DatosFiscalesIn(
        tipo_persona="natural", tipo_documento="CC", direccion="Calle nueva 1", ciudad="Bello"))
    (_, a), = conn.sql_con("INSERT INTO public.referido_datos_fiscales")
    assert a[4] == "1037000111" and a[10] == "123456789" and a[12] is False
    # Documento distinto: hay que volver a verificarlo.
    conn2 = FakeConn([("FROM public.afiliados WHERE usuario_id", _PERSONA_AFI),
                      ("FROM public.referido_datos_fiscales WHERE usuario_id", previo)])
    await referido_fiscal.guardar(conn2, 5, referido_fiscal.DatosFiscalesIn(
        tipo_persona="natural", tipo_documento="CC", numero_documento="999888777"))
    (_, a2), = conn2.sql_con("INSERT INTO public.referido_datos_fiscales")
    assert a2[4] == "999888777" and a2[12] is True


@pytest.mark.asyncio
async def test_la_vista_del_panel_no_devuelve_numeros_completos():
    conn = FakeConn([("FROM public.embajadores WHERE usuario_id", {"pago_metodo": None, "pago_detalle": None}),
                     ("FROM public.referido_datos_fiscales WHERE usuario_id", _fiscal(numero_cuenta="9876543210"))])
    v = await referido_fiscal.vista_panel(conn, 7)
    assert v["programa"] == "embajador" and v["completos"] is True and v["faltan"] == []
    assert v["datos"]["numero_documento_mask"] == "••••0111" and v["datos"]["numero_cuenta_mask"] == "••••3210"
    assert "1037000111" not in str(v) and "9876543210" not in str(v)
    assert v["minimo_pago_usd"] == referido_comun.PAGO_MINIMO_USD
    assert await referido_fiscal.vista_panel(FakeConn([]), 99) is None      # ni afiliado ni embajador


# ---------- registrar un pago ----------

def _lote_desde(fuente, referidor_id, usuario_id, monto_usd, trm, monto_cop, retencion, neto_cop, metodo, detalle,
                referencia, comprobante_url, soporte_numero, ventas, liquidado_por, nota):
    return {"id": 41, "fuente": fuente, "referidor_id": referidor_id, "created_at": AHORA, "monto_usd": monto_usd,
            "trm_cop": trm, "monto_cop": monto_cop, "retencion_cop": retencion, "neto_cop": neto_cop,
            "metodo": metodo, "referencia": referencia, "comprobante_url": comprobante_url,
            "soporte_numero": soporte_numero, "estado": "pagada", "ventas": ventas, "liquidado_por": liquidado_por,
            "nota": nota, "revertido_motivo": None}


def _conn_pago(comisiones, fiscal=None, sin_monto=0, persona=None):
    persona = persona if persona is not None else {"id": 3, "usuario_id": 30, **_PERSONA_AFI}
    return FakeConn([
        ("pago_metodo, pago_detalle FROM public.afiliados WHERE id", persona),
        ("FROM public.referido_datos_fiscales", _fiscal() if fiscal is None else (fiscal or None)),
        ("SELECT id, comision_usd FROM public.afiliado_referido", [{"id": i, "comision_usd": c}
                                                                    for i, c in comisiones]),
        ("SELECT COUNT(*) FROM public.afiliado_referido", sin_monto),
        ("INSERT INTO public.referido_liquidacion", _lote_desde),
    ])


@pytest.mark.asyncio
async def test_registrar_pago_deja_un_lote_con_trm_retencion_y_marca_las_ventas(avisos):
    conn = _conn_pago([(1, 49.5), (2, 10.5)], sin_monto=1)
    out = await referido_pagos.registrar_pago(
        conn, "afiliado", 3, admin_email="admin@x.co", trm_cop=4000, retencion_cop=10000,
        referencia="TRF-881", soporte_numero="CC-0012")
    assert (out["monto_usd"], out["trm_cop"], out["monto_cop"], out["retencion_cop"], out["neto_cop"]) == (
        60.0, 4000.0, 240000.0, 10000.0, 230000.0)
    assert out["ventas"] == 2 and out["sin_monto"] == 1 and out["referencia"] == "TRF-881"
    assert out["metodo"] == "nequi" and out["liquidado_por"] == "admin@x.co"
    (sql, a), = conn.sql_con("SET liquidacion = 'pagada'")
    assert "liquidacion_id = $2" in sql and a[0] == [1, 2] and a[1] == 41
    assert avisos[0]["dedupe"] == "pago:41" and avisos[0]["usuario_id"] == 30
    assert avisos[0]["url"] == "/afiliado/panel#ganancias"


@pytest.mark.asyncio
async def test_sin_datos_fiscales_completos_no_se_paga_y_no_se_toca_nada(avisos):
    conn = _conn_pago([(1, 60.0)], fiscal=False)          # sin fila fiscal
    with pytest.raises(ComisionError) as e:
        await referido_pagos.registrar_pago(conn, "afiliado", 3, admin_email="a@x.co", trm_cop=4000)
    assert e.value.status == 409 and "fiscales" in str(e.value)
    assert not conn.escribio() and not avisos


@pytest.mark.asyncio
async def test_por_debajo_del_minimo_se_acumula(avisos):
    conn = _conn_pago([(1, 15.0)])
    with pytest.raises(ComisionError) as e:
        await referido_pagos.registrar_pago(conn, "afiliado", 3, admin_email="a@x.co", trm_cop=4000)
    assert e.value.status == 409 and "mínimo" in str(e.value)
    assert not conn.sql_con("INSERT INTO")


@pytest.mark.asyncio
async def test_si_los_reembolsos_compensan_lo_ganado_no_se_paga(avisos):
    conn = _conn_pago([(1, 50.0), (2, -50.0)])
    with pytest.raises(ComisionError) as e:
        await referido_pagos.registrar_pago(conn, "afiliado", 3, admin_email="a@x.co", trm_cop=4000)
    assert e.value.status == 409 and "reembolsos" in str(e.value)
    conn2 = _conn_pago([(1, 50.0), (2, -80.0)])
    with pytest.raises(ComisionError):
        await referido_pagos.registrar_pago(conn2, "afiliado", 3, admin_email="a@x.co", trm_cop=4000)
    assert not conn.sql_con("INSERT INTO") and not conn2.sql_con("INSERT INTO")


@pytest.mark.asyncio
async def test_un_reembolso_se_descuenta_del_total_a_pagar(avisos):
    conn = _conn_pago([(1, 80.0), (2, -20.0)])
    out = await referido_pagos.registrar_pago(conn, "afiliado", 3, admin_email="a@x.co", trm_cop=4000)
    assert out["monto_usd"] == 60.0 and out["ventas"] == 2


@pytest.mark.asyncio
async def test_sin_comisiones_por_pagar_o_persona_inexistente(avisos):
    with pytest.raises(ComisionError) as e:
        await referido_pagos.registrar_pago(_conn_pago([]), "afiliado", 3, admin_email="a@x.co", trm_cop=4000)
    assert e.value.status == 409
    conn = FakeConn([("pago_metodo, pago_detalle FROM", None)])
    with pytest.raises(ComisionError) as e:
        await referido_pagos.registrar_pago(conn, "afiliado", 99, admin_email="a@x.co", trm_cop=4000)
    assert e.value.status == 404
    with pytest.raises(ComisionError) as e:
        await referido_pagos.registrar_pago(conn, "otro", 1, admin_email="a@x.co", trm_cop=4000)
    assert e.value.status == 422


@pytest.mark.asyncio
async def test_la_trm_sale_del_sistema_solo_si_es_una_tasa_real(avisos, monkeypatch):
    from api.services import trm_service

    async def _fallback(_):
        return 4100.0, None                      # valor de respaldo del entorno, no una tasa vigente

    monkeypatch.setattr(trm_service, "get_trm", _fallback)
    conn = _conn_pago([(1, 60.0)])
    with pytest.raises(ComisionError) as e:
        await referido_pagos.registrar_pago(conn, "afiliado", 3, admin_email="a@x.co")
    assert e.value.status == 409 and "TRM" in str(e.value) and not conn.sql_con("INSERT INTO")

    async def _real(_):
        return 4100.0, "2026-12-31"

    monkeypatch.setattr(trm_service, "get_trm", _real)
    out = await referido_pagos.registrar_pago(_conn_pago([(1, 60.0)]), "afiliado", 3, admin_email="a@x.co")
    assert out["trm_cop"] == 4100.0 and out["monto_cop"] == 246000.0


@pytest.mark.asyncio
async def test_trm_y_retencion_fuera_de_rango_se_rechazan(avisos):
    for kw in ({"trm_cop": 3}, {"trm_cop": 99999}, {"trm_cop": 4000, "retencion_cop": -1},
               {"trm_cop": 4000, "retencion_cop": 999_999_999}):
        conn = _conn_pago([(1, 60.0)])
        with pytest.raises(ComisionError) as e:
            await referido_pagos.registrar_pago(conn, "afiliado", 3, admin_email="a@x.co", **kw)
        assert e.value.status == 422 and not conn.sql_con("INSERT INTO")


# ---------- revertir un pago ----------

def _lote_fila(estado="pagada"):
    return {"id": 41, "fuente": "afiliado", "usuario_id": 30, "monto_usd": 60.0, "estado": estado}


@pytest.mark.asyncio
async def test_revertir_un_pago_libera_sus_ventas_y_avisa(avisos):
    conn = FakeConn([("FROM public.referido_liquidacion WHERE id", _lote_fila()), ("SELECT COUNT(*) FROM r", 2)])
    out = await referido_pagos.revertir_lote(conn, 41, "Se registró dos veces", "admin@x.co")
    assert out == {"id": 41, "estado": "revertida", "ventas": 2}
    (sql, a), = conn.sql_con("SET estado = 'revertida'")
    assert a == (41, "admin@x.co", "Se registró dos veces")
    (sql2, a2), = conn.sql_con("liquidacion_id = NULL")
    assert "liquidacion = 'por_pagar'" in sql2 and a2[0] == 41 and "Pago #41 revertido" in a2[1]
    assert avisos[0]["dedupe"] == "pago:41:revertido"


@pytest.mark.asyncio
async def test_revertir_exige_motivo_y_un_pago_vigente(avisos):
    conn = FakeConn([("FROM public.referido_liquidacion WHERE id", _lote_fila())])
    with pytest.raises(ComisionError) as e:
        await referido_pagos.revertir_lote(conn, 41, " x ", "admin@x.co")
    assert e.value.status == 422
    with pytest.raises(ComisionError) as e:
        await referido_pagos.revertir_lote(FakeConn([]), 41, "Motivo válido", "admin@x.co")
    assert e.value.status == 404
    ya = FakeConn([("FROM public.referido_liquidacion WHERE id", _lote_fila("revertida"))])
    with pytest.raises(ComisionError) as e:
        await referido_pagos.revertir_lote(ya, 41, "Motivo válido", "admin@x.co")
    assert e.value.status == 409 and not ya.escribio()


# ---------- reembolsos ----------

def _venta(**kw):
    base = dict(id=10, persona_id=3, origen="directo", referido_usuario_id=77, producto_tipo="plan",
                producto_ref="hot_spot", barrio_id=None, monto_usd=100.0, comision_pct=50.0, comision_usd=50.0,
                liquidacion="por_pagar", reembolsado_at=None)
    base.update(kw)
    return base


def _conn_reembolso(afiliado=(), embajador=(), ya=0.0, ajustes=0):
    return FakeConn([
        ("FROM public.afiliado_referido WHERE pago_ref", list(afiliado)),
        ("FROM public.embajador_comision WHERE pago_ref", list(embajador)),
        ("COALESCE(-SUM(monto_usd), 0)", ya),
        ("SELECT COUNT(*) FROM public.afiliado_referido WHERE ajusta_id", ajustes),
        ("SELECT COUNT(*) FROM public.embajador_comision WHERE ajusta_id", ajustes),
        ("SELECT usuario_id FROM public.afiliados", 30),
        ("SELECT usuario_id FROM public.embajadores", 40),
    ])


@pytest.mark.asyncio
async def test_reembolso_total_de_una_venta_sin_pagar_la_anula(avisos):
    conn = _conn_reembolso(afiliado=[_venta()])
    r = await referido_pagos.reembolsar_venta(conn, "o1", "El cliente pidió la devolución")
    assert r == {"filas": 1, "anuladas": 1, "ajustes": 0, "total_descontado_usd": 50.0, "ya_reembolsadas": 0}
    (sql, a), = conn.sql_con("SET liquidacion = 'anulada'")
    assert "reembolsado_at = NOW()" in sql and a[0] == 10 and "Reembolso (consola)" in a[1]
    assert not conn.sql_con("INSERT INTO")
    assert avisos[0]["dedupe"] == "reembolso:o1:30" and "US$50.00" in avisos[0]["cuerpo"]


@pytest.mark.asyncio
async def test_reembolso_de_una_venta_ya_pagada_agrega_un_ajuste_negativo(avisos):
    conn = _conn_reembolso(afiliado=[_venta(liquidacion="pagada")])
    r = await referido_pagos.reembolsar_venta(conn, "o1", "Devolución total", origen_evento="ghl")
    assert r["ajustes"] == 1 and r["anuladas"] == 0 and r["total_descontado_usd"] == 50.0
    (sql, a), = conn.sql_con("INSERT INTO public.afiliado_referido")
    assert "'ajuste'" in sql and "'por_pagar'" in sql
    # afiliado_id, referido_usuario_id, producto_tipo, producto_ref, pago_ref, monto, pct, comision, nota, ajusta_id
    assert a[0] == 3 and a[4] == "reembolso:o1:1" and a[5] == -100.0 and a[6] == 50.0 and a[7] == -50.0
    assert "Reembolso (ghl)" in a[8] and a[9] == 10
    assert conn.sql_con("SET reembolsado_at = NOW()")        # la venta original queda marcada como reembolsada
    assert not conn.sql_con("SET liquidacion = 'anulada'")   # y lo pagado no se toca


@pytest.mark.asyncio
async def test_reembolso_parcial_descuenta_la_parte_y_no_marca_la_venta(avisos):
    conn = _conn_reembolso(afiliado=[_venta(liquidacion="pagada")])
    r = await referido_pagos.reembolsar_venta(conn, "o1", "Devolvieron una parte", monto_reembolso_usd=40)
    assert r["ajustes"] == 1 and r["total_descontado_usd"] == 20.0
    (_, a), = conn.sql_con("INSERT INTO public.afiliado_referido")
    assert a[5] == -40.0 and a[7] == -20.0
    assert not conn.sql_con("SET reembolsado_at = NOW()")


@pytest.mark.asyncio
async def test_el_reembolso_no_puede_superar_lo_que_pago_el_cliente(avisos):
    # Ya se le devolvieron 40 de 100: quedan 60.
    conn = _conn_reembolso(afiliado=[_venta(liquidacion="pagada")], ya=40.0, ajustes=1)
    with pytest.raises(ComisionError) as e:
        await referido_pagos.reembolsar_venta(conn, "o1", "Otro reembolso parcial", monto_reembolso_usd=70)
    assert e.value.status == 409 and not conn.sql_con("INSERT INTO")
    r = await referido_pagos.reembolsar_venta(conn, "o1", "Devolvieron el resto", monto_reembolso_usd=60)
    assert r["ajustes"] == 1
    (_, a), = conn.sql_con("INSERT INTO public.afiliado_referido")
    assert a[4] == "reembolso:o1:2" and a[5] == -60.0
    assert conn.sql_con("SET reembolsado_at = NOW()")        # con este ya quedó todo devuelto


@pytest.mark.asyncio
async def test_repetir_el_reembolso_no_descuenta_dos_veces(avisos):
    conn = _conn_reembolso(afiliado=[_venta(liquidacion="anulada", reembolsado_at=AHORA)])
    # La consulta real excluye lo anulado; aquí la fila ya marcada llega igual y se ignora.
    r = await referido_pagos.reembolsar_venta(conn, "o1", "Evento repetido de GHL")
    assert r == {"filas": 0, "anuladas": 0, "ajustes": 0, "total_descontado_usd": 0.0, "ya_reembolsadas": 1}
    assert not conn.escribio() and not avisos


@pytest.mark.asyncio
async def test_un_pago_sin_comision_no_hace_nada(avisos):
    conn = _conn_reembolso()
    r = await referido_pagos.reembolsar_venta(conn, "sin-referido", "Reembolso de un cliente normal")
    assert r["filas"] == 0 and r["ya_reembolsadas"] == 0
    assert not conn.escribio()


@pytest.mark.asyncio
async def test_reembolso_corrige_tambien_al_embajador_y_su_override(avisos):
    directo = _venta(id=21, persona_id=8, origen="directo", barrio_id=191, comision_pct=10.0, comision_usd=10.0,
                     liquidacion="pagada")
    override = _venta(id=22, persona_id=9, origen="override", barrio_id=191, comision_pct=5.0, comision_usd=5.0)
    conn = _conn_reembolso(afiliado=[_venta()], embajador=[directo, override])
    r = await referido_pagos.reembolsar_venta(conn, "o1", "Devolución completa del pago")
    assert (r["filas"], r["anuladas"], r["ajustes"]) == (3, 2, 1)
    assert r["total_descontado_usd"] == 65.0                  # 50 (anulada) + 5 (override) + 10 (ajuste)
    (_, a), = conn.sql_con("INSERT INTO public.embajador_comision")
    assert a[0] == 8 and a[1] == "directo" and a[6] == 191 and a[7] == -100.0 and a[9] == -10.0 and a[11] == 21
    assert {v["dedupe"] for v in avisos} == {"reembolso:o1:30", "reembolso:o1:40"}


@pytest.mark.asyncio
async def test_reembolso_valida_sus_datos():
    for pago_ref, motivo, monto in (("", "Motivo válido", None), ("o1", "no", None), ("o1", "Motivo válido", 0),
                                    ("o1", "Motivo válido", -5)):
        conn = _conn_reembolso(afiliado=[_venta()])
        with pytest.raises(ComisionError) as e:
            await referido_pagos.reembolsar_venta(conn, pago_ref, motivo, monto)
        assert e.value.status == 422 and not conn.escribio()


# ---------- conteo de personas sin límite ----------

def _f(creada, estado="pagado", atrib=False, usuario=1, liq="por_pagar", tipo="primero", reemb=None):
    return {"created_at": creada, "estado": estado, "es_atribucion": atrib, "referido_usuario_id": usuario,
            "liquidacion": liq, "pago_tipo": tipo, "reembolsado_at": reemb}


def test_contar_personas_cuenta_todo_el_libro_no_solo_las_ultimas_200():
    filas = []
    for u in range(300):                                        # más que el tope de 200 filas del panel
        filas.append(_f(AHORA, estado="pendiente", atrib=True, usuario=u))
        if u < 120:
            filas.append(_f(AHORA, usuario=u))                  # 120 pagaron
            filas.append(_f(AHORA, usuario=u, tipo="recurrente"))   # y renovaron
    c = referido_detalle.contar_personas(filas)
    assert c["total"] == 300 and c["pendientes"] == 300
    assert c["pagados"] == 120 and c["pagos"] == 240 and c["conversion_pct"] == 40


def test_un_reembolso_o_un_pago_anulado_no_cuenta_como_pagando():
    filas = [
        _f(AHORA, estado="pendiente", atrib=True, usuario=1),
        _f(AHORA, usuario=1, reemb=AHORA),                      # lo reembolsaron
        _f(AHORA, usuario=1, liq="anulada"),                    # anulado
        _f(AHORA, usuario=1, tipo="ajuste", liq="por_pagar"),   # la fila negativa del reembolso
    ]
    c = referido_detalle.contar_personas(filas)
    assert c["total"] == 1 and c["pagados"] == 0 and c["pagos"] == 0 and c["conversion_pct"] == 0
    assert referido_detalle.contar_personas([])["conversion_pct"] is None


# ---------- términos del programa ----------

def test_sin_aceptar_los_terminos_no_hay_solicitud():
    with pytest.raises(HTTPException) as e:
        consent.exigir_terminos_programa(False)
    assert e.value.status_code == 422
    consent.exigir_terminos_programa(True)


def test_el_formulario_de_aplicar_pide_aceptar_los_terminos_por_defecto_en_falso():
    base = dict(nombre="Vera", email="vera@example.com", redes="instagram.com/vera",
                motivacion="Quiero referir negocios de mi barrio")
    assert afiliados.AplicarAfiliadoIn(**base, codigo="vera").acepta_terminos is False
    assert embajadores.AplicarEmbajadorIn(**base, barrio_id=1, codigo="vera").acepta_terminos is False
    assert afiliados.AplicarAfiliadoIn(**base, codigo="vera", acepta_terminos=True).acepta_terminos is True


@pytest.mark.asyncio
async def test_la_prueba_de_aceptacion_guarda_version_ip_y_navegador():
    conn = FakeConn([])
    await consent.registrar_terminos_programa(conn, "Vera@Example.com", "afiliado", "1.2.3.4", "Mozilla/5.0")
    (sql, a), = conn.sql_con("programa_terminos_aceptacion")
    assert "ON CONFLICT" in sql and "DO NOTHING" in sql
    assert "afiliado" in a and "1.2.3.4" in a and "Mozilla/5.0" in a and legal.TERMINOS_PROGRAMA_VERSION in a


# ---------- migración 0193 ----------

def test_migracion_0193_protege_el_libro_y_crea_pagos_fiscales_y_terminos():
    m = (RAIZ / "alembic" / "versions" / "0193_pagos_afiliados_embajadores.py").read_text(encoding="utf-8")
    assert 'revision = "0193"' in m and 'down_revision = "0192"' in m
    for pieza in ("referido_liquidacion", "referido_datos_fiscales", "programa_terminos_aceptacion",
                  "liquidacion_id", "ajusta_id", "reembolsado_at", "fn_libro_comisiones_inmutable",
                  "ON DELETE RESTRICT", "CASCADE", "'ajuste'"):
        assert pieza in m, pieza
    assert "def downgrade" in m


def test_migracion_0194_guarda_desde_cuando_cuenta_cada_cliente_para_la_bajada_de_24_meses():
    m = (RAIZ / "alembic" / "versions" / "0194_embajador_bajada_24_meses.py").read_text(encoding="utf-8")
    assert 'revision = "0194"' in m and 'down_revision = "0193"' in m
    for pieza in ("primer_pago_at", "cliente_usuario_id", "ON DELETE SET NULL", "IF NOT EXISTS"):
        assert pieza in m, pieza
    assert "DROP COLUMN IF EXISTS primer_pago_at" in m and "DROP COLUMN IF EXISTS cliente_usuario_id" in m


def test_las_migraciones_siguen_en_una_sola_cadena_con_0194_como_cabeza():
    import re
    revs, downs = {}, set()
    for p in (RAIZ / "alembic" / "versions").glob("*.py"):
        t = p.read_text(encoding="utf-8")
        rev = re.search(r'^revision\s*=\s*["\']([^"\']+)["\']', t, re.M)
        dn = re.search(r'^down_revision\s*=\s*["\']([^"\']+)["\']', t, re.M)
        if rev:
            revs[rev.group(1)] = dn.group(1) if dn else None
            if dn:
                downs.add(dn.group(1))
    cabezas = [r for r in revs if r not in downs]
    assert cabezas == ["0194"], cabezas


# ---------- reembolso desde GHL ----------

class _PoolDe:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        conn = self.conn

        class _Acq:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, *a):
                return False
        return _Acq()


@pytest.mark.asyncio
async def test_el_webhook_de_ghl_reembolsa_con_el_pago_ref_y_un_monto_opcional(monkeypatch):
    from api.routers import ghl_webhook
    visto = []

    async def _reembolsar(conn, pago_ref, motivo, monto=None, origen_evento="consola"):
        visto.append((pago_ref, motivo, monto, origen_evento))
        return {"filas": 0, "anuladas": 0, "ajustes": 0, "total_descontado_usd": 0.0, "ya_reembolsadas": 0}

    monkeypatch.setattr(referido_pagos, "reembolsar_venta", _reembolsar)
    monkeypatch.setattr(ghl_webhook, "get_pool", lambda: _PoolDe(FakeConn([])))
    assert ghl_webhook._HANDLERS["reembolso"] is ghl_webhook._pago_reembolso
    await ghl_webhook._pago_reembolso({"properties": {"pago_ref": "ord_9", "monto_usd": "40", "motivo": "Cliente pidió devolución"}})
    await ghl_webhook._pago_reembolso({"pago_ref": "ord_10"})
    assert visto == [("ord_9", "Cliente pidió devolución", 40.0, "ghl"), ("ord_10", "Reembolso desde GHL", None, "ghl")]


@pytest.mark.asyncio
async def test_el_webhook_de_reembolso_rechaza_un_pago_ref_vacio_o_sin_resolver_y_un_monto_malo(monkeypatch):
    from api.routers import ghl_webhook
    monkeypatch.setattr(ghl_webhook, "get_pool", lambda: _PoolDe(FakeConn([])))
    for payload in ({}, {"pago_ref": "{{order.id}}"}, {"pago_ref": "null"},
                    {"pago_ref": "ord_1", "monto_usd": "mucho"}):
        with pytest.raises(HTTPException) as e:
            await ghl_webhook._pago_reembolso(payload)
        assert e.value.status_code == 400


@pytest.mark.asyncio
async def test_el_webhook_de_reembolso_devuelve_el_error_del_servicio(monkeypatch):
    from api.routers import ghl_webhook

    async def _falla(*a, **k):
        raise ComisionError(409, "El reembolso es mayor que lo que pagó el cliente.")

    monkeypatch.setattr(referido_pagos, "reembolsar_venta", _falla)
    monkeypatch.setattr(ghl_webhook, "get_pool", lambda: _PoolDe(FakeConn([])))
    with pytest.raises(HTTPException) as e:
        await ghl_webhook._pago_reembolso({"pago_ref": "ord_1", "monto_usd": 999})
    assert e.value.status_code == 409
