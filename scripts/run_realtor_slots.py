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
from api.cache import sincronizar_destacados_en_cache  # noqa: E402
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


async def _acreditar_comisiones(aplicados: list) -> None:
    """Pagos en espera que el barrido acaba de aplicar → comisión del afiliado/embajador que refirió.
    Best-effort (el cron no debe caerse por esto); necesita el pool, que este script no abre solo."""
    if not aplicados:
        return
    try:
        from api import db
        await db.create_pool()
        try:
            await planes_pago.acreditar_aplicados(aplicados)
        finally:
            await db.close_pool()
    except Exception:
        log.exception("acreditar comisiones del barrido falló (ignorado)")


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
        await sincronizar_destacados_en_cache(conn)  # el vencido deja de verse dorado ya
        # Planes de /planes pagados por GHL (Hot Spot / Business Pro / Deal) vencidos.
        negocios = await planes_pago.vencer(conn)
        # Pagos de plan hechos antes de tener negocio: reintento diario (red de seguridad).
        en_espera = await planes_pago.barrer_pendientes(conn)
        await _acreditar_comisiones(en_espera["aplicados"])
        if en_espera["aplicados"]:
            from api.utils.email import ADMIN_EMAIL, _wrap, esc, send_email
            await send_email(ADMIN_EMAIL, "Pagos en espera aplicados por el barrido diario", _wrap("".join(
                f"<p>{esc(a.get('email') or '')}: <b>{esc(a['producto'])}</b> (orden {esc(a['pago_ref'])}) activo en el "
                f"negocio #{esc(str(a.get('tienda_id')))} hasta {esc(str(a.get('fecha_fin') or ''))}."
                + (f" Falta publicar el deal ligado a la suscripción #{esc(str(a.get('suscripcion_id')))}." if a["producto"] == "deal" else "")
                + "</p>" for a in en_espera["aplicados"])))
            en_espera = {"en_espera": en_espera["en_espera"], "aplicados": len(en_espera["aplicados"])}
        avisos = await svc.por_vencer(conn)
        enviados = await _avisar(avisos)
        log.info("vencidos=%s seed=%s planes=%s tiers=%s feat_venc=%s feat_gratis=%s negocios=%s en_espera=%s avisos=%s/%s",
                 vencidos, seed, planes, tiers, feat_venc, feat_gratis, negocios, en_espera, enviados, len(avisos))
    finally:
        await conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
