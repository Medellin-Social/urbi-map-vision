"""La renta de la calculadora escala con los m² que compra el presupuesto."""
import pytest

from api.routers.calculadora import calcular


BASE = {"arriendo_apto_m2": 40_000, "arriendo_p50": 3_000_000, "score_largo": 60, "score_mediano": 50}


@pytest.mark.parametrize("area", [40.0, 180.0])
def test_renta_larga_escala_con_area(area):
    ingreso, _ = calcular(0, "renta_larga", {**BASE, "_area_m2": area}, [])
    assert ingreso == pytest.approx(40_000 * area)


def test_renta_larga_sin_dato_m2_cae_al_canon_con_alerta():
    alertas = []
    ingreso, _ = calcular(0, "renta_larga", {**BASE, "arriendo_apto_m2": None, "_area_m2": 80}, alertas)
    assert ingreso == 3_000_000
    assert any("canon típico" in a for a in alertas)


def test_renta_larga_sin_datos():
    with pytest.raises(ValueError):
        calcular(0, "renta_larga", {"_area_m2": 80}, [])


def test_renta_media_usa_prima_por_m2_acotada():
    ing, _ = calcular(0, "renta_media", {**BASE, "_area_m2": 50, "prima_renta_media_m2": 1.73}, [])
    assert ing == pytest.approx(40_000 * 50 * 1.73)
    ing_tope, _ = calcular(0, "renta_media", {**BASE, "_area_m2": 50, "prima_renta_media_m2": 9}, [])
    assert ing_tope == pytest.approx(40_000 * 50 * 2.5)


def test_renta_media_sin_prima_usa_1_4():
    alertas = []
    ing, _ = calcular(0, "renta_media", {**BASE, "_area_m2": 50}, alertas)
    assert ing == pytest.approx(40_000 * 50 * 1.4)
    assert any("1,4" in a for a in alertas)
