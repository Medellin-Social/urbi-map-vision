"""Verifica que los eventos activos sigan vivos en su fuente y apaga los que ya no existen.

    python -m scraping.eventos.verificar_urls [--dry-run] [-v]

Por qué existe: los scrapers solo AGREGAN/actualizan eventos; si la fuente borra u oculta
uno, aquí seguía `activo = TRUE` hasta su fecha. Caso real: «Biblioteca Didier Úsuga»
(Comfama) → el link daba «No encontramos esta página» y el evento seguía en el mapa.

Qué cuenta como «ya no existe» (y SOLO eso apaga un evento):
  - culturaetereamed.com/evento/<slug>: la página es un SPA (siempre 200), así que se
    pregunta a su API: 404, u `oculto = true` (CE lo retiró; el scraper ya los saltaba
    pero nunca los apagaba).
  - cualquier otro link: el mismo clasificador del link_checker de listings → 404/410,
    redirección a la home/agenda, o texto de «página no encontrada». Bloqueos (403/429/
    captcha), timeouts y 5xx NO apagan nada: se reintenta en la próxima corrida.

Freno: si en un dominio con >= 10 eventos revisados más de la mitad «desaparece» por señal
BLANDA (texto/redirección), se asume que el sitio cambió y no se apaga nada por esa señal ahí;
sale con código 2 para que run_job alerte por Sentry. Las señales duras (404/410, oculto) no
frenan: si la fuente dice que no existe, no existe.

No toca eventos subidos por usuarios (subido_por): activo=false es su cola de aprobación.
El UPSERT del normalizer no reescribe `activo` en conflicto, así que el apagado es estable.
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import os
import re
import sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlparse

import httpx
import psycopg2

from scraping.link_checker.classify import GONE
from scraping.link_checker.config import Markers, Settings
from scraping.link_checker.fetcher import LinkFetcher

log = logging.getLogger("eventos.verificar_urls")

# Detectores para páginas de eventos (no de inmuebles). Texto normalizado sin tildes.
EVENT_MARKERS = {
    "generic": {
        "gone_text": [
            "no encontramos esta pagina",
            "no encontramos la pagina",
            "pagina no encontrada",
            "la pagina que buscas no existe",
            "este evento ya no esta disponible",
            "el evento que buscas no existe",
            "evento no encontrado",
        ],
        "blocked_text": [
            "captcha", "cf-challenge", "just a moment", "attention required", "access denied",
            "px-captcha", "verifica que eres humano", "are you a robot",
        ],
        # A dónde redirige un evento borrado: home o el listado general de agenda/eventos.
        "index_path_regex": [r"^/?$", r"^/(es/|en/)?(agenda|eventos?|events?|programacion)/?$"],
    },
    "portals": {},
}

CE_HOST = "culturaetereamed.com"
CE_API = "https://www.culturaetereamed.com/api/v1/eventos/{slug}"
_CE_SLUG = re.compile(r"^/evento/([^/?#]+)/?$")

BRAKE_MIN = 10
BRAKE_PCT = 50.0

SELECT_SQL = """
    SELECT id, fuente, titulo, url_externo
    FROM public.eventos
    WHERE activo = TRUE
      AND subido_por IS NULL
      AND url_externo ~ '^https?://'
      AND COALESCE(fecha_fin, fecha_inicio) >= NOW() - INTERVAL '1 day'
    ORDER BY id
"""


def ce_slug(url: str) -> str | None:
    p = urlparse(url)
    host = (p.hostname or "").lower()
    if host != CE_HOST and not host.endswith("." + CE_HOST):
        return None
    m = _CE_SLUG.match(p.path)
    return m.group(1) if m else None


def ce_verdict(status: int | None, data: dict | None) -> tuple[str, str]:
    """('gone'|'ok'|'unknown', motivo) a partir de la respuesta de la API de CE."""
    if status == 404:
        return "gone", "CE api 404"
    if status == 200 and isinstance(data, dict):
        if data.get("oculto"):
            return "gone", "oculto en Cultura Etérea"
        return "ok", "ok"
    return "unknown", f"CE api {status}"


def is_hard(reason: str) -> bool:
    """Señal explícita de la fuente (404/410 de la URL, CE la ocultó o su API no la tiene).
    Las blandas (texto «no encontrada» en un 200, redirección a la agenda) son heurísticas."""
    return reason.startswith(("http 404", "http 410", "CE api 404", "oculto"))


def braked_domains(results: list[dict]) -> set[str]:
    """Dominios donde las señales BLANDAS de 'gone' son masivas → ¿cambió el sitio? No se apaga
    por señal blanda ahí. Las duras no frenan: un atraso grande real (p.ej. la primera corrida)
    se limpia de una vez en vez de quedar trabado para siempre."""
    by_dom: dict[str, list[dict]] = defaultdict(list)
    for r in results:
        by_dom[r["domain"]].append(r)
    out = set()
    for dom, rs in by_dom.items():
        soft = sum(1 for r in rs if r["verdict"] == "gone" and not is_hard(r["reason"]))
        if len(rs) >= BRAKE_MIN and 100.0 * soft / len(rs) > BRAKE_PCT:
            out.add(dom)
    return out


async def check_all(rows: list[tuple]) -> list[dict]:
    cfg = Settings()
    markers = Markers(EVENT_MARKERS)
    fetcher = LinkFetcher(cfg, markers)
    sem = asyncio.Semaphore(8)

    async def one(ev_id, fuente, titulo, url):
        async with sem:
            slug = ce_slug(url)
            if slug:
                try:
                    r = await fetcher.client.get(CE_API.format(slug=slug),
                                                 headers={"Accept": "application/json"})
                    data = r.json() if r.status_code == 200 else None
                    verdict, reason = ce_verdict(r.status_code, data)
                except (httpx.HTTPError, ValueError) as e:
                    verdict, reason = "unknown", f"{type(e).__name__}"
            else:
                v, _f = await fetcher.check(url)
                verdict = "gone" if v.result == GONE else ("ok" if v.result in ("ok", "redirected") else "unknown")
                reason = v.reason
        return {"id": ev_id, "fuente": fuente, "titulo": titulo, "url": url,
                "domain": (urlparse(url).hostname or "").lower(), "verdict": verdict, "reason": reason}

    try:
        return await asyncio.gather(*(one(*row) for row in rows))
    finally:
        await fetcher.aclose()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m scraping.eventos.verificar_urls", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="revisa y reporta, no escribe nada")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s %(message)s")

    try:
        from dotenv import load_dotenv
        root = Path(__file__).resolve().parents[2]
        load_dotenv(root / ".env.local")
        load_dotenv(root / ".env")
    except ImportError:
        pass

    conn = psycopg2.connect(os.environ["DATABASE_URL"])
    try:
        with conn.cursor() as cur:
            cur.execute(SELECT_SQL)
            rows = cur.fetchall()
        log.info("eventos activos a verificar: %d", len(rows))
        results = asyncio.run(check_all(rows))

        braked = braked_domains(results)
        for dom in sorted(braked):
            log.warning("FRENO %s: más del %.0f%% de sus eventos 'desaparecieron' — no se apaga nada ahí "
                        "(¿cambió el sitio?)", dom, BRAKE_PCT)
        gone = [r for r in results if r["verdict"] == "gone"
                and (is_hard(r["reason"]) or r["domain"] not in braked)]
        for r in gone:
            log.info("APAGAR evento %s [%s] %s — %s — %s", r["id"], r["fuente"], r["titulo"][:80], r["reason"], r["url"])

        counts = defaultdict(int)
        for r in results:
            counts[r["verdict"]] += 1
        log.info("resumen: %s | a apagar: %d | dominios frenados: %d", dict(counts), len(gone), len(braked))

        if gone and not args.dry_run:
            with conn.cursor() as cur:
                cur.execute("UPDATE public.eventos SET activo = FALSE, updated_at = NOW() "
                            "WHERE id = ANY(%s) AND activo = TRUE", ([r["id"] for r in gone],))
                log.info("eventos apagados: %d", cur.rowcount)
            conn.commit()
    finally:
        conn.close()
    return 2 if braked else 0


if __name__ == "__main__":
    sys.exit(main())
