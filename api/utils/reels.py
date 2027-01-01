"""Reconoce el enlace de un video (TikTok, YouTube, Instagram). Nunca se guarda ni se incrusta la URL que
mandó la persona: solo la plataforma y el id, y el sitio arma la dirección del reproductor."""
import re
from typing import Optional
from urllib.parse import parse_qs, urljoin, urlparse

import httpx

_YT = re.compile(r"^[A-Za-z0-9_-]{11}$")
_CORTOS_TIKTOK = {"vm.tiktok.com", "vt.tiktok.com"}


def reconocer(url: str) -> Optional[tuple[str, str]]:
    try:
        u = urlparse(url.strip())
        host = (u.hostname or "").lower()
    except ValueError:
        return None
    if u.scheme not in ("http", "https"):
        return None
    host = re.sub(r"^(www|m)\.", "", host)
    partes = [p for p in u.path.split("/") if p]
    if host == "tiktok.com":
        m = re.search(r"/(?:video|v)/(\d{8,25})(?:\D|$)", u.path)
        return ("tiktok", m[1]) if m else None
    if host in ("youtube.com", "youtu.be"):
        if host == "youtu.be":
            vid = partes[0] if partes else ""
        elif partes[:1] in (["shorts"], ["embed"], ["live"]):
            vid = partes[1] if len(partes) > 1 else ""
        else:
            vid = parse_qs(u.query).get("v", [""])[0]
        return ("youtube", vid) if _YT.match(vid) else None
    if host == "instagram.com":
        m = re.search(r"/(?:reel|reels|p|tv)/([A-Za-z0-9_-]{5,40})(?:/|$)", u.path)
        return ("instagram", m[1]) if m else None
    return None


async def resolver(url: str) -> Optional[tuple[str, str]]:
    """Igual que `reconocer`, y además abre los enlaces cortos que da la app de TikTok al compartir.
    Solo sigue saltos dentro de tiktok.com: el servidor nunca visita una dirección elegida por la persona."""
    hallado = reconocer(url)
    if hallado:
        return hallado
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as c:
            for _ in range(4):
                u = urlparse(url.strip())
                host = (u.hostname or "").lower()
                corto = host in _CORTOS_TIKTOK or (host in ("tiktok.com", "www.tiktok.com") and u.path.startswith("/t/"))
                if not corto or u.port not in (None, 443, 80):
                    return None
                r = await c.get(f"https://{host}{u.path}")
                destino = r.headers.get("location")
                if not destino:
                    return None
                url = urljoin(str(r.url), destino)
                if (hallado := reconocer(url)):
                    return hallado
    except (httpx.HTTPError, httpx.InvalidURL, ValueError):
        pass
    return None
