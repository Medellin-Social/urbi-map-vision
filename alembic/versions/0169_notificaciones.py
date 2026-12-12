"""Notificaciones in-app (la campanita junto al nombre del usuario).

Una fila por aviso a un usuario (realtor, propietario o suscriptor). La escriben los
eventos de la app (api/services/notificaciones_service.notificar, best-effort) y el
cron diario de avisos por tiempo (scripts/notificaciones_tiempo.py).

dedupe_key: evita repetir el mismo aviso (re-corridas del cron, reintentos de webhooks).
Índice único parcial (usuario_id, dedupe_key) → INSERT ... ON CONFLICT DO NOTHING.

Revision ID: 0169
Revises: 0168
"""
from alembic import op

revision = "0169"
down_revision = "0168"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.notificacion (
            id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            usuario_id  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
            tipo        TEXT NOT NULL,
            titulo      TEXT NOT NULL,
            cuerpo      TEXT,
            url         TEXT,
            leida_at    TIMESTAMPTZ,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
            dedupe_key  TEXT
        )
    """)
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_notificacion_dedupe "
        "ON public.notificacion(usuario_id, dedupe_key) WHERE dedupe_key IS NOT NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_notificacion_usuario_created "
        "ON public.notificacion(usuario_id, created_at DESC)"
    )
    # Contador de no leídas (la campanita lo pide cada minuto).
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_notificacion_no_leidas "
        "ON public.notificacion(usuario_id) WHERE leida_at IS NULL"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.notificacion")
