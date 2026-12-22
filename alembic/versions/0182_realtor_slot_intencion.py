"""Zona preferente: intención de compra (qué barrio o comuna iba a pagar el agente).

Igual que 0181 para inmuebles: el pago de GHL trae el correo y el id de la orden, pero la
zona sale de campos del contacto que pueden estar vacíos. El sitio guarda la zona elegida
ANTES de mandar a pagar y el webhook la usa solo cuando GHL no la manda.

Revision ID: 0182
Revises: 0181
"""
from alembic import op

revision = "0182"
down_revision = "0181"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS realtor_slot_intencion (
            id          BIGSERIAL PRIMARY KEY,
            agent_id    UUID NOT NULL REFERENCES agent(id) ON DELETE CASCADE,
            zona_nivel  TEXT NOT NULL CHECK (zona_nivel IN ('barrio', 'comuna')),
            zona_codigo TEXT NOT NULL,
            meses       INT NOT NULL DEFAULT 1,
            pago_ref    TEXT,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS realtor_slot_intencion_agente_idx "
               "ON realtor_slot_intencion (agent_id, created_at DESC)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS realtor_slot_intencion")
