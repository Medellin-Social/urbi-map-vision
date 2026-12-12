{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  Avalúo catastral de referencia por m² — Medellín.
  Grano: comuna × tipología catastral × banda de área (banda = -1 → todas las áreas).

  Cómo calcula Catastro Medellín el avalúo (Res. IGAC 1149/2021, Ley 14/1983):
  terreno (zona homogénea geoeconómica) + construcción (tipología, calificación,
  edad), y cada 1 de enero se reajusta (3% 2024-2026 para lo no actualizado).
  La base anonimizada NO trae dirección ni CBML, así que replicamos lo que sí trae
  y explica el valor: COMUNA (≈ zona geoeconómica), TIPOLOGÍA (PH nuevo / PH usado /
  hasta 3 pisos) y TAMAÑO de la unidad (el $/m² baja con el área).

  CORRECCIÓN CLAVE (2026-12): el área de la UNIDAD es `area_desenglobe`.
  `nm_ar_constru` es el área construida de TODO el lote/edificio en PH (p.ej.
  11.765 m² para un apto de 92 m²). El modelo anterior dividía el avalúo del apto
  por el área del edificio (y el filtro 30–400 m² dejaba fuera casi todos los
  edificios) → avalúo ~4x por debajo de la realidad y ratio mercado/catastro ~9x.

  Hoja1 (cd_vig_pred NULL) y Hoja2 (cd_vig_pred='S') son predios distintos con la
  misma vigencia (mediana de la razón de $/m² comuna×tipo entre hojas = 1,00) →
  se usan ambas, deduplicando por matrícula.

  Tipologías (tipo_cat):
    apto_nuevo / apto_usado  → "RESIDENCIAL 4 O MÁS PISOS NUEVO/USADO"
    apto                     → unión de las dos (cuando no se sabe la antigüedad)
    casa                     → "RESIDENCIAL HASTA 3 PISOS" + "CONJUNTO RESIDENCIAL HASTA 3 PISOS"
  Bandas de área (m²): 0:<=50 · 1:50-70 · 2:70-90 · 3:90-120 · 4:120-160 · 5:160-250 · 6:>250
  Solo se publican celdas con n >= 30 predios.
*/

with predios as (
    select distinct on (coalesce(matricula_anonimizada, id::text))
        cd_comuna,
        upper(trim(ds_comuna))                                      as ds_comuna,
        regexp_replace(upper(trim(ds_uso_tipo)), '\s+', ' ', 'g')  as uso,
        area_desenglobe::float8                                     as area,
        vl_avaluo_total::float8                                     as avaluo
    from raw.catastro_medellin
    where coalesce(cd_vig_pred, 'S') = 'S'
      and cd_ind_ru_ur = 'U'
      and vl_avaluo_total > 0
      and area_desenglobe between 25 and 500
    order by coalesce(matricula_anonimizada, id::text),
             (cd_vig_pred = 'S') desc nulls last,
             id desc
),

tipado as (
    select
        cd_comuna,
        ds_comuna,
        area,
        avaluo / area as m2,
        case
            when uso like 'RESIDENCIAL 4 O M_S PISOS%NUEVO' then 'apto_nuevo'
            when uso like 'RESIDENCIAL 4 O M_S PISOS%USADO' then 'apto_usado'
            when uso like 'CONJUNTO RESIDENCIAL HASTA 3 PISOS%' then 'casa'
            when uso = 'RESIDENCIAL HASTA 3 PISOS' then 'casa'
        end as tipo_base,
        width_bucket(area, array[50, 70, 90, 120, 160, 250]::float8[]) as banda
    from predios
),

expandido as (
    select t.cd_comuna, t.ds_comuna, x.tipo_cat, t.banda, t.m2
    from tipado t
    cross join lateral unnest(
        case when t.tipo_base like 'apto_%' then array[t.tipo_base, 'apto']
             else array[t.tipo_base] end
    ) as x(tipo_cat)
    where t.tipo_base is not null
      and t.m2 between 100000 and 40000000
)

select
    cd_comuna,
    max(ds_comuna)                                                    as ds_comuna,
    tipo_cat,
    coalesce(banda, -1)                                               as banda,
    count(*)::int                                                     as n_predios,
    round(percentile_cont(0.25) within group (order by m2))::bigint   as avaluo_m2_p25,
    round(percentile_cont(0.50) within group (order by m2))::bigint   as avaluo_m2_p50,
    round(percentile_cont(0.75) within group (order by m2))::bigint   as avaluo_m2_p75
from expandido
group by grouping sets ((cd_comuna, tipo_cat, banda), (cd_comuna, tipo_cat))
having count(*) >= 30
