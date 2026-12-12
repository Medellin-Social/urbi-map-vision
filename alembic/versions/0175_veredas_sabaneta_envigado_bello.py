"""veredas (zona rural) de Sabaneta, Envigado y Bello en raw.barrios

Revision ID: 0175
Revises: 0174

raw.barrios solo tenía la zona urbana de estos municipios (fuente
valle_aburra_geojson): Sabaneta 3,9 de ~15 km², Envigado 13 de ~79, Bello 18 de
~142. Las veredas no existían, así que el contorno del municipio en el mapa era
solo el casco urbano y los listings rurales (Las Lomitas, La Doctora, San José,
Las Palmas, Escobero…) quedaban con barrio_id NULL y fuera de stg_listings.

Fuente: capa de veredas DANE (MGN) publicada por Esri Colombia Datos Abiertos
(VEREDAS_2016), versionada en alembic/data/veredas_valle_aburra.geojson.

Cada vereda se recorta contra los barrios que ya existen (de cualquier municipio)
para no solapar: p.ej. Pan de Azúcar cubre 3,9 km² del casco urbano de Sabaneta.
Se guardan como "VEREDA <NOMBRE>" (Sabaneta ya tiene un barrio MARIA AUXILIADORA y
el unique es (nombre, municipio)) con fuente='veredas_dane'; la API expone
es_vereda para que el mapa las pinte de otro color.

Luego asigna barrio a los listings sin barrio cuyas coordenadas caen dentro.
Idempotente: si la vereda ya existe se actualiza su geometría (sin ON CONFLICT:
DEV/PROD no tienen el unique (nombre, municipio)); el backfill solo toca NULLs.
"""
import json
from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0175"
down_revision = "0174"
branch_labels = None
depends_on = None

FUENTE = "veredas_dane"
DATA = Path(__file__).resolve().parent.parent / "data" / "veredas_valle_aburra.geojson"

# Listings con barrio_id + lat/lon (raw.*). Se saltan las que no existan en el env.
LISTING_TABLES = (
    "raw.listings_fincaraiz",
    "raw.listings_metrocuadrado",
    "raw.listings_habi",
    "raw.listings_premium",
    "raw.listings_renta_media",
    "raw.listings_casadolcecasa",
)

# Fragmentos < 5.000 m² que deja el recorte en los bordes se descartan.
INSERT_SQL = sa.text("""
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
-- Upsert sin ON CONFLICT: el unique (nombre, municipio) existe en local pero no
-- en DEV/PROD, y ON CONFLICT sin constraint que calce aborta la migración.
upd AS (
    UPDATE raw.barrios b
       SET geometry  = limpio.g,
           raw_props = CAST(:props AS jsonb),
           codigo    = :codigo
      FROM limpio
     WHERE b.nombre = :nombre AND b.municipio = :municipio AND b.fuente = :fuente
       AND limpio.g IS NOT NULL
 RETURNING b.id
)
INSERT INTO raw.barrios (nombre, municipio, fuente, raw_props, geometry, ciudad_id, codigo)
SELECT :nombre, :municipio, :fuente, CAST(:props AS jsonb), limpio.g, 1, :codigo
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
    # raw.barrios.codigo se agregó a mano en DEV (ingesta de Panamá) y nunca tuvo
    # migración: en PROD no existía y esta migración abortaba el deploy (2026-12-12,
    # "column codigo of relation barrios does not exist"). ciudad_id viene del CREATE
    # TABLE IF NOT EXISTS de 0003, que no la agrega si la tabla ya existía. Idempotente.
    op.execute("ALTER TABLE raw.barrios ADD COLUMN IF NOT EXISTS codigo TEXT")
    op.execute("ALTER TABLE raw.barrios ADD COLUMN IF NOT EXISTS ciudad_id INTEGER DEFAULT 1")
    fc = json.loads(DATA.read_text())
    for f in fc["features"]:
        p = f["properties"]
        bind.execute(INSERT_SQL, {
            "geom": json.dumps(f["geometry"]),
            "nombre": f"VEREDA {p['nombre']}",
            "municipio": p["municipio"],
            "fuente": FUENTE,
            "props": json.dumps(p),
            "codigo": p["codigo"],
        })

    for t in _existing_tables(bind):
        bind.execute(sa.text(f"""
            UPDATE {t} l
               SET barrio_id = b.id
              FROM raw.barrios b
             WHERE l.barrio_id IS NULL
               AND l.lat IS NOT NULL AND l.lon IS NOT NULL
               AND b.fuente = :fuente
               AND ST_Contains(b.geometry,
                               ST_SetSRID(ST_Point(l.lon::float8, l.lat::float8), 4326))
        """), {"fuente": FUENTE})


def downgrade() -> None:
    bind = op.get_bind()
    for t in _existing_tables(bind):
        bind.execute(sa.text(f"""
            UPDATE {t} SET barrio_id = NULL
             WHERE barrio_id IN (SELECT id FROM raw.barrios WHERE fuente = :fuente)
        """), {"fuente": FUENTE})
    bind.execute(sa.text("DELETE FROM raw.barrios WHERE fuente = :fuente"), {"fuente": FUENTE})
