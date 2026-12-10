"""ghl_object_mapping admite object_type 'visita' (id de la cita GHL por visita)

push_visita_to_ghl guarda el id de la cita en ghl_object_mapping(visita) para ser
idempotente. El CHECK de 0083 no lo permitía: la cita se creaba en GHL pero el INSERT
fallaba y un reintento la duplicaba.

Revision ID: 0162
Revises: 0161

(Renumerada desde 0153, que colisionaba con intake_recordatorio. También asegura
intake.recordatorio_at por si DEV quedó estampado en el otro 0153.)
"""
from alembic import op

revision = "0162"
down_revision = "0161"
branch_labels = None
depends_on = None

_OLD = "('listing', 'tienda', 'evento', 'deal', 'agent', 'owner', 'agency')"
_NEW = "('listing', 'tienda', 'evento', 'deal', 'agent', 'owner', 'agency', 'visita')"


def upgrade() -> None:
    op.execute("ALTER TABLE intake ADD COLUMN IF NOT EXISTS recordatorio_at timestamptz")
    op.execute("ALTER TABLE public.ghl_object_mapping DROP CONSTRAINT IF EXISTS ghl_object_mapping_object_type_check")
    op.execute(
        "ALTER TABLE public.ghl_object_mapping ADD CONSTRAINT ghl_object_mapping_object_type_check "
        f"CHECK (object_type IN {_NEW})"
    )


def downgrade() -> None:
    op.execute("DELETE FROM public.ghl_object_mapping WHERE object_type = 'visita'")
    op.execute("ALTER TABLE public.ghl_object_mapping DROP CONSTRAINT IF EXISTS ghl_object_mapping_object_type_check")
    op.execute(
        "ALTER TABLE public.ghl_object_mapping ADD CONSTRAINT ghl_object_mapping_object_type_check "
        f"CHECK (object_type IN {_OLD})"
    )
