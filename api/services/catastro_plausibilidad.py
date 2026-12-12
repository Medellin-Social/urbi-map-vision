"""Cross-check de plausibilidad contra catastro (Medellín).

NO es verificación de identidad: raw.catastro_medellin es anonimizado y sin CBML
por parcela, así que no se puede confirmar un inmueble puntual. Lo que sí permite:
contrastar el precio/m² declarado contra el avalúo catastral de referencia de su
comuna + tipología + tamaño → señal "consistente" / "revisar".

Referencia: dbt avaluo_catastral_ref (misma fuente que el avalúo del detalle,
api/services/avaluo_catastral.py). Bandas del ratio precio_m2/avaluo_m2
AUTOCALIBRADAS: p05–p95 del ratio de los avisos de venta del mismo tipo
(analytics.listings_vs_catastro), no números fijos que se descalibran al recargar
catastro. Comuna por spatial join del geom del listing.
"""
from __future__ import annotations

from typing import Any, Optional

from api.services.avaluo_catastral import tipologia_sql

_SQL = f"""
WITH l AS (
    SELECT l.tipo_inmueble::text AS tipo, l.operacion::text AS op,
           l.area_m2::float8 AS area, l.precio::float8 AS precio,
           l.antiguedad_anios::text AS antig,
           (SELECT b.comuna FROM raw.barrios b
            WHERE b.geometry IS NOT NULL AND ST_Contains(b.geometry, l.geom) LIMIT 1) AS comuna
    FROM listing l WHERE l.id = $1
),
ref AS (
    SELECT r.avaluo_m2_p50 AS av_m2, r.n_predios
    FROM l
    JOIN analytics.avaluo_catastral_ref r ON upper(r.ds_comuna) = upper(l.comuna)
    WHERE l.area BETWEEN 25 AND 500
      AND r.tipo_cat IN ({tipologia_sql("l.tipo", "l.antig")},
                         CASE WHEN l.tipo = 'casa' THEN 'casa' ELSE 'apto' END)
      AND r.banda IN (width_bucket(l.area, ARRAY[50, 70, 90, 120, 160, 250]::float8[]), -1)
    ORDER BY (r.tipo_cat <> {tipologia_sql("l.tipo", "l.antig")}), (r.banda = -1)
    LIMIT 1
),
bandas AS (
    SELECT percentile_cont(0.05) WITHIN GROUP (ORDER BY v.ratio_mercado_catastro) AS r_min,
           percentile_cont(0.95) WITHIN GROUP (ORDER BY v.ratio_mercado_catastro) AS r_max
    FROM analytics.listings_vs_catastro v, l
    WHERE v.ratio_mercado_catastro IS NOT NULL AND v.tipo_inmueble = l.tipo
)
SELECT l.tipo, l.op, l.area, l.precio, l.comuna, ref.av_m2, ref.n_predios,
       bandas.r_min, bandas.r_max
FROM l LEFT JOIN ref ON TRUE LEFT JOIN bandas ON TRUE
"""


def _verdict(r: Any) -> dict:
    """Señal de plausibilidad = ratio precio/m² vs avalúo catastral de referencia.

    Solo venta: el avalúo catastral es de venta, no sirve para contrastar arriendo.
    """
    tipo, comuna, area, precio = r["tipo"], r["comuna"], r["area"], r["precio"]
    if tipo not in ("apartamento", "casa") or not comuna:
        return {"estado": "sin_datos", "motivo": "Sin cobertura catastral (tipo u otra ciudad)"}
    if r["op"] != "venta":
        return {"estado": "sin_datos", "motivo": "El avalúo catastral solo contrasta ventas"}
    av_m2 = r["av_m2"]
    if not av_m2 or av_m2 <= 0:
        return {"estado": "sin_datos", "motivo": f"Pocos predios catastrales comparables en {comuna.title()}"}
    if not area or not precio:
        return {"estado": "sin_datos", "motivo": "Faltan área o precio para contrastar"}
    r_min, r_max = r["r_min"], r["r_max"]
    if r_min is None or r_max is None:
        return {"estado": "sin_datos", "motivo": "Sin distribución de referencia de la ciudad"}

    ratio = round((precio / area) / av_m2, 1)
    if ratio > r_max:
        estado, problema = "revisar", f"precio/m² {ratio}× el avalúo catastral (por encima de casi todos los avisos de la ciudad)"
    elif ratio < r_min:
        estado, problema = "revisar", f"precio/m² {ratio}× el avalúo catastral (por debajo de casi todos los avisos de la ciudad)"
    else:
        estado, problema = "consistente", None
    return {
        "estado": estado,
        "comuna": comuna.title(),
        "avaluo_m2_catastro": round(av_m2),
        "ratio_precio_catastro": ratio,
        "problemas": [problema] if problema else [],
    }


async def plausibilidad_catastro(pool: Any, listing_id: str) -> Optional[dict]:
    """Devuelve el veredicto de plausibilidad catastral de un listing, o None si no existe."""
    async with pool.acquire() as conn:
        row = await conn.fetchrow(_SQL, listing_id)
    if not row or row["tipo"] is None:
        return None
    return _verdict(row)


def _demo() -> None:
    """Self-check de _verdict (lógica pura, sin DB)."""
    base = dict(tipo="apartamento", op="venta", area=100.0, precio=900_000_000.0,
                comuna="El Poblado", av_m2=3_800_000.0, n_predios=500, r_min=1.3, r_max=4.5)
    # 9M/m² ÷ 3.8M ≈ 2.4× → dentro de p05–p95
    assert _verdict({**base})["estado"] == "consistente"
    assert _verdict({**base, "precio": 3_000_000_000.0})["estado"] == "revisar"
    assert _verdict({**base, "precio": 300_000_000.0})["estado"] == "revisar"
    assert _verdict({**base, "op": "arriendo"})["estado"] == "sin_datos"
    assert _verdict({**base, "comuna": None})["estado"] == "sin_datos"
    assert _verdict({**base, "av_m2": None})["estado"] == "sin_datos"
    assert _verdict({**base, "r_min": None})["estado"] == "sin_datos"
    print("catastro_plausibilidad _demo OK")


if __name__ == "__main__":
    _demo()
