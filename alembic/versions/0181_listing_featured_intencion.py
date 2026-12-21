"""Inmueble destacado: intención de compra (qué inmueble iba a pagar el agente).

El formulario de pago de GHL no devuelve datos propios (listing_id): solo el correo,
el producto/precio comprado, el monto y el id de la orden. El sitio guarda aquí qué
inmueble y nivel eligió el agente ANTES de mandarlo a pagar; el webhook de pago usa
esa fila para saber qué destacar. Al casar el primer pago se guarda el id de la
suscripción de GHL: las renovaciones mensuales llegan con ese id y van al mismo inmueble.

Revision ID: 0181
Revises: 0180
"""
from alembic import op

revision = "0181"
down_revision = "0180"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS listing_featured_intencion (
            id          BIGSERIAL PRIMARY KEY,
            agent_id    UUID NOT NULL REFERENCES agent(id) ON DELETE CASCADE,
            listing_id  UUID NOT NULL,
            nivel       TEXT NOT NULL CHECK (nivel IN ('barrio', 'comuna', 'seccion')),
            operacion   TEXT,
            meses       INT NOT NULL DEFAULT 1,
            pago_ref    TEXT,
            suscripcion_id TEXT,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )""")
    op.execute("CREATE INDEX IF NOT EXISTS listing_featured_intencion_agente_idx "
               "ON listing_featured_intencion (agent_id, created_at DESC)")
    op.execute("CREATE INDEX IF NOT EXISTS listing_featured_intencion_susc_idx "
               "ON listing_featured_intencion (suscripcion_id) WHERE suscripcion_id IS NOT NULL")
    op.execute("CREATE INDEX IF NOT EXISTS listing_featured_intencion_pago_idx "
               "ON listing_featured_intencion (pago_ref) WHERE pago_ref IS NOT NULL")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS listing_featured_intencion")
