"""calendario GHL por realtor + asegura realtor_pago_huerfano (colisión de 0152)

En DEV la revisión 0152 se usó dos veces (calendario por realtor y pago_huerfano).
Se deja 0152 = pago_huerfano y el calendario pasa aquí, al final de la cadena.
Todo es IF NOT EXISTS: es no-op donde ya se aplicó y repara DEV si quedó estampado en
0152 con solo uno de los dos cambios.

Revision ID: 0161
Revises: 0160
"""
from alembic import op

revision = "0161"
down_revision = "0160"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE agent ADD COLUMN IF NOT EXISTS ghl_calendar_id TEXT")
    op.execute("ALTER TABLE agent ADD COLUMN IF NOT EXISTS booking_url TEXT")
    op.execute("""
    CREATE TABLE IF NOT EXISTS realtor_pago_huerfano (
        pago_ref    TEXT PRIMARY KEY,
        agent_id    TEXT,
        agent_email TEXT,
        zona_nivel  TEXT,
        zona_codigo TEXT,
        meses       INT,
        motivo      TEXT NOT NULL,
        estado      TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','resuelto')),
        nota        TEXT,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        resuelto_at TIMESTAMPTZ
    )""")


def downgrade() -> None:
    op.execute("ALTER TABLE agent DROP COLUMN IF EXISTS booking_url")
    op.execute("ALTER TABLE agent DROP COLUMN IF EXISTS ghl_calendar_id")
