{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  Airbnb por barrio y tipo de estadía (renta_corta / renta_media / renta_larga_airbnb).
  yield_pct = mediana del yield de cada APARTAMENTO COMPLETO del tipo (ingreso real de
  12 meses / valor de esa unidad; ver airbnb_yield_listing), con >= 3 unidades.
  Antes: ADR mediano × ocupación mediana × 365 sobre $/m² × área PROMEDIO de todo lo
  que se vende, mezclando habitaciones privadas, con TRM fija 4100.
*/

with listings as (

    select * from {{ ref('stg_airbnb_segmentado') }}

),

por_barrio_tipo as (

    select
        barrio_id,
        tipo_renta,
        count(*)                                                            as n_listings,

        round(
            cast(percentile_cont(0.50) within group (order by ttm_occupancy) as numeric) * 100,
            1
        )                                                                   as ocupacion_p50,

        round(
            cast(percentile_cont(0.50) within group (order by ttm_avg_rate_usd) as numeric),
            2
        )                                                                   as adr_p50_usd,

        round(
            cast(percentile_cont(0.50) within group (order by ttm_avg_rate_cop) as numeric),
            0
        )                                                                   as adr_p50_cop,

        -- ingreso real de los últimos 12 meses (mediana), no ADR × ocupación
        round(
            cast(percentile_cont(0.50) within group (order by ttm_revenue_usd) as numeric),
            0
        )                                                                   as revenue_anual_p50_usd

    from listings
    group by barrio_id, tipo_renta

),

yield_tipo as (

    select barrio_id, tipo_renta, count(*) as n_yield,
           percentile_cont(0.5) within group (order by yield_pct) as yield_pct
    from {{ ref('airbnb_yield_listing') }}
    group by barrio_id, tipo_renta

)

select
    pbt.barrio_id,
    b.nombre                                                                as barrio_nombre,
    b.comuna,
    b.municipio,
    pbt.tipo_renta,
    pbt.n_listings,
    pbt.ocupacion_p50,
    pbt.adr_p50_usd,
    pbt.adr_p50_cop,
    pbt.revenue_anual_p50_usd,
    case when yt.n_yield >= 3 then round(yt.yield_pct::numeric, 2) end      as yield_pct,
    now()                                                                   as calculado_en

from por_barrio_tipo pbt
left join {{ source('geo', 'barrios') }}  b  on pbt.barrio_id = b.id
left join yield_tipo                      yt on yt.barrio_id = pbt.barrio_id
                                            and yt.tipo_renta = pbt.tipo_renta
where pbt.barrio_id is not null
order by pbt.barrio_id, pbt.tipo_renta
