"""consola: apagar y encender eventos y negocios sin confundirlos con "pendientes de aprobar"

Una cola de aprobación se define como `activo = false AND subido_por IS NOT NULL AND
rechazado_at IS NULL`. Si el admin apaga un evento o negocio ya publicado que subió un
usuario, cumple esa misma condición y volvería a la cola como si nunca se hubiera
aprobado. `apagado_at` marca "lo apagó el equipo": las colas lo excluyen y solo el
botón «Encender» lo revierte.

Revision ID: 0184
Revises: 0183
"""
from alembic import op

revision = "0184"
down_revision = "0183"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for t in ("eventos", "tiendas"):
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS apagado_at timestamptz")


def downgrade() -> None:
    for t in ("eventos", "tiendas"):
        op.execute(f"ALTER TABLE public.{t} DROP COLUMN IF EXISTS apagado_at")
