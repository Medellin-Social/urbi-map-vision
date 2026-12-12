{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  Ajuste de ubicación DENTRO de la comuna para el avalúo catastral (Medellín).

  El catastro anonimizado solo trae comuna, pero Catastro valora el terreno por
  zona homogénea geoeconómica (sub-comuna): en El Poblado, Los Balsos no vale lo
  mismo por m² que Castropol. Usamos el precio de mercado como proxy de esa
  diferencia: factor = (mediana $/m² del barrio / mediana $/m² de la comuna)^0.8,
  acotado a [0.75, 1.35] y solo con >= 8 avisos de venta en el barrio (si no, 1).
  El exponente 0.8 amortigua el ruido de los precios publicados.

  avalúo estimado = avaluo_catastral_ref.avaluo_m2_p50 × factor_barrio × área
*/

with mercado as (
    select
        bc.barrio_id,
        bc.cd_comuna,
        case when s.tipo_inmueble = 'casa' then 'casa' else 'apto' end as tipo_m,
        s.precio_cop::float8 / s.area_m2                                as pm2
    from {{ ref('stg_listings_unificado') }} s
    join analytics.barrios_cd bc on bc.barrio_id = s.barrio_id
    where s.tipo_operacion = 'venta'
      and s.tipo_inmueble in ('apartamento', 'casa')
      and s.area_m2 between 25 and 500
      and s.precio_cop::float8 / s.area_m2 between 500000 and 50000000
),

med_barrio as (
    select barrio_id, cd_comuna, tipo_m,
           count(*)::int                                           as n,
           percentile_cont(0.5) within group (order by pm2)       as p50
    from mercado
    group by barrio_id, cd_comuna, tipo_m
),

med_comuna as (
    select cd_comuna, tipo_m,
           percentile_cont(0.5) within group (order by pm2)       as p50
    from mercado
    group by cd_comuna, tipo_m
)

select
    b.barrio_id,
    b.cd_comuna,
    b.tipo_m,
    b.n                                                            as n_avisos_barrio,
    round(b.p50)::bigint                                           as pm2_barrio,
    round(c.p50)::bigint                                           as pm2_comuna,
    case
        when b.n >= 8 and c.p50 > 0
        then round(greatest(0.75, least(1.35, power(b.p50 / c.p50, 0.8)))::numeric, 3)
        else 1.0
    end::float8                                                    as factor_barrio
from med_barrio b
join med_comuna c using (cd_comuna, tipo_m)
