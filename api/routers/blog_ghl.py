"""Blog editorial de GHL ("Medellín Social" blog) servido en medellinsocial.com/blog.

Fuente: blog de GHL (Sites > Blogs) de la sub-cuenta GHL_LOCATION_ID. Solo se exponen
posts con status PUBLISHED: los SCHEDULED aparecen solos cuando GHL los publica (cache
de 10 min), los DRAFT nunca. Solo lectura: este router no escribe nada en GHL.

Bilingüe: cada artículo puede tener un gemelo en español (mismo slug + "-es", tag
"lang-es"). La API agrupa por `key` (slug sin "-es") y entrega la versión del idioma pedido,
o la otra si aún no existe; así la URL /blog/<slug> es la misma en ambos idiomas.

El HTML de GHL pasa por una allowlist (sin script/style/iframe/on*), porque se renderiza
con dangerouslySetInnerHTML en src/routes/blog_.$slug.tsx.
"""
from __future__ import annotations

import asyncio
import html
import logging
import os
import re
import time
from html.parser import HTMLParser
from typing import Any, Optional

import httpx
from fastapi import APIRouter, HTTPException, Query

logger = logging.getLogger(__name__)
router = APIRouter()

_BASE_URL = os.getenv("GHL_BASE_URL", "https://services.leadconnectorhq.com")
_VERSION = "2021-07-28"
# Id del blog "Medellín Social" en GHL (no es secreto; override por env si se recrea).
_DEFAULT_BLOG_ID = "Cp5DzKMPgVEisdrTLjab"
_TTL = 600  # segundos
# Si GHL falla, se sirve la última copia buena como máximo 6 h; después, lista vacía
# (así un post despublicado no queda visible indefinidamente durante una caída).
_STALE_MAX = 6 * 3600
_TIMEOUT = httpx.Timeout(15.0, connect=5.0)
_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,120}$")

_cache: dict[str, tuple[float, Any]] = {}
_lock = asyncio.Lock()


def _cfg() -> tuple[str, str, str]:
    # GHL_BLOG_* = credencial solo-lectura del blog; permite mostrar el blog sin
    # activar la sincronización de leads (que usa GHL_PRIVATE_TOKEN/GHL_LOCATION_ID).
    return (os.getenv("GHL_BLOG_TOKEN") or os.getenv("GHL_PRIVATE_TOKEN", ""),
            os.getenv("GHL_BLOG_LOCATION_ID") or os.getenv("GHL_LOCATION_ID", ""),
            os.getenv("GHL_BLOG_ID", _DEFAULT_BLOG_ID))


# ── Sanitizer (allowlist) ─────────────────────────────────────────────────────

_ALLOWED_TAGS = {
    "p", "br", "hr", "h2", "h3", "h4", "em", "i", "strong", "b", "a", "ul", "ol", "li",
    "blockquote", "figure", "figcaption", "img", "table", "thead", "tbody", "tr", "th", "td",
    "code", "pre", "sup", "sub", "span", "div",
}
_VOID = {"br", "hr", "img"}
_DROP_CONTENT = {"script", "style", "iframe", "object", "noscript", "template", "svg", "math", "form"}
# Vacíos peligrosos: se descartan sin abrir un bloque a saltar.
_DROP_VOID = {"embed", "source", "track", "link", "meta", "base", "input"}
_ALLOWED_ATTRS = {"a": {"href", "title"}, "img": {"src", "alt", "width", "height"},
                  "th": {"colspan", "rowspan"}, "td": {"colspan", "rowspan"}}


def _safe_url(url: str, *, img: bool) -> Optional[str]:
    u = (url or "").strip()
    if u.lower().startswith("https://") or (not img and u.lower().startswith(("http://", "mailto:"))):
        return u
    if not img and u.startswith(("/", "#")) and not u.startswith("//"):
        return u
    return None


class _Sanitizer(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.skip = 0
        self.open: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in _DROP_VOID:
            return
        if tag in _DROP_CONTENT:
            self.skip += 1
            return
        if self.skip or tag not in _ALLOWED_TAGS:
            return
        kept = []
        for k, v in attrs:
            if k not in _ALLOWED_ATTRS.get(tag, set()) or v is None:
                continue
            if k in ("href", "src"):
                v = _safe_url(v, img=(k == "src"))
                if v is None:
                    continue
            kept.append(f' {k}="{html.escape(v, quote=True)}"')
        if tag == "a":
            kept.append(' rel="noopener noreferrer" target="_blank"')
        if tag == "img":
            kept.append(' loading="lazy"')
        self.out.append(f"<{tag}{''.join(kept)}>")
        if tag not in _VOID:
            self.open.append(tag)

    def handle_startendtag(self, tag, attrs):
        if tag in _DROP_CONTENT or tag in _DROP_VOID:  # <iframe/>: nada que saltar
            return
        self.handle_starttag(tag, attrs)
        if tag not in _VOID and self.open and self.open[-1] == tag:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag in _DROP_CONTENT:
            self.skip = max(0, self.skip - 1)
            return
        if self.skip or tag not in _ALLOWED_TAGS or tag in _VOID or tag not in self.open:
            return
        while self.open:
            t = self.open.pop()
            self.out.append(f"</{t}>")
            if t == tag:
                break

    def handle_data(self, data):
        if not self.skip:
            self.out.append(html.escape(data, quote=False))


def sanitize_html(raw: str) -> str:
    s = _Sanitizer()
    s.feed(raw or "")
    s.close()
    return "".join(s.out) + "".join(f"</{t}>" for t in reversed(s.open))


# ── GHL fetch ─────────────────────────────────────────────────────────────────

async def _get(client: httpx.AsyncClient, path: str, params: dict) -> dict:
    token, _, _ = _cfg()
    r = await client.get(f"{_BASE_URL}{path}", params=params, timeout=_TIMEOUT,
                         headers={"Authorization": f"Bearer {token}", "Version": _VERSION, "Accept": "application/json"})
    r.raise_for_status()
    return r.json()


_COMUNA_TAG_RE = re.compile(r"^comuna-(\d{1,2})-[a-z0-9-]+$")
_AUTHOR_TAG_RE = re.compile(r"^(?:author|autor)-([a-z0-9-]{2,60})$")
_SYSTEM_TAGS = {"lang-es", "feature", "medellin"}


def _clasificar(tags: list, slug: str, author_name: str = "") -> dict:
    """De los tags de GHL saca lo que se muestra: autor, comuna y temas.
    Convención: `comuna-<n>-<slug>` = comuna; `author-<nombre>` / `autor-<nombre>` = autor
    (o el autor del post en GHL); `lang-es`, `feature`, `medellin` y el tag igual al slug
    son de sistema. El resto son temas (el front separa los que son barrios oficiales)."""
    comuna = None
    author = (author_name or "").strip() or None
    topics: list[str] = []
    for t in tags:
        if not isinstance(t, str) or t in _SYSTEM_TAGS or t == slug:
            continue
        m = _COMUNA_TAG_RE.match(t)
        if m:
            comuna = comuna or {"numero": int(m.group(1)), "tag": t}
            continue
        a = _AUTHOR_TAG_RE.match(t)
        if a:
            author = author or a.group(1).replace("-", " ").title()
            continue
        topics.append(t)
    return {"author": author, "comuna": comuna, "topics": topics}


def _summary(p: dict, authors: Optional[dict] = None) -> dict:
    tags = p.get("tags") or []
    slug = p.get("urlSlug") or ""
    lang = "es" if "lang-es" in tags else "en"
    # El "-es" solo se quita si el post además es español (tag): un slug inglés que
    # termine en "-es" no se fusiona con otro artículo.
    return {
        "key": slug[:-3] if lang == "es" and slug.endswith("-es") else slug,
        "lang": lang,
        "id": p.get("_id"),
        "slug": p.get("urlSlug"),
        "title": p.get("title") or "",
        "description": p.get("description") or "",
        "image_url": _safe_url(p.get("imageUrl") or "", img=True),
        "image_alt": p.get("imageAltText") or "",
        "published_at": p.get("publishedAt") or p.get("updatedAt"),
        "tags": [t for t in tags if t != "lang-es"],
        **_clasificar(tags, slug, (authors or {}).get(str(p.get("author") or ""), "")),
    }


async def _load_published() -> list[dict]:
    """Posts PUBLISHED con detalle completo, del más nuevo al más viejo. Cache 10 min."""
    hit = _cache.get("published")
    if hit and time.time() - hit[0] < _TTL:
        return hit[1]
    async with _lock:
        hit = _cache.get("published")
        if hit and time.time() - hit[0] < _TTL:
            return hit[1]
        token, location_id, blog_id = _cfg()
        if not (token and location_id):
            return []
        try:
            async with httpx.AsyncClient() as client:
                items: list[dict] = []
                offset = 0
                while True:
                    page = await _get(client, "/blogs/posts/all", {
                        "locationId": location_id, "blogId": blog_id, "limit": 50,
                        "offset": offset, "status": "PUBLISHED"})
                    batch = page.get("blogs") or []
                    items += batch
                    if len(batch) < 50 or offset > 1000:
                        break
                    offset += 50
                # El listado no trae rawHTML/tags/publishedAt: pedir el detalle de cada post.
                details = await asyncio.gather(*[
                    _get(client, f"/blogs/posts/{it['_id']}", {"locationId": location_id})
                    for it in items if it.get("_id")], return_exceptions=True)
                # Autores del blog (id -> nombre). Opcional: si falla, los artículos salen sin autor.
                authors: dict[str, str] = {}
                try:
                    au = await _get(client, "/blogs/authors", {"locationId": location_id, "limit": 50, "offset": 0})
                    authors = {str(x.get("_id")): str(x.get("name") or "") for x in (au.get("authors") or [])}
                except Exception as exc:
                    logger.info("blog_ghl: sin autores (%s)", exc)
            failed = [d for d in details if isinstance(d, Exception)]
            if failed:  # refresh incompleto = fallo: no pisar la copia buena
                raise RuntimeError(f"{len(failed)} detalles fallaron: {failed[0]}")
            posts = []
            for d in details:
                p = d.get("blogPost") or {}
                if p.get("status") != "PUBLISHED" or p.get("archived") or p.get("deleted"):
                    continue
                if not _SLUG_RE.match(p.get("urlSlug") or ""):
                    continue
                posts.append({**_summary(p, authors), "html": sanitize_html(p.get("rawHTML") or "")})
            posts.sort(key=lambda x: x["published_at"] or "", reverse=True)
        except Exception as exc:  # GHL caído: servir lo último que tengamos
            logger.warning("blog_ghl: no se pudo leer el blog de GHL: %s", exc)
            return hit[1] if hit and time.time() - hit[0] < _STALE_MAX else []
        _cache["published"] = (time.time(), posts)
        return posts


def _pick(posts: list[dict], lang: str) -> list[dict]:
    """Una versión por artículo (key): la del idioma pedido, si no la otra. Orden conservado."""
    best: dict[str, dict] = {}
    for p in posts:
        cur = best.get(p["key"])
        if cur is None or (cur["lang"] != lang and p["lang"] == lang):
            best[p["key"]] = p
    return [p for p in posts if best.get(p["key"]) is p]


@router.get("/posts")
async def list_posts(limit: int = Query(30, ge=1, le=100),
                     tag: Optional[str] = Query(None, max_length=120),
                     lang: str = Query("es", pattern="^(es|en)$")) -> dict:
    posts = await _load_published()
    if tag:  # el tag de cualquier versión cuenta para el artículo entero
        keys = {p["key"] for p in posts if tag in p["tags"]}
        posts = [p for p in posts if p["key"] in keys]
    posts = _pick(posts, lang)
    return {"posts": [{k: v for k, v in p.items() if k != "html"} for p in posts[:limit]]}


@router.get("/posts/{slug}")
async def get_post(slug: str, lang: str = Query("es", pattern="^(es|en)$")) -> dict:
    if not _SLUG_RE.match(slug):
        raise HTTPException(status_code=404, detail="Post no encontrado")
    posts = await _load_published()
    key = next((p["key"] for p in posts if p["slug"] == slug or p["key"] == slug), None)
    versions = [p for p in posts if p["key"] == key] if key else []
    if not versions:
        raise HTTPException(status_code=404, detail="Post no encontrado")
    chosen = next((p for p in versions if p["lang"] == lang), versions[0])
    return {**chosen, "languages": sorted({p["lang"] for p in versions})}
