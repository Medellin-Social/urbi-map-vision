"""pagos a afiliados y embajadores: libro protegido, lotes de pago, datos fiscales, términos y reembolsos

Lo que faltaba para PAGAR dinero con soporte (auditoría docs/programas/tablas-y-pagos.md):

1. Borrar un usuario, un afiliado o un embajador ya no borra su libro de comisiones: las claves
   foráneas de las cuatro tablas de dinero pasan de CASCADE a RESTRICT. Para atender una
   supresión de datos se anonimiza la cuenta; los soportes contables se conservan.
2. `referido_liquidacion`: un lote por cada pago hecho a una persona (monto en USD, TRM, COP,
   retención, referencia de la transferencia, comprobante, quién lo registró). Cada venta del libro
   queda ligada a su lote (`liquidacion_id`); un lote equivocado se REVIERTE (no se edita).
3. Reembolsos: `pago_tipo = 'ajuste'` (fila con comisión NEGATIVA que se descuenta del próximo pago),
   `ajusta_id` (la venta que corrige) y `reembolsado_at` en la venta original.
4. `referido_datos_fiscales`: documento, país, dirección y cuenta donde cobra cada persona.
5. `programa_terminos_aceptacion`: prueba versionada de que aceptó los términos del programa
   (por correo, porque se acepta al solicitar, antes de que exista la cuenta).
6. Una venta pagada no cambia de monto (trigger) y no puede estar pagada sin comisión calculada.
7. Índice de búsqueda por correo de `aplicacion_referidor` (lo usa el webhook de GHL).

Lo que NO hace: no borra las tablas viejas (`referidos`, `aplicaciones_afiliado`,
`aplicaciones_embajador`) ni las columnas viejas `comision_pct` / `total_ganado_usd` de las personas.

Revision ID: 0193
Revises: 0192
"""
from alembic import op

revision = "0193"
down_revision = "0192"
branch_labels = None
depends_on = None

_LIBROS = ("afiliado_referido", "embajador_comision")

# Cambia el ON DELETE de TODAS las claves foráneas de las 4 tablas de dinero cuyo modo actual es
# `de` ('c' = CASCADE, 'r' = RESTRICT). El nombre de cada clave se lee del catálogo.
_CAMBIAR_FK = """
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass::text AS tabla, c.conname AS nombre, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    WHERE c.contype = 'f' AND c.confdeltype = '{de}'
      AND c.conrelid IN ('public.afiliados'::regclass, 'public.embajadores'::regclass,
                         'public.afiliado_referido'::regclass, 'public.embajador_comision'::regclass)
  LOOP
    EXECUTE 'ALTER TABLE ' || r.tabla || ' DROP CONSTRAINT ' || quote_ident(r.nombre);
    EXECUTE 'ALTER TABLE ' || r.tabla || ' ADD CONSTRAINT ' || quote_ident(r.nombre) || ' '
            || replace(r.def, 'ON DELETE {viejo}', 'ON DELETE {nuevo}');
  END LOOP;
END $$;
"""

# Una venta pagada no cambia de monto: si hubo un error se revierte el lote (o se registra un ajuste).
_TRIGGER_FN = """
CREATE OR REPLACE FUNCTION public.fn_libro_comisiones_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD.liquidacion = 'pagada' AND (
       NEW.monto_usd IS DISTINCT FROM OLD.monto_usd
       OR NEW.comision_pct IS DISTINCT FROM OLD.comision_pct
       OR NEW.comision_usd IS DISTINCT FROM OLD.comision_usd
       OR NEW.pago_tipo IS DISTINCT FROM OLD.pago_tipo
       OR NEW.pago_ref IS DISTINCT FROM OLD.pago_ref) THEN
    RAISE EXCEPTION 'Esta comision ya esta pagada y su monto no se puede cambiar. Registra un ajuste.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
"""


def upgrade() -> None:
    # 1. El libro ya no se borra en cascada.
    op.execute(_CAMBIAR_FK.format(de="c", viejo="CASCADE", nuevo="RESTRICT"))
    # Un perfil de afiliado/embajador sin cuenta no debería existir: solo se exige si hoy no hay filas huérfanas.
    for t in ("afiliados", "embajadores"):
        op.execute(
            f"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM public.{t} WHERE usuario_id IS NULL) THEN "
            f"ALTER TABLE public.{t} ALTER COLUMN usuario_id SET NOT NULL; END IF; END $$;"
        )

    # 2. Lotes de pago.
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.referido_liquidacion (
            id              SERIAL PRIMARY KEY,
            fuente          TEXT NOT NULL CHECK (fuente IN ('afiliado','embajador')),
            referidor_id    INTEGER NOT NULL,
            usuario_id      INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
            monto_usd       NUMERIC(14,2) NOT NULL,
            trm_cop         NUMERIC(12,2),
            monto_cop       NUMERIC(16,2),
            retencion_cop   NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (retencion_cop >= 0),
            neto_cop        NUMERIC(16,2),
            metodo          TEXT,
            detalle_pago    TEXT,
            referencia      TEXT,
            comprobante_url TEXT,
            soporte_numero  TEXT,
            estado          TEXT NOT NULL DEFAULT 'pagada' CHECK (estado IN ('pagada','revertida')),
            ventas          INTEGER NOT NULL DEFAULT 0,
            liquidado_por   TEXT,
            nota            TEXT,
            revertido_por   TEXT,
            revertido_at    TIMESTAMPTZ,
            revertido_motivo TEXT,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_referido_liquidacion_persona "
               "ON public.referido_liquidacion (fuente, referidor_id, created_at DESC)")

    for t in _LIBROS:
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS liquidacion_id INTEGER "
                   "REFERENCES public.referido_liquidacion(id) ON DELETE RESTRICT")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS ajusta_id INTEGER "
                   f"REFERENCES public.{t}(id) ON DELETE RESTRICT")
        op.execute(f"ALTER TABLE public.{t} ADD COLUMN IF NOT EXISTS reembolsado_at TIMESTAMPTZ")
        op.execute(f"CREATE INDEX IF NOT EXISTS ix_{t}_liquidacion_id ON public.{t} (liquidacion_id) "
                   "WHERE liquidacion_id IS NOT NULL")
        op.execute(f"CREATE INDEX IF NOT EXISTS ix_{t}_ajusta_id ON public.{t} (ajusta_id) "
                   "WHERE ajusta_id IS NOT NULL")
        # 3. Reembolsos: 'ajuste' = comisión negativa.
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_pago_tipo_chk")
        op.execute(
            f"ALTER TABLE public.{t} ADD CONSTRAINT {t}_pago_tipo_chk "
            "CHECK (pago_tipo IS NULL OR pago_tipo IN ('primero','recurrente','override','ajuste'))"
        )
        # 6. Nada se marca pagado sin comisión calculada. NOT VALID: vale para todo lo nuevo sin
        # frenar el despliegue por una fila vieja.
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_pagada_con_monto_chk")
        op.execute(
            f"ALTER TABLE public.{t} ADD CONSTRAINT {t}_pagada_con_monto_chk "
            "CHECK (liquidacion IS DISTINCT FROM 'pagada' OR comision_usd IS NOT NULL) NOT VALID"
        )
        op.execute(f"DROP TRIGGER IF EXISTS trg_{t}_inmutable ON public.{t}")
    op.execute(_TRIGGER_FN)
    for t in _LIBROS:
        op.execute(f"CREATE TRIGGER trg_{t}_inmutable BEFORE UPDATE ON public.{t} "
                   "FOR EACH ROW EXECUTE PROCEDURE public.fn_libro_comisiones_inmutable()")

    # 4. Datos fiscales y de cobro (uno por persona).
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.referido_datos_fiscales (
            id               SERIAL PRIMARY KEY,
            usuario_id       INTEGER NOT NULL UNIQUE REFERENCES public.usuarios(id) ON DELETE RESTRICT,
            tipo_persona     TEXT NOT NULL CHECK (tipo_persona IN ('natural','juridica')),
            pais             TEXT NOT NULL DEFAULT 'CO' CHECK (char_length(pais) = 2),
            tipo_documento   TEXT NOT NULL
                             CHECK (tipo_documento IN ('CC','CE','NIT','PASAPORTE','TAX_ID','OTRO')),
            numero_documento TEXT NOT NULL,
            razon_social     TEXT,
            direccion        TEXT,
            ciudad           TEXT,
            banco            TEXT,
            tipo_cuenta      TEXT CHECK (tipo_cuenta IS NULL OR tipo_cuenta IN ('ahorros','corriente','billetera','paypal')),
            numero_cuenta    TEXT,
            titular          TEXT,
            verificado_por   TEXT,
            verificado_at    TIMESTAMPTZ,
            created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)

    # 5. Aceptación de los términos del programa.
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.programa_terminos_aceptacion (
            id          SERIAL PRIMARY KEY,
            email       TEXT NOT NULL,
            usuario_id  INTEGER REFERENCES public.usuarios(id) ON DELETE RESTRICT,
            programa    TEXT NOT NULL CHECK (programa IN ('afiliado','embajador')),
            version     TEXT NOT NULL,
            aceptado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            ip          TEXT,
            user_agent  TEXT
        )
    """)
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_programa_terminos_email "
               "ON public.programa_terminos_aceptacion (lower(email), programa, version)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_programa_terminos_usuario "
               "ON public.programa_terminos_aceptacion (usuario_id) WHERE usuario_id IS NOT NULL")

    # 7. El webhook de GHL resuelve la solicitud por correo.
    op.execute("CREATE INDEX IF NOT EXISTS ix_aplicacion_referidor_email "
               "ON public.aplicacion_referidor (lower(email))")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS public.ix_aplicacion_referidor_email")
    op.execute("DROP TABLE IF EXISTS public.programa_terminos_aceptacion")
    op.execute("DROP TABLE IF EXISTS public.referido_datos_fiscales")
    for t in _LIBROS:
        op.execute(f"DROP TRIGGER IF EXISTS trg_{t}_inmutable ON public.{t}")
    op.execute("DROP FUNCTION IF EXISTS public.fn_libro_comisiones_inmutable()")
    for t in _LIBROS:
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_pagada_con_monto_chk")
        op.execute(f"ALTER TABLE public.{t} DROP CONSTRAINT IF EXISTS {t}_pago_tipo_chk")
        # Los ajustes no caben en el CHECK anterior: se pierden al bajar de versión.
        op.execute(f"DELETE FROM public.{t} WHERE pago_tipo = 'ajuste'")
        op.execute(
            f"ALTER TABLE public.{t} ADD CONSTRAINT {t}_pago_tipo_chk "
            "CHECK (pago_tipo IS NULL OR pago_tipo IN ('primero','recurrente','override'))"
        )
        op.execute(f"DROP INDEX IF EXISTS public.ix_{t}_ajusta_id")
        op.execute(f"DROP INDEX IF EXISTS public.ix_{t}_liquidacion_id")
        for c in ("reembolsado_at", "ajusta_id", "liquidacion_id"):
            op.execute(f"ALTER TABLE public.{t} DROP COLUMN IF EXISTS {c}")
    op.execute("DROP INDEX IF EXISTS public.ix_referido_liquidacion_persona")
    op.execute("DROP TABLE IF EXISTS public.referido_liquidacion")
    for t in ("afiliados", "embajadores"):
        op.execute(f"ALTER TABLE public.{t} ALTER COLUMN usuario_id DROP NOT NULL")
    op.execute(_CAMBIAR_FK.format(de="r", viejo="RESTRICT", nuevo="CASCADE"))
