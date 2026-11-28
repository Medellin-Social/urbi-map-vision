"""agent_contact_click (clics al botón de contacto del agente) + listing.motivo_cierre

- agent_contact_click: un clic en "Contactar" (WhatsApp) de la tarjeta del realtor
  patrocinador de la zona. Alimenta el reporte mensual por agente.
- listing.motivo_cierre: al cerrar/dar de baja se pregunta "¿vendiste o la bajaste?"
  ('vendida' | 'bajada'); NULL = cierres anteriores a esta pregunta.

Revision ID: 0136
Revises: 0135
"""
from alembic import op

revision = "0136"
down_revision = "0135"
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
    op.execute("ALTER TABLE listing DROP CONSTRAINT IF EXISTS chk_listing_motivo_cierre")
    op.execute("ALTER TABLE listing DROP COLUMN IF EXISTS motivo_cierre")
    op.execute("DROP TABLE IF EXISTS agent_contact_click")
