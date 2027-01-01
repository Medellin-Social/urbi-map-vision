"""Conexiones entre perfiles: cupones que valida el negocio, videos de creadores, seguir y prospectos.

Revision ID: 0190
Revises: 0189

- cupones: uno por persona y oferta. Vive aparte de `guardados` para que quitar y volver a guardar una
  oferta no entregue un cupón nuevo después de haberlo usado.
- reels: video de TikTok, YouTube o Instagram que alguien propone para un barrio o un negocio.
- seguidos: barrios y negocios de los que una persona quiere recibir avisos.
- prospectos: a qué negocios de su barrio ya contactó un embajador.
- tiendas.ubicacion_aprox: TRUE si el punto es el centro del barrio y no la dirección del local.
"""
from alembic import op

revision = "0190"
down_revision = "0189"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("""
    ALTER TABLE public.tiendas ADD COLUMN IF NOT EXISTS ubicacion_aprox boolean NOT NULL DEFAULT FALSE;
    -- Lo ya cargado que cayó exactamente en el punto de su barrio.
    UPDATE public.tiendas t SET ubicacion_aprox = TRUE FROM raw.barrios b
     WHERE b.id = t.barrio_id AND b.geometry IS NOT NULL
       AND abs(t.lat - ST_Y(ST_PointOnSurface(b.geometry))) < 1e-7
       AND abs(t.lon - ST_X(ST_PointOnSurface(b.geometry))) < 1e-7;

    CREATE TABLE IF NOT EXISTS public.cupones (
        codigo      char(8)     PRIMARY KEY,
        oferta_id   integer     NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
        usuario_id  integer     NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
        validado_at timestamptz,
        created_at  timestamptz NOT NULL DEFAULT now(),
        UNIQUE (oferta_id, usuario_id)
    );

    CREATE TABLE IF NOT EXISTS public.reels (
        id          serial PRIMARY KEY,
        usuario_id  integer      NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
        plataforma  varchar(10)  NOT NULL CHECK (plataforma IN ('tiktok', 'youtube', 'instagram')),
        video_id    varchar(40)  NOT NULL,
        titulo      varchar(120) NOT NULL,
        barrio_id   integer,
        tienda_id   integer REFERENCES public.tiendas(id) ON DELETE SET NULL,
        estado      varchar(10)  NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'publicado', 'rechazado', 'retirado')),
        motivo      varchar(500),
        created_at  timestamptz  NOT NULL DEFAULT now(),
        resuelto_at timestamptz
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_reels_video ON public.reels (plataforma, video_id) WHERE estado IN ('pendiente', 'publicado');
    CREATE INDEX IF NOT EXISTS ix_reels_usuario ON public.reels (usuario_id);

    CREATE TABLE IF NOT EXISTS public.seguidos (
        usuario_id integer     NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
        tipo       varchar(10) NOT NULL CHECK (tipo IN ('barrio', 'negocio')),
        ref_id     integer     NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (usuario_id, tipo, ref_id)
    );
    CREATE INDEX IF NOT EXISTS ix_seguidos_ref ON public.seguidos (tipo, ref_id);

    CREATE TABLE IF NOT EXISTS public.prospectos (
        usuario_id integer      NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
        tienda_id  integer      NOT NULL REFERENCES public.tiendas(id) ON DELETE CASCADE,
        estado     varchar(12)  NOT NULL CHECK (estado IN ('contactado', 'interesado', 'no_quiere')),
        nota       varchar(200),
        updated_at timestamptz  NOT NULL DEFAULT now(),
        PRIMARY KEY (usuario_id, tienda_id)
    );
    """)


def downgrade() -> None:
    op.execute("""
    DROP TABLE IF EXISTS public.prospectos;
    DROP TABLE IF EXISTS public.seguidos;
    DROP TABLE IF EXISTS public.reels;
    DROP TABLE IF EXISTS public.cupones;
    ALTER TABLE public.tiendas DROP COLUMN IF EXISTS ubicacion_aprox;
    """)
