{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  Enriquecimiento de listings con datos catastrales de Medellín.

  El catastro (raw.catastro_medellin, filtrado cd_vig_pred='S') solo tiene
  granularidad de COMUNA, no de barrio. Se agrega avalúo por m² a nivel comuna
  y se une con listings a través de raw.barrios.comuna → catastro.ds_comuna.

  Usa solo predios actualmente vigentes (cd_vig_pred='S'), excluyendo
  históricos/demolidos/subdivididos. raw.catastro_medellin_vigente se fusionó
  2026-08-23 dentro de raw.catastro_medellin (columna cd_vig_pred) — antes
  era su propia tabla íntegramente 'S', ahora hay que filtrar explícito.

  El avalúo/m² sale de avaluo_catastral_ref (comuna × tipología × banda de área,
  con el área REAL de la unidad) × avaluo_catastral_factor_barrio (ubicación
  dentro de la comuna). Misma fórmula que el detalle del listing
  (api/services/avaluo_catastral.py). Aquí no hay antigüedad → tipología 'apto'
  (nuevo+usado) para apartamentos.

  ratio_mercado_catastro = precio_m2_listing / avaluo_m2_catastro
  categoria_precio_catastro: bandas AUTOCALIBRADAS por tipo con percentiles de la
  propia distribución (p10/p90), no números fijos:
    > p90 → SOBRE_CATASTRO · < p10 → CERCANO_CATASTRO · resto → RANGO_NORMAL

  Solo aplica a Medellín. Listings de otros municipios: ratio = NULL.
*/

with listings_base as (
    select
        lu.listing_uid,
        lu.fuente,
        lu.tier,
        lu.tipo_operacion,
        lu.tipo_inmueble,
        lu.precio_cop,
        lu.precio_m2,
        lu.area_m2,
        lu.habitaciones,
        lu.banos,
        lu.barrio_raw,
        lu.barrio_id,
        lu.lat,
        lu.lon,
        lu.geom,
        lu.url,
        lu.n_duplicados,
        lu.precio_variable,
        lu.fecha_scraping
    from {{ ref('stg_listings_unificado') }} lu
    where lu.tipo_inmueble in ('apartamento', 'casa')
),

-- Unir barrios con su nombre de comuna para el join catastral
listings_con_barrio as (
    select
        lb.*,
        b.comuna                                            as barrio_comuna,
        b.municipio                                         as barrio_municipio
    from listings_base lb
    left join raw.barrios b on b.id = lb.barrio_id
),

enriched as (
    select
        lcb.listing_uid,
        lcb.fuente,
        lcb.tier,
        lcb.tipo_operacion,
        lcb.tipo_inmueble,
        lcb.precio_cop,
        lcb.precio_m2,
        lcb.area_m2,
        lcb.habitaciones,
        lcb.banos,
        lcb.barrio_raw,
        lcb.barrio_id,
        lcb.barrio_comuna,
        lcb.lat,
        lcb.lon,
        lcb.geom,
        lcb.url,
        lcb.n_duplicados,
        lcb.precio_variable,
        lcb.fecha_scraping,

        bc.cd_comuna,
        cat.n_predios                                       as n_predios_catastro,
        cat.tipo_cat                                        as catastro_tipologia,
        coalesce(fb.factor_barrio, 1.0)                     as factor_barrio,
        round(cat.avaluo_m2_p50 * coalesce(fb.factor_barrio, 1.0))::bigint
                                                            as avaluo_m2_catastro

    from listings_con_barrio lcb
    left join analytics.barrios_cd bc
           on bc.barrio_id = lcb.barrio_id
          and lcb.barrio_municipio ilike 'medell%'
    left join lateral (
        select r.*
        from {{ ref('avaluo_catastral_ref') }} r
        where r.cd_comuna = bc.cd_comuna
          and r.tipo_cat = case when lcb.tipo_inmueble = 'casa' then 'casa' else 'apto' end
          and r.banda in (width_bucket(lcb.area_m2, array[50, 70, 90, 120, 160, 250]::float8[]), -1)
        order by (r.banda = -1)
        limit 1
    ) cat on lcb.area_m2 between 25 and 500
    left join {{ ref('avaluo_catastral_factor_barrio') }} fb
           on fb.barrio_id = lcb.barrio_id
          and fb.tipo_m = case when lcb.tipo_inmueble = 'casa' then 'casa' else 'apto' end
),

con_ratio as (
    select
        e.*,
        case when e.avaluo_m2_catastro is not null then 'comuna_tipologia_area' end as catastro_nivel,
        case
            when e.tipo_operacion = 'venta'
             and e.avaluo_m2_catastro > 0
             and e.precio_m2 is not null
            then round((e.precio_m2 / e.avaluo_m2_catastro)::numeric, 2)
        end                                                 as ratio_mercado_catastro
    from enriched e
),

bandas as (
    select tipo_inmueble,
           percentile_cont(0.10) within group (order by ratio_mercado_catastro) as r_p10,
           percentile_cont(0.90) within group (order by ratio_mercado_catastro) as r_p90
    from con_ratio
    where ratio_mercado_catastro is not null
    group by tipo_inmueble
),

final as (
    select
        c.*,
        case
            when c.ratio_mercado_catastro is null then null
            when c.ratio_mercado_catastro > b.r_p90 then 'SOBRE_CATASTRO'
            when c.ratio_mercado_catastro < b.r_p10 then 'CERCANO_CATASTRO'
            else 'RANGO_NORMAL'
        end                                                 as categoria_precio_catastro
    from con_ratio c
    left join bandas b using (tipo_inmueble)
)

select * from final
