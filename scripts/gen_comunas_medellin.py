"""
Genera public/data/comunas_medellin.geojson como la UNIÓN de los barrios de cada comuna.

Antes las comunas venían de otra fuente (CNMH, scripts/download_comunas.py) cuyos bordes
no calzan con los de los barrios que pinta el mapa: quedaban ~12 km² de barrios por fuera
de su comuna (franjas sin color, p.ej. entre Buenos Aires y Santa Elena). Ahora el borde de
cada comuna ES el borde de sus barrios — misma geometría que sirve /barrios?fields=map.

Uso:
    python3 scripts/gen_comunas_medellin.py [--api URL_API_V1]

Por defecto lee la API de DEV (pública). Mismo esquema de propiedades que el archivo
anterior (cd_comuna, nombre, municipio, slug_municipio, source) → el frontend no cambia.
Regenera solo las comunas urbanas 1–16; los demás features del archivo (corregimientos
80/90, de las veredas) se conservan tal cual y ninguna comuna se monta sobre ellos.
"""
import argparse
import json
import urllib.request
from collections import defaultdict
from pathlib import Path

import shapely
from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.ops import unary_union

OUT = Path(__file__).parent.parent / "public" / "data" / "comunas_medellin.geojson"
DEFAULT_API = "https://social-api-medellin-social-dev.up.railway.app/api/v1"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
# Cierra rendijas entre barrios vecinos (≈3 m) sin engordar el borde exterior.
CIERRE_GRADOS = 0.00003
# Canales sin color ENTRE comunas (≤ ~550 m de ancho): zonas que ningún barrio urbano cubre
# (p.ej. Vereda Las Palmas entre Buenos Aires y El Poblado, que el mapa no pinta). Se le
# asignan a la comuna vecina con la que comparten más borde.
CANAL_GRADOS = 0.0025


def _sin_huecos(geom):
    """Una comuna no tiene huecos: los agujeros internos son zonas que ningún barrio
    cubre en los datos de origen (quedaban como manchas sin color dentro de la comuna)."""
    polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    llenos = [Polygon(p.exterior) for p in polys if isinstance(p, Polygon)]
    return unary_union(llenos)


def _a_precision(geom, grid=1e-6):
    """Redondea a ~0,1 m SIN dejar geometría inválida (redondear números a mano sí la
    rompía: anillos que se auto-intersecan). Falla si algo queda inválido."""
    g = shapely.set_precision(geom, grid)
    if not g.is_valid:
        g = shapely.make_valid(g)
    assert g.is_valid and g.geom_type in ("Polygon", "MultiPolygon"), shapely.is_valid_reason(g)
    return g


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default=DEFAULT_API)
    args = ap.parse_args()

    req = urllib.request.Request(f"{args.api}/barrios?fields=map", headers={"User-Agent": UA})
    barrios = json.load(urllib.request.urlopen(req, timeout=120))

    # Nombres actuales de cada comuna (conservan tildes y el texto que ya usa la UI) y
    # los features que NO son comunas urbanas 1–16 (corregimientos 80/90 de las veredas,
    # migración 0178): se conservan tal cual y las comunas no se montan sobre ellos.
    nombres = {}
    otros: list[dict] = []
    if OUT.exists():
        for f in json.loads(OUT.read_text(encoding="utf-8"))["features"]:
            cd = f["properties"]["cd_comuna"]
            nombres[cd] = f["properties"]["nombre"]
            if not (1 <= int(cd) <= 16):
                otros.append(f)
    otros_geom = unary_union([shape(f["geometry"]).buffer(0) for f in otros]) if otros else None

    por_comuna: dict[int, list] = defaultdict(list)
    for b in barrios:
        if str(b.get("municipio", "")).upper() not in ("MEDELLIN", "MEDELLÍN"):
            continue
        cd = b.get("cd_comuna")
        if cd is None or not (1 <= int(cd) <= 16) or b.get("es_vereda") or not b.get("geometry"):
            continue
        por_comuna[int(cd)].append((shape(b["geometry"]).buffer(0), b.get("comuna")))

    comunas = {
        cd: _sin_huecos(unary_union([g for g, _ in v]).buffer(CIERRE_GRADOS).buffer(-CIERRE_GRADOS))
        for cd, v in por_comuna.items()
    }

    # Llenar canales entre polígonos (comunas y corregimientos) con la comuna URBANA que
    # más borde comparte; lo que ya cubre un corregimiento no se toca.
    todas = unary_union(list(comunas.values()) + ([otros_geom] if otros_geom is not None else []))
    canales = todas.buffer(CANAL_GRADOS).buffer(-CANAL_GRADOS).difference(todas)
    extra: dict[int, list] = defaultdict(list)
    n_canales = 0
    for pieza in getattr(canales, "geoms", [canales]):
        if pieza.is_empty or pieza.area == 0:
            continue
        borde = pieza.boundary
        contacto = {cd: borde.intersection(g.buffer(0.00002)).length for cd, g in comunas.items()}
        vecinas = [cd for cd, largo in contacto.items() if largo > 0]
        toca_correg = otros_geom is not None and borde.intersection(otros_geom.buffer(0.00002)).length > 0
        if not vecinas or len(vecinas) + (1 if toca_correg else 0) < 2:
            continue  # entrante del borde exterior: no se toca
        extra[max(vecinas, key=lambda cd: contacto[cd])].append(pieza)
        n_canales += 1
    for cd, piezas in extra.items():
        comunas[cd] = _sin_huecos(unary_union([comunas[cd], *piezas]))
    if otros_geom is not None:
        # Nunca montarse sobre un corregimiento (sus bordes ya se limpiaron en 0178).
        comunas = {cd: g.difference(otros_geom) for cd, g in comunas.items()}
    print(f"  canales rellenados: {n_canales} | corregimientos conservados: {len(otros)}")

    features = []
    for cd in sorted(por_comuna):
        geoms = [g for g, _ in por_comuna[cd]]
        union = comunas[cd]
        nombre = nombres.get(cd) or (por_comuna[cd][0][1] or f"COMUNA {cd}").upper()
        features.append({
            "type": "Feature",
            "id": cd,
            "geometry": mapping(_a_precision(union)),
            "properties": {
                "cd_comuna": cd,
                "nombre": nombre,
                "municipio": "MEDELLIN",
                "slug_municipio": "medellin",
                "source": "union_barrios",
            },
        })
        print(f"  [{cd:>2}] {nombre:<22} {len(geoms):>3} barrios")

    features += otros  # corregimientos tal como estaban
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✅ {len(features)} comunas → {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
