"""Embajador: una comisión por PAGO (no por producto) + sin doble crédito.

Bugs que corrige (ver embajador_service):
1. Las ventas de barrio (override) se deduplicaban por (embajador, producto, ref) y el
   ref de un slot era "barrio:<id>" → desde la 2.ª venta en el barrio se perdían todas.
   El directo era UNA fila por referido → renovaciones y compras siguientes no contaban.
2. Un referido directo que compraba en el barrio de su propio embajador generaba directo
   Y override para la misma venta (la landing dice "nunca ambos en la misma cuenta").

Modelo nuevo:
- `es_atribucion`: la fila que crea /atribuir (una por referido, global). Su primer pago
  la marca 'pagado'; los pagos siguientes son filas nuevas (es_atribucion = FALSE).
- `pago_ref`: id del pago que generó la comisión. Idempotencia por
  (embajador, origen, pago_ref) — un reintento del webhook no duplica.

Revision ID: 0166
Revises: 0165
"""
from alembic import op

revision = "0166"
down_revision = "0165"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.embajador_comision ADD COLUMN IF NOT EXISTS pago_ref TEXT")
    op.execute("ALTER TABLE public.embajador_comision "
               "ADD COLUMN IF NOT EXISTS es_atribucion BOOLEAN NOT NULL DEFAULT FALSE")

    # Backfill: toda fila 'directo' existente es la atribución de su referido.
    op.execute("UPDATE public.embajador_comision SET es_atribucion = TRUE "
               "WHERE origen = 'directo' AND NOT es_atribucion")
    # Backfill pago_ref de lo ya acreditado. Evento/negocio: misma clave que usa el código
    # nuevo (re-editar el destacado no re-acredita). Resto: clave legacy única por fila.
    op.execute("""
        UPDATE public.embajador_comision
        SET pago_ref = CASE
            WHEN producto_tipo IN ('evento_destacado', 'negocio_featured')
                THEN producto_tipo || ':' || coalesce(producto_ref, '')
            ELSE 'legacy:' || id END
        WHERE pago_ref IS NULL AND estado = 'pagado'
    """)

    op.execute("DROP INDEX IF EXISTS public.uq_embajador_comision_directo")
    op.execute("DROP INDEX IF EXISTS public.uq_embajador_comision_override")
    # Un referido se atribuye una sola vez (a un solo embajador).
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajador_comision_atribucion "
        "ON public.embajador_comision(referido_usuario_id) "
        "WHERE origen = 'directo' AND es_atribucion AND referido_usuario_id IS NOT NULL"
    )
    # Un pago acredita una sola vez por embajador y origen.
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajador_comision_pago "
        "ON public.embajador_comision(embajador_id, origen, pago_ref) "
        "WHERE pago_ref IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS public.uq_embajador_comision_pago")
    op.execute("DROP INDEX IF EXISTS public.uq_embajador_comision_atribucion")
    op.execute("DELETE FROM public.embajador_comision WHERE origen = 'directo' AND NOT es_atribucion")
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajador_comision_directo "
        "ON public.embajador_comision(referido_usuario_id) "
        "WHERE origen = 'directo' AND referido_usuario_id IS NOT NULL"
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajador_comision_override "
        "ON public.embajador_comision(embajador_id, producto_tipo, producto_ref) "
        "WHERE origen = 'override'"
    )
    op.execute("ALTER TABLE public.embajador_comision DROP COLUMN IF EXISTS es_atribucion")
    op.execute("ALTER TABLE public.embajador_comision DROP COLUMN IF EXISTS pago_ref")
