"""columnas nuevas de analytics.barrios_mercado (yield por $/m² de aptos)

Revision ID: 0172
Revises: 0171

La calculadora lee venta_apto_m2 / arriendo_apto_m2 de barrios_mercado, que llena
dbt. Si la API se despliega antes de la próxima corrida de dbt, sin estas columnas
/calculadora/simular respondería 500. Quedan NULL hasta que dbt reconstruya la
tabla (la calculadora cae al canon del barrio mientras tanto).
"""
from alembic import op

revision = "0172"
down_revision = "0171"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF to_regclass('analytics.barrios_mercado') IS NOT NULL THEN
                ALTER TABLE analytics.barrios_mercado
                    ADD COLUMN IF NOT EXISTS yield_nivel      text,
                    ADD COLUMN IF NOT EXISTS venta_apto_m2    numeric,
                    ADD COLUMN IF NOT EXISTS arriendo_apto_m2 numeric,
                    ADD COLUMN IF NOT EXISTS prima_renta_media_m2 numeric;
            END IF;
        END $$;
    """)


def downgrade() -> None:
    pass  # columnas administradas por dbt
