"""Pagos GHL de suscripciones y planes de /planes: libro idempotente + beneficios.

Cierra los productos que cobraban en GHL sin que la app se enterara:
- `ghl_pago`: libro de pagos recibidos por el webhook GHL (object_type "plan" y
  "suscripcion"). PK = pago_ref → un reenvío del mismo pago no se aplica dos veces.
- `planes_negocio`: agrega el tipo 'deal' (convenio publicado por un negocio). Fila
  inactiva en el catálogo público (GET /business/planes ya filtra activo=TRUE): solo
  sirve como plan_id de la suscripción que habilita el deal.
- `agent.listing_member_hasta`: vigencia de la membresía Listing Member.

Revision ID: 0150
Revises: 0149
"""
from alembic import op

revision = "0150"
down_revision = "0149"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.ghl_pago (
            pago_ref     TEXT PRIMARY KEY,
            object_type  TEXT NOT NULL,
            producto     TEXT NOT NULL,
            email        TEXT,
            usuario_id   INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
            agent_id     UUID,
            tienda_id    INTEGER REFERENCES public.tiendas(id) ON DELETE SET NULL,
            meses        INTEGER,
            resultado    JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_ghl_pago_producto ON public.ghl_pago(producto, created_at DESC)")

    op.execute("ALTER TABLE public.planes_negocio DROP CONSTRAINT IF EXISTS planes_negocio_tipo_check")
    op.execute("""
        ALTER TABLE public.planes_negocio ADD CONSTRAINT planes_negocio_tipo_check
        CHECK (tipo IN ('free','hotspot','featured','deal'))
    """)
    op.execute("""
        INSERT INTO public.planes_negocio (nombre, tipo, precio_usd, precio_cop, descripcion, activo)
        SELECT 'Deal', 'deal', 29, NULL, 'Convenio o beneficio publicado por un negocio (por deal activo)', FALSE
        WHERE NOT EXISTS (SELECT 1 FROM public.planes_negocio WHERE tipo = 'deal')
    """)

    op.execute("ALTER TABLE public.agent ADD COLUMN IF NOT EXISTS listing_member_hasta DATE")


def downgrade() -> None:
    op.execute("ALTER TABLE public.agent DROP COLUMN IF EXISTS listing_member_hasta")
    op.execute("UPDATE public.suscripciones_negocio SET plan_id = NULL "
               "WHERE plan_id IN (SELECT id FROM public.planes_negocio WHERE tipo = 'deal')")
    op.execute("DELETE FROM public.planes_negocio WHERE tipo = 'deal'")
    op.execute("ALTER TABLE public.planes_negocio DROP CONSTRAINT IF EXISTS planes_negocio_tipo_check")
    op.execute("""
        ALTER TABLE public.planes_negocio ADD CONSTRAINT planes_negocio_tipo_check
        CHECK (tipo IN ('free','hotspot','featured'))
    """)
    op.execute("DROP TABLE IF EXISTS public.ghl_pago")
