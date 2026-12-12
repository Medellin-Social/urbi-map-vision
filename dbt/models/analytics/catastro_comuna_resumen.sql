{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  Resumen catastral por comuna (Medellín) para la ficha de barrio.
  Reemplaza analytics.catastro_comunas_stats, que llenaba a mano
  scripts/load_catastro_medellin_vigente.py (dividía por el área del edificio y
  daba un avalúo/m² ~4x bajo; además no se reproducía en prod).

  ratio_ciudad = mediana $/m² de mercado (aptos en venta, Medellín) /
                 mediana avalúo $/m² (aptos, Medellín). La API lo usa como
  denominador de ratio_vs_ciudad (antes era la constante 58.8 en barrios.py).
*/

with predios as (
    select distinct on (coalesce(matricula_anonimizada, id::text))
        cd_comuna,
        upper(trim(ds_comuna))                                      as comuna,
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

vivienda as (
    select cd_comuna, comuna, area, avaluo / area as m2,
           uso like 'RESIDENCIAL 4 O M_S PISOS%' as es_apto
    from predios
    where (uso like 'RESIDENCIAL 4 O M_S PISOS%'
           or uso like 'CONJUNTO RESIDENCIAL HASTA 3 PISOS%'
           or uso = 'RESIDENCIAL HASTA 3 PISOS')
      and avaluo / area between 100000 and 40000000
),

por_comuna as (
    select
        cd_comuna,
        max(comuna)                                                            as comuna,
        count(*)::int                                                          as total_predios,
        round(100.0 * avg(es_apto::int), 1)::float8                            as pct_apartamento,
        round(percentile_cont(0.5) within group (order by area)
              filter (where es_apto))::int                                     as area_mediana_apto_m2,
        round(percentile_cont(0.5) within group (order by m2)
              filter (where es_apto))::bigint                                  as avaluo_m2
    from vivienda
    group by cd_comuna
    having count(*) >= 30
),

ciudad as (
    select
        (select percentile_cont(0.5) within group (order by s.precio_cop::float8 / s.area_m2)
           from {{ ref('stg_listings_unificado') }} s
           join raw.barrios b on b.id = s.barrio_id
          where s.tipo_operacion = 'venta' and s.tipo_inmueble = 'apartamento'
            and b.municipio ilike 'medell%'
            and s.area_m2 between 25 and 500
            and s.precio_cop::float8 / s.area_m2 between 500000 and 50000000) as pm2_mercado,
        (select percentile_cont(0.5) within group (order by m2)
           from vivienda where es_apto)                                         as m2_catastro
)

select
    p.*,
    case when c.m2_catastro > 0
         then round((c.pm2_mercado / c.m2_catastro)::numeric, 2)::float8 end   as ratio_ciudad
from por_comuna p
cross join ciudad c
