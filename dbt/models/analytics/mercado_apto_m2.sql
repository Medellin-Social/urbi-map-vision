{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  $/m² de APARTAMENTOS por barrio (venta y arriendo, medianas) — base única de las
  rentabilidades: yield de arriendo (barrios_mercado), yield de Airbnb
  (airbnb_yield_listing) y precio justo. Comparar $/m² con $/m² del mismo tipo evita
  el sesgo de mezclar casas/inmuebles grandes (antes: canon / precio promedio).
  Barrio con < 3 avisos de aptos en venta o en arriendo → valores de su comuna
  (o municipio fuera de Medellín). nivel = 'barrio' | 'comuna'.
  area_tipica_apto = mediana de área de aptos en venta (mismo nivel).
*/

with l as (

    select s.barrio_id, coalesce(b.comuna, b.municipio) as zona, s.tipo_operacion,
           s.precio / s.area_m2 as m2, s.area_m2
    from {{ ref('stg_listings') }} s
    join {{ source('geo', 'barrios') }} b on b.id = s.barrio_id
    where s.tipo_inmueble = 'apartamento' and s.area_m2 > 0

),

por_barrio as (

    select barrio_id,
           count(*) filter (where tipo_operacion = 'venta')                                     as nv,
           count(*) filter (where tipo_operacion = 'arriendo')                                  as na,
           percentile_cont(0.5) within group (order by m2) filter (where tipo_operacion = 'venta')    as v_m2,
           percentile_cont(0.5) within group (order by m2) filter (where tipo_operacion = 'arriendo') as a_m2,
           percentile_cont(0.5) within group (order by area_m2) filter (where tipo_operacion = 'venta') as area
    from l group by barrio_id

),

por_zona as (

    select zona,
           count(*) filter (where tipo_operacion = 'venta')                                     as nv,
           count(*) filter (where tipo_operacion = 'arriendo')                                  as na,
           percentile_cont(0.5) within group (order by m2) filter (where tipo_operacion = 'venta')    as v_m2,
           percentile_cont(0.5) within group (order by m2) filter (where tipo_operacion = 'arriendo') as a_m2,
           percentile_cont(0.5) within group (order by area_m2) filter (where tipo_operacion = 'venta') as area
    from l group by zona

),

elegido as (

    select b.id as barrio_id,
           case when pb.nv >= 3 and pb.na >= 3 and pb.v_m2 > 0 then 'barrio'
                when pz.nv >= 3 and pz.na >= 3 and pz.v_m2 > 0 then 'comuna' end as nivel,
           pb, pz
    from {{ source('geo', 'barrios') }} b
    left join por_barrio pb on pb.barrio_id = b.id
    left join por_zona   pz on pz.zona = coalesce(b.comuna, b.municipio)

)

select
    barrio_id,
    nivel,
    case nivel when 'barrio' then (pb).nv   when 'comuna' then (pz).nv   end::int as n_venta_apto,
    case nivel when 'barrio' then (pb).na   when 'comuna' then (pz).na   end::int as n_arriendo_apto,
    round(case nivel when 'barrio' then (pb).v_m2 when 'comuna' then (pz).v_m2 end::numeric, 0) as venta_apto_m2,
    round(case nivel when 'barrio' then (pb).a_m2 when 'comuna' then (pz).a_m2 end::numeric, 0) as arriendo_apto_m2,
    round(case nivel when 'barrio' then (pb).area when 'comuna' then (pz).area end::numeric, 1) as area_tipica_apto,
    round((12 * case nivel when 'barrio' then (pb).a_m2 / (pb).v_m2
                           when 'comuna' then (pz).a_m2 / (pz).v_m2 end * 100)::numeric, 2) as yield_pct
from elegido
where nivel is not null
