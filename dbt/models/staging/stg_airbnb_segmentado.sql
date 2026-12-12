{{
    config(
        materialized='table',
        schema='staging'
    )
}}

-- TRM vigente de public.trm (antes 4100 fija en este modelo).
with trm as (

    select valor as usd_to_cop
    from {{ source('finanzas', 'trm') }}
    where moneda = 'USD'

),

source as (

    select
        listing_id,
        barrio_id,
        room_type,
        bedrooms,
        baths,
        ttm_occupancy,
        ttm_avg_rate                                                        as ttm_avg_rate_usd,
        coalesce(
            ttm_avg_rate_native,
            ttm_avg_rate * trm.usd_to_cop
        )                                                                   as ttm_avg_rate_cop,
        ttm_revenue                                                         as ttm_revenue_usd,
        -- Ingreso real de los últimos 12 meses en COP (nativo si la moneda es COP).
        coalesce(
            case when currency = 'COP' then ttm_revenue_native end,
            ttm_revenue * trm.usd_to_cop
        )                                                                   as ttm_revenue_cop,
        ttm_avg_min_nights,
        ttm_avg_length_of_stay
    from {{ source('airbnb', 'airbnb_listings_portal') }}
    cross join trm
    where barrio_id              is not null
      and ttm_occupancy          is not null
      and ttm_avg_rate           is not null
      and ttm_avg_length_of_stay is not null
      and ttm_occupancy          > 0
      and ttm_avg_rate           > 0

)

select
    listing_id,
    barrio_id,
    room_type,
    bedrooms,
    baths,
    ttm_occupancy,
    ttm_avg_rate_usd,
    ttm_avg_rate_cop,
    ttm_revenue_usd,
    ttm_revenue_cop,
    ttm_avg_min_nights,
    ttm_avg_length_of_stay,

    case
        when ttm_avg_length_of_stay <  7  then 'renta_corta'
        when ttm_avg_length_of_stay < 30  then 'renta_media'
        else                                   'renta_larga_airbnb'
    end                                                                     as tipo_renta,

    (ttm_avg_min_nights >= 28)                                              as flag_mensual

from source
