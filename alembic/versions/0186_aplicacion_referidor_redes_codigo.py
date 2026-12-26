"""aplicacion_referidor: redes y código solicitado (referidos/embajadores solo por solicitud aprobada)

Decisión del 26-dic-2026: nadie queda de afiliado/embajador al instante. Aplica con sus redes y
su motivo, la solicitud llega a la consola y un humano la aprueba; ahí se crean la cuenta, el
código y el panel. Antes los dos formularios públicos se auto-aprobaban.

- redes: enlaces/perfiles que el aplicante declara (lo que el equipo revisa).
- codigo_solicitado: el código que pidió (su nombre o marca). Se respeta al aprobar si sigue
  libre; si no, se genera uno. No es `codigo`: ese queda NULL hasta que se aprueba.

Revision ID: 0186
Revises: 0185
"""
from alembic import op

revision = "0186"
down_revision = "0185"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.aplicacion_referidor ADD COLUMN IF NOT EXISTS redes TEXT")
    op.execute("ALTER TABLE public.aplicacion_referidor ADD COLUMN IF NOT EXISTS codigo_solicitado VARCHAR")


def downgrade() -> None:
    op.execute("ALTER TABLE public.aplicacion_referidor DROP COLUMN IF EXISTS codigo_solicitado")
    op.execute("ALTER TABLE public.aplicacion_referidor DROP COLUMN IF EXISTS redes")
