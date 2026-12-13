"""Resumen público de los DOS productos de zona para realtors.

Son productos distintos y se muestran separados en /planes y en el panel del realtor:

1. Patrocinio exclusivo de zona (``sponsorship``, COP): UN solo patrocinador por
   barrio/comuna. Precio = ``zona_sponsor_service.precio_para_nivel`` (base por
   comuna/barrio × multiplicador del nivel A/B/C/D).
2. Realtor Preferido (``realtor_preferido_slot``): hasta 4 por barrio / 8 por comuna
   en rotación fija. Precio = tabla ``realtor_preferido_precio`` por nivel A/B/C/D, en
   USD. Solo cuentan las filas confirmadas (``es_ejemplo = FALSE``, ``moneda = 'USD'``):
   los estimados de 0160 esperan confirmación de Ken y no se anuncian como precio. Si
   alguna zona a la venta solo tiene precio estimado, ``por_confirmar`` lo avisa y el
   front muestra "consúltanos" para esas zonas.

Aquí NO se inventa ningún precio: se leen las mismas fuentes que usan los checkouts.
El rango "desde/hasta" se calcula sobre los niveles que de verdad tienen las zonas a
la venta (mismo catálogo que /zonas/disponibles y /realtor-preferido/zonas). Si falta
el dato (tabla vacía, precio 0, monedas mezcladas) el rango es ``None`` y el front
muestra "Consúltanos" en vez de un número.
"""
from __future__ import annotations

import logging
from typing import Iterable

from api.services import realtor_preferido_service as preferido_svc
from api.services.zona_sponsor_service import NIVEL_DEFAULT, precio_para_nivel

logger = logging.getLogger(__name__)

ZONAS = ("barrio", "comuna")
MONEDA_PATROCINIO = "COP"  # precio_para_nivel trabaja en pesos (PRECIO_BARRIO/PRECIO_COMUNA)
MONEDA_PREFERIDO = "USD"   # 0138: "Ken habló en dólares"


def rango(precios: Iterable[tuple[float, str]]) -> dict | None:
    """{desde, hasta, moneda} de una lista de (precio, moneda). Ignora precios <= 0.
    None si no queda ningún precio o si hay más de una moneda (no se comparan)."""
    validos = [(float(p), m) for p, m in precios if p is not None and float(p) > 0 and m]
    if not validos:
        return None
    monedas = {m for _, m in validos}
    if len(monedas) != 1:
        logger.warning("zona_productos: monedas mezcladas %s — se muestra 'consúltanos'", sorted(monedas))
        return None
    valores = [p for p, _ in validos]
    return {"desde": min(valores), "hasta": max(valores), "moneda": monedas.pop()}


async def _niveles_presentes(conn, sql_catalogo: str) -> dict[str, set[str]]:
    """{zona_nivel: {niveles A-D presentes}} para un catálogo de zonas (zona_nivel, codigo)."""
    tiene_niveles = await conn.fetchval("SELECT to_regclass('analytics.zonas_nivel_precio')") is not None
    if tiene_niveles:
        rows = await conn.fetch(
            f"SELECT DISTINCT z.zona_nivel, COALESCE(znp.nivel, '{NIVEL_DEFAULT}') AS nivel "
            f"FROM ({sql_catalogo}) z LEFT JOIN analytics.zonas_nivel_precio znp "
            "ON znp.zona_nivel = z.zona_nivel AND znp.zona_codigo = z.codigo"
        )
    else:  # dbt aún no corrió en este env → todas las zonas en el nivel por defecto
        rows = await conn.fetch(f"SELECT DISTINCT z.zona_nivel, '{NIVEL_DEFAULT}' AS nivel FROM ({sql_catalogo}) z")
    out: dict[str, set[str]] = {z: set() for z in ZONAS}
    for r in rows:
        out.setdefault(r["zona_nivel"], set()).add(r["nivel"])
    return out


# Catálogo del patrocinio exclusivo = el de /zonas/disponibles (solo Medellín).
_CATALOGO_PATROCINIO = (
    "SELECT DISTINCT 'comuna'::text AS zona_nivel, bc.cd_comuna::text AS codigo "
    "FROM analytics.barrios_cd bc JOIN raw.barrios b ON b.id = bc.barrio_id "
    "WHERE b.municipio ILIKE '%medellin%' AND bc.cd_comuna IS NOT NULL "
    "UNION "
    "SELECT 'barrio'::text, b.id::text FROM raw.barrios b JOIN analytics.barrios_cd bc ON bc.barrio_id = b.id "
    "WHERE b.municipio ILIKE '%medellin%' AND bc.cd_comuna IS NOT NULL"
)


def _catalogo_preferido(pseudo_comunas: Iterable[str]) -> str:
    """Catálogo de /realtor-preferido/zonas: todos los barrios con municipio, comunas de
    Medellín y las pseudo-comunas de los otros municipios del Valle."""
    pseudo = ", ".join(f"('{c}')" for c in pseudo_comunas if str(c).isdigit())
    sql = (
        "SELECT 'barrio'::text AS zona_nivel, b.id::text AS codigo FROM raw.barrios b WHERE b.municipio IS NOT NULL "
        "UNION "
        "SELECT DISTINCT 'comuna'::text, bc.cd_comuna::text FROM analytics.barrios_cd bc "
        "JOIN raw.barrios b ON b.id = bc.barrio_id WHERE b.municipio = 'MEDELLIN' AND bc.cd_comuna IS NOT NULL"
    )
    if pseudo:
        sql += f" UNION SELECT 'comuna'::text, v.c FROM (VALUES {pseudo}) AS v(c)"
    return sql


async def resumen_productos(conn) -> dict:
    from api.routers.admin import _MUNICIPIO_A_PSEUDO_COMUNA

    niv_pat = await _niveles_presentes(conn, _CATALOGO_PATROCINIO)
    patrocinio = {
        z: rango((precio_para_nivel(z, n), MONEDA_PATROCINIO) for n in niv_pat.get(z, ()))
        for z in ZONAS
    }

    niv_pref = await _niveles_presentes(conn, _catalogo_preferido(_MUNICIPIO_A_PSEUDO_COMUNA.values()))
    try:
        prows = await conn.fetch(
            "SELECT zona_nivel, nivel, precio_mensual, moneda, es_ejemplo FROM realtor_preferido_precio"
        )
    except Exception:  # env sin 0138 (columna moneda): sin moneda no se muestra precio
        logger.warning("zona_productos: realtor_preferido_precio sin columna moneda", exc_info=True)
        prows = []
    # Solo precios confirmados y en USD; los estimados/ejemplo no se anuncian.
    tabla = {
        (r["zona_nivel"], r["nivel"]): (r["precio_mensual"], r["moneda"])
        for r in prows
        if not r["es_ejemplo"] and r["moneda"] == MONEDA_PREFERIDO and (r["precio_mensual"] or 0) > 0
    }
    preferido = {
        z: rango(tabla[(z, n)] for n in niv_pref.get(z, ()) if (z, n) in tabla)
        for z in ZONAS
    }
    por_confirmar = {z: any((z, n) not in tabla for n in niv_pref.get(z, ())) for z in ZONAS}

    return {
        "patrocinio_exclusivo": {
            "cupos_por_zona": {"barrio": 1, "comuna": 1},
            "precio_mensual": patrocinio,
        },
        "realtor_preferido": {
            "cupos_por_zona": dict(preferido_svc.CAPACIDAD),
            "precio_mensual": preferido,
            "por_confirmar": por_confirmar,
        },
    }
