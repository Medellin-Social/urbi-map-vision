"""Vista 3D por inmueble: qué avisos la tienen y cómo se pagó.

Beneficio de las agencias con patrocinio de COMUNA: 3 vistas 3D incluidas, que el realtor
asigna a los inmuebles que elija (una por una). Cada vista adicional es un pago aparte.

listing_tour3d       una fila = una vista generada. SIN llave foránea al aviso a propósito:
                     es el registro de consumo del cupo y no se puede borrar con el aviso
                     (si se borrara, la agencia recuperaría una vista incluida).
                     Quitarla del aviso solo pone activa = false. `clips` cuenta los videos
                     pedidos al proveedor para esa vista (tope de gasto por vista).
listing_tour3d_pago  toda orden aprobada de una vista adicional (pago_ref = id de la orden GHL).
                     Da la idempotencia del webhook y deja constancia de la plata cobrada que
                     no se pudo aplicar ('sin_aplicar' + motivo → reembolso a mano), incluso
                     cuando no se pudo identificar al agente o al aviso (ids nulos + detalle).
"""
from alembic import op

revision = "0179"
down_revision = "0178"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS listing_tour3d (
            listing_id  UUID PRIMARY KEY,
            agency_id   UUID NOT NULL,
            agent_id    UUID NOT NULL,
            tipo        TEXT NOT NULL CHECK (tipo IN ('incluido', 'extra')),
            pago_ref    TEXT UNIQUE,
            activa      BOOLEAN NOT NULL DEFAULT TRUE,
            clips       INTEGER NOT NULL DEFAULT 0,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_listing_tour3d_agency ON listing_tour3d (agency_id, tipo)")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS listing_tour3d_pago (
            pago_ref    TEXT PRIMARY KEY,
            listing_id  UUID,
            agent_id    UUID,
            estado      TEXT NOT NULL DEFAULT 'recibido' CHECK (estado IN ('recibido', 'aplicado', 'sin_aplicar')),
            motivo      TEXT,
            detalle     TEXT,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )


def downgrade():
    op.execute("DROP TABLE IF EXISTS listing_tour3d_pago")
    op.execute("DROP TABLE IF EXISTS listing_tour3d")
