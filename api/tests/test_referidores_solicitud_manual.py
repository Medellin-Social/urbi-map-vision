"""Afiliados y embajadores NO se activan al aplicar: la solicitud queda 'nuevo' y recién al aprobarla
(consola) se crean la cuenta, el código y el panel. Sin base de datos: un pool falso que responde por
fragmento de SQL y deja un registro de lo que se ejecutó."""
import inspect
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from api.routers import afiliados, embajadores
from api.services import afiliado_service, aplicaciones_service, embajador_service


class _Tx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class FakePool:
    """Hace de pool y de conexión a la vez. `respuestas`: [(fragmento_sql, valor)], gana el primero."""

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

    def inserts(self, tabla):
        return [s for s, _ in self.log if "INSERT INTO" in s and tabla in s]


@pytest.fixture(autouse=True)
def _sin_efectos_externos(monkeypatch):
    async def _consent(*a, **k):
        return None

    def _spawn(coro):
        coro.close()  # GHL / correo: no se envía nada en el test

    monkeypatch.setattr(afiliados, "registrar_consentimiento", _consent)
    monkeypatch.setattr(embajadores, "registrar_consentimiento", _consent)
    monkeypatch.setattr(afiliados.ghl_client, "spawn", _spawn)
    monkeypatch.setattr(embajadores.ghl_client, "spawn", _spawn)
    monkeypatch.setattr(aplicaciones_service, "spawn", _spawn)


def _afi(**kw):
    base = dict(nombre="Vera Zuluaga", email="vera@example.com", redes="https://instagram.com/vera",
                motivacion="Tengo una comunidad de comerciantes en Laureles", codigo="vera-zuluaga", habeas_data=True,
                acepta_terminos=True)
    return afiliados.AplicarAfiliadoIn(**{**base, **kw})


def _emb(**kw):
    base = dict(nombre="Ana Lopez", email="ana@example.com", barrio_id=191, codigo="ana-candelaria",
                redes="https://instagram.com/ana", motivacion="Vivo en el barrio hace diez años",
                habeas_data=True, acepta_terminos=True)
    return embajadores.AplicarEmbajadorIn(**{**base, **kw})


# Lo mínimo de un Request que usa el endpoint: IP del cliente y navegador (prueba de aceptación de términos).
_REQ = SimpleNamespace(client=SimpleNamespace(host="203.0.113.7"), headers={"user-agent": "pytest"})


async def _aplicar_afi(pool, body):
    return await afiliados.aplicar_afiliado.__wrapped__(request=_REQ, body=body, pool=pool)


async def _aplicar_emb(pool, body):
    return await embajadores.aplicar_embajador.__wrapped__(request=_REQ, body=body, pool=pool)


# ---------- aplicar: queda pendiente, no se activa nada ----------

@pytest.mark.asyncio
async def test_afiliado_aplica_y_queda_pendiente_sin_cuenta_ni_codigo():
    pool = FakePool([("INSERT INTO public.aplicacion_referidor", 7)])
    r = await _aplicar_afi(pool, _afi())
    assert r.estado == "nuevo" and r.codigo is None and r.aplicacion_id == 7
    ins = pool.inserts("aplicacion_referidor")
    assert len(ins) == 1 and "'nuevo'" in ins[0] and "'aprobado'" not in ins[0]
    assert not pool.inserts("usuarios") and not pool.inserts("afiliados")      # ni cuenta ni perfil
    pedido = [a for s, a in pool.log if "INSERT INTO public.aplicacion_referidor" in s][0]
    assert "vera-zuluaga" in pedido and "https://instagram.com/vera" in pedido  # guarda código pedido y redes


@pytest.mark.asyncio
async def test_sin_aceptar_los_terminos_no_se_guarda_ninguna_solicitud():
    for aplicar, modelo, kw in ((_aplicar_afi, _afi, {}), (_aplicar_emb, _emb, {})):
        pool = FakePool([("FROM raw.barrios", 1), ("INSERT INTO public.aplicacion_referidor", 7)])
        with pytest.raises(HTTPException) as e:
            await aplicar(pool, modelo(acepta_terminos=False))
        assert e.value.status_code == 422 and "términos" in e.value.detail
        assert not pool.inserts("aplicacion_referidor") and not pool.inserts("programa_terminos_aceptacion")


@pytest.mark.asyncio
async def test_al_aplicar_queda_la_prueba_de_aceptacion_con_version_ip_y_navegador():
    from api.legal import TERMINOS_PROGRAMA_VERSION
    for aplicar, modelo, programa in ((_aplicar_afi, _afi, "afiliado"), (_aplicar_emb, _emb, "embajador")):
        pool = FakePool([("FROM raw.barrios", 1), ("INSERT INTO public.aplicacion_referidor", 7)])
        await aplicar(pool, modelo())
        (prueba,) = [(s, a) for s, a in pool.log if "INSERT INTO public.programa_terminos_aceptacion" in s]
        assert programa in prueba[1] and "203.0.113.7" in prueba[1] and "pytest" in prueba[1]
        assert TERMINOS_PROGRAMA_VERSION in prueba[1]
        orden = [i for i, (s, _) in enumerate(pool.log)
                 if "programa_terminos_aceptacion" in s or "INSERT INTO public.aplicacion_referidor" in s]
        assert len(orden) == 2 and "programa_terminos_aceptacion" in pool.log[orden[0]][0]   # primero la prueba


@pytest.mark.asyncio
async def test_embajador_aplica_y_queda_pendiente_sin_cuenta_ni_barrio_reservado():
    pool = FakePool([("FROM raw.barrios", 1), ("INSERT INTO public.aplicacion_referidor", 9)])
    r = await _aplicar_emb(pool, _emb())
    assert r.estado == "nuevo" and r.codigo is None
    assert not pool.inserts("usuarios") and not pool.inserts("embajadores")
    assert not pool.inserts("embajador_assessment")                              # el assessment nace al aprobar
    assert "'nuevo'" in pool.inserts("aplicacion_referidor")[0]


@pytest.mark.asyncio
async def test_afiliado_guarda_sector_y_experiencia():
    pool = FakePool([("FROM raw.barrios", 1), ("INSERT INTO public.aplicacion_referidor", 8)])
    r = await _aplicar_afi(pool, _afi(barrio_id=191, experiencia="Vendí pauta en radio local 5 años"))
    assert r.estado == "nuevo"
    pedido = [a for s, a in pool.log if "INSERT INTO public.aplicacion_referidor" in s][0]
    assert 191 in pedido and "Vendí pauta en radio local 5 años" in pedido


@pytest.mark.asyncio
async def test_afiliado_sin_sector_sigue_siendo_valido_y_sector_inexistente_es_422():
    pool = FakePool([("INSERT INTO public.aplicacion_referidor", 8)])
    r = await _aplicar_afi(pool, _afi())          # "varios sectores": barrio_id vacío
    assert r.estado == "nuevo"
    pool2 = FakePool([])                          # el barrio no existe
    with pytest.raises(HTTPException) as e:
        await _aplicar_afi(pool2, _afi(barrio_id=999999))
    assert e.value.status_code == 422 and not pool2.inserts("aplicacion_referidor")


@pytest.mark.asyncio
async def test_solicitud_repetida_no_duplica():
    pool = FakePool([("FROM public.aplicacion_referidor", {"id": 5, "estado": "nuevo"})])
    r = await _aplicar_afi(pool, _afi())
    assert r.aplicacion_id == 5 and r.estado == "nuevo" and "revisando" in r.mensaje
    assert not pool.inserts("aplicacion_referidor")
    pool2 = FakePool([("FROM public.aplicacion_referidor", {"id": 6, "estado": "aprobado"})])
    r2 = await _aplicar_afi(pool2, _afi())
    assert r2.estado == "aprobado" and "aprobada" in r2.mensaje


@pytest.mark.asyncio
async def test_codigo_pedido_ya_tomado_es_409_y_no_se_guarda():
    pool = FakePool([("FROM public.embajadores WHERE lower(codigo)", 1)])
    with pytest.raises(HTTPException) as e:
        await _aplicar_afi(pool, _afi())
    assert e.value.status_code == 409 and not pool.inserts("aplicacion_referidor")


@pytest.mark.asyncio
async def test_embajador_barrio_con_embajador_activo_es_409():
    pool = FakePool([("FROM raw.barrios", 1), ("FROM public.embajadores WHERE barrio_id", 1)])
    with pytest.raises(HTTPException) as e:
        await _aplicar_emb(pool, _emb())
    assert e.value.status_code == 409 and not pool.inserts("aplicacion_referidor")


def test_redes_y_motivo_son_obligatorios():
    for modelo, kw in ((_afi, {"redes": ""}), (_afi, {"motivacion": "corto"}),
                       (_emb, {"redes": ""}), (_emb, {"motivacion": "corto"})):
        with pytest.raises(ValidationError):
            modelo(**kw)


def test_los_endpoints_publicos_ya_no_crean_perfiles():
    for fn in (afiliados.aplicar_afiliado, embajadores.aplicar_embajador):
        src = inspect.getsource(fn)
        assert "registrar_afiliado" not in src and "registrar_embajador" not in src and "'aprobado')" not in src


# ---------- aprobar: ahí sí se crean cuenta, código y perfil ----------

def _app(tipo, **kw):
    base = dict(id=3, tipo=tipo, nombre="Vera", email="vera@example.com", telefono=None, barrio_id=191,
                codigo=None, codigo_solicitado="vera-zuluaga", estado="nuevo")
    return {**base, **kw}


@pytest.mark.asyncio
async def test_aprobar_afiliado_usa_el_codigo_pedido_y_marca_aprobada(monkeypatch):
    pool = FakePool([("FROM public.aplicacion_referidor", _app("afiliado"))])
    usados = []

    async def _reg(conn, nombre, email, telefono, codigo):
        usados.append(codigo)
        return {"usuario_id": 10, "codigo": codigo, "nuevo": True}
    monkeypatch.setattr(afiliado_service, "registrar_afiliado", _reg)
    r = await aplicaciones_service.aprobar_referidor(pool, 3, "admin@example.com")
    assert r == {"id": 3, "estado": "aprobado", "codigo": "vera-zuluaga"} and usados == ["vera-zuluaga"]
    upd = [(s, a) for s, a in pool.log if "UPDATE public.aplicacion_referidor" in s]
    assert len(upd) == 1 and "estado='aprobado'" in upd[0][0] and upd[0][1][1] == "vera-zuluaga"
    # La prueba de que aceptó los términos queda ligada a su cuenta nueva.
    (lig, args), = [(s, a) for s, a in pool.log if "UPDATE public.programa_terminos_aceptacion" in s]
    assert "usuario_id IS NULL" in lig and args == (10, "vera@example.com", "afiliado")


@pytest.mark.asyncio
async def test_aprobar_con_codigo_pedido_tomado_genera_otro(monkeypatch):
    pool = FakePool([("FROM public.aplicacion_referidor", _app("afiliado"))])

    async def _reg(conn, nombre, email, telefono, codigo):
        if codigo == "vera-zuluaga":
            raise afiliado_service.CodigoTomado(codigo)
        return {"usuario_id": 10, "codigo": codigo, "nuevo": True}
    monkeypatch.setattr(afiliado_service, "registrar_afiliado", _reg)
    r = await aplicaciones_service.aprobar_referidor(pool, 3, "admin@example.com")
    assert r["codigo"].startswith("afi-") and r["estado"] == "aprobado"


@pytest.mark.asyncio
async def test_aprobar_embajador_con_barrio_ocupado_es_409_y_no_se_aprueba(monkeypatch):
    pool = FakePool([("FROM public.aplicacion_referidor", _app("embajador"))])

    async def _reg(*a, **k):
        raise embajador_service.BarrioTomado(191)
    monkeypatch.setattr(embajador_service, "registrar_embajador", _reg)
    with pytest.raises(HTTPException) as e:
        await aplicaciones_service.aprobar_referidor(pool, 3, "admin@example.com")
    assert e.value.status_code == 409 and "barrio" in e.value.detail.lower()
    assert not [s for s, _ in pool.log if "UPDATE public.aplicacion_referidor" in s]


@pytest.mark.asyncio
async def test_aprobar_embajador_crea_el_assessment_y_es_idempotente(monkeypatch):
    pool = FakePool([("SELECT id FROM public.embajadores", 44), ("FROM public.aplicacion_referidor", _app("embajador"))])
    assess = []

    async def _reg(conn, nombre, email, telefono, barrio_id, codigo):
        return {"usuario_id": 10, "codigo": codigo, "nuevo": True}

    async def _ass(conn, emb_id, roles):
        assess.append((emb_id, roles))
    monkeypatch.setattr(embajador_service, "registrar_embajador", _reg)
    monkeypatch.setattr(aplicaciones_service.embajador_assurance_service, "crear_assessment", _ass)
    await aplicaciones_service.aprobar_referidor(pool, 3, "admin@example.com")
    assert assess == [(44, ["community"])]
    # ya aprobada: devuelve el mismo código sin volver a crear nada
    pool2 = FakePool([("FROM public.aplicacion_referidor", _app("embajador", estado="aprobado", codigo="ana-x"))])
    r = await aplicaciones_service.aprobar_referidor(pool2, 3, "admin@example.com")
    assert r["codigo"] == "ana-x" and not pool2.inserts("embajadores")


@pytest.mark.asyncio
async def test_no_se_aprueba_una_solicitud_rechazada():
    pool = FakePool([("FROM public.aplicacion_referidor", _app("afiliado", estado="rechazado"))])
    with pytest.raises(HTTPException) as e:
        await aplicaciones_service.aprobar_referidor(pool, 3, "admin@example.com")
    assert e.value.status_code == 409


# ---------- paneles: dicen en qué va la solicitud ----------

@pytest.mark.asyncio
async def test_panel_sin_perfil_explica_si_esta_en_revision_o_rechazada():
    for sol, esperado in (({"estado": "nuevo", "motivo": None}, "en revisión"),
                          ({"estado": "rechazado", "motivo": "sin redes activas"}, "sin redes activas"),
                          (None, "Aplica en /afiliado")):
        pool = FakePool([("FROM public.aplicacion_referidor", sol)])
        assert esperado in await afiliados._detalle_sin_panel(pool, {"email": "vera@example.com"}, "afiliado")


# ---------- migración ----------

def test_migracion_0186_agrega_redes_y_codigo_solicitado():
    import importlib.util
    import pathlib
    p = pathlib.Path(__file__).resolve().parents[2] / "alembic" / "versions" / "0186_aplicacion_referidor_redes_codigo.py"
    src = p.read_text(encoding="utf-8")
    assert 'revision = "0186"' in src and 'down_revision = "0185"' in src
    assert "ADD COLUMN IF NOT EXISTS redes" in src and "ADD COLUMN IF NOT EXISTS codigo_solicitado" in src
