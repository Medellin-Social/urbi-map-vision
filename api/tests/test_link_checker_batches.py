"""link_checker: persistencia por lotes, tope de tiempo y canario del freno.

Sin red y SIN respx (fetcher de mentira + BD en memoria), así que corre en CI y en cualquier venv.
Contexto: la corrida diaria guardaba todo al final y el wrapper la mataba a las 6 h (exit 124): la tabla
listing_link_health llevaba 17 días sin una sola escritura.
"""
import asyncio
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from scraping.link_checker import runner, store
from scraping.link_checker.classify import GONE, OK, Fetch, Verdict
from scraping.link_checker.config import Settings

ROOT = Path(__file__).resolve().parents[2]
NOW = datetime(2026, 10, 14, 12, 0, tzinfo=timezone.utc)


def cfg(**kw) -> Settings:
    c = Settings(domain_delay=0.0, retries=1, backoff_base=0.0, timeout=2.0)
    c.max_gone_pct, c.max_blocked_pct, c.brake_min_sample = 30.0, 50.0, 20
    c.max_runtime_s, c.batch_size = 0.0, 1000
    for k, v in kw.items():
        setattr(c, k, v)
    return c


def urls(n, tag="a"):
    return [f"https://www.metrocuadrado.com/inmueble/x/{tag}{i}" for i in range(n)]


class StubFetcher:
    """Reemplaza a LinkFetcher: resultado por URL (default OK), con retardo y/o muerte opcional."""

    def __init__(self, results=None, *, default=OK, delay=0.0, die_after=None):
        self.cfg = type("C", (), {"domain_concurrency": 1})()
        self.results, self.default, self.delay, self.die_after = results or {}, default, delay, die_after
        self.calls = 0

    async def check(self, url):
        self.calls += 1
        if self.die_after is not None and self.calls > self.die_after:
            raise RuntimeError("el proceso murio a mitad del barrido")
        if self.delay:
            await asyncio.sleep(self.delay)
        res = self.results.get(url, self.default)
        return Verdict(res, res), Fetch(200 if res == OK else 404, url, body="x" * 1000)

    async def aclose(self):
        pass


class FakeDB:
    def __init__(self, items, *, mso_fails=False):
        self.queue = items
        self.prev = {}
        self.saved, self.seen_ok, self.auto_retire_calls = {}, [], 0
        self.mso_fails = mso_fails

    def install(self, monkeypatch):
        from api.services import link_review

        async def fq(conn, sources, limit, older): return self.queue
        async def lp(conn, urls_): return self.prev
        async def lu(conn, url, fuente, compute):
            st = compute(self.prev.get(url))
            self.saved[url] = st
            return st
        async def mso(conn, fuente, urls_):
            if self.mso_fails:
                raise RuntimeError("db down")
            self.seen_ok.extend(urls_)
        async def auto(conn, braked=()):
            self.auto_retire_calls += 1
            return 0
        async def digest(conn, **k):
            self.digest_args = k
            return {"sent": False}

        monkeypatch.setattr(store, "fetch_queue", fq)
        monkeypatch.setattr(store, "load_prev", lp)
        monkeypatch.setattr(store, "locked_update", lu)
        monkeypatch.setattr(store, "mark_seen_ok", mso)
        monkeypatch.setattr(link_review, "auto_retire", auto)
        monkeypatch.setattr(link_review, "maybe_send_digest", digest)
        monkeypatch.setattr(runner, "send_alert", lambda *a, **k: None)


def item(url, pending=False):
    return {"url": url, "fuente": "metrocuadrado", "priority": 0, "pending": pending}


# ── 1) se guarda por lotes: un corte a mitad del barrido ya no pierde todo ───────────────
async def test_batches_are_saved_as_they_complete(monkeypatch):
    us = urls(25)
    db = FakeDB([item(u) for u in us]); db.install(monkeypatch)
    fetcher = StubFetcher(die_after=15)               # el proceso "muere" en la request 16
    with pytest.raises(RuntimeError):
        await runner.run(object(), cfg(batch_size=10), limit=100, fetcher=fetcher)
    assert len(db.saved) == 10                        # el primer lote (10) ya estaba guardado
    assert set(db.saved) == set(us[:10])


# ── 2) tope de tiempo: deja de lanzar requests, guarda, sale en 0 ───────────────────────
async def test_time_budget_stops_dispatch_saves_everything_and_exits_zero(monkeypatch):
    us = urls(200)
    db = FakeDB([item(u) for u in us]); db.install(monkeypatch)
    fetcher = StubFetcher(delay=0.02)
    rep = await runner.run(object(), cfg(max_runtime_s=0.15, batch_size=1000), limit=1000, fetcher=fetcher)
    assert rep.truncated is True
    assert 1 <= rep.processed < rep.queued == 200
    assert len(db.saved) == rep.checked == rep.processed      # lo alcanzado quedo guardado, nada a medias
    assert fetcher.calls == rep.processed                      # no se lanzo nada despues del tope
    assert rep.exit_code == 0 and db.auto_retire_calls == 1    # termina "bien" y sigue con auto_retire/digest


async def test_no_budget_means_full_sweep_and_not_truncated(monkeypatch):
    us = urls(30)
    db = FakeDB([item(u) for u in us]); db.install(monkeypatch)
    rep = await runner.run(object(), cfg(), limit=100, fetcher=StubFetcher())
    assert rep.truncated is False and rep.processed == rep.queued == len(db.saved) == 30


# ── 3) el freno de mass-gone sigue protegiendo ──────────────────────────────────────────
async def test_pending_review_rows_do_not_arm_the_brake(monkeypatch):
    """Las filas pending_review van primero en la cola y ya eran 'gone': no son señal de cambio de layout."""
    pend, vivas = urls(150, "p"), urls(150, "v")
    db = FakeDB([item(u, pending=True) for u in pend] + [item(u) for u in vivas]); db.install(monkeypatch)
    fetcher = StubFetcher({u: GONE for u in pend})
    rep = await runner.run(object(), cfg(batch_size=50), limit=1000, fetcher=fetcher)
    assert rep.braked_sources == [] and rep.alerts == [] and rep.exit_code == 0
    assert all(db.saved[u]["consecutive_gone"] == 1 for u in pend)     # la evidencia de retiro se refresca


async def test_canary_arms_the_brake_before_pending_rows_are_saved(monkeypatch):
    """Cambio de layout el dia de la corrida: todo parece 'gone'. Las pending NO deben sumar strike."""
    pend, vivas = urls(150, "p"), urls(150, "v")
    db = FakeDB([item(u, pending=True) for u in pend] + [item(u) for u in vivas]); db.install(monkeypatch)
    fetcher = StubFetcher(default=GONE)
    rep = await runner.run(object(), cfg(batch_size=50), limit=1000, fetcher=fetcher)
    assert rep.braked_sources == ["metrocuadrado"] and rep.exit_code == 2
    assert len(rep.alerts) == 1                                          # una alerta por fuente, no una por lote
    assert rep.candidates == []
    assert all(s["consecutive_gone"] == 0 and s["last_result"] == "gone_suspect" for s in db.saved.values())


async def test_brake_is_sticky_for_the_rest_of_the_run(monkeypatch):
    us = urls(260)
    # el canario (primeras 100) sale 100 % gone; despues solo 2 de 40 por lote (5 %): sin "pegajoso" contarian strike
    results = {u: GONE for u in us[:100]} | {us[105]: GONE, us[190]: GONE}
    db = FakeDB([item(u) for u in us]); db.install(monkeypatch)
    rep = await runner.run(object(), cfg(batch_size=40), limit=1000, fetcher=StubFetcher(results))
    assert rep.braked_sources == ["metrocuadrado"] and len(rep.alerts) == 1
    assert all(db.saved[u]["consecutive_gone"] == 0 for u in us[:100])
    assert db.saved[us[105]]["consecutive_gone"] == 0 and db.saved[us[190]]["consecutive_gone"] == 0


# ── flujo de siempre (antes cubierto solo por test_link_checker.py, que exige respx) ──────────
async def test_dry_run_writes_nothing(monkeypatch):
    us = urls(3)
    db = FakeDB([item(u) for u in us]); db.install(monkeypatch)
    rep = await runner.run(object(), cfg(), dry_run=True, fetcher=StubFetcher(default=GONE))
    assert db.saved == {} and db.seen_ok == [] and db.auto_retire_calls == 0
    assert rep.checked == 3


async def test_two_runs_make_a_review_candidate_but_never_deactivate(monkeypatch):
    us = urls(30)
    db = FakeDB([item(u) for u in us]); db.install(monkeypatch)
    rep1 = await runner.run(object(), cfg(), now=NOW, fetcher=StubFetcher({us[0]: GONE}))
    assert rep1.candidates == [] and rep1.exit_code == 0
    db.prev = dict(db.saved)                                   # estado persistido por la corrida 1
    rep2 = await runner.run(object(), cfg(), now=NOW + timedelta(hours=25), fetcher=StubFetcher({us[0]: GONE}))
    assert rep2.candidates == [("metrocuadrado", us[0])]
    assert db.saved[us[0]]["url_status"] == "pending_review"   # espera decision humana; nada se desactiva


async def test_ok_links_are_mirrored_per_batch(monkeypatch):
    us = urls(25)
    db = FakeDB([item(u) for u in us]); db.install(monkeypatch)
    await runner.run(object(), cfg(batch_size=10), limit=100, fetcher=StubFetcher())
    assert sorted(db.seen_ok) == sorted(us)


# ── 4) si la BD falla, el barrido se detiene en vez de gastar horas sin poder guardar ──────
async def test_failed_batch_stops_the_sweep_and_reraises(monkeypatch):
    us = urls(50)
    db = FakeDB([item(u) for u in us], mso_fails=True); db.install(monkeypatch)
    fetcher = StubFetcher()
    with pytest.raises(RuntimeError, match="db down"):
        await runner.run(object(), cfg(batch_size=10), limit=100, fetcher=fetcher)
    assert fetcher.calls == 10                           # no siguio pidiendo paginas a los portales


async def test_gather_without_callback_still_returns_everything_and_drops_bodies():
    out = await runner._gather_results(StubFetcher(), [item(u) for u in urls(3)])
    assert len(out) == 3 and all(f.body is None for _, _, f in out)


# ── 5) configuracion: flags, env y el cron real ─────────────────────────────────────────
def test_cli_and_env_accept_runtime_and_batch_size(monkeypatch):
    from scraping.link_checker.__main__ import build_parser
    a = build_parser().parse_args(["--max-runtime", "330m", "--batch-size", "500"])
    assert a.max_runtime == timedelta(minutes=330) and a.batch_size == 500
    monkeypatch.setenv("LINK_CHECK_MAX_RUNTIME_S", "120")
    monkeypatch.setenv("LINK_CHECK_BATCH_SIZE", "250")
    s = Settings()
    assert s.max_runtime_s == 120.0 and s.batch_size == 250


def test_cron_link_check_budget_fits_inside_the_job_timeout():
    """El tope debe ser menor que JOB_TIMEOUT_S (6 h) con margen para auto_retire + digest; si no, el wrapper
    vuelve a matar el barrido (exit 124) y la consola muestra 'falló' todos los días."""
    cron = (ROOT / "Dockerfile.cron").read_text(encoding="utf-8")
    linea = next(l for l in cron.splitlines() if "run_job.py link_check " in l)
    m = re.search(r"--max-runtime (\d+)m", linea)
    assert m, "la linea de cron de link_check debe llevar --max-runtime"
    assert int(m.group(1)) * 60 <= 21600 - 15 * 60


def test_fetch_queue_exposes_pending_flag():
    import inspect
    assert "SELECT url, fuente, priority, pending FROM" in inspect.getsource(store.fetch_queue)
