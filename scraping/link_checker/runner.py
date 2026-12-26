"""Batch driver: queue -> fetch -> brake -> persist, in BATCHES.

The sweep takes hours (each portal is paced at >= `domain_delay` s between requests, so ~3 600 requests
per hour per domain no matter the concurrency). Persisting only at the end meant that anything that
ended the process early (the job wrapper's timeout, a redeploy, an OOM) threw away EVERYTHING fetched
so far: listing_link_health went 17 days without a single write. Now:

* results are persisted per batch (`Settings.batch_size`), each batch passing through the mass-gone brake;
* `Settings.max_runtime_s` stops the sweep gracefully (no new requests, in-flight ones finish, everything
  is saved, exit 0) before the wrapper's hard timeout — whatever was not reached stays first in line;
* a small canary of NON-pending rows per source is fetched and judged first (see `_split_canary`).
"""
from __future__ import annotations

import asyncio
import logging
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

from . import store
from .alerts import send_alert
from .classify import BLOCKED, ERROR, GONE, OK, REDIRECTED
from .config import Markers, Settings
from .fetcher import LinkFetcher
from .state import SUSPECT, next_state

log = logging.getLogger("link_checker")

CANARY_PER_SOURCE = 100   # non-pending rows per source judged by the brake before anything else is saved


@dataclass
class RunReport:
    checked: int = 0
    per_source: dict = field(default_factory=lambda: defaultdict(Counter))
    candidates: list = field(default_factory=list)     # new pending_review (human review), NOT deactivated
    auto_retired: int = 0
    digest: dict = field(default_factory=dict)
    reactivated: list = field(default_factory=list)
    braked_sources: list = field(default_factory=list)
    alerts: list = field(default_factory=list)
    skipped: int = 0
    dry_run: bool = False
    queued: int = 0          # rows taken from the queue
    processed: int = 0       # rows fetched AND persisted (queued - processed = left for the next run)
    truncated: bool = False  # the time budget ended the sweep before the queue was empty

    @property
    def exit_code(self) -> int:
        return 2 if self.alerts else 0

    def log_counts(self):
        for src, c in sorted(self.per_source.items()):
            log.info("link-health source=%s %s", src, " ".join(f"{k}={v}" for k, v in sorted(c.items())))
        if self.truncated:
            log.info("link-health: time budget reached, processed=%d of %d queued "
                     "(the rest stays first in line for the next run)", self.processed, self.queued)
        log.info("link-health total checked=%d skipped=%d new_review_candidates=%d auto_retired=%d reactivated=%d dry_run=%s",
                 self.checked, self.skipped, len(self.candidates), self.auto_retired, len(self.reactivated), self.dry_run)


async def _gather_results(fetcher: LinkFetcher, items: list[dict], *, on_batch=None, batch_size: int = 0,
                          deadline: float | None = None) -> list[tuple[dict, str, object]]:
    """Fetch `items`. One worker group per domain keeps ordering polite; across domains everything runs in parallel.

    Without `on_batch` every result is returned (the old whole-run behaviour). With it, results are handed to
    `await on_batch(batch)` every `batch_size` results (and once at the end) and the returned list is empty,
    so memory stays bounded. `deadline` is a `time.monotonic()` instant: past it no NEW request is started.
    If `on_batch` raises (e.g. the DB went away) every worker stops and the error is re-raised, instead of
    spending hours fetching results nobody can save."""
    by_domain: dict[str, list[dict]] = defaultdict(list)
    for it in items:
        by_domain[(urlparse(it["url"]).hostname or "").lower()].append(it)
    out: list = []
    lock = asyncio.Lock()
    stop = asyncio.Event()
    failure: list[BaseException] = []

    async def flush(final: bool = False):
        if on_batch is None:
            return
        # a flush already running is enough: the others keep fetching and will flush on a later result
        if not final and (len(out) < batch_size or lock.locked()):
            return
        async with lock:
            if not out:
                return
            batch = out[:]
            del out[:]
            try:
                await on_batch(batch)
            except Exception as e:   # noqa: BLE001 - re-raised below, after the workers wound down
                failure.append(e)
                stop.set()

    async def work(group):
        for it in group:
            if stop.is_set() or (deadline is not None and time.monotonic() >= deadline):
                return
            v, f = await fetcher.check(it["url"])
            f.body = None   # classify already consumed the body; dropping it keeps the results list tiny
                            # (retaining ~N HTML bodies in RAM was the OOM/SIGKILL at high --limit)
            out.append((it, v, f))
            await flush()

    # concurrency within a domain comes from the pacer; spawn `domain_concurrency` workers per domain
    tasks = []
    n = max(1, fetcher.cfg.domain_concurrency)
    for group in by_domain.values():
        for i in range(n):
            tasks.append(work(group[i::n]))
    await asyncio.gather(*tasks)
    if not failure:
        await flush(final=True)
    if failure:
        raise failure[0]
    return out


def _split_canary(queue: list[dict], per_source: int = CANARY_PER_SOURCE) -> tuple[list[dict], list[dict]]:
    """Queue head = pending_review rows: known-gone links re-checked every run so their evidence stays fresh.
    They say nothing about a portal layout change (they look gone either way), so no batch made of them
    can arm the mass-gone brake. We therefore fetch and judge a small canary of the first NON-pending
    rows of each source before anything else is saved; its verdict stays armed for the whole run."""
    taken: Counter = Counter()
    canary: list[dict] = []
    rest: list[dict] = []
    for it in queue:
        src = it["fuente"]
        if not it.get("pending") and taken[src] < per_source:
            taken[src] += 1
            canary.append(it)
        else:
            rest.append(it)
    return canary, rest


async def run(conn, cfg: Settings, *, sources: list[str] | None = None, limit: int = 500,
              older_than: timedelta = timedelta(hours=24), dry_run: bool = False,
              fetcher: LinkFetcher | None = None, markers: Markers | None = None,
              now: datetime | None = None, sender=None) -> RunReport:
    started = time.monotonic()
    markers = markers or Markers()
    sources = sources or store.DEFAULT_SOURCES
    rep = RunReport(dry_run=dry_run)
    queue = await store.fetch_queue(conn, sources, limit, older_than)
    if not queue:
        log.info("link-health: queue empty")
        if not dry_run:       # still deliver reminders / auto-retire for already pending candidates
            from api.services import link_review
            rep.auto_retired = await link_review.auto_retire(conn)
            rep.digest = await link_review.maybe_send_digest(conn, sender=sender, braked=[], alerts=[])
        return rep
    rep.queued = len(queue)
    max_runtime = cfg.max_runtime_s or 0.0
    deadline = started + max_runtime if max_runtime > 0 else None

    braked_all: set[str] = set()     # sticky: a source braked by one batch stays braked for the rest of the run
    alerted: set[str] = set()

    def raise_alert(key: str, msg: str) -> None:
        if key in alerted:
            return
        alerted.add(key)
        rep.alerts.append(msg)
        send_alert(msg, cfg.alert_webhook if not dry_run else "")

    async def persist(raw: list) -> None:
        batch_now = now or datetime.now(timezone.utc)
        # -- mass-gone brake (per source), decided on this batch's sample BEFORE anything of it is written.
        #    pending_review rows are left out of the sample (known-gone, they'd look like a layout change).
        tally: dict[str, Counter] = defaultdict(Counter)
        for it, v, _ in raw:
            if v.result != "skipped" and not it.get("pending"):
                tally[it["fuente"]][v.result] += 1
        for src, c in tally.items():
            n = sum(c.values())
            if n >= cfg.brake_min_sample:
                if c[GONE] * 100.0 / n > cfg.max_gone_pct:
                    braked_all.add(src)
                    raise_alert(f"gone:{src}",
                                f"{src}: {c[GONE]}/{n} ({c[GONE]*100.0/n:.0f}%) checked links look gone in ONE batch "
                                f"(> {cfg.max_gone_pct:.0f}%): likely portal layout change or block, NOT mass delisting. "
                                "Nothing proposed for review for this source.")
                if c[BLOCKED] * 100.0 / n > cfg.max_blocked_pct:
                    raise_alert(f"blocked:{src}",
                                f"{src}: {c[BLOCKED]}/{n} requests blocked (403/429/captcha); reduce rate or check UA/IP.")
        rep.braked_sources = sorted(braked_all)

        prev = await store.load_prev(conn, [it["url"] for it, _, _ in raw]) if dry_run else {}
        ok_urls: dict[str, list[str]] = defaultdict(list)
        for it, v, f in raw:
            if v.result == "skipped":
                rep.skipped += 1
                continue
            src, url = it["fuente"], it["url"]
            result = SUSPECT if (v.result == GONE and src in braked_all) else v.result
            rep.checked += 1
            rep.per_source[src][result] += 1
            def compute(p, _r=result, _f=f, _v=v, _u=url):
                return next_state(p, _r, now=batch_now, cfg=cfg, http_status=_f.status,
                                  final_url=_f.final_url if _f.final_url != _u else None, error=_v.reason if _v.result != OK else None)
            log.debug("%s %s -> %s (%s)", src, url, result, v.reason)
            if dry_run:
                st = compute(prev.get(url))
                if st["confirmed_gone_now"]:
                    rep.candidates.append((src, url))      # would-be review candidate
                continue
            # fresh row under lock: never overwrite a Keep/Retire that landed while this run was fetching.
            # one bad URL must never abort the whole batch (it would skip auto_retire below) — log and move on.
            try:
                st = await store.locked_update(conn, url, src, compute)
                if st["confirmed_gone_now"]:
                    rep.candidates.append((src, url))      # link hidden via status; listing stays ACTIVE until a human approves
                elif st["recovered"]:
                    if await store.reactivate_listing(conn, src, url):
                        rep.reactivated.append((src, url))
            except Exception:
                log.exception("link-health: persist failed for %s %s (skipped)", src, url)
                continue
            if result in (OK, REDIRECTED):
                ok_urls[src].append(url)
        if not dry_run:
            for src, urls in ok_urls.items():
                await store.mark_seen_ok(conn, src, urls)
        rep.processed += len(raw)
        log.info("link-health batch saved: processed=%d of %d queued", rep.processed, rep.queued)

    own = fetcher is None
    fetcher = fetcher or LinkFetcher(cfg, markers)
    canary, rest = _split_canary(queue)
    try:
        for chunk in (canary, rest):
            if chunk:
                await _gather_results(fetcher, chunk, on_batch=persist, batch_size=max(1, cfg.batch_size),
                                      deadline=deadline)
    finally:
        if own:
            await fetcher.aclose()
    rep.truncated = rep.processed < rep.queued

    if not dry_run:
        from api.services import link_review
        rep.auto_retired = await link_review.auto_retire(conn, rep.braked_sources)     # no-op unless LINK_AUTO_RETIRE_AFTER_DAYS > 0
        rep.digest = await link_review.maybe_send_digest(conn, sender=sender, braked=rep.braked_sources, alerts=rep.alerts)
        log.info("review digest: %s", rep.digest)
    rep.log_counts()   # AFTER auto_retire so auto_retired reflects the real count (was logged as 0 pre-retire)
    return rep
