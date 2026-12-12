{{
    config(
        materialized='table',
        schema='analytics'
    )
}}

with listings as (

    select * from {{ ref('stg_listings') }}

),

venta as (

    select
        barrio_id,
        count(*)                                                       as n_venta,
        avg(precio)                                                    as precio_venta_promedio,
        avg(area_m2)                                                   as area_promedio_m2,
        percentile_cont(0.25) within group (order by precio_m2)       as precio_venta_m2_p25,
        percentile_cont(0.50) within group (order by precio_m2)       as precio_venta_m2_p50,
        percentile_cont(0.75) within group (order by precio_m2)       as precio_venta_m2_p75,
        percentile_cont(0.50) within group (
            order by case when area_m2 > 0 then precio_venta_real / area_m2 else null end
        )                                                              as precio_m2_real_p50
    from listings
    where tipo_operacion = 'venta'
    group by barrio_id

),

arriendo as (

    select
        barrio_id,
        count(*)                                                       as n_arriendo,
        percentile_cont(0.25) within group (order by precio)          as precio_arriendo_p25,
        percentile_cont(0.50) within group (order by precio)          as precio_arriendo_p50,
        percentile_cont(0.75) within group (order by precio)          as precio_arriendo_p75,
        percentile_cont(0.50) within group (order by precio_arriendo_real) as arriendo_real_p50
    from listings
    where tipo_operacion = 'arriendo'
      and tipo_inmueble   = 'apartamento'
    group by barrio_id

),

-- YIELD BRUTO = 12 × ($/m² arriendo de aptos) / ($/m² venta de aptos), medianas,
-- con respaldo de comuna (ver mercado_apto_m2). Antes: canon mediano de aptos /
-- precio PROMEDIO de todo lo que se vende → sesgado a la baja (4,9% vs 7,1%).
yield_barrio as (

    select barrio_id, yield_pct, nivel as yield_nivel,
           venta_apto_m2, arriendo_apto_m2, area_tipica_apto
    from {{ ref('mercado_apto_m2') }}

),

-- Renta media (nómadas): prima POR m² sobre el arriendo tradicional de aptos.
-- Comparar cánones totales la subestima (aptos de nómadas: mediana 54 m² vs 85 m²).
-- Pocos avisos de nómadas traen área: prima del barrio si tiene >= 5 con área;
-- si no, la de la ciudad (>= 30). Ambas acotadas a [1, 2.5].
nomadas_m2 as (

    select rm.barrio_id, rm.precio_mes_cop / rm.area_m2 as m2
    from {{ source('renta_media', 'listings_renta_media') }} rm
    where rm.barrio_id is not null
      and rm.precio_mes_cop >= 1500000
      and rm.area_m2 between 20 and 300
      and (rm.raw_data->>'_mock') is distinct from 'true'

),

prima_ciudad as (

    select case when count(*) >= 30 then
               percentile_cont(0.50) within group (order by n.m2)
               / nullif((select percentile_cont(0.50) within group (order by precio / area_m2)
                         from listings
                         where tipo_operacion = 'arriendo' and tipo_inmueble = 'apartamento'
                           and area_m2 > 0), 0)
           end as prima
    from nomadas_m2 n

),

prima_renta_media as (

    select yb.barrio_id,
           least(greatest(coalesce(
               case when count(n.m2) >= 5 and yb.arriendo_apto_m2 > 0
                    then percentile_cont(0.50) within group (order by n.m2) / yb.arriendo_apto_m2 end,
               (select prima from prima_ciudad)), 1.0), 2.5)          as prima_m2,
           case when count(n.m2) >= 5 then 'barrio' else 'ciudad' end as prima_nivel
    from yield_barrio yb
    left join nomadas_m2 n on n.barrio_id = yb.barrio_id
    group by yb.barrio_id, yb.arriendo_apto_m2

),

-- Airbnb SOLO con datos reales: medianas de los listings del AirROI Data Portal
-- (métricas TTM observadas), mismo cálculo que barrios_airbnb_real.
-- Antes salía de raw.airbnb_barrios, que eran valores de referencia por comuna
-- ("estimado_calibrado", n_listings_fuente='mock') — inflaban la ocupación (p.ej.
-- Bolivariana 65% estimado vs 14% real). Barrio sin listings reales → NULL
-- ("sin datos" en la UI), no un estimado.
airbnb as (

    select
        l.barrio_id,
        count(*)                                                       as airbnb_n_listings,
        round(cast(percentile_cont(0.50) within group (order by l.ttm_occupancy) as numeric) * 100, 1)
                                                                       as ocupacion_airbnb_pct,
        round(cast(percentile_cont(0.50) within group (
            order by coalesce(l.ttm_avg_rate_native, l.ttm_avg_rate * t.valor)
        ) as numeric), 0)                                              as adr_noche_cop
    from {{ source('airbnb', 'airbnb_listings_portal') }} l
    cross join (
        select valor from {{ source('finanzas', 'trm') }} where moneda = 'USD'
    ) t
    where l.barrio_id is not null
      and l.ttm_occupancy > 0
      and l.ttm_avg_rate  > 0
    group by l.barrio_id

),

-- Yield Airbnb = mediana del yield de cada apto completo (ingreso real 12 meses /
-- valor de esa unidad; ver airbnb_yield_listing). Barrio con >= 5 unidades; si no,
-- su comuna (>= 5). Se usa en este modelo, barrios_airbnb_real y la calculadora.
airbnb_y_barrio as (

    select barrio_id, count(*) as n,
           percentile_cont(0.5) within group (order by yield_pct)          as y,
           percentile_cont(0.5) within group (order by ingreso_anual_cop)  as ingreso
    from {{ ref('airbnb_yield_listing') }}
    group by barrio_id

),

airbnb_y_zona as (

    select zona, count(*) as n,
           percentile_cont(0.5) within group (order by yield_pct)          as y,
           percentile_cont(0.5) within group (order by ingreso_anual_cop)  as ingreso
    from {{ ref('airbnb_yield_listing') }}
    group by zona

),

airbnb_yield as (

    select b.id as barrio_id,
           case when yb.n >= 5 then yb.y when yz.n >= 5 then yz.y end            as yield_pct,
           case when yb.n >= 5 then 'barrio' when yz.n >= 5 then 'comuna' end   as nivel,
           case when yb.n >= 5 then yb.ingreso when yz.n >= 5 then yz.ingreso end as ingreso_anual_cop,
           case when yb.n >= 5 then yb.n when yz.n >= 5 then yz.n end            as n_unidades
    from {{ source('geo', 'barrios') }} b
    left join airbnb_y_barrio yb on yb.barrio_id = b.id
    left join airbnb_y_zona   yz on yz.zona = coalesce(b.comuna, b.municipio)

),

-- Respaldo donde no hay datos de barrio ni comuna: yield de arriendo del barrio ×
-- relación típica de la ciudad (yield de la unidad Airbnb / yield de arriendo de su
-- mismo barrio). Medido 2026-12: renta corta ≈ 1,4x, estadías medias ≈ 0,56x.
ratio_ciudad as (

    select
        count(*)                                                       as n,
        percentile_cont(0.5) within group (order by yield_pct / arriendo_yield_pct) as r_airbnb,
        count(*) filter (where tipo_renta = 'renta_media')             as n_rm,
        percentile_cont(0.5) within group (order by yield_pct / arriendo_yield_pct)
            filter (where tipo_renta = 'renta_media')                  as r_rm
    from {{ ref('airbnb_yield_listing') }}
    where arriendo_yield_pct > 0

),

-- Renta media (nómadas) REAL: yield de aptos completos de Airbnb con estadías de
-- 7–29 días (ingreso de 12 meses / valor de la unidad). Barrio >= 3, si no comuna
-- >= 5. Ingreso real = ya descuenta las noches vacías (ocupación real ~25%); por eso
-- NO se usa la prima de precios publicados × 12 meses (supondría 100% ocupación).
rm_real as (

    select b.id as barrio_id,
           case when yb.n >= 3 then yb.y when yz.n >= 5 then yz.y end           as yield_pct,
           case when yb.n >= 3 then 'barrio' when yz.n >= 5 then 'comuna' end  as nivel
    from {{ source('geo', 'barrios') }} b
    left join (select barrio_id, count(*) n, percentile_cont(0.5) within group (order by yield_pct) y
               from {{ ref('airbnb_yield_listing') }} where tipo_renta = 'renta_media'
               group by barrio_id) yb on yb.barrio_id = b.id
    left join (select zona, count(*) n, percentile_cont(0.5) within group (order by yield_pct) y
               from {{ ref('airbnb_yield_listing') }} where tipo_renta = 'renta_media'
               group by zona) yz on yz.zona = coalesce(b.comuna, b.municipio)

),

combined as (

    select
        coalesce(v.barrio_id, a.barrio_id)                            as barrio_id,

        -- Venta
        v.n_venta,
        round(v.precio_venta_promedio)                                as precio_venta_promedio,
        round(v.area_promedio_m2::numeric, 1)                         as area_promedio_m2,
        round(v.precio_venta_m2_p25::numeric, 0)                     as precio_venta_m2_p25,
        round(v.precio_venta_m2_p50::numeric, 0)                     as precio_venta_m2_p50,
        round(v.precio_venta_m2_p75::numeric, 0)                     as precio_venta_m2_p75,

        -- Arriendo apartamento
        a.n_arriendo,
        round(a.precio_arriendo_p25::numeric, 0)                     as precio_arriendo_p25,
        round(a.precio_arriendo_p50::numeric, 0)                     as precio_arriendo_p50,
        round(a.precio_arriendo_p75::numeric, 0)                     as precio_arriendo_p75,

        -- Métricas largo plazo (ver CTE yield_barrio)
        -- años de arriendo para recuperar el capital (menor = mejor) = 100 / yield
        case when yb.yield_pct > 0
             then round((100.0 / yb.yield_pct)::numeric, 2) end      as ratio_precio_arriendo,

        -- rentabilidad bruta anual estimada (%)
        round(yb.yield_pct::numeric, 2)                                as yield_bruto,
        yb.yield_nivel,
        round(yb.venta_apto_m2::numeric, 0)                            as venta_apto_m2,
        round(yb.arriendo_apto_m2::numeric, 0)                         as arriendo_apto_m2,
        yb.area_tipica_apto,

        -- Airbnb (short-term rental)
        ab.airbnb_n_listings,
        ab.ocupacion_airbnb_pct,
        ab.adr_noche_cop,

        -- yield Airbnb (ver CTE airbnb_yield): ingreso real / valor de la unidad
        -- sin datos de barrio/comuna: respaldo de ciudad, solo si el barrio tiene
        -- actividad en Airbnb (>= 1 aviso real)
        round(coalesce(ay.yield_pct,
              case when ab.airbnb_n_listings >= 1 and (select n from ratio_ciudad) >= 30
                   then yb.yield_pct * (select r_airbnb from ratio_ciudad) end)::numeric, 2)
                                                                       as yield_airbnb_pct,
        coalesce(ay.nivel,
              case when ab.airbnb_n_listings >= 1 and (select n from ratio_ciudad) >= 30
                    and yb.yield_pct is not null then 'ciudad' end)    as yield_airbnb_nivel,
        round(ay.ingreso_anual_cop::numeric, 0)                        as airbnb_ingreso_anual_cop,
        ay.n_unidades                                                  as airbnb_n_unidades_yield,

        -- Métricas corregidas (descontando comisión inmobiliaria: -3% venta, -10% arriendo)
        v.precio_m2_real_p50,
        a.arriendo_real_p50,
        -- yield real = yield bruto con arriendo −10% (comisión) y precio −3%
        round((yb.yield_pct * 0.90 / 0.97)::numeric, 2)                as yield_real_pct

    from venta v
    full outer join arriendo a  on v.barrio_id = a.barrio_id
    left join yield_barrio yb   on yb.barrio_id = coalesce(v.barrio_id, a.barrio_id)
    left join      airbnb   ab  on coalesce(v.barrio_id, a.barrio_id) = ab.barrio_id
    left join airbnb_yield  ay  on ay.barrio_id = coalesce(v.barrio_id, a.barrio_id)

),

-- #3 To-do: tasa de "precio justo" POR ESTRATO. Antes era 0,6%/mes fijo (= 7,2%
-- anual bruto), que marcaba ~68% de los barrios como SOBRE porque el yield real
-- cae con el estrato (estratos 4-6 rinden ~0,33%/mes, no 0,6%). Ahora el benchmark
-- de cada barrio = rendimiento mensual MEDIANO real de su estrato → NORMAL = precio
-- típico de su estrato; SOBRE/BAJO = outliers dentro del estrato. Auto-calibra en
-- cada run. Estrato por intersección de área con raw.estratos_manzana (igual que
-- score_largo_plazo, sin ciclo: ambos leen el raw, no este modelo).
estrato_barrio as (
    select
        b.id as barrio_id,
        (
            select em.estrato
            from raw.estratos_manzana em
            where em.geometry is not null
              and ST_Intersects(b.geometry, em.geometry)
            order by ST_Area(ST_Intersection(b.geometry, em.geometry)) desc
            limit 1
        ) as estrato
    from {{ source('geo', 'barrios') }} b
),

-- Rendimiento mensual % = $/m² arriendo / $/m² venta, APARTAMENTOS (2026-12; antes
-- canon de aptos / precio promedio de todo, que mezclaba tipos y tamaños). Solo
-- barrios con dato propio (yield_nivel='barrio') arman el benchmark del estrato.
estrato_rate as (
    select
        eb.estrato,
        percentile_cont(0.5) within group (
            order by c.arriendo_apto_m2 * 100.0 / nullif(c.venta_apto_m2, 0)
        )::numeric as rate_pct
    from combined c
    join estrato_barrio eb on eb.barrio_id = c.barrio_id
    where c.yield_nivel = 'barrio' and c.arriendo_apto_m2 > 0 and c.venta_apto_m2 > 0
    group by eb.estrato
    having count(*) >= 5
),

global_rate as (
    -- mediana de mercado global — fallback para barrios sin estrato (satélites:
    -- raw.estratos_manzana es solo Medellín). Mejor que el 0,6 fijo histórico.
    select percentile_cont(0.5) within group (
               order by c.arriendo_apto_m2 * 100.0 / nullif(c.venta_apto_m2, 0)
           )::numeric as rate_pct
    from combined c
    where c.yield_nivel = 'barrio' and c.arriendo_apto_m2 > 0 and c.venta_apto_m2 > 0
),

barrio_rate as (
    -- rate mensual % del estrato del barrio; si no hay estrato (satélite / sin
    -- cobertura) cae a la mediana global; último recurso 0,6 (regla general).
    select eb.barrio_id,
           coalesce(er.rate_pct, (select rate_pct from global_rate), 0.6) as rate_pct
    from estrato_barrio eb
    left join estrato_rate er on er.estrato = eb.estrato
)

select
    c.barrio_id,
    b.nombre                                                           as barrio_nombre,
    b.comuna,
    b.municipio,
    c.n_venta,
    c.precio_venta_promedio,
    c.area_promedio_m2,
    c.precio_venta_m2_p25,
    c.precio_venta_m2_p50,
    c.precio_venta_m2_p75,
    c.n_arriendo,
    c.precio_arriendo_p25,
    c.precio_arriendo_p50,
    c.precio_arriendo_p75,
    c.ratio_precio_arriendo,
    c.yield_bruto,
    c.yield_nivel,
    c.venta_apto_m2,
    c.arriendo_apto_m2,
    round(pr.prima_m2::numeric, 2)                                     as prima_renta_media_m2,
    pr.prima_nivel                                                     as prima_renta_media_nivel,
    c.airbnb_n_listings,
    c.ocupacion_airbnb_pct,
    c.adr_noche_cop,
    c.yield_airbnb_pct,
    c.yield_airbnb_nivel,
    c.airbnb_ingreso_anual_cop,
    c.airbnb_n_unidades_yield,
    c.area_tipica_apto,

    -- PRECIO JUSTO (por m² de apartamento): lo que valdría el m² si rindiera lo
    -- típico de su estrato. PBN_m2 = $/m² arriendo × 100 / rate del estrato.
    -- Totales (PBN/PMN/POI) = PBN_m2 × área típica de un apto en venta del barrio.
    -- Solo con dato propio del barrio (yield_nivel='barrio'): con el de la comuna no
    -- se puede decir si ESTE barrio está caro o barato → NULL.
    -- Antes: canon mediano de aptos / tasa vs precio PROMEDIO de todo lo que se vende.
    ROUND(j.pbn_m2 * c.area_tipica_apto)                               AS pbn_precio_justo,
    ROUND(j.pbn_m2 * c.area_tipica_apto * 0.97)                        AS pmn_neto,
    ROUND(j.pbn_m2 * c.area_tipica_apto * 0.97 * 0.85)                 AS poi_precio_oferta,
    ROUND(j.pbn_m2)                                                    AS pbn_precio_justo_m2,

    -- positivo = caro vs lo que rinde en arriendo; negativo = oportunidad.
    -- Mismo valor en totales y por m² (el total usa el mismo área típica).
    ROUND(((c.venta_apto_m2 - j.pbn_m2) / NULLIF(j.pbn_m2, 0) * 100)::numeric, 1) AS diferencia_total_pct,
    ROUND(((c.venta_apto_m2 - j.pbn_m2) / NULLIF(j.pbn_m2, 0) * 100)::numeric, 1) AS diferencia_m2_pct,

    CASE
        WHEN j.pbn_m2 IS NULL THEN NULL
        WHEN c.venta_apto_m2 > j.pbn_m2 * 1.10 THEN 'SOBRE'
        WHEN c.venta_apto_m2 < j.pbn_m2 * 0.90 THEN 'BAJO'
        ELSE 'NORMAL'
    END                                                                AS estado_precio,

    -- Seguridad (residente = señal principal; transito = contexto)
    bs.score_seguridad_residente                                       AS score_seguridad,
    bs.categoria_seguridad                                             AS categoria_seguridad,
    bs.zona_turistica                                                  AS zona_turistica,
    bs.nota_seguridad                                                  AS nota_seguridad,
    bs.tendencia                                                       AS tendencia_seguridad,
    bs.score_seguridad_transito                                        AS score_seguridad_transito,

    -- Renta media (nómadas digitales — fuentes externas: Flatio, Homads, AirROI mensual)
    rm.precio_renta_media_p50,
    rm.precio_renta_media_usd,

    -- yield renta media REAL (ver CTE rm_real). Antes: canon mediano de renta media
    -- publicado × 12 / precio PROMEDIO de todo lo que se vende (tamaños mezclados y
    -- 100% de ocupación implícita).
    -- sin dato de barrio/comuna: respaldo de ciudad donde hay mercado de nómadas
    round(coalesce(rr.yield_pct,
          case when rm.n_listings_renta_media >= 3 and (select n_rm from ratio_ciudad) >= 20
               then c.yield_bruto * (select r_rm from ratio_ciudad) end)::numeric, 2)
                                                                           as yield_renta_media_pct,
    coalesce(rr.nivel,
          case when rm.n_listings_renta_media >= 3 and (select n_rm from ratio_ciudad) >= 20
                and c.yield_bruto is not null then 'ciudad' end)           as yield_renta_media_nivel,

    -- yield_renta_media_airbnb_pct: yield real de listings Airbnb segmentados (7-29 días avg stay)
    -- COALESCE: si existe dato real del portal usa ese, sino queda null
    rs_media.yield_pct                                                     as yield_renta_media_airbnb_pct,
    rs_media.n_listings                                                    as n_listings_renta_media_airbnb,
    rs_media.ocupacion_p50                                                 as ocupacion_renta_media_airbnb_pct,
    rs_media.adr_p50_usd                                                   as adr_renta_media_airbnb_usd,

    -- n_listings_renta_media: total listings nomad (todas las fuentes) con barrio_id asignado
    rm.n_listings_renta_media,

    -- premium_vs_largo_pct: cuánto más se cobra por m² a nómadas vs arriendo tradicional
    -- (antes: canon vs canon, que lo subestimaba por los aptos de nómadas más chicos).
    case
        when rm.n_listings_renta_media >= 3 and pr.prima_m2 > 0
            then round(((pr.prima_m2 - 1.0) * 100)::numeric, 1)
    end                                                                    as premium_vs_largo_pct,

    -- Corrección inmobiliaria (-3% venta, -10% arriendo)
    round(c.precio_m2_real_p50::numeric, 0)                               as precio_m2_real_p50,
    round(c.arriendo_real_p50::numeric, 0)                                as arriendo_real_p50,
    c.yield_real_pct,

    now()                                                                  as calculado_en

from combined c
left join barrio_rate                            br       on c.barrio_id = br.barrio_id
left join lateral (
    select case when c.yield_nivel = 'barrio' and br.rate_pct > 0 and c.arriendo_apto_m2 > 0
                then c.arriendo_apto_m2 * 100.0 / br.rate_pct end as pbn_m2
) j on true
left join prima_renta_media                      pr       on c.barrio_id = pr.barrio_id
left join rm_real                                rr       on c.barrio_id = rr.barrio_id
left join {{ source('geo', 'barrios') }}         b        on c.barrio_id = b.id
left join {{ ref('barrios_seguridad') }}         bs       on c.barrio_id = bs.barrio_id
left join {{ ref('barrios_renta_media') }}       rm       on c.barrio_id = rm.barrio_id
left join {{ ref('barrios_renta_segmentada') }}  rs_media on c.barrio_id = rs_media.barrio_id
                                                          and rs_media.tipo_renta = 'renta_media'
where c.barrio_id is not null
