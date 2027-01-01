"""Avisa en la campanita a quien sigue un barrio o un negocio. Best-effort: nunca tumba la aprobación."""
import logging
from typing import Optional

from api.utils.negocios import HOY, SQL_NEGOCIO_PUBLICO, SQL_OFERTA_VIGENTE

logger = logging.getLogger(__name__)


async def avisar(pool, *, titulo: str, cuerpo: Optional[str], url: str, clave: str,
                 barrio_id: Optional[int] = None, tienda_id: Optional[int] = None, excepto: Optional[int] = None,
                 oferta_id: Optional[int] = None) -> int:
    """Un aviso por persona aunque siga el barrio y el negocio (dedupe_key)."""
    try:
        r = await pool.execute(
            f"""INSERT INTO public.notificacion (usuario_id, tipo, titulo, cuerpo, url, dedupe_key)
               SELECT DISTINCT s.usuario_id, 'seguido', left($1, 140), left($2, 400), $3, $4 FROM public.seguidos s
               WHERE ((s.tipo = 'barrio' AND s.ref_id = $5::int) OR (s.tipo = 'negocio' AND s.ref_id = $6::int))
                 AND s.usuario_id IS DISTINCT FROM $7::int
                 -- Se mira otra vez al avisar: la pudieron retirar o pausar después de aprobarla.
                 AND ($8::int IS NULL OR EXISTS (SELECT 1 FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id
                      WHERE d.id = $8::int AND {SQL_OFERTA_VIGENTE} AND {SQL_NEGOCIO_PUBLICO}))
               ON CONFLICT (usuario_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING""",
            titulo, cuerpo, url, clave, barrio_id, tienda_id, excepto, oferta_id)
        return int(r.split()[-1])
    except Exception:
        logger.exception("avisar seguidores (%s) falló", clave)
        return 0


async def anunciar_oferta(pool, o) -> int:
    return await avisar(pool, titulo=f"{o['tipo_deal']} en {o['nombre']}", cuerpo="Guárdala y muestra tu cupón en el negocio.",
                        url=f"/negocio/{o['id']}", clave=f"seg-oferta:{o['oferta_id']}", barrio_id=o["barrio_id"], tienda_id=o["id"], excepto=o["subido_por"],
                        oferta_id=o["oferta_id"])


async def anunciar_programadas(pool) -> int:
    """Las que se aprobaron para una fecha futura y empiezan hoy (o ayer, por si una corrida falló). Lo llama el cron diario."""
    filas = await pool.fetch(
        f"""SELECT d.id AS oferta_id, d.tipo_deal, d.subido_por, t.id, t.nombre, t.barrio_id
            FROM public.deals d JOIN public.tiendas t ON t.id = d.tienda_id
            WHERE {SQL_OFERTA_VIGENTE} AND {SQL_NEGOCIO_PUBLICO} AND d.fecha_inicio BETWEEN {HOY} - 1 AND {HOY}
              AND (d.aprobado_at AT TIME ZONE 'America/Bogota')::date < d.fecha_inicio""")
    return sum([await anunciar_oferta(pool, o) for o in filas])
