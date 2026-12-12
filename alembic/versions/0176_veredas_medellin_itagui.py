"""veredas (zona rural) de Medellín —por corregimiento— e Itagüí en raw.barrios

Revision ID: 0176
Revises: 0175

Sigue a 0175 (Sabaneta, Envigado, Bello). raw.barrios tenía solo el casco urbano
de Medellín (112 de ~380 km²) e Itagüí (14 de ~21 km²): faltaban Santa Elena
(arriba de El Poblado / Villa Hermosa / Buenos Aires), Altavista (Belén),
San Cristóbal (San Javier / Robledo), San Antonio de Prado y Palmitas, y las
veredas de Itagüí (El Ajizal, Los Gómez, El Pedregal, La María…).

Fuente: capa de veredas DANE (Esri Colombia Datos Abiertos VEREDAS_2016),
versionada en alembic/data/veredas_medellin_itagui.geojson. Cada vereda de
Medellín trae su corregimiento (cd_comuna 50/60/70/80/90), asignado offline por
mayor solape con los límites oficiales de corregimientos de Medellín — raw.comunas
no lo crea ninguna migración, por eso va en el archivo y no se cruza aquí.
La capa DANE deja fuera los cascos de San Antonio de Prado (6,3 km²) y San
Cristóbal (1,8 km²): van como "SAN ANTONIO DE PRADO CENTRO" / "SAN CRISTOBAL
CENTRO" (tipo centro_poblado, recortados del límite oficial); las franjas de borde
entre veredas y límite oficial se sumaron a la vereda vecina.

Igual que 0175: se recorta contra los barrios existentes, fuente='veredas_dane',
nombre "VEREDA <NOMBRE>", upsert sin ON CONFLICT en raw.barrios (DEV/PROD no
tienen el unique (nombre, municipio)), y backfill de barrio_id en listings sin
barrio que caen dentro. Para Medellín además: raw.barrios.comuna = corregimiento y
analytics.barrios_cd (PK barrio_id) con su cd_comuna, para que el mapa las agrupe
por corregimiento como hace con las comunas.
"""
import json
from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0176"
down_revision = "0175"
branch_labels = None
depends_on = None

FUENTE = "veredas_dane"
MUNICIPIOS = ("MEDELLIN", "ITAGUI")
DATA = Path(__file__).resolve().parent.parent / "data" / "veredas_medellin_itagui.geojson"

LISTING_TABLES = (
    "raw.listings_fincaraiz",
    "raw.listings_metrocuadrado",
    "raw.listings_habi",
    "raw.listings_premium",
    "raw.listings_renta_media",
    "raw.listings_casadolcecasa",
)

UPSERT_SQL = sa.text("""
WITH v AS (
    SELECT ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326) AS g
),
otros AS (
    SELECT ST_Union(b.geometry) AS g
      FROM raw.barrios b, v
     WHERE b.fuente IS DISTINCT FROM :fuente
       AND b.geometry && v.g
       AND ST_Intersects(b.geometry, v.g)
),
recorte AS (
    SELECT CASE WHEN otros.g IS NULL THEN v.g ELSE ST_Difference(v.g, otros.g) END AS g
      FROM v, otros
),
partes AS (
    SELECT (ST_Dump(ST_CollectionExtract(ST_MakeValid(recorte.g), 3))).geom AS g
      FROM recorte
),
limpio AS (
    SELECT ST_Multi(ST_Union(g)) AS g
      FROM partes
     WHERE ST_Area(g::geography) >= 5000
),
upd AS (
    UPDATE raw.barrios b
       SET geometry  = limpio.g,
           raw_props = CAST(:props AS jsonb),
           codigo    = :codigo,
           comuna    = :comuna
      FROM limpio
     WHERE b.nombre = :nombre AND b.municipio = :municipio AND b.fuente = :fuente
       AND limpio.g IS NOT NULL
 RETURNING b.id
)
INSERT INTO raw.barrios (nombre, comuna, municipio, fuente, raw_props, geometry, ciudad_id, codigo)
SELECT :nombre, :comuna, :municipio, :fuente, CAST(:props AS jsonb), limpio.g, 1, :codigo
  FROM limpio
 WHERE limpio.g IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM upd)
   AND NOT EXISTS (SELECT 1 FROM raw.barrios x
                    WHERE x.nombre = :nombre AND x.municipio = :municipio AND x.fuente = :fuente)
""")


def _existing_tables(bind) -> list[str]:
    out = []
    for t in LISTING_TABLES:
        schema, name = t.split(".")
        ok = bind.execute(sa.text("""
            SELECT count(*) = 3 FROM information_schema.columns
             WHERE table_schema = :s AND table_name = :n
               AND column_name IN ('barrio_id', 'lat', 'lon')
        """), {"s": schema, "n": name}).scalar()
        if ok:
            out.append(t)
    return out


def upgrade() -> None:
    bind = op.get_bind()
    fc = json.loads(DATA.read_text())
    for f in fc["features"]:
        p = f["properties"]
        # Los cascos de corregimiento (sin vereda DANE) van con su nombre propio.
        nombre = p["nombre"] if p.get("tipo") == "centro_poblado" else f"VEREDA {p['nombre']}"
        bind.execute(UPSERT_SQL, {
            "geom": json.dumps(f["geometry"]),
            "nombre": nombre,
            "comuna": p.get("comuna"),
            "municipio": p["municipio"],
            "fuente": FUENTE,
            "props": json.dumps(p),
            "codigo": p["codigo"],
        })
        if p.get("cd_comuna") is not None:
            bind.execute(sa.text("""
                INSERT INTO analytics.barrios_cd (barrio_id, cd_comuna)
                SELECT b.id, :cd FROM raw.barrios b
                 WHERE b.nombre = :nombre AND b.municipio = :municipio AND b.fuente = :fuente
                ON CONFLICT (barrio_id) DO UPDATE SET cd_comuna = EXCLUDED.cd_comuna
            """), {"cd": p["cd_comuna"], "nombre": nombre, "municipio": p["municipio"], "fuente": FUENTE})

    for t in _existing_tables(bind):
        bind.execute(sa.text(f"""
            UPDATE {t} l
               SET barrio_id = b.id
              FROM raw.barrios b
             WHERE l.barrio_id IS NULL
               AND l.lat IS NOT NULL AND l.lon IS NOT NULL
               AND b.fuente = :fuente
               AND b.municipio IN :munis
               AND ST_Contains(b.geometry,
                               ST_SetSRID(ST_Point(l.lon::float8, l.lat::float8), 4326))
        """).bindparams(sa.bindparam("munis", expanding=True)),
            {"fuente": FUENTE, "munis": list(MUNICIPIOS)})


def downgrade() -> None:
    bind = op.get_bind()
    ids_sql = "SELECT id FROM raw.barrios WHERE fuente = :fuente AND municipio IN ('MEDELLIN', 'ITAGUI')"
    for t in _existing_tables(bind):
        bind.execute(sa.text(f"UPDATE {t} SET barrio_id = NULL WHERE barrio_id IN ({ids_sql})"), {"fuente": FUENTE})
    bind.execute(sa.text(f"DELETE FROM analytics.barrios_cd WHERE barrio_id IN ({ids_sql})"), {"fuente": FUENTE})
    bind.execute(sa.text(f"DELETE FROM raw.barrios WHERE id IN ({ids_sql})"), {"fuente": FUENTE})
