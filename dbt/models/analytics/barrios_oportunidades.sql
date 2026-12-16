{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

with consolidado as (

    select
        barrio_id,
        nombre_barrio,
        comuna,
        municipio,
        score_corto,
        score_mediano,
        score_largo,
        yield_airbnb_pct,
        yield_bruto_pct,
        estado_precio
    from {{ ref('barrios_score_consolidado') }}

),

liquidez as (

    select
        barrio_id,
        liquidez_score,
        categoria_liquidez,
        tiempo_estimado_venta
    from {{ ref('barrios_liquidez') }}

),

mercado as (

    select
        barrio_id,
        yield_bruto,
        diferencia_total_pct
    from {{ ref('barrios_mercado') }}

),

base as (

    select
        c.*,
        l.liquidez_score,
        l.categoria_liquidez,
        l.tiempo_estimado_venta,
        -- yield_bruto: prefer barrios_mercado direct field, fallback to consolidado
        coalesce(m.yield_bruto, c.yield_bruto_pct)  as yield_efectivo,
        m.diferencia_total_pct
    from consolidado c
    left join liquidez l using (barrio_id)
    left join mercado  m using (barrio_id)

),

-- ALTO RENDIMIENTO = yield en el 10% superior del Valle (antes >= 8% fijo y un
-- "promedio de Medellín (6.8%)" escrito a mano, calibrados sobre el yield viejo).
-- Con el 20% superior marcaba ~1 de cada 4 barrios como oportunidad: demasiado.
cortes as (

    select percentile_cont(0.5) within group (order by yield_efectivo) as y_p50,
           percentile_cont(0.9) within group (order by yield_efectivo) as y_p90
    from base
    where yield_efectivo is not null

),

base_c as (

    select b.*, c.y_p50, c.y_p90,
           -- estado_precio NULL (sin precio justo propio) no debe excluir: solo 'SOBRE'
           (b.yield_efectivo >= c.y_p90 and coalesce(b.estado_precio, '') <> 'SOBRE') as alto_rendimiento
    from base b
    cross join cortes c

),

detectado as (

    select
        *,
        case
            when (estado_precio = 'BAJO' and coalesce(score_largo, 0) >= 55)
              or coalesce(alto_rendimiento, false)
              or (coalesce(score_largo, 0) >= 75 and coalesce(liquidez_score, 0) >= 45)
            then true
            else false
        end as oportunidad_detectada,

        -- tipo_oportunidad por orden de prioridad
        case
            when estado_precio = 'BAJO' and coalesce(score_largo, 0) >= 55
                then 'PRECIO BAJO MERCADO'
            when coalesce(alto_rendimiento, false)
                then 'ALTO RENDIMIENTO'
            when coalesce(score_largo, 0) >= 75 and coalesce(liquidez_score, 0) >= 45
                then 'INVERSIÓN SEGURA'
            else null
        end as tipo_oportunidad,

        -- score_relevante según tipo (yield_efectivo es de ARRIENDO tradicional →
        -- score_largo; antes usaba score_corto, que es de Airbnb)
        case
            when estado_precio = 'BAJO' and coalesce(score_largo, 0) >= 55
                then score_largo
            when coalesce(alto_rendimiento, false)
                then score_largo
            when coalesce(score_largo, 0) >= 75 and coalesce(liquidez_score, 0) >= 45
                then score_largo
            else coalesce(score_largo, score_corto, score_mediano)
        end as score_relevante

    from base_c

)

select
    barrio_id,
    nombre_barrio,
    comuna,
    municipio,
    oportunidad_detectada,
    tipo_oportunidad,

    -- descripcion_oportunidad
    case
        when tipo_oportunidad = 'PRECIO BAJO MERCADO'
            then 'Cotiza ' ||
                 round(abs(coalesce(diferencia_total_pct, 10.0))::numeric, 1) ||
                 '% bajo precio justo según arriendo de la zona'
        when tipo_oportunidad = 'ALTO RENDIMIENTO'
            then 'Yield ' || round(yield_efectivo::numeric, 1) ||
                 '% — entre el 10% más alto del Valle (mediana ' ||
                 round(y_p50::numeric, 1) || '%)'
        when tipo_oportunidad = 'INVERSIÓN SEGURA'
            then 'Score alto + mercado activo. Tiempo estimado de venta: ' ||
                 coalesce(tiempo_estimado_venta, 'N/D')
        else null
    end as descripcion_oportunidad,

    score_relevante,
    score_largo,
    score_corto,
    score_mediano,
    liquidez_score,
    categoria_liquidez,
    tiempo_estimado_venta,
    estado_precio,
    round(yield_efectivo::numeric, 2)   as yield_bruto_pct,

    now() as calculado_en

from detectado
where barrio_id is not null
