"""deja solo las veredas relevantes: fuera Bello y casi toda la zona rural de Medellín

Revision ID: 0177
Revises: 0176

Revisión con el usuario (2026-12-12): el mapa quedó muy cargado. Se quedan solo
las zonas rurales con mercado:
  - Medellín: SAN ANTONIO DE PRADO CENTRO, VEREDA SAN JOSÉ (San Antonio de Prado),
    VEREDA LAS PALMAS y VEREDA EL PLAN (Santa Elena).
  - Sabaneta, Envigado e Itagüí: todas sus veredas (sin cambio).
Se quitan: todas las veredas de Bello y el resto de Medellín (Altavista,
San Cristóbal incl. su centro, Palmitas, el resto de San Antonio de Prado y de
Santa Elena).

Las referencias se limpian antes de borrar: listings (barrio_id -> NULL; en
DEV/PROD no todas tienen FK, por eso van explícitas) y cualquier FK nullable a
raw.barrios (p.ej. user_events). Una vereda referenciada por una FK NOT NULL no
se borra (no se destruyen filas de otras tablas).
"""
import sqlalchemy as sa
from alembic import op

revision = "0177"
down_revision = "0176"
branch_labels = None
depends_on = None

FUENTE = "veredas_dane"
MEDELLIN_KEEP = (
    "SAN ANTONIO DE PRADO CENTRO",
    "VEREDA SAN JOSÉ",
    "VEREDA LAS PALMAS",
    "VEREDA EL PLAN",
)
LISTING_TABLES = (
    "raw.listings_fincaraiz",
    "raw.listings_metrocuadrado",
    "raw.listings_habi",
    "raw.listings_premium",
    "raw.listings_renta_media",
    "raw.listings_casadolcecasa",
)


def upgrade() -> None:
    bind = op.get_bind()
    bind.execute(sa.text("""
        CREATE TEMP TABLE _veredas_quitar ON COMMIT DROP AS
        SELECT id FROM raw.barrios
         WHERE fuente = :fuente
           AND (municipio = 'BELLO'
                OR (municipio = 'MEDELLIN' AND nombre NOT IN :keep))
    """).bindparams(sa.bindparam("keep", expanding=True)),
        {"fuente": FUENTE, "keep": list(MEDELLIN_KEEP)})

    fks = bind.execute(sa.text("""
        SELECT c.conrelid::regclass::text AS tabla, a.attname AS col, a.attnotnull AS notnull
          FROM pg_constraint c
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
         WHERE c.confrelid = 'raw.barrios'::regclass AND c.contype = 'f'
    """)).fetchall()

    # NOT NULL: no se tocan sus filas; esas veredas se conservan.
    for tabla, col, notnull in fks:
        if notnull:
            bind.execute(sa.text(
                f"DELETE FROM _veredas_quitar q WHERE EXISTS (SELECT 1 FROM {tabla} t WHERE t.{col} = q.id)"))

    for t in LISTING_TABLES:
        schema, name = t.split(".")
        has_col = bind.execute(sa.text("""
            SELECT 1 FROM information_schema.columns
             WHERE table_schema = :s AND table_name = :n AND column_name = 'barrio_id'
        """), {"s": schema, "n": name}).scalar()
        if has_col:
            bind.execute(sa.text(
                f"UPDATE {t} SET barrio_id = NULL WHERE barrio_id IN (SELECT id FROM _veredas_quitar)"))

    for tabla, col, notnull in fks:
        if not notnull:
            bind.execute(sa.text(
                f"UPDATE {tabla} SET {col} = NULL WHERE {col} IN (SELECT id FROM _veredas_quitar)"))

    bind.execute(sa.text("DELETE FROM analytics.barrios_cd WHERE barrio_id IN (SELECT id FROM _veredas_quitar)"))
    bind.execute(sa.text("DELETE FROM raw.barrios WHERE id IN (SELECT id FROM _veredas_quitar)"))


def downgrade() -> None:
    # Volver a cargarlas = bajar a 0175/0176 y subir de nuevo (sus datos están versionados).
    pass
