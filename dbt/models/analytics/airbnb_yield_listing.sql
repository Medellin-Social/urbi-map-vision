{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  Rentabilidad bruta de cada APARTAMENTO COMPLETO en Airbnb (AirROI Data Portal).
  yield = ingreso real de los últimos 12 meses (COP) / valor de esa unidad × 100.
  Valor de la unidad = $/m² de aptos en venta del barrio (o comuna, mercado_apto_m2)
                       × área típica de un apto en venta con las mismas habitaciones.

  Antes (barrios_mercado / barrios_airbnb_real / barrios_renta_segmentada):
  ADR mediano × ocupación mediana × 365 (producto de medianas, no ingreso real),
  mezclando HABITACIONES privadas con aptos completos, sobre un valor = $/m² de
  TODO lo que se vende × área PROMEDIO de todo lo que se vende (casas incluidas).
  Las habitaciones privadas se excluyen: su ingreso no corresponde a un apto entero.
  Solo unidades ACTIVAS (ocupación >= 10%, ~36+ noches al año): las casi inactivas
  hundían la mediana (yield 0,7–1,5%) y no representan a quien opera el inmueble.
  arriendo_yield_pct = yield de arriendo tradicional del mismo barrio (para la
  relación Airbnb/arriendo que se usa como respaldo donde faltan datos).
*/

with area_por_hab as (

    -- 0 habitaciones (estudio) se valora como 1; 4+ como 4.
    select least(habitaciones, 4)                                   as hab,
           percentile_cont(0.5) within group (order by area_m2)     as area_m2
    from {{ ref('stg_listings') }}
    where tipo_operacion = 'venta' and tipo_inmueble = 'apartamento'
      and area_m2 between 20 and 400 and habitaciones >= 1
    group by 1

)

select
    s.listing_id,
    s.barrio_id,
    coalesce(b.comuna, b.municipio)                                 as zona,
    s.tipo_renta,
    s.bedrooms,
    s.ttm_occupancy,
    s.ttm_revenue_cop                                               as ingreso_anual_cop,
    m.venta_apto_m2,
    ah.area_m2                                                      as area_estimada_m2,
    round((m.venta_apto_m2 * ah.area_m2)::numeric, 0)               as valor_estimado_cop,
    round((s.ttm_revenue_cop / (m.venta_apto_m2 * ah.area_m2) * 100)::numeric, 2) as yield_pct,
    m.yield_pct                                                     as arriendo_yield_pct
from {{ ref('stg_airbnb_segmentado') }} s
join {{ source('geo', 'barrios') }} b on b.id = s.barrio_id
join {{ ref('mercado_apto_m2') }} m on m.barrio_id = s.barrio_id
join area_por_hab ah on ah.hab = least(greatest(coalesce(s.bedrooms, 1), 1), 4)
where s.room_type = 'entire_home'
  and s.ttm_occupancy >= 0.10
  and s.ttm_revenue_cop > 0
  and m.venta_apto_m2 > 0
