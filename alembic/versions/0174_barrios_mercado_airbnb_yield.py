"""columnas nuevas de analytics.barrios_mercado (yield Airbnb por unidad, prima nómadas)

Revision ID: 0174
Revises: 0173

La calculadora lee yield_airbnb_pct/yield_airbnb_nivel/airbnb_n_unidades_yield de
barrios_mercado, que llena dbt. Sin estas columnas, si la API se despliega antes de
la próxima corrida de dbt, /calculadora/simular respondería 500. Quedan NULL hasta
que dbt reconstruya la tabla (la calculadora cae al cálculo anterior).
"""
from alembic import op

revision = "0174"
down_revision = "0173"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF to_regclass('analytics.barrios_mercado') IS NOT NULL THEN
                ALTER TABLE analytics.barrios_mercado
                    ADD COLUMN IF NOT EXISTS yield_airbnb_nivel       text,
                    ADD COLUMN IF NOT EXISTS airbnb_ingreso_anual_cop numeric,
                    ADD COLUMN IF NOT EXISTS airbnb_n_unidades_yield  bigint,
                    ADD COLUMN IF NOT EXISTS area_tipica_apto         numeric,
                    ADD COLUMN IF NOT EXISTS prima_renta_media_nivel  text,
                    ADD COLUMN IF NOT EXISTS yield_renta_media_nivel  text;
            END IF;
        END $$;
    """)


def downgrade() -> None:
    pass  # columnas administradas por dbt
