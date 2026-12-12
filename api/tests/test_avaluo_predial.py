"""Predial Medellín (Acuerdo 093/2023 art. 24, tabla RESIDENCIAL) y avalúo vigente."""
import pytest

from api.services.avaluo_catastral import (
    CATASTRO_VIGENCIA, completar_avaluo_predial, factor_reajuste, milaje_predial,
    predial_medellin, tipologia_sql,
)


def test_factor_reajuste_decretos():
    # 2024 +4,51% (Dec. 2311/2023), 2025 +3% (Dec. 1609/2024), 2026 +3% (Dec. 1480/2025)
    assert factor_reajuste(2023, 2026) == pytest.approx(1.0451 * 1.03 * 1.03)
    assert factor_reajuste(2026, 2026) == 1.0


@pytest.mark.parametrize("avaluo,estrato,esperado", [
    (5_000_000, 1, 5.0),        # primer rango, estrato 1
    (15_000_000, 1, 5.8),
    (15_000_000, 2, 6.0),       # celda combinada: mínimo del estrato 2
    (30_000_000, 3, 7.0),       # mínimo del estrato 3 hasta $40,8M
    (60_000_000, 4, 8.0),       # mínimo del estrato 4 hasta $68M
    (100_000_000, 5, 9.0),      # mínimo del estrato 5 hasta $108,9M
    (150_000_000, 6, 10.0),     # mínimo del estrato 6 hasta $163,3M
    (400_000_000, 4, 11.0),     # 340,3M–476,4M
    (400_000_000, 6, 11.4),
    (2_000_000_000, 3, 15.0),   # último rango, igual para todos
])
def test_milaje_tabla_2023(avaluo, estrato, esperado):
    assert milaje_predial(avaluo, estrato, 2023) == esperado


def test_rangos_se_reajustan_por_anio():
    # 500M: en 2023 cae en 476,4M–680,5M (12‰); con rangos 2026 (×1,109) el tope
    # del rango 340–476M sube a ~528M → 11‰.
    assert milaje_predial(500_000_000, 4, 2023) == 12.0
    assert milaje_predial(500_000_000, 4, 2026) == 11.0


def test_predial_medellin():
    p = predial_medellin(400_000_000, 4, 2026)
    assert p == {"predial_anual": 4_400_000, "predial_milaje": 11.0}
    assert predial_medellin(None, 4) is None
    assert predial_medellin(400_000_000, None) is None
    assert predial_medellin(400_000_000, 9) is None


def test_completar_avaluo_predial_usa_estrato_manzana_si_falta():
    row = {"avaluo_catastral": 300_000_000, "avaluo_catastral_p25": 250_000_000,
           "avaluo_catastral_p75": 350_000_000, "avaluo_m2_catastro": 3_000_000,
           "estrato_real": None, "estrato_manzana": 5}
    completar_avaluo_predial(row, CATASTRO_VIGENCIA)
    assert row["avaluo_catastral"] == 300_000_000           # misma vigencia → sin reajuste
    assert row["predial_milaje"] == 10.5                    # 244,9M–340,3M (×1,109), estrato 5
    assert row["predial_anual"] == 3_150_000


def test_completar_sin_avaluo():
    row = {"avaluo_catastral": None, "estrato_real": 4}
    completar_avaluo_predial(row)
    assert row["predial_anual"] is None and row["predial_milaje"] is None


def test_tipologia_sql_cubre_casos():
    s = tipologia_sql("t", "a")
    for tip in ("'casa'", "'apto_nuevo'", "'apto_usado'", "'apto'"):
        assert tip in s
