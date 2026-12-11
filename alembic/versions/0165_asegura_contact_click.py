"""Asegura agent_contact_click + listing.motivo_cierre (0149) donde no se aplicaron.

En DEV la DB quedó en una revisión posterior a 0149 sin la tabla (relation "agent_contact_click"
does not exist -> /realtor/contactos-mensuales 500). Todo idempotente: no hace nada si ya existe.

Revision ID: 0165
Revises: 0164
"""
from alembic import op

revision = "0165"
down_revision = "0164"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS agent_contact_click (
            id         BIGSERIAL PRIMARY KEY,
            agent_id   UUID NOT NULL REFERENCES agent(id) ON DELETE CASCADE,
            listing_id INTEGER NOT NULL,
            zona_nivel TEXT NOT NULL CHECK (zona_nivel IN ('barrio','comuna')),
            canal      TEXT NOT NULL DEFAULT 'whatsapp',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_agent_contact_click_agent_fecha "
               "ON agent_contact_click (agent_id, created_at)")
    op.execute("ALTER TABLE listing ADD COLUMN IF NOT EXISTS motivo_cierre TEXT")
    op.execute("ALTER TABLE listing DROP CONSTRAINT IF EXISTS chk_listing_motivo_cierre")
    op.execute("ALTER TABLE listing ADD CONSTRAINT chk_listing_motivo_cierre "
               "CHECK (motivo_cierre IS NULL OR motivo_cierre IN ('vendida','bajada'))")


def downgrade() -> None:
    pass  # no destructivo: la 0149 es la dueña de estos objetos
