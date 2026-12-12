"""Due diligence: documentos reales según la operación (venta / arriendo).

Antes cada inmueble tenía las mismas 8 casillas (las preguntas del cuestionario,
p. ej. "estado civil") y todas eran obligatorias para el sello. Ahora:
- `obligatorio`: solo los obligatorios cuentan para el sello «Verificada».
- `orden`: orden de presentación (obligatorios primero).
- Backfill: a los inmuebles cuyo checklist sigue INTACTO (todo pendiente, sin
  evidencia) se les cambia por la lista nueva. Los que ya tienen avance conservan
  sus casillas viejas (no se pierde trabajo del realtor).

Las reglas replican api/schemas/documentos_dd.py (documentos_para). Esta migración
NO importa código de la app: es una foto de las reglas al 2026-12-12.

Revision ID: 0167
Revises: 0166
"""
from alembic import op

revision = "0167"
down_revision = "0166"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE due_diligence_item ADD COLUMN IF NOT EXISTS obligatorio BOOLEAN NOT NULL DEFAULT TRUE")
    op.execute("ALTER TABLE due_diligence_item ADD COLUMN IF NOT EXISTS orden SMALLINT")

    # Intakes con checklist intacto (nadie lo ha tocado todavía).
    op.execute("DROP TABLE IF EXISTS _dd_intactos")
    op.execute("""
        CREATE TEMP TABLE _dd_intactos AS
        SELECT i.id, i.operacion::text AS op, COALESCE(i.declaraciones, '{}'::jsonb) AS d
        FROM intake i
        WHERE EXISTS (SELECT 1 FROM due_diligence_item x WHERE x.intake_id = i.id)
          AND NOT EXISTS (
              SELECT 1 FROM due_diligence_item x
              WHERE x.intake_id = i.id
                AND (x.estado <> 'pendiente' OR x.evidencia IS NOT NULL OR x.evidencia_bytes IS NOT NULL))
    """)
    op.execute("DELETE FROM due_diligence_item WHERE intake_id IN (SELECT id FROM _dd_intactos)")

    # (clave, obligatorio, declarado) por intake. obligatorio NULL = no aplica → no se inserta.
    op.execute("""
        INSERT INTO due_diligence_item (id, intake_id, clave, declarado, estado, obligatorio, orden)
        SELECT gen_random_uuid(), t.id, doc.clave, doc.declarado, 'pendiente', doc.obligatorio,
               (row_number() OVER (PARTITION BY t.id ORDER BY doc.pos) - 1)::smallint
        FROM _dd_intactos t
        CROSS JOIN LATERAL (
            SELECT
                -- PH: true → obligatorio · sin dato → opcional · false → no aplica
                CASE WHEN t.d->'en_propiedad_horizontal' = 'false'::jsonb THEN NULL
                     ELSE COALESCE(t.d->'en_propiedad_horizontal' = 'true'::jsonb, FALSE) END AS admin,
                CASE WHEN t.d->'es_persona_juridica' = 'true'::jsonb THEN TRUE END AS empresa,
                NULLIF(jsonb_strip_nulls(jsonb_build_object(
                    'tiene_escritura', t.d->'tiene_escritura',
                    'tiene_hipoteca', t.d->'tiene_hipoteca')), '{}'::jsonb) AS certificado
        ) c
        CROSS JOIN LATERAL (
            SELECT * FROM (VALUES
                (1, 'certificado_tradicion', TRUE, c.certificado),
                (2, 'cedula_propietario', TRUE, NULL::jsonb),
                (3, 'paz_salvo_predial', CASE WHEN t.op = 'arriendo' THEN NULL ELSE TRUE END, t.d->'al_dia_predial'),
                (3, 'recibos_servicios', CASE WHEN t.op = 'arriendo' THEN TRUE END, t.d->'servicios_al_dia'),
                (4, 'paz_salvo_administracion', c.admin, t.d->'al_dia_administracion'),
                (5, 'camara_comercio', c.empresa, CASE WHEN c.empresa THEN 'true'::jsonb END),
                (6, 'recibos_servicios', CASE WHEN t.op = 'arriendo' THEN NULL ELSE FALSE END, t.d->'servicios_al_dia'),
                (6, 'poder_autorizacion', CASE WHEN t.op = 'arriendo' THEN FALSE END, NULL::jsonb)
            ) v(pos, clave, obligatorio, declarado)
            WHERE v.obligatorio IS NOT NULL
        ) doc
    """)
    op.execute("DROP TABLE IF EXISTS _dd_intactos")


def downgrade() -> None:
    # Las casillas nuevas no se pueden reconvertir a las viejas; solo se quitan las columnas.
    op.execute("ALTER TABLE due_diligence_item DROP COLUMN IF EXISTS orden")
    op.execute("ALTER TABLE due_diligence_item DROP COLUMN IF EXISTS obligatorio")
