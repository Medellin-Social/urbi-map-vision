"""SQLAlchemy model — checklist de due diligence sobre el intake del owner."""
import enum
import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, Enum, ForeignKey, SmallInteger, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from api.models.base import Base


class DueDiligenceEstado(str, enum.Enum):
    pendiente  = "pendiente"
    verificado = "verificado"
    rechazado  = "rechazado"


class DueDiligenceItem(Base):
    __tablename__ = "due_diligence_item"

    id             = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    intake_id      = Column(UUID(as_uuid=True), ForeignKey("intake.id", ondelete="CASCADE"), nullable=False)
    clave          = Column(Text, nullable=False)  # documento (api/schemas/documentos_dd.py); legado: clave del cuestionario
    declarado      = Column(JSONB)                 # lo que dijo el owner (autoreporte)
    obligatorio    = Column(Boolean, nullable=False, default=True)  # cuenta para el sello «Verificada»
    orden          = Column(SmallInteger)
    estado         = Column(
        Enum(DueDiligenceEstado, name="due_diligence_estado", create_type=False),
        nullable=False,
        default=DueDiligenceEstado.pendiente,
    )
    nota           = Column(Text)
    verificado_por = Column(UUID(as_uuid=True), ForeignKey("agent.id", ondelete="SET NULL"), nullable=True)
    verificado_at  = Column(DateTime(timezone=True))
    created_at     = Column(DateTime(timezone=True), nullable=False, default=datetime.utcnow)
