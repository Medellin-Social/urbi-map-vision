"""Inmueble destacado: nivel 'seccion' (página Real Estate) y precios fijos en USD.

Productos creados en GHL el 18-dic-2026 ("Featured Sale Listing" y "Featured Rental
Listing"), cada uno con tres precios mensuales: Barrio $29, Comuna $59 y Real Estate
Section $99 (USD). Reemplazan los precios de ejemplo en COP escalonados por zona.

  - listing.destacado_nivel y listing_featured_cap.nivel aceptan 'seccion'.
  - listing_featured_cap: precio_mensual pasa a USD (29 / 59) y se agrega 'seccion' (99).
    El nivel 'seccion' no tiene cupos gratis de agente preferente: todo su cupo es de pago.

Revision ID: 0180
Revises: 0179
"""
from alembic import op

revision = "0180"
down_revision = "0179"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.listing DROP CONSTRAINT IF EXISTS listing_destacado_nivel_check")
    op.execute("ALTER TABLE public.listing ADD CONSTRAINT listing_destacado_nivel_check "
               "CHECK (destacado_nivel IN ('barrio', 'comuna', 'seccion'))")
    op.execute("ALTER TABLE listing_featured_cap DROP CONSTRAINT IF EXISTS listing_featured_cap_nivel_check")
    op.execute("ALTER TABLE listing_featured_cap ADD CONSTRAINT listing_featured_cap_nivel_check "
               "CHECK (nivel IN ('barrio', 'comuna', 'seccion'))")
    op.execute("UPDATE listing_featured_cap SET precio_mensual = 29, es_ejemplo = FALSE WHERE nivel = 'barrio'")
    op.execute("UPDATE listing_featured_cap SET precio_mensual = 59, es_ejemplo = FALSE WHERE nivel = 'comuna'")
    op.execute("INSERT INTO listing_featured_cap (nivel, cap_total, precio_mensual, es_ejemplo) "
               "VALUES ('seccion', 12, 99, FALSE) ON CONFLICT (nivel) DO UPDATE SET precio_mensual = 99, es_ejemplo = FALSE")


def downgrade() -> None:
    op.execute("UPDATE public.listing SET destacado = FALSE, destacado_nivel = NULL, destacado_zona_codigo = NULL, "
               "destacado_tipo = NULL, destacado_fecha_fin = NULL WHERE destacado_nivel = 'seccion'")
    op.execute("DELETE FROM listing_featured_cap WHERE nivel = 'seccion'")
    op.execute("UPDATE listing_featured_cap SET precio_mensual = 100000, es_ejemplo = TRUE WHERE nivel = 'barrio'")
    op.execute("UPDATE listing_featured_cap SET precio_mensual = 250000, es_ejemplo = TRUE WHERE nivel = 'comuna'")
    op.execute("ALTER TABLE listing_featured_cap DROP CONSTRAINT IF EXISTS listing_featured_cap_nivel_check")
    op.execute("ALTER TABLE listing_featured_cap ADD CONSTRAINT listing_featured_cap_nivel_check "
               "CHECK (nivel IN ('barrio', 'comuna'))")
    op.execute("ALTER TABLE public.listing DROP CONSTRAINT IF EXISTS listing_destacado_nivel_check")
    op.execute("ALTER TABLE public.listing ADD CONSTRAINT listing_destacado_nivel_check "
               "CHECK (destacado_nivel IN ('barrio', 'comuna'))")
