"""embajador: la comisión recurrente y el override bajan después de 24 meses

La página del programa promete «10% cada mes por 24 meses, luego 7,5%» (cliente directo) y «5% del resto
de negocios de tu barrio, luego 2,5%» (override). Para que el código lo cumpla hace falta saber DESDE
CUÁNDO cuenta cada cliente:

- `embajador_comision.primer_pago_at`: cuándo pagó por primera vez el cliente directo. Se llena en la fila
  de atribución cuando pasa a 'pagado' (el mes 1, el del 50%). Los 24 meses se cuentan desde ahí.
  Relleno de lo que ya existe: la última actualización de esa fila, o el primer pago siguiente si fue antes.
- `embajador_comision.cliente_usuario_id`: qué negocio generó cada override. Sin esto no se sabe cuánto
  lleva un negocio pagando en el barrio. Los overrides viejos quedan en NULL (se tratan como recientes: 5%).
  Si la cuenta del negocio se borra, la fila se conserva y el campo queda vacío.

Solo el embajador baja. El afiliado sigue en 10% fijo (su texto no habla de 24 meses).

Revision ID: 0194
Revises: 0193
"""
from alembic import op

revision = "0194"
down_revision = "0193"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("ALTER TABLE public.embajador_comision ADD COLUMN IF NOT EXISTS primer_pago_at timestamptz")
    op.execute(
        "ALTER TABLE public.embajador_comision ADD COLUMN IF NOT EXISTS cliente_usuario_id integer "
        "REFERENCES public.usuarios(id) ON DELETE SET NULL"
    )
    # Relleno: solo las atribuciones que ya pagaron. El primer pago es el más antiguo entre la propia fila
    # (su updated_at quedó en el momento del pago) y el primer pago siguiente de ese cliente.
    op.execute("""
        UPDATE public.embajador_comision a
        SET primer_pago_at = LEAST(
              a.updated_at::timestamptz,
              COALESCE((SELECT MIN(r.created_at)::timestamptz
                        FROM public.embajador_comision r
                        WHERE r.embajador_id = a.embajador_id AND r.origen = 'directo'
                          AND r.referido_usuario_id = a.referido_usuario_id AND NOT r.es_atribucion
                          AND r.pago_tipo = 'recurrente'), a.updated_at::timestamptz))
        WHERE a.es_atribucion AND a.origen = 'directo' AND a.estado = 'pagado' AND a.primer_pago_at IS NULL
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_embajador_comision_override_cliente "
        "ON public.embajador_comision (embajador_id, cliente_usuario_id) WHERE origen = 'override'"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS public.ix_embajador_comision_override_cliente")
    op.execute("ALTER TABLE public.embajador_comision DROP COLUMN IF EXISTS cliente_usuario_id")
    op.execute("ALTER TABLE public.embajador_comision DROP COLUMN IF EXISTS primer_pago_at")
