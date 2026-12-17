{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

/*
  Mezcla de usos (POT) por barrio — base del mapa de calor "Mostrar POT".

  Fuente: uso de suelo POT a nivel LISTING (analytics.listings_georef.uso_suelo_pot,
  punto-en-polígono de raw.pot_usos_medellin, refrescado cada hora por cache.py).
  Contamos listings por categoría de mixtura; el "calor" lo da la proporción de
  ALTA mixtura (alta_share = n_alta / n_mixtura).

  Solo Medellín: el POT no cubre los otros municipios del Valle, así que un barrio
  sin filas aquí = sin dato (el front lo pinta gris, no lo afirma como "baja").

  El rollup a COMUNA se hace en el front sumando n_alta/n_mixtura de los barrios de
  la comuna (misma definición en ambos niveles → al entrar a una comuna el color de
  los barrios es consistente con el de la comuna). Decidido con el usuario 2026-12-17
  (medir concentración de alta mixtura, no "la mayor gana": El Poblado = tibio/alto).
*/

with pot as (
    select
        bc.barrio_id,
        case
            when g.uso_suelo_pot ilike '%alta mixtura%'  then 'alta'
            when g.uso_suelo_pot ilike '%media mixtura%' then 'media'
            when g.uso_suelo_pot ilike '%baja mixtura%'  then 'baja'
        end as bucket
    from {{ ref('stg_listings_unificado') }} s
    join analytics.listings_georef g on g.url = s.url
    join analytics.barrios_cd     bc on bc.barrio_id = s.barrio_id
    where s.barrio_id is not null
      and g.uso_suelo_pot ilike '%mixtura%'
)

select
    barrio_id,
    count(*) filter (where bucket = 'alta')::int  as n_alta,
    count(*) filter (where bucket = 'media')::int as n_media,
    count(*) filter (where bucket = 'baja')::int  as n_baja,
    count(*)::int                                 as n_mixtura
from pot
group by barrio_id
