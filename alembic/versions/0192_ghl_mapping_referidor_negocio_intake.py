"""ghl_object_mapping admite object_type 'referidor', 'negocio' y 'owner_intake'

Revision ID: 0192
Revises: 0191

`ghl_client.push_referidor_to_ghl`, `push_negocio_lead_to_ghl` y `sync_owner_intake` guardan el id del
Contact de GHL en `ghl_object_mapping` (`_record_sync_result`), pero el CHECK que dejó 0162 solo
admitía ('listing', 'tienda', 'evento', 'deal', 'agent', 'owner', 'agency', 'visita'). El INSERT
reventaba DESPUÉS de crear el Contact, la nota y la oportunidad en GHL: quedaba registrado como fallo
y `ghl_retry_service` lo reintentaba, duplicando nota y oportunidad en cada vuelta (en DEV: miles de
fallos `referidor` y ningún mapeo). Con los tres tipos permitidos el vínculo se guarda a la primera:
no queda fallo registrado, no hay reintento y no se duplican la nota ni la oportunidad.
"""
from alembic import op

revision = "0192"
down_revision = "0191"
branch_labels = None
depends_on = None

_OLD = "('listing', 'tienda', 'evento', 'deal', 'agent', 'owner', 'agency', 'visita')"
_NEW = "('listing', 'tienda', 'evento', 'deal', 'agent', 'owner', 'agency', 'visita', 'referidor', 'negocio', 'owner_intake')"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("ALTER TABLE public.ghl_object_mapping DROP CONSTRAINT IF EXISTS ghl_object_mapping_object_type_check")
    op.execute(
        "ALTER TABLE public.ghl_object_mapping ADD CONSTRAINT ghl_object_mapping_object_type_check "
        f"CHECK (object_type IN {_NEW})"
    )


def downgrade() -> None:
    # Las filas de los tipos nuevos no caben en el CHECK viejo: se borran (son solo vínculos
    # cacheados; el siguiente sync los vuelve a crear).
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("DELETE FROM public.ghl_object_mapping WHERE object_type IN ('referidor', 'negocio', 'owner_intake')")
    op.execute("ALTER TABLE public.ghl_object_mapping DROP CONSTRAINT IF EXISTS ghl_object_mapping_object_type_check")
    op.execute(
        "ALTER TABLE public.ghl_object_mapping ADD CONSTRAINT ghl_object_mapping_object_type_check "
        f"CHECK (object_type IN {_OLD})"
    )
