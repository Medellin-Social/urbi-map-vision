"""Featured gratis: 1 de venta + 1 de arriendo por zona (dic-2026).

El crédito gratis del preferente pasa de 1 por (agente, nivel, zona) a 1 por
(agente, nivel, zona, operación): puede tener un destacado de venta y otro de arriendo.
No requiere columnas nuevas (`listing.operacion` ya existe).

El gratis ahora puede ocupar 2× la capacidad de agentes por zona, así que el cupo de
PAGO (cap_total − capacidad × 2) se mantiene igual subiendo cap_total:
comuna 16→24 (8 pago), barrio 8→12 (4 pago). Solo toca filas todavía marcadas
`es_ejemplo` (si el equipo ya tuneó el tope a mano, no se pisa).

Revision ID: 0164
Revises: 0163
"""
from alembic import op

revision = "0164"
down_revision = "0163"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE listing_featured_cap SET cap_total = 24 WHERE nivel = 'comuna' AND es_ejemplo AND cap_total = 16")
    op.execute("UPDATE listing_featured_cap SET cap_total = 12 WHERE nivel = 'barrio' AND es_ejemplo AND cap_total = 8")


def downgrade() -> None:
    op.execute("UPDATE listing_featured_cap SET cap_total = 16 WHERE nivel = 'comuna' AND es_ejemplo AND cap_total = 24")
    op.execute("UPDATE listing_featured_cap SET cap_total = 8 WHERE nivel = 'barrio' AND es_ejemplo AND cap_total = 12")
