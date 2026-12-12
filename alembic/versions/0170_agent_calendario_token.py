"""Calendario de visitas del realtor como suscripción (.ics) para Google Calendar.

agent.calendario_token: secreto del enlace de suscripción
(/api/v1/realtor/calendario/feed/{token}.ics). Quien tenga el enlace ve las visitas
del realtor (nombre y teléfono del comprador), por eso es largo, aleatorio y el
realtor lo puede cambiar (el viejo deja de servir). NULL hasta que lo pide.

Revision ID: 0170
Revises: 0169
"""
from alembic import op

revision = "0170"
down_revision = "0169"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE agent ADD COLUMN IF NOT EXISTS calendario_token TEXT")
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_calendario_token "
        "ON agent(calendario_token) WHERE calendario_token IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_agent_calendario_token")
    op.execute("ALTER TABLE agent DROP COLUMN IF EXISTS calendario_token")
