"""Reporte mensual al realtor con slot Preferido activo: contactos y visitas del mes anterior.

Cron: día 1 de cada mes (Dockerfile.cron). Solo lectura sobre la DB; el único efecto es el
email. Si el job se repite el mismo mes manda duplicado — no correrlo a mano dos veces.

Run: python scripts/run_realtor_reporte_mensual.py [--dry-run]
"""
import asyncio
import logging
import os
import sys

import asyncpg

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
log = logging.getLogger("realtor_reporte_mensual")

# Un renglón por agente con ≥1 slot activo: clics y visitas del mes anterior y del anterior a ese.
_SQL = """
WITH mes AS (
    SELECT date_trunc('month', now())::date AS fin,
           (date_trunc('month', now()) - interval '1 month')::date AS ini,
           (date_trunc('month', now()) - interval '2 month')::date AS ini_prev
), agentes AS (
    SELECT a.id, a.email, a.nombre,
           string_agg(DISTINCT s.zona_nivel || ' ' || s.zona_codigo, ', ') AS zonas,
           min(s.fecha_fin) AS vence
    FROM agent a
    JOIN realtor_preferido_slot s ON s.agent_id = a.id AND s.estado = 'activo'
    WHERE a.estado::text = 'activo'
    GROUP BY a.id, a.email, a.nombre
)
SELECT ag.id, ag.email, ag.nombre, ag.zonas, ag.vence,
       (SELECT to_char(ini, 'TMMonth YYYY') FROM mes) AS periodo,
       (SELECT count(*) FROM agent_contact_click c, mes WHERE c.agent_id = ag.id
          AND c.created_at >= mes.ini AND c.created_at < mes.fin)::int AS clics,
       (SELECT count(*) FROM agent_contact_click c, mes WHERE c.agent_id = ag.id
          AND c.created_at >= mes.ini_prev AND c.created_at < mes.ini)::int AS clics_prev,
       (SELECT count(*) FROM visita_solicitud v, mes WHERE v.agent_id = ag.id
          AND v.created_at >= mes.ini AND v.created_at < mes.fin)::int AS visitas
FROM agentes ag
"""


def _delta(actual: int, prev: int) -> str:
    if prev == 0:
        return "" if actual == 0 else " (mes anterior: 0)"
    pct = round((actual - prev) * 100 / prev)
    return f" ({'+' if pct >= 0 else ''}{pct}% vs mes anterior)"


async def main(dry: bool) -> int:
    from api.utils.email import esc, send_email
    app_url = os.getenv("APP_URL", "https://medellin.social")
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        filas = await conn.fetch(_SQL)
    finally:
        await conn.close()
    ok = fallos = 0
    for r in filas:
        asunto = f"Tu reporte de {r['periodo']} como Realtor Preferido"
        vence = f"<p>Tu lugar vence el {r['vence']}. <a href='{app_url}/planes/featured-realtor'>Renovar →</a></p>" if r["vence"] else ""
        html = (
            f"<h3 style='color:#1D9E75'>Tu mes en Medellín Social</h3>"
            f"<p>Hola {esc(r['nombre'])}, esto fue lo que pasó en tu zona ({esc(r['zonas'])}) en {esc(r['periodo'])}:</p>"
            f"<ul><li><b>{r['clics']}</b> personas tocaron Contactar{_delta(r['clics'], r['clics_prev'])}</li>"
            f"<li><b>{r['visitas']}</b> solicitudes de visita</li></ul>{vence}"
            f"<p><a href='{app_url}/realtor/dashboard'>Ver mi panel →</a></p>")
        if dry:
            log.info("[dry-run] %s: clics=%s visitas=%s", r["email"], r["clics"], r["visitas"])
            ok += 1
            continue
        try:
            await send_email(r["email"], asunto, html)
            ok += 1
        except Exception:
            fallos += 1
            log.exception("reporte a %s falló", r["email"])
    log.info("reportes enviados=%s fallos=%s total=%s", ok, fallos, len(filas))
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main("--dry-run" in sys.argv)))
