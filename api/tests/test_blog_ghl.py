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
    out = asyncio.run(blog_ghl.list_posts(limit=30, tag=None))
    assert [p["slug"] for p in out["posts"]] == ["feature-comuna-13-san-javier", "feature-comuna-11-laureles-estadio"]
    assert all("html" not in p for p in out["posts"])
    n = len(fake_ghl)
    asyncio.run(blog_ghl.list_posts(limit=30, tag=None))
    assert len(fake_ghl) == n  # cache


def test_tag_filter_and_detail(fake_ghl):
    out = asyncio.run(blog_ghl.list_posts(limit=30, tag="comuna-11-laureles-estadio"))
    assert [p["slug"] for p in out["posts"]] == ["feature-comuna-11-laureles-estadio"]
    post = asyncio.run(blog_ghl.get_post("feature-comuna-11-laureles-estadio"))
    assert post["html"] == "<p>x</p>"


def test_detail_404_for_draft_and_bad_slug(fake_ghl):
    from fastapi import HTTPException
    for slug in ("draft-one", "../etc"):
        with pytest.raises(HTTPException):
            asyncio.run(blog_ghl.get_post(slug))


def test_unconfigured_returns_empty(monkeypatch):
    blog_ghl._cache.clear()
    monkeypatch.delenv("GHL_PRIVATE_TOKEN", raising=False)
    assert asyncio.run(blog_ghl.list_posts(limit=5, tag=None)) == {"posts": []}


def test_sanitize_dropped_void_and_selfclosing_do_not_swallow_rest():
    out = blog_ghl.sanitize_html('<p>a</p><embed src="x"><iframe src="https://e"/><p>b</p>')
    assert out == "<p>a</p><p>b</p>"


def test_featured_image_must_be_https(fake_ghl, monkeypatch):
    assert blog_ghl._summary({"imageUrl": "javascript:x"})["image_url"] is None
    assert blog_ghl._summary({"imageUrl": "https://cdn/x.jpg"})["image_url"] == "https://cdn/x.jpg"


def test_failed_detail_keeps_previous_cache_and_stale_expires(fake_ghl, monkeypatch):
    first = asyncio.run(blog_ghl.list_posts(limit=30, tag=None))["posts"]
    ts, data = blog_ghl._cache["published"]
    blog_ghl._cache["published"] = (ts - blog_ghl._TTL - 1, data)  # vencida

    async def broken(client, path, params):
        if path == "/blogs/posts/all":
            return {"blogs": [{"_id": "a"}]}
        raise RuntimeError("boom")
    monkeypatch.setattr(blog_ghl, "_get", broken)
    assert asyncio.run(blog_ghl.list_posts(limit=30, tag=None))["posts"] == first
    blog_ghl._cache["published"] = (ts - blog_ghl._STALE_MAX - 1, data)  # demasiado vieja
    assert asyncio.run(blog_ghl.list_posts(limit=30, tag=None))["posts"] == []
