"""DEV ONLY — 3 compradores interesados (favoritos) en los listings de una agente.

Para revisar la pestaña «Interesados» del dashboard con datos reales. Idempotente:
usuarios por email fijo (@example.com) + favoritos con ON CONFLICT DO NOTHING.

  python scripts/seed_interesados_daniela_dev.py buscar   # solo lee: agentes "Daniela" y sus listings
  python scripts/seed_interesados_daniela_dev.py crear <agent_id>

Uso DEV (igual que seed_laureles_realtors_dev.py):
  railway run -e "Medellin social DEV" -s postgis -- sh -c \
    'export DATABASE_URL="postgresql://$POSTGRES_USER:$POSTGRES_PASSWORD@$RAILWAY_TCP_PROXY_DOMAIN:$RAILWAY_TCP_PROXY_PORT/$POSTGRES_DB"; python3 scripts/seed_interesados_daniela_dev.py buscar'
"""
import os
import sys

import bcrypt
import psycopg2

PW = os.getenv("INTERESADO_PW", "Interesado-2026")
NOMBRE = os.getenv("AGENTE_NOMBRE", "daniela")

# (email, nombre, cuántos listings de la agente guarda)
PERSONAS = [  # (email, nombre, cuántos guarda, teléfono — el 3.º sin teléfono a propósito)
    ("interesado1.daniela@example.com", "Laura Restrepo", 3, "3001112233"),
    ("interesado2.daniela@example.com", "Santiago Mejía", 2, "3104445566"),
    ("interesado3.daniela@example.com", "Paula Cardona", 1, None),
]

conn = psycopg2.connect(os.environ["DATABASE_URL"])
cur = conn.cursor()
modo = sys.argv[1] if len(sys.argv) > 1 else "buscar"

if modo == "buscar":
    cur.execute(
        "SELECT a.id::text, a.nombre, a.email, a.estado::text, "
        "  (SELECT count(*) FROM listing l WHERE l.agent_id = a.id AND l.deleted_at IS NULL) AS n, "
        "  (SELECT count(*) FROM listing l WHERE l.agent_id = a.id AND l.deleted_at IS NULL AND l.estado = 'publicado') AS pub "
        "FROM agent a WHERE a.nombre ILIKE %s OR a.email ILIKE %s ORDER BY a.created_at",
        (f"%{NOMBRE}%", f"%{NOMBRE}%"),
    )
    for r in cur.fetchall():
        print(f"agent {r[0]} | {r[1]} | {r[2]} | {r[3]} | listings={r[4]} publicados={r[5]}")
    sys.exit(0)

if modo != "crear" or len(sys.argv) < 3:
    sys.exit("uso: buscar | crear <agent_id>")

agent_id = sys.argv[2]
cur.execute("SELECT nombre FROM agent WHERE id = %s::uuid", (agent_id,))
row = cur.fetchone()
if not row:
    sys.exit(f"no existe el agente {agent_id}")
# Mismas llaves que lee /realtor/agenda (mis_urls): listing.id::text
cur.execute(
    "SELECT id::text, COALESCE(titulo, tipo_inmueble::text) FROM listing "
    "WHERE agent_id = %s::uuid AND deleted_at IS NULL "
    "ORDER BY (estado = 'publicado') DESC, updated_at DESC LIMIT 3",
    (agent_id,),
)
listings = cur.fetchall()
if not listings:
    sys.exit(f"{row[0]} no tiene listings")

h = bcrypt.hashpw(PW.encode(), bcrypt.gensalt()).decode()
for email, nombre, n, tel in PERSONAS:
    cur.execute(
        "INSERT INTO usuarios (email, password_hash, nombre, telefono, email_verificado, activo, origen_registro) "
        "VALUES (%s, %s, %s, %s, TRUE, TRUE, 'seed') "
        "ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, "
        "  email_verificado = TRUE, activo = TRUE, nombre = EXCLUDED.nombre, telefono = EXCLUDED.telefono RETURNING id",
        (email, h, nombre, tel),
    )
    uid = cur.fetchone()[0]
    for lid, titulo in listings[:n]:
        cur.execute(
            "INSERT INTO raw.favoritos_listings (usuario_id, url) VALUES (%s, %s) "
            "ON CONFLICT (usuario_id, url) DO NOTHING",
            (uid, lid),
        )
    print(f"{nombre} <{email}> guardó {min(n, len(listings))}: " + " | ".join(t for _, t in listings[:n]))

conn.commit()
conn.close()
print(f"OK — agente {row[0]} | password de los 3: {PW}")
