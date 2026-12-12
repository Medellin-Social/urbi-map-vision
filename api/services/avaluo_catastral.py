"""Avalúo catastral y predial estimados — Medellín. Fuente única de la fórmula.

AVALÚO (no es el avalúo oficial del predio — la base del catastro es anonimizada,
sin dirección/CBML): se replica lo que determina el avalúo en Medellín.
  · comuna            ≈ zona geoeconómica del terreno
  · tipología         PH nuevo / PH usado / hasta 3 pisos (construcción y edad)
  · tamaño            el $/m² catastral baja con el área de la unidad
  · ubicación barrio  factor de mercado barrio/comuna (amortiguado, acotado)
  avalúo = mediana $/m² catastral(comuna, tipología, banda de área) × factor_barrio × área
  Tablas: dbt avaluo_catastral_ref + avaluo_catastral_factor_barrio.

PREDIAL (Acuerdo 093 de 2023, Concejo de Medellín, art. 24 — tabla RESIDENCIAL):
  tarifa plana en ‰ sobre el avalúo total, según rango de avalúo y estrato.
  Los rangos (pesos 2023) se reajustan cada año con el % del decreto nacional
  (art. 33): 2024 +4,51% (Dec. 2311/2023), 2025 +3% (Dec. 1609/2024),
  2026 +3% (Dec. 1480/2025).
  No modela: el tope de incremento anual de la Ley 1995/2019 (si el avalúo subió
  mucho, la factura real puede ser menor) ni la exención de estrato 1 (requiere
  saber si es la única propiedad).
"""
from __future__ import annotations

import logging
import math
from datetime import date
from typing import Optional

# Vigencia de los avalúos cargados en raw.catastro_medellin (PQR Catastro, mayo 2026).
CATASTRO_VIGENCIA = 2026

# Reajuste anual (decreto nacional, predios urbanos no actualizados). Años futuros
# sin decreto aún → se asume la meta de inflación (3%).
_REAJUSTE = {2024: 0.0451, 2025: 0.03, 2026: 0.03}
_REAJUSTE_DEFAULT = 0.03

# ── Tabla RESIDENCIAL 2023 (Acuerdo 093/2023 art. 24) ────────────────────────
# Límite superior de cada rango en pesos 2023 (el último es abierto).
_RANGOS_2023 = (
    6_805_079, 13_610_041, 20_415_120, 40_830_241, 68_050_441, 108_880_682,
    163_321_083, 244_981_564, 340_252_205, 476_353_087, 680_504_410,
    952_706_292, 1_361_008_938, math.inf,
)
# Milajes por estrato. Las celdas combinadas de la tabla oficial = la tarifa
# mínima del estrato se repite en los rangos bajos.
_MILAJES = {
    1: (5.0, 5.4, 5.8, 6.3, 6.9, 7.5, 8.2, 9.0, 9.8, 10.7, 11.7, 12.8, 14.0, 15.0),
    2: (6.0, 6.0, 6.0, 6.5, 7.1, 7.8, 8.5, 9.3, 10.2, 11.0, 12.0, 13.0, 14.0, 15.0),
    3: (7.0, 7.0, 7.0, 7.0, 7.5, 8.0, 8.7, 9.4, 10.2, 11.0, 12.0, 13.0, 14.0, 15.0),
    4: (8.0, 8.0, 8.0, 8.0, 8.0, 8.4, 9.0, 9.6, 10.3, 11.0, 12.0, 13.0, 14.0, 15.0),
    5: (9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.4, 9.9, 10.5, 11.2, 12.0, 13.0, 14.0, 15.0),
    6: (10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.4, 10.8, 11.4, 12.0, 13.0, 14.0, 15.0),
}


def factor_reajuste(desde: int, hasta: int) -> float:
    """Factor acumulado de reajuste catastral de la vigencia `desde` a `hasta`."""
    f = 1.0
    for anio in range(desde + 1, hasta + 1):
        f *= 1 + _REAJUSTE.get(anio, _REAJUSTE_DEFAULT)
    return f


def milaje_predial(avaluo: float, estrato: int, anio: Optional[int] = None) -> float:
    """Tarifa (‰) del predial residencial de Medellín para ese avalúo y estrato."""
    anio = anio or date.today().year
    f = factor_reajuste(2023, anio)
    tarifas = _MILAJES[estrato]
    for i, tope in enumerate(_RANGOS_2023):
        # rangos actualizados, aproximados al múltiplo de 100 más cercano (art. 33)
        if tope == math.inf or avaluo <= round(tope * f, -2):
            return tarifas[i]
    return tarifas[-1]


def predial_medellin(avaluo: Optional[float], estrato: Optional[int],
                     anio: Optional[int] = None) -> Optional[dict]:
    """Predial anual estimado. None si falta el avalúo o el estrato (1–6)."""
    if not avaluo or avaluo <= 0 or estrato not in _MILAJES:
        return None
    m = milaje_predial(avaluo, estrato, anio)
    return {"predial_anual": int(round(avaluo * m / 1000, -3)), "predial_milaje": m}


def avaluo_vigente(avaluo: Optional[float], anio: Optional[int] = None) -> Optional[int]:
    """Lleva el avalúo de la vigencia del catastro cargado a la del año en curso."""
    if not avaluo:
        return None
    return int(round(avaluo * factor_reajuste(CATASTRO_VIGENCIA, anio or date.today().year), -3))


# ── SQL compartido (detalle del listing, comparador) ──────────────────────────
_BANDAS = "ARRAY[50, 70, 90, 120, 160, 250]::float8[]"


def tipologia_sql(tipo: str, antig: str) -> str:
    """Tipología catastral del inmueble. `antig` = texto de antigüedad (años
    numéricos, '0-5', 'Entre 5 y 10 años', 'Más de 20 años'…) o NULL.
    Nuevo ≤10 años · usado ≥20 · intermedio/desconocido → 'apto' (mezcla)."""
    return rf"""(CASE
        WHEN {tipo} = 'casa' THEN 'casa'
        WHEN {antig} ~ '^\s*\d+\s*$' THEN
            CASE WHEN ({antig})::int <= 10 THEN 'apto_nuevo'
                 WHEN ({antig})::int >= 20 THEN 'apto_usado' ELSE 'apto' END
        WHEN {antig} ~* '(estrenar|menos de 1|entre 0 y 5|entre 1 y 5|entre 1 y 8|entre 5 y 10|^0-5$|^5-10$)'
            THEN 'apto_nuevo'
        WHEN {antig} ~* '(m[aá]s de 20|m[aá]s de 30|^\+20$)' THEN 'apto_usado'
        ELSE 'apto' END)"""


def avaluo_lateral_sql(*, tipo: str, area: str, barrio_id: str, antig: str,
                       alias: str = "av") -> str:
    """LEFT JOIN LATERAL con la referencia catastral del inmueble. Expone
    {alias}.m2_p25/m2_p50/m2_p75 (ya × factor de barrio), n_predios, tipo_cat."""
    tip = tipologia_sql(tipo, antig)
    gen = f"(CASE WHEN {tipo} = 'casa' THEN 'casa' ELSE 'apto' END)"
    return f"""
LEFT JOIN LATERAL (
    SELECT r.avaluo_m2_p25 * COALESCE(fb.factor_barrio, 1.0) AS m2_p25,
           r.avaluo_m2_p50 * COALESCE(fb.factor_barrio, 1.0) AS m2_p50,
           r.avaluo_m2_p75 * COALESCE(fb.factor_barrio, 1.0) AS m2_p75,
           r.n_predios, r.tipo_cat
    FROM analytics.barrios_cd bc_av
    JOIN analytics.avaluo_catastral_ref r ON r.cd_comuna = bc_av.cd_comuna
    LEFT JOIN analytics.avaluo_catastral_factor_barrio fb
           ON fb.barrio_id = bc_av.barrio_id AND fb.tipo_m = {gen}
    WHERE bc_av.barrio_id = {barrio_id}
      AND {tipo} IN ('apartamento', 'casa')
      AND {area} BETWEEN 25 AND 500
      AND r.tipo_cat IN ({tip}, {gen})
      AND r.banda IN (width_bucket({area}, {_BANDAS}), -1)
    ORDER BY (r.tipo_cat <> {tip}), (r.banda = -1)
    LIMIT 1
) {alias} ON TRUE"""


def avaluo_select_sql(area: str, alias: str = "av") -> str:
    """Columnas de salida del avalúo (vigencia del catastro cargado)."""
    return f"""
    round({alias}.m2_p50)::bigint            AS avaluo_m2_catastro,
    round({alias}.m2_p50 * {area})::bigint   AS avaluo_catastral,
    round({alias}.m2_p25 * {area})::bigint   AS avaluo_catastral_p25,
    round({alias}.m2_p75 * {area})::bigint   AS avaluo_catastral_p75,
    {alias}.tipo_cat                         AS avaluo_tipologia,
    {alias}.n_predios                        AS avaluo_n_predios"""


_AVALUO_BARRIO_SQL = f"""
SELECT r.avaluo_m2_p50 * COALESCE(fb.factor_barrio, 1.0) AS m2
FROM analytics.barrios_cd bc
JOIN analytics.avaluo_catastral_ref r ON r.cd_comuna = bc.cd_comuna
LEFT JOIN analytics.avaluo_catastral_factor_barrio fb
       ON fb.barrio_id = bc.barrio_id AND fb.tipo_m = 'apto'
WHERE bc.barrio_id = $1 AND r.tipo_cat = 'apto'
  AND r.banda IN (width_bucket($2::float8, {_BANDAS}), -1)
ORDER BY (r.banda = -1)
LIMIT 1
"""
# Mercado/catastro de la ciudad (aptos), para zonas sin referencia catastral propia.
_RATIO_CIUDAD_SQL = "SELECT max(ratio_ciudad) FROM analytics.catastro_comuna_resumen"
_RATIO_CIUDAD_DEFAULT = 2.3  # medido 2026-12 (precio publicado / avalúo, aptos Medellín)


async def predial_estimado_compra(pool, barrio_id: int, area_m2: float, valor: float,
                                  estrato: Optional[int], anio: Optional[int] = None) -> dict:
    """Predial anual de un apto que se compraría por `valor` con `area_m2` en el barrio.

    Avalúo: referencia catastral del barrio (comuna × tamaño × factor barrio). Sin
    referencia (fuera de Medellín o sin datos): valor / (mercado/catastro de la ciudad).
    Tarifa: tabla residencial de Medellín (Acuerdo 093/2023). Estrato desconocido → 4.
    Devuelve {predial_anual, predial_milaje, avaluo, metodo, estrato_usado}.
    """
    metodo, avaluo = None, None
    try:
        m2 = await pool.fetchval(_AVALUO_BARRIO_SQL, barrio_id, float(area_m2))
        if m2:
            avaluo, metodo = avaluo_vigente(float(m2) * area_m2, anio), "barrio"
        else:
            ratio = await pool.fetchval(_RATIO_CIUDAD_SQL)
            avaluo = valor / float(ratio or _RATIO_CIUDAD_DEFAULT)
            metodo = "ciudad"
    except Exception:  # tablas aún sin poblar / sin conexión → referencia fija medida
        logging.getLogger(__name__).warning("predial_estimado_compra: sin referencia catastral", exc_info=True)
        avaluo, metodo = valor / _RATIO_CIUDAD_DEFAULT, "ciudad"
    estrato_usado = estrato if estrato in _MILAJES else 4
    p = predial_medellin(avaluo, estrato_usado, anio) or {"predial_anual": None, "predial_milaje": None}
    return {**p, "avaluo": int(avaluo) if avaluo else None, "metodo": metodo,
            "estrato_usado": estrato_usado}


def completar_avaluo_predial(row: dict, anio: Optional[int] = None) -> dict:
    """Post-proceso en Python: lleva el avalúo a la vigencia del año y calcula el
    predial con la tabla oficial. Estrato: el del inmueble, o el de la manzana."""
    for k in ("avaluo_catastral", "avaluo_catastral_p25", "avaluo_catastral_p75"):
        if row.get(k) is not None:
            row[k] = avaluo_vigente(row[k], anio)
    if row.get("avaluo_m2_catastro") is not None:
        row["avaluo_m2_catastro"] = int(round(row["avaluo_m2_catastro"]
                                              * factor_reajuste(CATASTRO_VIGENCIA, anio or date.today().year)))
    estrato = row.get("estrato_real") or row.get("estrato_manzana")
    p = predial_medellin(row.get("avaluo_catastral"), estrato, anio)
    row["predial_anual"] = p["predial_anual"] if p else None
    row["predial_milaje"] = p["predial_milaje"] if p else None
    return row
