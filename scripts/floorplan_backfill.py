"""Planos estimados para los listings ACTIVOS que aún no tienen plano.

One-shot pedido explícitamente (2026-12): se corre a mano desde aquí contra DEV y,
verificado ahí, contra PROD. NO es un job recurrente: los listings nuevos se arman
su plano desde el dashboard ("Crear plano").

- Activos = listing propio publicado y no borrado.
- Solo donde NO existe la llave `floorplan` (si el realtor lo quitó, queda en null
  y NO se vuelve a generar; si ya tiene uno, no se toca).
- Usa el mismo generador del front (scripts/floorplan_gen.ts vía tsx).
- Guarda con `auto: true` → la ficha lo muestra como "Distribución estimada" hasta
  que el realtor lo confirme o edite.
- No toca updated_at ni sincroniza a GHL (no es una edición del realtor).

Uso:
  python3 scripts/floorplan_backfill.py                 # dry-run: cuenta y muestra
  python3 scripts/floorplan_backfill.py --apply         # escribe
  DATABASE_URL=... python3 scripts/floorplan_backfill.py --apply

Flujo con revisión (PROD): generar → revisar en local → subir EXACTAMENTE lo revisado.
  python3 scripts/floorplan_backfill.py --out planes.json            # no escribe
  npx tsx scripts/floorplan_review.tsx planes.json revision.html      # galería local
  python3 scripts/floorplan_backfill.py --from planes.json --apply   # sube el archivo
"""
import argparse
import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path

import asyncpg

ROOT = Path(__file__).resolve().parent.parent

# Tipos sin distribución interior que tenga sentido dibujar.
SIN_PLANO = ("lote", "bodega", "parqueadero", "edificio", "consultorio")

SELECT_SQL = """
SELECT id::text AS id, tipo_inmueble::text AS tipo, area_m2::float AS area,
       habitaciones AS hab, banos::float AS banos,
       CASE WHEN caracteristicas->>'niveles' ~ '^[0-9]+([.][0-9]+)?$'
            THEN (caracteristicas->>'niveles')::numeric::int END AS niveles
FROM listing
WHERE deleted_at IS NULL
  AND estado = 'publicado'
  AND area_m2 BETWEEN 20 AND 2000
  AND NOT (COALESCE(caracteristicas, '{}'::jsonb) ? 'floorplan')
  AND NOT (lower(coalesce(tipo_inmueble::text, '')) = ANY($1::text[]))
ORDER BY id
"""

# Idempotente y sin pisar: re-chequea la llave dentro del UPDATE.
UPDATE_SQL = """
UPDATE listing
SET caracteristicas = COALESCE(caracteristicas, '{}'::jsonb) || jsonb_build_object('floorplan', $2::jsonb)
WHERE id::text = $1
  AND deleted_at IS NULL AND estado = 'publicado'
  AND NOT (COALESCE(caracteristicas, '{}'::jsonb) ? 'floorplan')
"""


def generar(rows: list[dict]) -> dict:
    tsx = ROOT / "node_modules" / ".bin" / "tsx"
    res = subprocess.run(
        [str(tsx), str(ROOT / "scripts" / "floorplan_gen.ts")],
        input=json.dumps(rows), capture_output=True, text=True, cwd=ROOT, check=False,
    )
    if res.returncode != 0:
        sys.exit(f"generador falló:\n{res.stderr}")
    return json.loads(res.stdout)


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="escribir (por defecto solo muestra)")
    ap.add_argument("--db-url", default=os.environ.get("DATABASE_URL"))
    ap.add_argument("--out", help="guarda listings + planos generados en este JSON (no escribe en la DB)")
    ap.add_argument("--from", dest="src", help="sube los planos de este JSON ya revisado (en vez de generar)")
    a = ap.parse_args()
    if not a.db_url:
        sys.exit("Falta DATABASE_URL")
    host = a.db_url.split("@")[-1].split("/")[0]
    conn = await asyncpg.connect(a.db_url)
    try:
        if a.src:
            data = json.loads(Path(a.src).read_text(encoding="utf-8"))
            if data.get("host") != host:
                sys.exit(f"El archivo se generó contra {data.get('host')}, no contra {host}. No se sube.")
            rows, planes = data["rows"], data["planes"]
            print(f"DB {host} · planos revisados en {a.src}: {len(rows)}")
        else:
            rows = [dict(r) for r in await conn.fetch(SELECT_SQL, list(SIN_PLANO))]
            print(f"DB {host} · listings activos sin plano: {len(rows)}")
        for r in rows[:15]:
            print(f"  {r['id']}  {str(r['tipo']):<12} {r['area']:>6.0f} m²  {r['hab']} alc  {r['banos']} b  niveles={r['niveles']}")
        if len(rows) > 15:
            print(f"  … y {len(rows) - 15} más")
        if not rows:
            return
        if not a.src:
            planes = generar(rows)
        if a.out:
            Path(a.out).write_text(json.dumps({"host": host, "rows": rows, "planes": planes}, ensure_ascii=False), encoding="utf-8")
            print(f"\nGuardado para revisión: {a.out} (no se escribió nada en la DB).")
            return
        if not a.apply:
            print("\nDry-run: no se escribió nada. Repite con --apply para guardar.")
            return
        n = 0
        async with conn.transaction():
            for r in rows:
                st = await conn.execute(UPDATE_SQL, r["id"], json.dumps(planes[r["id"]]))
                n += int(st.split()[-1])
        print(f"\nGuardados: {n} planos estimados.")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
