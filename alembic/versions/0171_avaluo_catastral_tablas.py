"""crea (vacías, IF NOT EXISTS) las tablas dbt del avalúo catastral

Revision ID: 0171
Revises: 0170

La API (detalle de listing, comparador, plausibilidad, ficha de barrio) lee estas
tablas, pero las LLENA dbt (avaluo_catastral_ref, avaluo_catastral_factor_barrio,
catastro_comuna_resumen). Si la API se despliega antes de que corra dbt, sin estas
tablas el detalle del listing y /barrios responderían 500. Mismo patrón que 0067
(listings_vs_catastro). dbt las reemplaza por completo en su próxima corrida.
"""
from alembic import op

revision = "0171"
down_revision = "0170"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE SCHEMA IF NOT EXISTS analytics;

        CREATE TABLE IF NOT EXISTS analytics.avaluo_catastral_ref (
            cd_comuna      integer,
            ds_comuna      text,
            tipo_cat       text,
            banda          integer,
            n_predios      integer,
            avaluo_m2_p25  bigint,
            avaluo_m2_p50  bigint,
            avaluo_m2_p75  bigint
        );

        CREATE TABLE IF NOT EXISTS analytics.avaluo_catastral_factor_barrio (
            barrio_id        integer,
            cd_comuna        integer,
            tipo_m           text,
            n_avisos_barrio  integer,
            pm2_barrio       bigint,
            pm2_comuna       bigint,
            factor_barrio    double precision
        );

        CREATE TABLE IF NOT EXISTS analytics.catastro_comuna_resumen (
            cd_comuna             integer,
            comuna                text,
            total_predios         integer,
            pct_apartamento       double precision,
            area_mediana_apto_m2  integer,
            avaluo_m2             bigint,
            ratio_ciudad          double precision
        );
    """)


def downgrade() -> None:
    # No se borran: las administra dbt.
    pass
