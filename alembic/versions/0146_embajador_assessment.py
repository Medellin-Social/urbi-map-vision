"""Embajador: assessment / assurance (representación del Ambassador Management & Assurance doc)

El doc (DISCUSSION DRAFT nov-2026) es un marco de calificación/vetting con números
PROVISIONALES ("validate weights/thresholds during the pilot"). Representamos el modelo
—roles, APQ, ratings, scoring, requisitos, clearance, lifecycle— pero NO lo enforzamos:
para test el embajador sigue activándose automáticamente (clearance auto-'cleared').
El enforcement real (gates, verificación, aprobación humana) queda para después.

Por eso: UNA tabla JSONB-heavy (las formas provisionales viven en JSONB → reshape sin
migración cuando el founder valide los números). Sin motor normalizado que habría que
reescribir.

Revision ID: 0146
Revises: 0145
Create Date: 2026-12-01
"""
from alembic import op

revision = "0146"
down_revision = "0145"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.embajador_assessment (
            id                       SERIAL PRIMARY KEY,
            embajador_id             INTEGER NOT NULL REFERENCES public.embajadores(id) ON DELETE CASCADE,
            roles                    TEXT[] NOT NULL DEFAULT ARRAY['community'],
            -- APQ answers, category ratings, requirements+status, authorized_activities,
            -- audit — todo provisional del doc vive acá (reshape sin migración).
            assessment               JSONB NOT NULL DEFAULT '{}'::jsonb,
            qualification_score      NUMERIC,            -- NULL = pendiente (APQ sin evaluar)
            mandatory_compliance_pct NUMERIC,
            -- ponytail: auto-clear para test; el enforcement (gates ≥85% + aprobación
            -- humana del doc) se activa después. Un solo switch, no un motor bypasseado.
            clearance_status         TEXT NOT NULL DEFAULT 'cleared',
            lifecycle_stage          TEXT NOT NULL DEFAULT 'active',
            reviewer                 TEXT,
            decision_at              TIMESTAMP,
            created_at               TIMESTAMP NOT NULL DEFAULT NOW(),
            updated_at               TIMESTAMP NOT NULL DEFAULT NOW()
        )
    """)
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_embajador_assessment "
               "ON public.embajador_assessment(embajador_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.embajador_assessment")
