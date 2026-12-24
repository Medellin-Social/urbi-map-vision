"""La comisión al agente (caracteristicas.comision_pct) solo la ve el realtor dueño del listing."""
import pytest

from api.routers.listings import _LISTING_BY_ID_SQL
from api.utils.privado import es_realtor_dueno, sin_datos_del_dueno

FICHA = {"piso": 3, "comision_pct": 3, "comision_incluida": True, "acepta_credito": True}


def test_publico_no_recibe_la_comision():
    out = sin_datos_del_dueno(FICHA, es_dueno=False)
    assert "comision_pct" not in out
    assert out["piso"] == 3 and out["acepta_credito"] is True and out["comision_incluida"] is True
    assert FICHA["comision_pct"] == 3  # no muta el original


def test_dueno_si_la_recibe():
    assert sin_datos_del_dueno(FICHA, es_dueno=True)["comision_pct"] == 3


@pytest.mark.parametrize("c", [None, {}, "x", []])
def test_valores_raros_pasan_igual(c):
    assert sin_datos_del_dueno(c, es_dueno=False) == c


@pytest.mark.parametrize("user,dueno,esperado", [
    ({"id": 7}, 7, True),
    ({"id": "7"}, 7, True),            # id int vs str: se compara como texto
    ({"id": 8}, 7, False),             # otro usuario (aunque sea agente)
    (None, 7, False),                  # anónimo
    ({"id": 7}, None, False),          # listing sin realtor asignado
    ({}, 7, False),
])
def test_es_realtor_dueno(user, dueno, esperado):
    assert es_realtor_dueno(user, dueno) is esperado


def test_el_detalle_trae_el_usuario_del_realtor_dueno():
    """El endpoint decide con este dato: sin la columna nadie (ni el dueño) vería la comisión."""
    assert "AS agente_usuario_id" in _LISTING_BY_ID_SQL
    assert "_lp_owner.agente_usuario_id" in _LISTING_BY_ID_SQL
    assert "ag.id = lo.agent_id" in _LISTING_BY_ID_SQL
