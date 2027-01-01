"""Hot Spot = «lo mejor del barrio»: categorías fijas que pide el negocio y aprueba el equipo.

Revision ID: 0191
Revises: 0190

La tabla hotspots existía sin forma de crearlos ni de revisarlos. Solo agrega columnas.
"""
from alembic import op

revision = "0191"
down_revision = "0190"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("""
    ALTER TABLE public.hotspots
        ADD COLUMN IF NOT EXISTS subido_por     integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS aprobado_at    timestamptz,
        ADD COLUMN IF NOT EXISTS rechazado_at   timestamptz,
        ADD COLUMN IF NOT EXISTS retirado_at    timestamptz,
        ADD COLUMN IF NOT EXISTS motivo_rechazo varchar(500);
    CREATE INDEX IF NOT EXISTS ix_hotspots_tienda ON public.hotspots (tienda_id);
    """)


def downgrade() -> None:
    op.execute("""
    DROP INDEX IF EXISTS public.ix_hotspots_tienda;
    ALTER TABLE public.hotspots DROP COLUMN IF EXISTS subido_por, DROP COLUMN IF EXISTS aprobado_at,
        DROP COLUMN IF EXISTS rechazado_at, DROP COLUMN IF EXISTS retirado_at, DROP COLUMN IF EXISTS motivo_rechazo;
    """)
