"""índices para seq scans calientes: fincaraiz.fecha_scraping y links 'gone'

Revision ID: 0179
Revises: 0178

Medido en una copia de prod (dump 2026-12-11, EXPLAIN ANALYZE en docs/cleanup-2026-12-13):

1. GET /stats/ciudad (home) calcula MAX(fecha_scraping) de raw.listings_fincaraiz en
   cada visita. metrocuadrado tiene idx_mq_scraping; fincaraiz no → seq scan de toda
   la tabla (~140k filas, ~130 ms) por request. Con el índice: Index Only Scan Backward.

2. /listings, /listings/viewport, /sitemap-ids y /precio-rango excluyen los links
   retirados con NOT EXISTS (… listing_link_health WHERE url = … AND url_status = 'gone').
   Sin un índice que cubra ese filtro, el anti-join hacía un seq scan completo de
   listing_link_health (~234k filas) por request (el otro LEFT JOIN de esa tabla sigue
   siendo hash join). El parcial (url) WHERE url_status = 'gone' lo vuelve Index Only
   Scan de ~67k entradas.

CONCURRENTLY (fuera de la transacción) para no bloquear escrituras de los scrapers ni
del link checker durante el deploy.
"""
import sqlalchemy as sa
from alembic import op

revision = "0179"
down_revision = "0178"
branch_labels = None
depends_on = None

_INDICES = (
    ("raw", "idx_fc_fecha_scraping", "ON raw.listings_fincaraiz (fecha_scraping)"),
    ("public", "ix_llh_gone", "ON public.listing_link_health (url) WHERE url_status = 'gone'"),
)


def upgrade() -> None:
    with op.get_context().autocommit_block():
        bind = op.get_bind()
        for schema, nombre, definicion in _INDICES:
            # Un CREATE INDEX CONCURRENTLY que falló deja el índice INVALID; IF NOT EXISTS
            # lo daría por bueno en el reintento. Se borra y se vuelve a crear.
            valido = bind.execute(sa.text(
                "SELECT i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid "
                "JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = :s AND c.relname = :n"
            ), {"s": schema, "n": nombre}).scalar()
            if valido is False:
                op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {schema}.{nombre}")
            op.execute(f"CREATE INDEX CONCURRENTLY IF NOT EXISTS {nombre} {definicion}")


def downgrade() -> None:
    with op.get_context().autocommit_block():
        for schema, nombre, _ in _INDICES:
            op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {schema}.{nombre}")
