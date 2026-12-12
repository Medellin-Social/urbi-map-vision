"""Afiliado: una fila por PAGO del referido (no una sola por referido).

Mismo bug que 0166 corrigió para embajadores: `afiliado_referido` tenía UNIQUE
(referido_usuario_id) y el pago solo pasaba la fila de 'pendiente' a 'pagado' →
renovaciones y compras siguientes del referido no contaban.

Modelo nuevo (igual que embajador_comision):
- `es_atribucion`: la fila que crea /atribuir (una por referido, global). Su primer pago
  la marca 'pagado'; los pagos siguientes son filas nuevas (es_atribucion = FALSE).
- `pago_ref`: id del pago. Idempotencia por (afiliado, pago_ref).

Revision ID: 0168
Revises: 0167
"""
from alembic import op

revision = "0168"
down_revision = "0167"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.afiliado_referido ADD COLUMN IF NOT EXISTS pago_ref TEXT")
    op.execute("ALTER TABLE public.afiliado_referido "
               "ADD COLUMN IF NOT EXISTS es_atribucion BOOLEAN NOT NULL DEFAULT FALSE")
    # Toda fila existente es la atribución de su referido (había una sola por referido).
    op.execute("UPDATE public.afiliado_referido SET es_atribucion = TRUE WHERE NOT es_atribucion")
    # Lo ya pagado: evento/negocio con la misma clave que usa el código; el resto, legacy único.
    op.execute("""
        UPDATE public.afiliado_referido
        SET pago_ref = CASE
            WHEN producto_tipo IN ('evento_destacado', 'negocio_featured')
                THEN producto_tipo || ':' || coalesce(producto_ref, '')
            ELSE 'legacy:' || id END
        WHERE pago_ref IS NULL AND estado = 'pagado'
    """)
    op.execute("DROP INDEX IF EXISTS public.uq_afiliado_referido_usuario")
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_afiliado_referido_atribucion "
        "ON public.afiliado_referido(referido_usuario_id) WHERE es_atribucion"
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_afiliado_referido_pago "
        "ON public.afiliado_referido(afiliado_id, pago_ref) WHERE pago_ref IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS public.uq_afiliado_referido_pago")
    op.execute("DROP INDEX IF EXISTS public.uq_afiliado_referido_atribucion")
    op.execute("DELETE FROM public.afiliado_referido WHERE NOT es_atribucion")
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_afiliado_referido_usuario "
               "ON public.afiliado_referido(referido_usuario_id)")
    op.execute("ALTER TABLE public.afiliado_referido DROP COLUMN IF EXISTS es_atribucion")
    op.execute("ALTER TABLE public.afiliado_referido DROP COLUMN IF EXISTS pago_ref")
