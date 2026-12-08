"""Afiliado: atribución real (link de referido viral)

Modelo MVP (decidido 2026-11-28): el afiliado comparte `?ref=CODIGO`. Cuando un
usuario NUEVO se registra trayendo ese código → fila en afiliado_referido
(estado 'pendiente'); cuando ese usuario PAGA (slot realtor / suscripción) →
pasa a 'pagado'. El $ de la comisión queda diferido (GHL / manual) — acá solo
vive la ATRIBUCIÓN y el conteo.

NOTA sobre las tablas de 0012: `afiliados` fue eliminada por la higiene de DB y
`referidos` quedó consolidada con otra forma (`referidor_id`, marcada como legacy
a reemplazar por la decisión GHL 2026-09-24). Por eso NO se reusan: se crean
tablas limpias y autocontenidas (idempotentes) que no dependen del estado
arqueológico ni chocan con lo legacy.

Revision ID: 0144
Revises: 0143
Create Date: 2026-11-28
"""
from alembic import op

revision = "0144"
down_revision = "0143"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # afiliados: forma compatible con la de 0012 (por si en algún env sobrevivió),
    # con lo que usa el servicio. IF NOT EXISTS la respeta si ya estaba.
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.afiliados (
            id              SERIAL PRIMARY KEY,
            usuario_id      INTEGER REFERENCES public.usuarios(id) ON DELETE CASCADE,
            codigo_referido VARCHAR UNIQUE NOT NULL,
            comision_pct    NUMERIC DEFAULT 15.0,
            total_referidos INTEGER DEFAULT 0,
            activo          BOOLEAN DEFAULT TRUE,
            created_at      TIMESTAMP DEFAULT NOW()
        )
    """)
    # Un usuario = a lo sumo un afiliado (aplicar idempotente upserta por usuario).
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_afiliados_usuario ON public.afiliados(usuario_id)")

    # Atribución: qué afiliado trajo a qué usuario, y si ya pagó.
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.afiliado_referido (
            id                  SERIAL PRIMARY KEY,
            afiliado_id         INTEGER NOT NULL REFERENCES public.afiliados(id) ON DELETE CASCADE,
            referido_usuario_id INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
            estado              VARCHAR NOT NULL DEFAULT 'pendiente'
                                CHECK (estado IN ('pendiente','pagado','cancelado')),
            producto_tipo       TEXT,
            producto_ref        TEXT,
            created_at          TIMESTAMP NOT NULL DEFAULT NOW(),
            updated_at          TIMESTAMP NOT NULL DEFAULT NOW()
        )
    """)
    # Una atribución por usuario referido (no se cuenta dos veces al mismo).
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_afiliado_referido_usuario "
               "ON public.afiliado_referido(referido_usuario_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_afiliado_referido_afiliado "
               "ON public.afiliado_referido(afiliado_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.afiliado_referido")
    # afiliados NO se dropea: pudo preexistir a esta migración.
    op.execute("DROP INDEX IF EXISTS public.uq_afiliados_usuario")
