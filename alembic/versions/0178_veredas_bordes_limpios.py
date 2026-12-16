"""veredas con bordes limpios: sin solapes entre sí y sin huecos internos

Revision ID: 0178
Revises: 0177

Las veredas (0175-0177) venían de la capa DANE tal cual: se solapaban entre
municipios (p.ej. Palmas/Las Palmas, Perico/El Plan, Santa Catalina/Las Palmas) y
dejaban huecos contra los barrios urbanos, que son de otra fuente. El caso grande:
SAN ANTONIO DE PRADO CENTRO (límite catastral de Medellín) y las veredas La Verde /
La María de Itagüí (POT Itagüí) cubrían la misma zona (~150 ha).

alembic/data/veredas_geometria_limpia.geojson trae la geometría corregida de cada
vereda, calculada offline (shapely) sobre las geometrías de DEV:
  - solapes vereda-vereda: gana MEDELLIN > ENVIGADO > SABANETA > ITAGUI (los
    listings de las zonas en disputa dicen "Medellín / San Antonio de Prado");
  - huecos encerrados de hasta ~90 m de ancho que tocan al menos una vereda y otro
    polígono: se suman a la vereda con más borde compartido (los bordes exteriores
    del municipio no se rellenan, para no invadir municipios vecinos);
  - nunca se montan sobre barrios urbanos (que no se tocan).
VEREDA LA VERDE (Itagüí) queda sin área (toda es el casco de San Antonio de Prado
según Medellín) y se elimina.

Después reasigna listings: los que caen en un hueco ya relleno, y los que quedaron
fuera de su vereda porque esa zona pasó a otra.
"""
import json
from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0178"
down_revision = "0177"
branch_labels = None
depends_on = None

FUENTE = "veredas_dane"
DATA = Path(__file__).resolve().parent.parent / "data" / "veredas_geometria_limpia.geojson"
ELIMINAR = (("VEREDA LA VERDE", "ITAGUI"),)
LISTING_TABLES = (
    "raw.listings_fincaraiz",
    "raw.listings_metrocuadrado",
    "raw.listings_habi",
    "raw.listings_premium",
    "raw.listings_renta_media",
    "raw.listings_casadolcecasa",
)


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
        bind.execute(sa.text("""
            UPDATE raw.barrios
               SET geometry = ST_Multi(ST_CollectionExtract(ST_MakeValid(
                              ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326)), 3))
             WHERE nombre = :nombre AND municipio = :municipio AND fuente = :fuente
        """), {"geom": json.dumps(f["geometry"]), "nombre": p["nombre"],
               "municipio": p["municipio"], "fuente": FUENTE})

    tablas = _existing_tables(bind)

    # Veredas que quedan sin área: limpiar referencias y borrar.
    fks = bind.execute(sa.text("""
        SELECT c.conrelid::regclass::text, a.attname, a.attnotnull
          FROM pg_constraint c
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
         WHERE c.confrelid = 'raw.barrios'::regclass AND c.contype = 'f'
    """)).fetchall()
    for nombre, municipio in ELIMINAR:
        bid = bind.execute(sa.text(
            "SELECT id FROM raw.barrios WHERE nombre = :n AND municipio = :m AND fuente = :f"),
            {"n": nombre, "m": municipio, "f": FUENTE}).scalar()
        if bid is None:
            continue
        if any(bind.execute(sa.text(f"SELECT 1 FROM {t} WHERE {c} = :id LIMIT 1"), {"id": bid}).scalar()
               for t, c, notnull in fks if notnull):
            continue  # referenciada por una FK NOT NULL: no se destruyen filas ajenas
        for t in tablas:
            bind.execute(sa.text(f"UPDATE {t} SET barrio_id = NULL WHERE barrio_id = :id"), {"id": bid})
        for t, c, notnull in fks:
            if not notnull:
                bind.execute(sa.text(f"UPDATE {t} SET {c} = NULL WHERE {c} = :id"), {"id": bid})
        bind.execute(sa.text("DELETE FROM analytics.barrios_cd WHERE barrio_id = :id"), {"id": bid})
        bind.execute(sa.text("DELETE FROM raw.barrios WHERE id = :id"), {"id": bid})

    for t in tablas:
        # 1) asignados a una vereda que ya no los contiene -> a la vereda que sí
        bind.execute(sa.text(f"""
            UPDATE {t} l
               SET barrio_id = nueva.id
              FROM raw.barrios vieja, raw.barrios nueva
             WHERE l.barrio_id = vieja.id
               AND vieja.fuente = :fuente AND nueva.fuente = :fuente AND nueva.id <> vieja.id
               AND l.lat IS NOT NULL AND l.lon IS NOT NULL
               AND NOT ST_Contains(vieja.geometry, ST_SetSRID(ST_Point(l.lon::float8, l.lat::float8), 4326))
               AND ST_Contains(nueva.geometry, ST_SetSRID(ST_Point(l.lon::float8, l.lat::float8), 4326))
        """), {"fuente": FUENTE})
        # 2) sin barrio y dentro de una vereda (huecos rellenados, La Verde eliminada)
        bind.execute(sa.text(f"""
            UPDATE {t} l
               SET barrio_id = b.id
              FROM raw.barrios b
             WHERE l.barrio_id IS NULL
               AND l.lat IS NOT NULL AND l.lon IS NOT NULL
               AND b.fuente = :fuente
               AND ST_Contains(b.geometry, ST_SetSRID(ST_Point(l.lon::float8, l.lat::float8), 4326))
        """), {"fuente": FUENTE})


def downgrade() -> None:
    pass  # geometrías anteriores = las de 0175/0176 (versionadas en alembic/data)
