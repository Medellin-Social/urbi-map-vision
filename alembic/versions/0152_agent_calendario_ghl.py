"""agent.ghl_calendar_id + agent.booking_url (calendario GHL por realtor)

El calendario se crea vía GHL API al activar el slot de Realtor Preferido
(api/utils/ghl_client.py::ensure_agent_calendar). Las columnas son NULL hasta
entonces; el botón "Agendar visita" cae al calendario general si no hay booking_url.

Backfill de realtors ya pagados: ensure_agent_calendar es idempotente; aquí solo
schema, porque crear calendarios exige llamar a GHL.

Revision ID: 0152
Revises: 0151
"""
from alembic import op

revision = "0152"
down_revision = "0151"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE agent ADD COLUMN IF NOT EXISTS ghl_calendar_id TEXT")
    op.execute("ALTER TABLE agent ADD COLUMN IF NOT EXISTS booking_url TEXT")


def downgrade() -> None:
    op.execute("ALTER TABLE agent DROP COLUMN IF EXISTS booking_url")
    op.execute("ALTER TABLE agent DROP COLUMN IF EXISTS ghl_calendar_id")
