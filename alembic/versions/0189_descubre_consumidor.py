"""Descubre (consumidores y visitantes): guardados, plan, ofertas del dueño y edición de la ficha

Revision ID: 0189
Revises: 0187

OJO al unir ramas: `feat/diferencial` trae otra revisión (0188) que también cuelga de 0187. La que
entre de segunda debe apuntar su down_revision a la otra; si no, alembic queda con dos cabezas.

- tiendas.en_descubre: qué negocios ve un consumidor. FALSE para todo lo importado de Google: el equipo
  lo enciende al revisarlo. Los que registra su dueño se encienden al aprobarlos.
- tiendas.cambios_pendientes: lo que el dueño quiere cambiar de una ficha ya publicada, sin bajarla.
- deals: código, condiciones y el ciclo enviado → aprobado / rechazado / retirado.
- guardados: negocios, eventos y ofertas de una persona, con fecha si los puso en su plan.
- consumidor_preferencias: está de visita o vive aquí, y sus fechas.
"""
from alembic import op

revision = "0189"
down_revision = "0187"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Si otra consulta tiene la tabla ocupada, falla rápido y se reintenta: no deja al sitio en fila.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("""
    ALTER TABLE public.tiendas
        ADD COLUMN IF NOT EXISTS en_descubre boolean NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS cambios_pendientes jsonb,
        ADD COLUMN IF NOT EXISTS cambios_at timestamptz;

    -- cancelado_at: lo canceló su organizador (apagado_at solo = lo bajó el equipo y lo puede volver a encender).
    ALTER TABLE public.eventos ADD COLUMN IF NOT EXISTS cancelado_at timestamptz;

    ALTER TABLE public.deals
        ADD COLUMN IF NOT EXISTS codigo varchar(24),
        ADD COLUMN IF NOT EXISTS condiciones varchar(300),
        ADD COLUMN IF NOT EXISTS subido_por integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS aprobado_at timestamptz,
        ADD COLUMN IF NOT EXISTS rechazado_at timestamptz,
        ADD COLUMN IF NOT EXISTS motivo_rechazo text,
        ADD COLUMN IF NOT EXISTS retirado_at timestamptz;

    CREATE TABLE IF NOT EXISTS public.guardados (
        usuario_id integer     NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
        tipo       varchar(10) NOT NULL CHECK (tipo IN ('negocio', 'evento', 'oferta')),
        ref_id     integer     NOT NULL,
        fecha_plan date,
        usado_at   timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (usuario_id, tipo, ref_id)
    );
    CREATE INDEX IF NOT EXISTS ix_guardados_ref ON public.guardados (tipo, ref_id);

    CREATE TABLE IF NOT EXISTS public.consumidor_preferencias (
        usuario_id  integer PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
        modo        varchar(10) NOT NULL CHECK (modo IN ('visita', 'residente')),
        viaje_desde date,
        viaje_hasta date,
        updated_at  timestamptz NOT NULL DEFAULT now(),
        CHECK (viaje_hasta IS NULL OR viaje_desde IS NULL OR viaje_hasta >= viaje_desde)
    );
    """)


def downgrade() -> None:
    op.execute("""
    DROP TABLE IF EXISTS public.consumidor_preferencias;
    DROP TABLE IF EXISTS public.guardados;
    ALTER TABLE public.deals
        DROP COLUMN IF EXISTS codigo, DROP COLUMN IF EXISTS condiciones, DROP COLUMN IF EXISTS subido_por,
        DROP COLUMN IF EXISTS aprobado_at, DROP COLUMN IF EXISTS rechazado_at,
        DROP COLUMN IF EXISTS motivo_rechazo, DROP COLUMN IF EXISTS retirado_at;
    ALTER TABLE public.eventos DROP COLUMN IF EXISTS cancelado_at;
    ALTER TABLE public.tiendas
        DROP COLUMN IF EXISTS en_descubre, DROP COLUMN IF EXISTS cambios_pendientes, DROP COLUMN IF EXISTS cambios_at;
    """)
