"""Mantenimiento diario de Realtor Preferido (cron, un solo job para evitar carreras):
vence slots → siembra 1 preferido gratis por barrio → vence planes del Programa de agentes
(cobertura de anuncios + agent.certificado) → sincroniza agent.tier → avisa por vencer.

Run: python scripts/run_realtor_slots.py
"""
import asyncio
import logging
import os
import sys

import asyncpg

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from api.services import realtor_preferido_service as svc  # noqa: E402
from api.services import agent_program_service as prog  # noqa: E402
from api.services import listing_featured_service as feat  # noqa: E402
from api.services import planes_pago_service as planes_pago  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
log = logging.getLogger("realtor_slots")


async def _avisar(filas) -> int:
    from api.utils.email import esc, send_email
    app_url = os.getenv("APP_URL", "https://medellin.social")
    ok = 0
    for r in filas:
        try:
            await send_email(
                r["email"], "Tu lugar de Realtor Preferido vence pronto",
                f"<h3 style='color:#1D9E75'>Tu lugar preferido vence el {r['fecha_fin']}</h3>"
                f"<p>Hola {esc(r['nombre'])}, tu slot en la zona {esc(r['zona_codigo'])} ({esc(r['zona_nivel'])}) "
                f"vence pronto. Renuévalo para no perder tu posición.</p>"
                f"<p><a href='{app_url}/planes/featured-realtor'>Renovar →</a></p>")
            ok += 1
        except Exception:
            log.exception("aviso a %s falló", r["email"])
    return ok


async def _sync_ghl(conn) -> None:
    """Re-sincroniza a GHL los agentes cuyo slot cambió en esta corrida (quita/pone tag zona-*)."""
    try:
        from api import db
        from api.utils import ghl_client
        if not ghl_client.is_configured():
            return
        ids = [str(r["agent_id"]) for r in await conn.fetch(
            "SELECT DISTINCT agent_id FROM realtor_preferido_slot "
            "WHERE (updated_at >= now() - interval '5 minutes' OR created_at >= now() - interval '5 minutes') AND agent_id IS NOT NULL")]
        if not ids:
            return
        await db.create_pool()
        for aid in ids:
            await ghl_client.sync_agent_safe(aid)
        await db.close_pool()
        log.info("ghl sync agentes=%s", len(ids))
    except Exception:
        log.exception("sync GHL del cron falló (ignorado)")


async def main() -> int:
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        vencidos = await svc.vencer_slots(conn)
        seed = await svc.seed_gratis(conn)
        await _sync_ghl(conn)
        planes = await prog.vencer_planes(conn)
        tiers = await svc.sincronizar_tier(conn)
        # Inmueble destacado (listing featured): correr DESPUÉS de vencer_slots —
        # sincronizar_gratis baja el gratis de quien ya no es preferente (estado fresco).
        feat_venc = await feat.vencer_destacados(conn)
        feat_gratis = await feat.sincronizar_gratis(conn)
        # Planes de /planes pagados por GHL (Hot Spot / Business Pro / Deal) vencidos.
        negocios = await planes_pago.vencer(conn)
        avisos = await svc.por_vencer(conn)
        enviados = await _avisar(avisos)
        log.info("vencidos=%s seed=%s planes=%s tiers=%s feat_venc=%s feat_gratis=%s negocios=%s avisos=%s/%s",
                 vencidos, seed, planes, tiers, feat_venc, feat_gratis, negocios, enviados, len(avisos))
    finally:
        await conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
