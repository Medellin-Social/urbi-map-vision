"""Embajador: atribución directa + override territorial

Modelo (decidido 2026-11-28):
- Embajador = 1 por barrio EXCLUSIVO (first-come: si el barrio está libre se activa).
- Gana de dos formas:
  · directo  — alguien usa SU código (igual que afiliado).
  · override — CUALQUIER venta barrio-scoped cerrada en su barrio (slot de barrio,
               negocio featured, evento destacado), la haya traído él o no.

Reusa la tabla `embajadores` existente (viva: alimenta la "guía del barrio" en
barrio_page.py) — NO se recrea. Se agrega:
  · exclusividad 1-por-barrio (índice único parcial sobre activo),
  · un embajador por usuario,
  · tabla nueva `embajador_comision` para la atribución (no toca afiliado_referido).

Revision ID: 0145
Revises: 0144
Create Date: 2026-11-28
"""
from alembic import op

revision = "0145"
down_revision = "0144"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Exclusividad territorial: a lo sumo UN embajador activo por barrio (first-come).
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajadores_barrio_activo "
        "ON public.embajadores(barrio_id) WHERE activo AND barrio_id IS NOT NULL"
    )
    # Un usuario = a lo sumo un embajador.
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajadores_usuario "
        "ON public.embajadores(usuario_id) WHERE usuario_id IS NOT NULL"
    )

    op.execute("""
        CREATE TABLE IF NOT EXISTS public.embajador_comision (
            id                  SERIAL PRIMARY KEY,
            embajador_id        INTEGER NOT NULL REFERENCES public.embajadores(id) ON DELETE CASCADE,
            origen              VARCHAR NOT NULL CHECK (origen IN ('directo','override')),
            referido_usuario_id INTEGER REFERENCES public.usuarios(id) ON DELETE CASCADE,
            producto_tipo       TEXT,
            producto_ref        TEXT,
            barrio_id           INTEGER,
            estado              VARCHAR NOT NULL DEFAULT 'pendiente'
                                CHECK (estado IN ('pendiente','pagado','cancelado')),
            created_at          TIMESTAMP NOT NULL DEFAULT NOW(),
            updated_at          TIMESTAMP NOT NULL DEFAULT NOW()
        )
    """)
    # Directo: una atribución por usuario referido.
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajador_comision_directo "
        "ON public.embajador_comision(referido_usuario_id) "
        "WHERE origen = 'directo' AND referido_usuario_id IS NOT NULL"
    )
    # Override: una vez por venta (embajador + producto + ref).
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_embajador_comision_override "
        "ON public.embajador_comision(embajador_id, producto_tipo, producto_ref) "
        "WHERE origen = 'override'"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_embajador_comision_embajador "
        "ON public.embajador_comision(embajador_id)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.embajador_comision")
    op.execute("DROP INDEX IF EXISTS public.uq_embajadores_barrio_activo")
    op.execute("DROP INDEX IF EXISTS public.uq_embajadores_usuario")
