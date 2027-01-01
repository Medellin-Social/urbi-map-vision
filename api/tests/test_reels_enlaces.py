"""Solo se acepta un video de TikTok, YouTube o Instagram, y nunca se guarda la dirección que mandaron."""
import pytest

from api.utils.reels import reconocer, resolver


@pytest.mark.parametrize("url,esperado", [
    ("https://www.tiktok.com/@ana/video/6718335390845095173?lang=es", ("tiktok", "6718335390845095173")),
    ("https://youtube.com/shorts/aqz-KE-bpKQ?si=abc", ("youtube", "aqz-KE-bpKQ")),
    ("https://youtu.be/aqz-KE-bpKQ", ("youtube", "aqz-KE-bpKQ")),
    ("https://m.youtube.com/watch?v=aqz-KE-bpKQ&t=3", ("youtube", "aqz-KE-bpKQ")),
    ("https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=x", ("instagram", "C1a2B3c4D5e")),
    ("https://www.instagram.com/ana.med/reel/C1a2B3c4D5e/", ("instagram", "C1a2B3c4D5e")),
    ("https://tiktok.com.evil.co/@a/video/6718335390845095173", None),
    ("https://youtube.com/shorts/corto", None),
    ("https://www.instagram.com/ana.med/", None),
    ("javascript:alert(1)", None),
])
def test_reconocer(url, esperado):
    assert reconocer(url) == esperado


async def test_resolver_no_visita_otros_sitios(monkeypatch):
    import httpx

    async def nunca(*a, **k):
        raise AssertionError("no debía salir a la red")
    monkeypatch.setattr(httpx.AsyncClient, "get", nunca)
    for u in ("http://169.254.169.254/x", "https://vm.tiktok.com:8443/x", "https://vm.tiktok.com.evil.co/x"):
        assert await resolver(u) is None


async def test_resolver_no_sigue_un_salto_a_otro_sitio(monkeypatch):
    import httpx
    vistos = []

    async def get(self, url, **k):
        vistos.append(url)
        return httpx.Response(301, headers={"location": "http://127.0.0.1/interno"}, request=httpx.Request("GET", url))
    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    assert await resolver("https://vm.tiktok.com/ZMabc/") is None
    assert vistos == ["https://vm.tiktok.com/ZMabc/"]
