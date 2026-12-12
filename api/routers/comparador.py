"""Comparador — historial de comparaciones y endpoint batch listings."""
from __future__ import annotations

import json
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from api.db import get_pool
from api.dependencies import get_current_user, get_optional_user, require_agente
from api.routers.listings import _gate_market_fields
from api.services.avaluo_catastral import (
    avaluo_lateral_sql, avaluo_select_sql, completar_avaluo_predial,
)

router = APIRouter()

_USD = 4200  # fallback rate — real rate loaded from parametros at startup

# Avalúo catastral: misma fórmula que el detalle del listing.
_AVALUO_SELECT = avaluo_select_sql("l.area_m2")
_AVALUO_JOIN = avaluo_lateral_sql(
    tipo="l.tipo_inmueble", area="l.area_m2", barrio_id="l.barrio_id",
    antig="COALESCE(pl.antiguedad_anios::text, NULLIF(l.antiguedad, ''))",
)


class ComparacionCreate(BaseModel):
    tipo: str  # 'barrios' | 'listings'
    items: List[int]
    filtro_inversion: Optional[str] = None
    nombre: Optional[str] = None


# ─── Historial de comparaciones ───────────────────────────────────────────────

@router.post("/historial", status_code=201)
async def guardar_comparacion(
    body: ComparacionCreate,
    current_user: dict = Depends(get_current_user),
):
    if body.tipo not in ("barrios", "listings"):
        raise HTTPException(status_code=400, detail="tipo debe ser 'barrios' o 'listings'")
    pool = get_pool()
    row = await pool.fetchrow(
        """
        INSERT INTO public.comparaciones_historial
            (usuario_id, tipo, items, filtro_inversion, nombre)
        VALUES ($1, $2, $3::jsonb, $4, $5)
        RETURNING id, tipo, items, filtro_inversion, nombre, fecha_creacion
        """,
        current_user["id"], body.tipo,
        json.dumps(body.items),
        body.filtro_inversion, body.nombre,
    )
    result = dict(row)
    if isinstance(result.get("items"), str):
        result["items"] = json.loads(result["items"])
    return result


@router.get("/historial")
async def listar_comparaciones(current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    rows = await pool.fetch(
        """
        SELECT id, tipo, items, filtro_inversion, nombre, fecha_creacion
        FROM public.comparaciones_historial
        WHERE usuario_id = $1
        ORDER BY fecha_creacion DESC
        LIMIT 20
        """,
        current_user["id"],
    )
    out = []
    for r in rows:
        d = dict(r)
        if isinstance(d.get("items"), str):
            d["items"] = json.loads(d["items"])
        out.append(d)
    return out


@router.get("/historial/{comp_id}")
async def obtener_comparacion(
    comp_id: int,
    current_user: dict = Depends(get_current_user),
):
    pool = get_pool()
    row = await pool.fetchrow(
        """
        SELECT id, tipo, items, filtro_inversion, nombre, fecha_creacion
        FROM public.comparaciones_historial
        WHERE id = $1 AND usuario_id = $2
        """,
        comp_id, current_user["id"],
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Comparación no encontrada")
    result = dict(row)
    if isinstance(result.get("items"), str):
        result["items"] = json.loads(result["items"])
    return result


@router.delete("/historial/{comp_id}", status_code=204)
async def eliminar_comparacion(
    comp_id: int,
    current_user: dict = Depends(get_current_user),
):
    pool = get_pool()
    await pool.execute(
        "DELETE FROM public.comparaciones_historial WHERE id = $1 AND usuario_id = $2",
        comp_id, current_user["id"],
    )


# ─── Batch listings para la tabla comparativa ─────────────────────────────────

@router.get("/listings")
async def batch_listings(
    ids: str,
    current_user: dict = Depends(require_agente),  # comparador = solo realtors
):
    """Devuelve datos completos de hasta 5 listings para la tabla comparativa."""
    # ids = enteros (listings scrapeados, hash del url) y/o UUIDs (listings propios,
    # tabla `listing`; en staging su url = l.id::text). Se matchean los propios por url
    # directo y los scrapeados por el hash del url — así "Mis listings" usa la misma tabla.
    int_ids: list[int] = []
    uuid_ids: list[str] = []
    for tok in (i.strip() for i in ids.split(",") if i.strip()):
        try:
            int_ids.append(int(tok))
        except ValueError:
            uuid_ids.append(tok)
    if not int_ids and not uuid_ids:
        raise HTTPException(status_code=400, detail="Provide at least 1 listing ID")
    if len(int_ids) + len(uuid_ids) > 10:
        raise HTTPException(status_code=400, detail="Máximo 10 listings por comparación")

    pool = get_pool()
    from api.services.trm_service import get_usd_rate
    usd = await get_usd_rate() or _USD

    rows = await pool.fetch(
        f"""
        WITH lraw AS (
            SELECT ('x'||substr(md5(url),1,8))::bit(32)::int AS id,
                   fuente, tier, tipo_operacion, tipo_inmueble,
                   precio_cop, area_m2,
                   NULLIF(habitaciones, -1) AS habitaciones,
                   banos, barrio_id, url, fotos,
                   CASE
                       WHEN precio_m2 > 0 AND precio_m2 < 2147483647 THEN precio_m2::int
                       WHEN area_m2 > 0 AND precio_cop::float8 / area_m2 < 2147483647
                            THEN ROUND(precio_cop::float8 / area_m2)::int
                       ELSE NULL
                   END AS pm2,
                   fotos[1] AS foto_principal,
                   estrato_real,
                   fecha_scraping,
                   geom, antiguedad, amenidades, amoblado,
                   n_duplicados, precio_variable, precio_min_cluster, precio_max_cluster
            FROM staging.stg_listings_unificado
            WHERE ('x'||substr(md5(url),1,8))::bit(32)::int = ANY($1::int[])
               OR url = ANY($2::text[])
        )
        SELECT
            l.id,
            l.fuente,
            l.tipo_operacion,
            l.tipo_inmueble,
            l.precio_cop::bigint,
            (l.precio_cop / {usd})::bigint AS precio_usd,
            l.area_m2::float8,
            l.pm2 AS precio_m2,
            l.habitaciones,
            l.banos::float8,
            l.url,
            l.foto_principal,
            COALESCE(g.estrato_real, l.estrato_real) AS estrato_real,
            g.url_activa AS disponible_actualmente,
            l.barrio_id,
            b.nombre AS barrio_nombre,
            CASE
                WHEN l.tipo_operacion = 'venta'
                     AND l.pm2 IS NOT NULL AND l.pm2 > 0 AND m.m2_mediana > 0
                THEN round(((m.m2_mediana - l.pm2)::float8 / m.m2_mediana * 100)::numeric, 1)::float8
                WHEN l.tipo_operacion = 'arriendo'
                     AND l.precio_cop > 0 AND m.arr_mediana > 0
                THEN round(((m.arr_mediana - l.precio_cop)::float8 / m.arr_mediana * 100)::numeric, 1)::float8
                ELSE NULL
            END AS pct_bajo_mediana,
            CASE
                WHEN l.tipo_operacion = 'venta'
                     AND l.pm2 IS NOT NULL AND l.pm2 > 0 AND m.m2_mediana > 0
                     AND (m.m2_mediana - l.pm2)::float8 / m.m2_mediana > 0.10 THEN TRUE
                WHEN l.tipo_operacion = 'arriendo'
                     AND l.precio_cop > 0 AND m.arr_mediana > 0
                     AND (m.arr_mediana - l.precio_cop)::float8 / m.arr_mediana > 0.10 THEN TRUE
                ELSE FALSE
            END AS buena_oferta,
            -- Ganancia anual si lo arrienda: renta estimada de ESTE inmueble (misma
            -- regla que el detalle: comparables exactos, si no $/m² de la zona × área).
            CASE
                WHEN l.tipo_operacion = 'venta' AND l.precio_cop > 0 AND rz.m2 > 0 AND l.area_m2 > 0
                THEN round((rz.m2 * l.area_m2 * 12 / l.precio_cop * 100)::numeric, 2)::float8
                ELSE NULL
            END AS yield_estimado,
            m.m2_mediana::int AS precio_m2_mediana_barrio,
            m.arr_mediana::int AS arriendo_p50_barrio,
            COALESCE((CURRENT_DATE - g.fecha_primera_vez::date)::int,
                     (CURRENT_DATE - l.fecha_scraping::date)::int) AS dias_en_mercado,
            ctx.yield_bruto_pct,
            ctx.score_corto,
            ctx.score_mediano,
            ctx.score_largo,
            ctx.liquidez_score,
            ctx.indice_nomada,
            ctx.seguridad_score,
            ctx.var_anual_pct,
            m.m2_p25::int   AS precio_m2_p25,
            m.m2_p75::int   AS precio_m2_p75,
            m.arr_p25::int  AS arr_p25,
            m.arr_p75::int  AS arr_p75,
            -- Ficha del inmueble (lo que el cliente pregunta). Propios: columnas de
            -- public.listing; scrapeados: lo que trae el portal (metrocuadrado raw).
            COALESCE(pl.parqueaderos::int,
                     CASE WHEN lm.raw_data->>'nroGarajes' ~ '^\\d+$'
                          THEN (lm.raw_data->>'nroGarajes')::int END) AS parqueaderos,
            COALESCE(CASE WHEN pl.caracteristicas->>'piso' ~ '^\\d+$'
                          THEN (pl.caracteristicas->>'piso')::int END,
                     CASE WHEN lm.raw_data->>'nroPiso' ~ '^\\d+$'
                          THEN (lm.raw_data->>'nroPiso')::int END) AS piso,
            COALESCE(pl.antiguedad_anios::text, NULLIF(l.antiguedad, '')) AS antiguedad,
            l.amenidades,
            l.amoblado,
            -- Metro más cercano al inmueble (no al barrio).
            (SELECT round((ST_Distance(p.geometry::geography, l.geom::geography) / 1000)::numeric, 2)::float8
               FROM raw.pois p WHERE p.tipo = 'metro' AND l.geom IS NOT NULL
               ORDER BY p.geometry <-> l.geom LIMIT 1) AS dist_metro_km,
            liq.tiempo_estimado_venta,
            -- Renta corta (POT Medellín): mismo criterio que /barrios (alta/media mixtura).
            CASE
              WHEN b.municipio NOT ILIKE 'medellin' THEN NULL
              WHEN EXISTS (
                SELECT 1 FROM raw.pot_usos_medellin pot
                WHERE pot.areagraluso IN ('Áreas y corredores de alta mixtura',
                                          'Áreas y corredores de media mixtura')
                  AND ST_Intersects(b.geometry, pot.geometry)
              ) THEN TRUE
              ELSE FALSE
            END AS apto_renta_corta,
            -- Rebaja acumulada: precio actual vs el más alto que tuvo publicado.
            ph.precio_max_hist::bigint AS precio_max_hist,
            ph.ultimo_cambio::text     AS fecha_ultimo_cambio_precio,
            ph.n_rebajas,
            -- ¿Sigue publicado? Chequeo real del link del portal (url_activa no discrimina).
            CASE WHEN l.fuente = 'propio' THEN 'ok'
                 WHEN llh.url_status IS NULL OR llh.url_status = 'blocked' THEN 'unknown'
                 ELSE llh.url_status END AS link_status,
            -- Mismo inmueble en varios portales (dedup) con precios distintos.
            l.n_duplicados::int AS n_duplicados,
            l.precio_variable,
            l.precio_min_cluster::bigint AS precio_min_cluster,
            l.precio_max_cluster::bigint AS precio_max_cluster,
            -- Quién lo tiene: dueño directo / agente registrado / portal.
            pl.directo_dueno,
            ag.nombre   AS agente_nombre,
            ag.telefono AS agente_telefono,
            -- Valor por comparables (mismo tipo/hab/baños, área ±20%; barrio, o comuna si <5).
            CASE WHEN cp.n_b >= 5 THEN round(cp.q_b[1] * l.area_m2) WHEN cp.n_c >= 5 THEN round(cp.q_c[1] * l.area_m2) END::bigint AS valor_comps_p25,
            CASE WHEN cp.n_b >= 5 THEN round(cp.q_b[2] * l.area_m2) WHEN cp.n_c >= 5 THEN round(cp.q_c[2] * l.area_m2) END::bigint AS valor_comps,
            CASE WHEN cp.n_b >= 5 THEN round(cp.q_b[3] * l.area_m2) WHEN cp.n_c >= 5 THEN round(cp.q_c[3] * l.area_m2) END::bigint AS valor_comps_p75,
            CASE WHEN cp.n_b >= 5 THEN cp.n_b WHEN cp.n_c >= 5 THEN cp.n_c END AS n_comps,
            CASE WHEN cp.n_b >= 5 THEN 'barrio' WHEN cp.n_c >= 5 THEN 'comuna' END AS comps_nivel,
            -- Avalúo catastral estimado (Medellín; misma fórmula que el detalle:
            -- api/services/avaluo_catastral.py).
            {_AVALUO_SELECT},
            -- Interés en la plataforma.
            (SELECT COUNT(*)::int FROM raw.favoritos_listings f WHERE f.url = l.url) AS favoritos_count,
            (SELECT COUNT(*)::int FROM public.user_events ue
               WHERE ue.event_type = 'listing_view' AND ue.entity_type = 'listing'
                 AND ue.entity_id = l.url) AS vistas,
            -- Cerca del inmueble (km).
            (SELECT round((ST_Distance(p.geometry::geography, l.geom::geography) / 1000)::numeric, 2)::float8
               FROM raw.pois p WHERE p.tipo = 'colegio' AND l.geom IS NOT NULL
               ORDER BY p.geometry <-> l.geom LIMIT 1) AS dist_colegio_km,
            (SELECT round((ST_Distance(p.geometry::geography, l.geom::geography) / 1000)::numeric, 2)::float8
               FROM raw.pois p WHERE p.tipo = 'parque' AND l.geom IS NOT NULL
               ORDER BY p.geometry <-> l.geom LIMIT 1) AS dist_parque_km,
            (SELECT round((ST_Distance(p.geometry::geography, l.geom::geography) / 1000)::numeric, 2)::float8
               FROM raw.pois p WHERE p.tipo = 'supermercado' AND l.geom IS NOT NULL
               ORDER BY p.geometry <-> l.geom LIMIT 1) AS dist_super_km,
            (SELECT round((ST_Distance(p.geometry::geography, l.geom::geography) / 1000)::numeric, 2)::float8
               FROM raw.pois p WHERE p.tipo = 'mall' AND l.geom IS NOT NULL
               ORDER BY p.geometry <-> l.geom LIMIT 1) AS dist_mall_km,
            -- Zona: tráfico, verde, Airbnb real del barrio.
            tp.nivel_trafico,
            vd.categoria_verde,
            ab.ocupacion_p25_pct  AS airbnb_ocupacion_p25,
            ab.ocupacion_p75_pct  AS airbnb_ocupacion_p75,
            ab.ingresos_anuales_p50_cop AS airbnb_ingresos_anuales,
            bmk.ocupacion_airbnb_pct    AS airbnb_ocupacion_pct,
            -- Condiciones (solo propios: ficha del dueño/realtor).
            pl.caracteristicas->'requisitos'           AS requisitos,
            pl.caracteristicas->'servicios_incluidos'  AS servicios_incluidos,
            pl.caracteristicas->>'disponible_desde'    AS disponible_desde,
            (pl.caracteristicas->>'deposito_meses')::numeric AS deposito_meses,
            (pl.caracteristicas->>'precio_negociable')::boolean AS precio_negociable,
            (pl.caracteristicas->>'acepta_credito')::boolean    AS acepta_credito,
            (pl.caracteristicas->>'acepta_permuta')::boolean    AS acepta_permuta,
            (pl.caracteristicas->>'comision_pct')::numeric      AS comision_pct,
            pl.mascotas,
            pl.administracion::bigint AS administracion
        FROM lraw l
        JOIN raw.barrios b ON b.id = l.barrio_id
        LEFT JOIN analytics.listings_georef g ON g.url = l.url
        LEFT JOIN analytics.barrios_medianas m
            ON m.barrio_id = l.barrio_id
            AND m.tipo_inmueble IS NOT DISTINCT FROM l.tipo_inmueble
        LEFT JOIN analytics.barrios_contexto ctx ON ctx.barrio_id = l.barrio_id
        LEFT JOIN analytics.barrios_liquidez liq ON liq.barrio_id = l.barrio_id
        LEFT JOIN raw.listings_metrocuadrado lm ON lm.url = l.url AND l.fuente = 'metrocuadrado'
        LEFT JOIN public.listing pl ON pl.id::text = l.url AND l.fuente = 'propio'
        LEFT JOIN LATERAL (
            SELECT GREATEST(MAX(precio_anterior), MAX(precio_nuevo)) AS precio_max_hist,
                   MAX(fecha_cambio)::date AS ultimo_cambio,
                   COUNT(*) FILTER (WHERE precio_nuevo < precio_anterior)::int AS n_rebajas
            FROM raw.listings_precio_historial
            WHERE listing_url = l.url
        ) ph ON TRUE
        LEFT JOIN public.listing_link_health llh ON llh.url = l.url
        LEFT JOIN public.agent ag ON ag.id = pl.agent_id AND NOT COALESCE(pl.directo_dueno, FALSE)
        LEFT JOIN analytics.barrios_cd bcd ON bcd.barrio_id = l.barrio_id
        {_AVALUO_JOIN}
        LEFT JOIN analytics.barrios_trafico_perfil tp  ON tp.barrio_id = l.barrio_id
        LEFT JOIN analytics.barrios_verde          vd  ON vd.barrio_id = l.barrio_id
        LEFT JOIN analytics.barrios_airbnb_real    ab  ON ab.barrio_id = l.barrio_id
        LEFT JOIN analytics.barrios_mercado        bmk ON bmk.barrio_id = l.barrio_id
        -- Comparables por inmueble (misma regla que el detalle del listing).
        LEFT JOIN LATERAL (
            SELECT COUNT(*) FILTER (WHERE s.barrio_id = l.barrio_id)::int AS n_b,
                   PERCENTILE_CONT(ARRAY[0.25, 0.5, 0.75]) WITHIN GROUP (ORDER BY s.precio_cop::float8 / s.area_m2)
                       FILTER (WHERE s.barrio_id = l.barrio_id) AS q_b,
                   COUNT(*)::int AS n_c,
                   PERCENTILE_CONT(ARRAY[0.25, 0.5, 0.75]) WITHIN GROUP (ORDER BY s.precio_cop::float8 / s.area_m2) AS q_c
            FROM staging.stg_listings_unificado s
            WHERE l.area_m2 > 0
              AND s.barrio_id IN (
                  SELECT l.barrio_id
                  UNION
                  SELECT b2.barrio_id FROM analytics.barrios_cd b2 WHERE b2.cd_comuna = bcd.cd_comuna)
              AND s.tipo_operacion = l.tipo_operacion
              AND s.tipo_inmueble IS NOT DISTINCT FROM l.tipo_inmueble
              AND s.url <> l.url
              AND s.area_m2 BETWEEN l.area_m2 * 0.8 AND l.area_m2 * 1.2
              AND (l.habitaciones IS NULL OR NULLIF(s.habitaciones, -1) = l.habitaciones)
              AND (l.banos IS NULL OR s.banos = l.banos)
              AND ((s.tipo_operacion = 'venta' AND s.precio_cop::float8 / s.area_m2 BETWEEN 500000 AND 50000000)
                OR (s.tipo_operacion = 'arriendo' AND s.precio_cop BETWEEN 300000 AND 50000000))
        ) cp ON TRUE
        -- Renta $/m² de este inmueble (solo ventas), sin amoblados: comparables exactos
        -- (hab/baños, área ±20%) con >=5; si no, zona (área ±35%); barrio y luego comuna.
        LEFT JOIN LATERAL (
            SELECT COALESCE(
                CASE WHEN COUNT(*) FILTER (WHERE x.exacto AND x.mb) >= 5
                     THEN PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x.m2) FILTER (WHERE x.exacto AND x.mb) END,
                CASE WHEN COUNT(*) FILTER (WHERE x.exacto) >= 5
                     THEN PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x.m2) FILTER (WHERE x.exacto) END,
                CASE WHEN COUNT(*) FILTER (WHERE x.mb) >= 5
                     THEN PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x.m2) FILTER (WHERE x.mb) END,
                CASE WHEN COUNT(*) >= 5
                     THEN PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x.m2) END
            ) AS m2
            FROM (
                SELECT s.precio_cop::float8 / s.area_m2 AS m2,
                       (s.barrio_id = l.barrio_id) AS mb,
                       (s.area_m2 BETWEEN l.area_m2 * 0.8 AND l.area_m2 * 1.2
                        AND (l.habitaciones IS NULL OR NULLIF(s.habitaciones, -1) = l.habitaciones)
                        AND (l.banos IS NULL OR s.banos = l.banos)) AS exacto
                FROM staging.stg_listings_unificado s
                WHERE l.tipo_operacion = 'venta' AND l.area_m2 > 0
                  AND s.barrio_id IN (
                      SELECT l.barrio_id
                      UNION
                      SELECT b2.barrio_id FROM analytics.barrios_cd b2 WHERE b2.cd_comuna = bcd.cd_comuna)
                  AND s.tipo_operacion = 'arriendo'
                  AND s.tipo_inmueble IS NOT DISTINCT FROM l.tipo_inmueble
                  AND s.area_m2 BETWEEN l.area_m2 * 0.65 AND l.area_m2 * 1.35
                  AND s.precio_cop BETWEEN 300000 AND 50000000
                  AND NOT COALESCE(s.amoblado, FALSE)
            ) x
        ) rz ON TRUE
        """,
        int_ids,
        uuid_ids,
    )
    # KPIs inversor (buena_oferta, pct_bajo_mediana, scores, yields) = realtor-only.
    out = []
    for r in rows:
        d = dict(r)
        for k in ("requisitos", "servicios_incluidos"):  # jsonb → lista
            if isinstance(d.get(k), str):
                try:
                    d[k] = json.loads(d[k])
                except ValueError:
                    d[k] = None
        completar_avaluo_predial(d)
        out.append(_gate_market_fields(d, current_user))
    return out
