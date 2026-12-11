"""Pool de propietarios: varios realtors contactan, el dueño elige a UNO + cómo se entra.

El inmueble de un propietario que pide realtor les aparece a todos los de la zona. El que
recibe el permiso del dueño se lo queda (listing.agent_id). Ver api/services/pool_abierto.py.

- intake.abierto: TRUE = vino por este pool. agent_id queda NULL hasta que alguien se lo
  queda, así que no contactar no toca la tasa de aceptación ni el puntaje de nadie.
- listing_representante_abierto.estado: 'contactando' | 'descartado' ("no me interesa").
- listing_acceso: llaves en portería o contacto que abre. Tabla aparte de `listing`
  porque trae datos personales que nunca deben salir en las consultas públicas.

Backfill: lo que estaba en el pool sin realtor pasa al flujo nuevo. Lo ya publicado sigue
rotando entre los de la zona, como hoy, hasta que uno se lo quede.

Revision ID: 0163
Revises: 0162
"""
from alembic import op

revision = "0163"
down_revision = "0162"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE intake ADD COLUMN IF NOT EXISTS abierto BOOLEAN NOT NULL DEFAULT FALSE")
    op.execute("CREATE INDEX IF NOT EXISTS idx_intake_listing ON intake(listing_id)")

    op.execute("""
        ALTER TABLE listing_representante_abierto
            ADD COLUMN IF NOT EXISTS estado TEXT NOT NULL DEFAULT 'contactando',
            ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    """)
    op.execute("ALTER TABLE listing_representante_abierto DROP CONSTRAINT IF EXISTS ck_lra_estado")
    op.execute("""
        ALTER TABLE listing_representante_abierto ADD CONSTRAINT ck_lra_estado
        CHECK (estado IN ('contactando', 'descartado'))
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS listing_acceso (
            listing_id           UUID PRIMARY KEY REFERENCES listing(id) ON DELETE CASCADE,
            urbanizacion_cerrada BOOLEAN NOT NULL,
            llaves_porteria      BOOLEAN NOT NULL,
            contacto_nombre      TEXT,
            contacto_telefono    TEXT,
            contacto_relacion    TEXT,
            horario              TEXT,
            indicaciones         TEXT,
            created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT ck_acceso_porteria CHECK (urbanizacion_cerrada OR NOT llaves_porteria),
            CONSTRAINT ck_acceso_contacto CHECK (
                llaves_porteria OR (contacto_nombre IS NOT NULL AND contacto_telefono IS NOT NULL))
        )
    """)

    op.execute("""
        UPDATE intake i SET abierto = TRUE
        FROM listing l
        WHERE l.id = i.listing_id AND i.estado = 'en_pool'
          AND l.agent_id IS NULL AND l.deleted_at IS NULL AND NOT l.directo_dueno
          AND l.estado IN ('borrador', 'en_revision', 'publicado', 'pausado')
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS listing_acceso")
    op.execute("DELETE FROM listing_representante_abierto WHERE estado = 'descartado'")
    op.execute("ALTER TABLE listing_representante_abierto DROP CONSTRAINT IF EXISTS ck_lra_estado")
    op.execute("ALTER TABLE listing_representante_abierto DROP COLUMN IF EXISTS estado, DROP COLUMN IF EXISTS updated_at")
    op.execute("DROP INDEX IF EXISTS idx_intake_listing")
    op.execute("ALTER TABLE intake DROP COLUMN IF EXISTS abierto")
