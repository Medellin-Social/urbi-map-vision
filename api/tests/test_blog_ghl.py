"""Blog de GHL en /api/v1/blog: solo PUBLISHED, HTML saneado, sin escribir en GHL."""
import asyncio

import pytest

from api.routers import blog_ghl


def test_sanitize_drops_scripts_handlers_and_bad_urls():
    raw = ('<p onclick="x()">Hi <script>alert(1)</script><a href="javascript:alert(1)">j</a>'
           '<a href="https://ok.co">ok</a></p><style>p{}</style><iframe src="https://e"></iframe>'
           '<figure><img src="http://insecure/x.jpg"><img src="https://cdn/x.jpg" alt="a" onerror="x"></figure>')
    out = blog_ghl.sanitize_html(raw)
    assert "script" not in out and "alert" not in out and "onclick" not in out and "onerror" not in out
    assert "iframe" not in out and "p{}" not in out and "javascript" not in out
    assert 'href="https://ok.co"' in out and 'rel="noopener noreferrer"' in out
    assert 'src="https://cdn/x.jpg"' in out and "http://insecure" not in out


def test_sanitize_closes_unbalanced_tags():
    assert blog_ghl.sanitize_html("<p><em>x") == "<p><em>x</em></p>"


@pytest.fixture
def fake_ghl(monkeypatch):
    blog_ghl._cache.clear()
    monkeypatch.setenv("GHL_PRIVATE_TOKEN", "t")
    monkeypatch.setenv("GHL_LOCATION_ID", "loc")
    posts = {
        "a": {"_id": "a", "status": "PUBLISHED", "urlSlug": "feature-comuna-11-laureles-estadio", "title": "L",
              "publishedAt": "2026-12-15T14:00:00Z", "tags": ["comuna-11-laureles-estadio"], "rawHTML": "<p>x</p><script>y</script>"},
        "b": {"_id": "b", "status": "PUBLISHED", "urlSlug": "feature-comuna-13-san-javier", "title": "S",
              "publishedAt": "2026-12-18T14:00:00Z", "tags": ["comuna-13-san-javier"], "rawHTML": "<p>z</p>"},
        "c": {"_id": "c", "status": "DRAFT", "urlSlug": "draft-one", "title": "D", "rawHTML": ""},
    }
    calls = []

    async def fake_get(client, path, params):
        calls.append((path, params))
        if path == "/blogs/posts/all":
            assert params["status"] == "PUBLISHED"
            return {"blogs": [{"_id": "a"}, {"_id": "b"}, {"_id": "c"}]}
        return {"blogPost": posts[path.rsplit("/", 1)[1]]}

    monkeypatch.setattr(blog_ghl, "_get", fake_get)
    return calls


def test_list_only_published_newest_first_and_cached(fake_ghl):
    out = asyncio.run(blog_ghl.list_posts(limit=30, tag=None, lang='en'))
    assert [p["slug"] for p in out["posts"]] == ["feature-comuna-13-san-javier", "feature-comuna-11-laureles-estadio"]
    assert all("html" not in p for p in out["posts"])
    n = len(fake_ghl)
    asyncio.run(blog_ghl.list_posts(limit=30, tag=None, lang='en'))
    assert len(fake_ghl) == n  # cache


def test_tag_filter_and_detail(fake_ghl):
    out = asyncio.run(blog_ghl.list_posts(limit=30, tag="comuna-11-laureles-estadio", lang='en'))
    assert [p["slug"] for p in out["posts"]] == ["feature-comuna-11-laureles-estadio"]
    post = asyncio.run(blog_ghl.get_post("feature-comuna-11-laureles-estadio", lang="en"))
    assert post["html"] == "<p>x</p>"


def test_detail_404_for_draft_and_bad_slug(fake_ghl):
    from fastapi import HTTPException
    for slug in ("draft-one", "../etc"):
        with pytest.raises(HTTPException):
            asyncio.run(blog_ghl.get_post(slug, lang='es'))


def test_unconfigured_returns_empty(monkeypatch):
    blog_ghl._cache.clear()
    for k in ("GHL_PRIVATE_TOKEN", "GHL_BLOG_TOKEN"):
        monkeypatch.delenv(k, raising=False)
    assert asyncio.run(blog_ghl.list_posts(limit=5, tag=None, lang='es')) == {"posts": []}


def test_sanitize_dropped_void_and_selfclosing_do_not_swallow_rest():
    out = blog_ghl.sanitize_html('<p>a</p><embed src="x"><iframe src="https://e"/><p>b</p>')
    assert out == "<p>a</p><p>b</p>"


def test_featured_image_must_be_https(fake_ghl, monkeypatch):
    assert blog_ghl._summary({"imageUrl": "javascript:x"})["image_url"] is None
    assert blog_ghl._summary({"imageUrl": "https://cdn/x.jpg"})["image_url"] == "https://cdn/x.jpg"


def test_failed_detail_keeps_previous_cache_and_stale_expires(fake_ghl, monkeypatch):
    first = asyncio.run(blog_ghl.list_posts(limit=30, tag=None, lang='en'))["posts"]
    ts, data = blog_ghl._cache["published"]
    blog_ghl._cache["published"] = (ts - blog_ghl._TTL - 1, data)  # vencida

    async def broken(client, path, params):
        if path == "/blogs/posts/all":
            return {"blogs": [{"_id": "a"}]}
        raise RuntimeError("boom")
    monkeypatch.setattr(blog_ghl, "_get", broken)
    assert asyncio.run(blog_ghl.list_posts(limit=30, tag=None, lang='en'))["posts"] == first
    blog_ghl._cache["published"] = (ts - blog_ghl._STALE_MAX - 1, data)  # demasiado vieja
    assert asyncio.run(blog_ghl.list_posts(limit=30, tag=None, lang='en'))["posts"] == []


def test_bilingual_pick_and_fallback(monkeypatch):
    blog_ghl._cache.clear()
    monkeypatch.setenv("GHL_PRIVATE_TOKEN", "t")
    monkeypatch.setenv("GHL_LOCATION_ID", "loc")
    posts = {
        "en": {"_id": "en", "status": "PUBLISHED", "urlSlug": "feature-comuna-3-manrique", "title": "Manrique EN",
               "publishedAt": "2026-12-22T14:00:00Z", "tags": ["manrique"], "rawHTML": "<p>en</p>"},
        "es": {"_id": "es", "status": "PUBLISHED", "urlSlug": "feature-comuna-3-manrique-es", "title": "Manrique ES",
               "publishedAt": "2026-12-22T14:00:00Z", "tags": ["manrique", "lang-es"], "rawHTML": "<p>es</p>"},
        "only": {"_id": "only", "status": "PUBLISHED", "urlSlug": "feature-comuna-1-popular", "title": "Popular EN",
                 "publishedAt": "2026-12-20T14:00:00Z", "tags": ["popular"], "rawHTML": "<p>p</p>"},
    }

    async def fake_get(client, path, params):
        if path == "/blogs/posts/all":
            return {"blogs": [{"_id": k} for k in posts]}
        return {"blogPost": posts[path.rsplit("/", 1)[1]]}
    monkeypatch.setattr(blog_ghl, "_get", fake_get)

    es = asyncio.run(blog_ghl.list_posts(limit=30, tag=None, lang="es"))["posts"]
    assert [p["title"] for p in es] == ["Manrique ES", "Popular EN"]  # fallback al inglés
    assert all("lang-es" not in p["tags"] for p in es)
    assert [p["title"] for p in asyncio.run(blog_ghl.list_posts(limit=30, tag="manrique", lang="en"))["posts"]] == ["Manrique EN"]
    # misma URL, contenido según idioma; el slug -es también resuelve
    assert asyncio.run(blog_ghl.get_post("feature-comuna-3-manrique", lang="es"))["html"] == "<p>es</p>"
    assert asyncio.run(blog_ghl.get_post("feature-comuna-3-manrique-es", lang="en"))["html"] == "<p>en</p>"
    assert asyncio.run(blog_ghl.get_post("feature-comuna-3-manrique", lang="en"))["languages"] == ["en", "es"]


def test_key_needs_both_suffix_and_tag_and_tag_filter_spans_versions(monkeypatch):
    blog_ghl._cache.clear()
    monkeypatch.setenv("GHL_PRIVATE_TOKEN", "t")
    monkeypatch.setenv("GHL_LOCATION_ID", "loc")
    posts = {
        "a": {"_id": "a", "status": "PUBLISHED", "urlSlug": "festival-de-flores", "title": "Flores",
              "publishedAt": "2026-12-01T00:00:00Z", "tags": [], "rawHTML": ""},
        "b": {"_id": "b", "status": "PUBLISHED", "urlSlug": "festival-de-flores-es", "title": "Lores EN (slug ends -es)",
              "publishedAt": "2026-12-02T00:00:00Z", "tags": [], "rawHTML": ""},
        "c": {"_id": "c", "status": "PUBLISHED", "urlSlug": "feature-x", "title": "X EN",
              "publishedAt": "2026-12-03T00:00:00Z", "tags": ["belen"], "rawHTML": ""},
        "d": {"_id": "d", "status": "PUBLISHED", "urlSlug": "feature-x-es", "title": "X ES",
              "publishedAt": "2026-12-03T00:00:00Z", "tags": ["lang-es"], "rawHTML": ""},
    }

    async def fake_get(client, path, params):
        if path == "/blogs/posts/all":
            return {"blogs": [{"_id": k} for k in posts]}
        return {"blogPost": posts[path.rsplit("/", 1)[1]]}
    monkeypatch.setattr(blog_ghl, "_get", fake_get)
    titles = [p["title"] for p in asyncio.run(blog_ghl.list_posts(limit=30, tag=None, lang="en"))["posts"]]
    assert "Flores" in titles and "Lores EN (slug ends -es)" in titles  # no se fusionan
    assert asyncio.run(blog_ghl.get_post("festival-de-flores-es", lang="en"))["title"] == "Lores EN (slug ends -es)"
    # el ES no trae el tag del barrio, pero el artículo sí aparece en español
    assert [p["title"] for p in asyncio.run(blog_ghl.list_posts(limit=30, tag="belen", lang="es"))["posts"]] == ["X ES"]


def test_blog_only_credentials(monkeypatch):
    monkeypatch.delenv("GHL_PRIVATE_TOKEN", raising=False)
    monkeypatch.delenv("GHL_LOCATION_ID", raising=False)
    monkeypatch.setenv("GHL_BLOG_TOKEN", "blog-tok")
    monkeypatch.setenv("GHL_BLOG_LOCATION_ID", "blog-loc")
    from api.routers import blog_ghl
    tok, loc, _ = blog_ghl._cfg()
    assert (tok, loc) == ("blog-tok", "blog-loc")


def test_clasificar_autor_comuna_y_temas():
    tags = ["feature-comuna-14-el-poblado-es", "medellin", "comuna-14-el-poblado", "el-poblado", "provenza",
            "author-ana-maria-gomez", "feature", "lang-es"]
    out = blog_ghl._clasificar(tags, "feature-comuna-14-el-poblado-es")
    assert out == {"author": "Ana Maria Gomez", "comuna": {"numero": 14, "tag": "comuna-14-el-poblado"},
                   "topics": ["el-poblado", "provenza"]}
    # El autor del post en GHL manda sobre el tag; sin tags no hay nada que mostrar.
    assert blog_ghl._clasificar(["autor-x-y"], "s", "Laura P.")["author"] == "Laura P."
    assert blog_ghl._clasificar([], "s") == {"author": None, "comuna": None, "topics": []}
    s = blog_ghl._summary({"urlSlug": "a-b", "tags": ["comuna-3-manrique", "tango"], "author": "u1"}, {"u1": "Juan"})
    assert s["author"] == "Juan" and s["comuna"]["numero"] == 3 and s["topics"] == ["tango"] and s["tags"] == ["comuna-3-manrique", "tango"]
