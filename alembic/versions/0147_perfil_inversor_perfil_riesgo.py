"""fix: perfil_inversor.riesgo → perfil_riesgo (reconcilia drift DEV vs prod)

Revision ID: 0147
Revises: 0146
Create Date: 2026-12-02

El código (barrios.py, usuario.py, admin.py, personalizacion.py) consulta
perfil_inversor.perfil_riesgo. Prod ya tenía la columna renombrada (cambio
manual sin versionar); la DB de DEV quedó con 'riesgo' → asyncpg
UndefinedColumnError → 500 en endpoints de perfil/recomendación.

Idempotente + reproducible en todos los envs:
  - 'riesgo' existe y 'perfil_riesgo' no  → RENAME (caso DEV)
  - ninguna de las dos existe             → ADD COLUMN (DB fresca)
  - 'perfil_riesgo' ya existe             → no-op (caso prod)
"""
from alembic import op

revision = "0147"
down_revision = "0146"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name = 'perfil_inversor' AND column_name = 'riesgo')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name = 'perfil_inversor' AND column_name = 'perfil_riesgo') THEN
            ALTER TABLE public.perfil_inversor RENAME COLUMN riesgo TO perfil_riesgo;
          ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name = 'perfil_inversor' AND column_name = 'perfil_riesgo') THEN
            ALTER TABLE public.perfil_inversor ADD COLUMN perfil_riesgo TEXT;
          END IF;
        END $$;
    """)


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name = 'perfil_inversor' AND column_name = 'perfil_riesgo')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name = 'perfil_inversor' AND column_name = 'riesgo') THEN
            ALTER TABLE public.perfil_inversor RENAME COLUMN perfil_riesgo TO riesgo;
          END IF;
        END $$;
    """)
