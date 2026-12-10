"""Realtor Preferido: precio provisional para los niveles sin precio de Ken

Ken dio precio para comuna A/B/C y barrio A/C (0135). Faltan barrio B, barrio D
y comuna D. Se derivan de la escala existente (USD, arriendo/venta):
  - barrio B = punto intermedio entre A y C (comuna B/A = 0.6; aquí 1000/1500 ≈ 0.67)
  - nivel D = ~2/3 del nivel C de su zona
Quedan con es_ejemplo = TRUE: son estimados hasta que Ken los confirme.
Solo toca filas que siguen siendo ejemplo (no pisa un precio ya confirmado).

Revision ID: 0160
Revises: 0160
"""
from alembic import op

revision = "0160"
down_revision = "0159"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    UPDATE realtor_preferido_precio p
       SET precio_arriendo = v.arr, precio_venta = v.ven, precio_mensual = v.arr,
           moneda = 'USD', es_ejemplo = TRUE
      FROM (VALUES
        ('barrio','B',1000,500),
        ('barrio','D',500,250),
        ('comuna','D',995,650)
      ) AS v(zona_nivel, nivel, arr, ven)
     WHERE p.zona_nivel = v.zona_nivel AND p.nivel = v.nivel AND p.es_ejemplo = TRUE
    """)


def downgrade() -> None:
    # Vuelve a los valores de ejemplo en COP de 0129.
    op.execute("""
    UPDATE realtor_preferido_precio p
       SET precio_arriendo = NULL, precio_venta = NULL, moneda = 'COP',
           precio_mensual = v.pm
      FROM (VALUES ('barrio','B',280000), ('barrio','D',120000), ('comuna','D',600000))
           AS v(zona_nivel, nivel, pm)
     WHERE p.zona_nivel = v.zona_nivel AND p.nivel = v.nivel AND p.es_ejemplo = TRUE
    """)
