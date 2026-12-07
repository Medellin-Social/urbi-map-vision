"""Listing Featured (inmueble destacado) con alcance barrio|comuna.

Producto decidido con Ken Monro (3-dic-2026, ver docs/LISTINGS_FEATURED.md):
destacar un inmueble en mapa+lista, alcance barrio o comuna. Comprable; el agente
preferente recibe 1 gratis por zona (barrio y comuna), vigente mientras sea
preferente.

Extiende el booleano `listing.destacado` (ya existía, 0053) con alcance + tipo +
vencimiento + ref de pago — mismo patrón que tiendas/eventos (0079). El dorado del
mapa ya cae solo de `destacado=true` (cache.py tier agente_premium); estas columnas
alimentan el cupo, el crédito gratis, el tag y el orden comuna-antes-que-barrio.

cap_total (listing_featured_cap) es MAYOR que la capacidad de agentes: el cupo PAGO
= cap_total − capacidad; el gratis siempre pasa (acotado por el estatus de
preferente). Ver la regla free-vs-paid en el doc.

Revision ID: 0149
Revises: 0148
"""
from alembic import op

revision = "0149"
down_revision = "0148"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Alcance + semántica de producto en el propio listing (patrón 0079).
    op.execute("""
        ALTER TABLE public.listing
            ADD COLUMN IF NOT EXISTS destacado_nivel       VARCHAR
                CHECK (destacado_nivel IN ('barrio', 'comuna')),
            ADD COLUMN IF NOT EXISTS destacado_zona_codigo VARCHAR,
            ADD COLUMN IF NOT EXISTS destacado_tipo        VARCHAR
                CHECK (destacado_tipo IN ('gratis', 'pago')),
            ADD COLUMN IF NOT EXISTS destacado_fecha_fin   DATE,
            ADD COLUMN IF NOT EXISTS destacado_pago_ref    TEXT
    """)
    # Contar cupo por (nivel, zona, tipo) y resolver el JOIN de orden rápido.
    op.execute("""CREATE INDEX IF NOT EXISTS idx_listing_destacado_zona
        ON public.listing(destacado_nivel, destacado_zona_codigo, destacado_tipo)
        WHERE destacado""")

    # 2. Tope + precio por zona, tuneable en DB (es_ejemplo = valores iniciales).
    #    PRECIOS DE EJEMPLO (COP/mes por listing) hasta que el equipo defina la real.
    op.execute("""
    CREATE TABLE IF NOT EXISTS listing_featured_cap (
        nivel          TEXT PRIMARY KEY CHECK (nivel IN ('barrio','comuna')),
        cap_total      SMALLINT NOT NULL CHECK (cap_total >= 0),
        precio_mensual NUMERIC NOT NULL DEFAULT 0,
        es_ejemplo     BOOLEAN NOT NULL DEFAULT TRUE
    )""")
    op.execute("""
    INSERT INTO listing_featured_cap (nivel, cap_total, precio_mensual) VALUES
        ('comuna', 16, 250000), ('barrio', 8, 100000)
    ON CONFLICT DO NOTHING""")

    # 3. Ledger de pagos: idempotencia del webhook (espejo realtor_preferido_pago).
    op.execute("""
    CREATE TABLE IF NOT EXISTS listing_featured_pago (
        pago_ref    TEXT PRIMARY KEY,
        listing_id  UUID REFERENCES public.listing(id) ON DELETE SET NULL,
        agent_id    UUID NOT NULL,
        nivel       TEXT NOT NULL,
        zona_codigo TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )""")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS listing_featured_pago")
    op.execute("DROP TABLE IF EXISTS listing_featured_cap")
    op.execute("""
        ALTER TABLE public.listing
            DROP COLUMN IF EXISTS destacado_nivel,
            DROP COLUMN IF EXISTS destacado_zona_codigo,
            DROP COLUMN IF EXISTS destacado_tipo,
            DROP COLUMN IF EXISTS destacado_fecha_fin,
            DROP COLUMN IF EXISTS destacado_pago_ref
    """)
    op.execute("DROP INDEX IF EXISTS idx_listing_destacado_zona")
