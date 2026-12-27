"""comisiones en USD con liquidación, UTM de atribución y perfil/pago de afiliados y embajadores

Hasta hoy `afiliado_referido` y `embajador_comision` solo contaban referidos: ninguna fila
guardaba un monto. Esta migración las convierte en el libro de comisiones:

- monto_usd / comision_pct / comision_usd: lo que pagó el referido y lo que le toca al referidor.
  Se dejan NULL cuando el monto del pago no se conoce (el equipo lo completa en la consola).
- pago_tipo: 'primero' (50%), 'recurrente' (10% afiliado / 15% embajador) u 'override'.
- liquidacion: por_pagar -> pagada (o anulada). NULL en las filas que todavía no son un pago
  (la atribución 'pendiente').
- atribucion_meta: UTM y origen del enlace corto (utm_source, utm_medium, utm_campaign, ...).

Perfil: el afiliado gana foto/bio/instagram (el embajador ya los tenía) y los dos ganan los datos
para recibir el pago (pago_metodo, pago_detalle).

Las filas 'pagado' que ya existían quedan 'por_pagar' sin monto: el equipo decide qué hacer.

Revision ID: 0187
Revises: 0186
"""
from alembic import op

revision = "0187"
down_revision = "0186"
branch_labels = None
depends_on = None

_TABLAS = ("afiliado_referido", "embajador_comision")


def upgrade() -> None:
    for t in _TABLAS:
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS monto_usd NUMERIC(14,2)")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS comision_pct NUMERIC(6,2)")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS comision_usd NUMERIC(14,2)")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS pago_tipo TEXT")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS liquidacion TEXT")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS liquidada_at TIMESTAMPTZ")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS liquidacion_nota TEXT")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS atribucion_meta JSONB")
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_pago_tipo_chk")
        op.execute(
            f"ALTER TABLE public.{t} ADD CONSTRAINT {t}_pago_tipo_chk "
            "CHECK (pago_tipo IS NULL OR pago_tipo IN ('primero','recurrente','override'))"
        )
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_liquidacion_chk")
        op.execute(
            f"ALTER TABLE public.{t} ADD CONSTRAINT {t}_liquidacion_chk "
            "CHECK (liquidacion IS NULL OR liquidacion IN ('por_pagar','pagada','anulada'))"
        )
        op.execute(
            f"CREATE INDEX IF NOT EXISTS ix_{t}_liquidacion ON public.{t} (liquidacion) "
            "WHERE liquidacion IS NOT NULL"
        )

    # Backfill: lo que ya está 'pagado' es una venta por liquidar, sin monto conocido.
    op.execute(
        "UPDATE public.afiliado_referido SET liquidacion = 'por_pagar', "
        "pago_tipo = CASE WHEN es_atribucion THEN 'primero' ELSE 'recurrente' END "
        "WHERE estado = 'pagado' AND liquidacion IS NULL"
    )
    op.execute(
        "UPDATE public.embajador_comision SET liquidacion = 'por_pagar', "
        "pago_tipo = CASE WHEN origen = 'override' THEN 'override' "
        "WHEN es_atribucion THEN 'primero' ELSE 'recurrente' END "
        "WHERE estado = 'pagado' AND liquidacion IS NULL"
    )

    # Perfil público y datos de pago.
    op.execute("ALTER TABLE public.afiliados ADD COLUMN IF NOT EXISTS foto_url TEXT")
    op.execute("ALTER TABLE public.afiliados ADD COLUMN IF NOT EXISTS bio TEXT")
    op.execute("ALTER TABLE public.afiliados ADD COLUMN IF NOT EXISTS instagram TEXT")
    for t in ("afiliados", "embajadores"):
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS pago_metodo TEXT")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS pago_detalle TEXT")


def downgrade() -> None:
    for t in ("afiliados", "embajadores"):
        op.execute(f"ALTER TABLE public.{t} DROP COLUMN IF EXISTS pago_detalle")
        op.execute(f"ALTER TABLE public.{t} DROP COLUMN IF EXISTS pago_metodo")
    op.execute("ALTER TABLE public.afiliados DROP COLUMN IF EXISTS instagram")
    op.execute("ALTER TABLE public.afiliados DROP COLUMN IF EXISTS bio")
    op.execute("ALTER TABLE public.afiliados DROP COLUMN IF EXISTS foto_url")
    for t in _TABLAS:
        op.execute(f"DROP INDEX IF EXISTS public.ix_{t}_liquidacion")
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_liquidacion_chk")
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_pago_tipo_chk")
        for c in ("atribucion_meta", "liquidacion_nota", "liquidada_at", "liquidacion", "pago_tipo",
                  "comision_usd", "comision_pct", "monto_usd"):
            op.execute(f"ALTER TABLE public.{t} DROP COLUMN IF EXISTS {c}")
