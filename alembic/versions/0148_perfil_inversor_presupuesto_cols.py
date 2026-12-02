"""fix: perfil_inversor presupuesto cols (completa el refactor del perfil inversor)

Revision ID: 0148
Revises: 0147
Create Date: 2026-12-02

Continúa 0147. El código committeado de la rama DEV (barrios.py, listings.py,
usuario.py, admin.py) usa el esquema nuevo del perfil inversor pero nunca se
escribió su migración:
  - presupuesto_min/presupuesto_max  →  presupuesto_min_cop/presupuesto_max_cop
  - + presupuesto TEXT (bucket: usuario.py lo guarda como string; barrios/listings lo leen)
  - + updated_at (usuario.py ON CONFLICT DO UPDATE SET updated_at)

Idempotente + reproducible (rename si existe el viejo / add si falta / no-op si ya está).
Al mergear DEV→main aplica el mismo cambio en prod — debe ir JUNTO con el código nuevo.
"""
from alembic import op

revision = "0148"
down_revision = "0147"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
          -- presupuesto_min → presupuesto_min_cop
          IF EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_min')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_min_cop') THEN
            ALTER TABLE public.perfil_inversor RENAME COLUMN presupuesto_min TO presupuesto_min_cop;
          ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_min_cop') THEN
            ALTER TABLE public.perfil_inversor ADD COLUMN presupuesto_min_cop BIGINT;
          END IF;
          -- presupuesto_max → presupuesto_max_cop
          IF EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_max')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_max_cop') THEN
            ALTER TABLE public.perfil_inversor RENAME COLUMN presupuesto_max TO presupuesto_max_cop;
          ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_max_cop') THEN
            ALTER TABLE public.perfil_inversor ADD COLUMN presupuesto_max_cop BIGINT;
          END IF;
        END $$;
    """)
    op.execute("ALTER TABLE public.perfil_inversor ADD COLUMN IF NOT EXISTS presupuesto TEXT")
    op.execute("ALTER TABLE public.perfil_inversor ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()")


def downgrade() -> None:
    op.execute("ALTER TABLE public.perfil_inversor DROP COLUMN IF EXISTS presupuesto")
    op.execute("ALTER TABLE public.perfil_inversor DROP COLUMN IF EXISTS updated_at")
    op.execute("""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_min_cop')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_min') THEN
            ALTER TABLE public.perfil_inversor RENAME COLUMN presupuesto_min_cop TO presupuesto_min;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_max_cop')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name='perfil_inversor' AND column_name='presupuesto_max') THEN
            ALTER TABLE public.perfil_inversor RENAME COLUMN presupuesto_max_cop TO presupuesto_max;
          END IF;
        END $$;
    """)
