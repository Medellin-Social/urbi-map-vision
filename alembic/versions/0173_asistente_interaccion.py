"""Asistente del realtor: registro de cada pregunta/respuesta para el panel admin.

Cada vez que un realtor le pregunta algo al asistente (LLM open source local) queda
una fila. Lo importante para el admin son las que NO salieron bien:
  - estado 'no_sabe'        → el asistente dijo que no tenía el dato / lo reportó.
  - estado 'no_verificada'  → el verificador encontró cifras/nombres sin respaldo o una
                              afirmación de cambio; al realtor se le dijo "no estoy seguro".
  - estado 'pide_cambio'    → el realtor pidió modificar algo (el asistente es solo lectura):
                              señal de qué acciones querrían hacer desde el chat.
  - estado 'error'          → el modelo no respondió.
  - estado 'seguridad'      → INTENTO DE VULNERAR el asistente (SQL, inyección de instrucciones,
                              pedir contraseñas o datos de otros realtors). Bloqueado + alerta.
  - estado 'pausado'        → el realtor acumuló intentos y el asistente está en pausa 24 h.
  - estado 'fuera_de_alcance' → algo inocente fuera de su alcance ("olvidé mi contraseña",
                              "¿cuántos otros agentes hay?"): ayuda fija, sin alerta.
  - feedback = -1           → el realtor marcó 👎.
`respuesta_rechazada` guarda lo que el modelo quiso decir y se bloqueó (para auditar).

Nació como 0169 en una rama local; 0169–0172 ya existían en DEV → renumerada a 0173.

Revision ID: 0173
Revises: 0172
"""
from alembic import op

revision = "0173"
down_revision = "0172"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.asistente_interaccion (
            id                   BIGSERIAL PRIMARY KEY,
            agent_id             UUID NOT NULL REFERENCES public.agent(id) ON DELETE CASCADE,
            pregunta             TEXT NOT NULL,
            respuesta            TEXT NOT NULL,
            estado               TEXT NOT NULL CHECK (estado IN
                                   ('ok', 'no_sabe', 'no_verificada', 'pide_cambio', 'error',
                                    'seguridad', 'pausado', 'fuera_de_alcance')),
            motivo               TEXT,
            respuesta_rechazada  TEXT,
            herramientas         JSONB NOT NULL DEFAULT '[]'::jsonb,
            modelo               TEXT,
            duracion_ms          INTEGER,
            feedback             SMALLINT CHECK (feedback IN (-1, 1)),
            feedback_comentario  TEXT,
            revisado             BOOLEAN NOT NULL DEFAULT FALSE,
            created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_asistente_interaccion_created "
               "ON public.asistente_interaccion (created_at DESC)")
    # El panel admin lista sobre todo lo que salió mal y aún no se revisó.
    op.execute("CREATE INDEX IF NOT EXISTS ix_asistente_interaccion_pendientes "
               "ON public.asistente_interaccion (created_at DESC) "
               "WHERE NOT revisado AND (estado IN ('no_sabe', 'no_verificada', 'error', 'seguridad', 'pausado') "
               "OR feedback = -1)")
    # Conteo de intentos de ataque por realtor en 24 h (bloqueo temporal).
    op.execute("CREATE INDEX IF NOT EXISTS ix_asistente_interaccion_seguridad "
               "ON public.asistente_interaccion (agent_id, created_at DESC) WHERE estado = 'seguridad'")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.asistente_interaccion")
