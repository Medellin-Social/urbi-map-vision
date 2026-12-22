"""Zona preferente: precios y cupos iguales a los de GHL, donde se cobra.

Fuente: productos "Comuna Expert Agent" y "Barrio Expert Agent" de GHL (22-dic-2026) y Ken en
Fathom: 4 agentes por comuna y 2 por barrio, y una activación única igual a un mes.
La categoría A/B/C de cada comuna vive en realtor_preferido_service.CATEGORIA_COMUNA.

Al bajar los cupos de agentes se reservan menos destacados gratis; cap_total baja lo mismo
para que los destacados de PAGO por zona queden igual (barrio 4, comuna 8).

Revision ID: 0183
Revises: 0182
"""
from alembic import op

revision = "0183"
down_revision = "0182"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE realtor_preferido_precio ADD COLUMN IF NOT EXISTS cuota_activacion NUMERIC")
    op.execute("""
    UPDATE realtor_preferido_precio p
       SET precio_mensual = v.m, precio_arriendo = v.m, cuota_activacion = v.m, es_ejemplo = FALSE, moneda = 'USD'
      FROM (VALUES
        ('comuna','A',4990), ('comuna','B',2990), ('comuna','C',1490),
        ('barrio','A',1490), ('barrio','B',749),  ('barrio','C',375)
      ) AS v(zona_nivel, nivel, m)
     WHERE p.zona_nivel = v.zona_nivel AND p.nivel = v.nivel
    """)
    op.execute("UPDATE listing_featured_cap SET cap_total = GREATEST(cap_total - 4, 0) WHERE nivel = 'barrio'")
    op.execute("UPDATE listing_featured_cap SET cap_total = GREATEST(cap_total - 8, 0) WHERE nivel = 'comuna'")


def downgrade() -> None:
    op.execute("UPDATE listing_featured_cap SET cap_total = cap_total + 4 WHERE nivel = 'barrio'")
    op.execute("UPDATE listing_featured_cap SET cap_total = cap_total + 8 WHERE nivel = 'comuna'")
    op.execute("""
    UPDATE realtor_preferido_precio p
       SET precio_mensual = v.m, precio_arriendo = v.m, es_ejemplo = v.ej
      FROM (VALUES
        ('comuna','A',4995,FALSE), ('comuna','B',2995,FALSE), ('comuna','C',1495,FALSE),
        ('barrio','A',1500,FALSE), ('barrio','B',1000,TRUE),  ('barrio','C',750,FALSE)
      ) AS v(zona_nivel, nivel, m, ej)
     WHERE p.zona_nivel = v.zona_nivel AND p.nivel = v.nivel
    """)
    op.execute("ALTER TABLE realtor_preferido_precio DROP COLUMN IF EXISTS cuota_activacion")
