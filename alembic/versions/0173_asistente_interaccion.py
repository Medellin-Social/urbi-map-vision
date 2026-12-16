"""Placeholder (vacío): la migración del asistente Soci se sacó de DEV.

Soci (bot del realtor) vive en la rama `soci-asistente` y NO va a DEV ni a PROD (ver
CLAUDE.md). Esta revisión 0173 ya se había aplicado en la DB de Railway DEV (creó la
tabla `asistente_interaccion`, vacía), así que el número se conserva para que
`alembic upgrade head` siga funcionando allá. No crea nada: a PROD no le llega la tabla.

Si Soci se despliega algún día, su rama debe crear la tabla con una migración NUEVA
(CREATE TABLE IF NOT EXISTS), no reusando la 0173.

Revision ID: 0173
Revises: 0172
"""

revision = "0173"
down_revision = "0172"
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
