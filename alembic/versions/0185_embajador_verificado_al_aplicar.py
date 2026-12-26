"""embajadores: los que ya están activos quedan verificados (se veían en ningún barrio)

La página de barrio solo muestra al embajador con `activo AND verificado`
(api/routers/barrio_page.py). El alta actual (`POST /embajadores/aplicar`) es instantánea y
activa al embajador, pero nunca ponía `verificado = TRUE` (solo la vía vieja de aprobación manual
lo hacía), así que ningún embajador nuevo aparecía en su barrio. El código nuevo ya inserta
`verificado = TRUE`; esta migración arregla a los que ya existen: se dieron de alta bajo la misma
política instantánea (clearance 'cleared' automático, ver embajador_assurance_service).

Revision ID: 0185
Revises: 0184
"""
from alembic import op

revision = "0185"
down_revision = "0184"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE public.embajadores SET verificado = TRUE WHERE activo AND NOT verificado")


def downgrade() -> None:
    # No se puede saber cuáles estaban en FALSE antes: sin reversa (no rompe nada dejarlos verificados).
    pass
