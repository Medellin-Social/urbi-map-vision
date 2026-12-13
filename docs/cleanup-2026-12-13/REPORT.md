# Cleanup and optimization, 2026-12-13

**Branch:** `cleanup/optimizacion-2026-12-13`, 18 commits on top of gh/DEV `2623155`, plus this report.
**Bundle:** `/srv/medellin-social/cleanup-2026-12-13.bundle`.
**Not pushed. Not deployed.**

**Final gate (re-run independently):** pytest 583 passed, 3 skipped, with GHL variables unset; vitest 338/338; `tsc` 0 errors; one alembic head (0179); `alembic upgrade head` OK on a restored copy of prod.

## Headline numbers

| What | Before | After |
|---|---|---|
| pytest | 568 passing, 1 failing | 583 passing |
| vitest | 314 passing, 3 failing | 338 passing |
| eslint errors | 19 | 0 |
| Hourly listings cache refresh | 61–63 s, 2 full scans per raw table | 0 s and 0 scans when sources are unchanged |
| API cold start | ~80 s | ~2 s |
| `/stats/ciudad` (home page) | 114 ms | 6 ms |
| "Gone links" filter in `/listings` and `/viewport` | 41 ms (seq scan, 234k rows) | 8 ms (index scan) |
| Entry JS chunk | 830.5 KB (262.6 KB gzip) | 746.7 KB (238.5 KB gzip) |
| `realtor/dashboard.tsx` | 4,784 lines | 952 |
| `ListingDrawer.tsx` | 2,675 lines | 1,058 |
| `MapFilterBar.tsx` | 2,278 lines | 1,520 |
| `api/routers/listings.py` | 3,330 lines | 2,606 |

`/listings` and `/viewport` total times did not change (~620 ms and ~940 ms). Their cost is sorting ~40k rows, not reading them.

## Task 1: both zone products on the website

- **New endpoint** `GET /api/v1/zonas/productos` (`api/services/zona_productos.py`). It caches for 5 minutes and is limited to 60 requests/min. It reads only existing sources:
  - Exclusive sponsorship (COP): `zona_sponsor_service.precio_para_nivel`, applied to the levels in `analytics.zonas_nivel_precio`.
  - Preferred (USD): `realtor_preferido_precio` rows where `es_ejemplo = FALSE` and the currency is USD. Slot counts come from `realtor_preferido_service.CAPACIDAD`.
- **New component** `src/components/planes/ZonaProductos.tsx`: two named cards, each with a currency badge, a one-line explanation of how it differs, the slot count, and "Consúltanos" when a price is missing.
- **Where it shows:** `/planes` (new `#zonas` section and a new FAQ entry; the page is now in Spanish), `/planes/featured-realtor`, and Panel › Cuenta › Mis zonas.
- **Prices shown (per month, both sources store monthly prices):**
  - Exclusive: barrio $120.000–$400.000 COP; comuna $600.000–$2.000.000 COP.
  - Preferred: barrio $750–$1.500 USD; comuna $1.495–$4.995 USD.
- **Known gap:** the per-zone picker on `/planes/featured-realtor` still shows estimated (`es_ejemplo`) prices for individual zones. This was already true before this branch.

## Task 2: cleanup

**Deleted, each proven unused:**
- `src/routes/solicitudes.tsx`: nothing in the app links to it, and it returned 403 to every realtor. The only link to it is in an email that is never sent, because it goes out only for the legacy `agentes` table, which is empty and has no code writing to it.
- `AgentCard.tsx` and `PopupPriceHistory.tsx`: 0 imports.
- 22 unused `API_ENDPOINTS` keys.

**Splits:** dashboard (one file per tab), ListingDrawer, MapFilterBar, and the agent directory out of `listings.py`. They were checked three ways: every code line of the original appears in a new file, the OpenAPI path list is identical, and responses are byte-identical.

**Lint:**
- Fixed a rules-of-hooks bug in the agency dashboard.
- The swallowed exception in `embajador_service` now logs a warning.

**CI:** now runs `tsc`, eslint and `tests/`. The pip install has not been tested in a clean CI environment.

**Not done:** FloatingPanel and publicar were not split. There is no repo-wide prettier commit, because it would conflict with every open branch.

## Task 3: optimization

1. **Cache rebuild:** it now skips when the source tables haven't changed. The fingerprint includes each table's filenode and the time stats were last reset, so a TRUNCATE or a stats reset still triggers a rebuild.
2. **Migration 0179:** two indexes, built `CONCURRENTLY`, with a retry if a build is left invalid.
   - `idx_fc_fecha_scraping`: ~110 ms → ~0.4 ms.
   - Partial index `ix_llh_gone`: 41 ms → 8 ms.
3. **Bundle:** shared components moved out of route files, which removed 84 KB from the entry chunk.

## Drop candidates (not done; decide later)

**Redundant indexes:**
- `raw.listings_metrocuadrado.idx_mq_url` (20 MB)
- Three on `raw.catastro_medellin` (about 29 MB in total)
- 16 small ones that duplicate a unique constraint

The usage counts come from a freshly restored database, so they reset at the restore. Confirm `idx_scan` in prod over at least 30 days before dropping anything.

**Empty tables:**
- 83 of 172 tables in the main schemas are empty.
- 3 have no code references: `contactos_agente`, `ghl_account_mapping`, `zona_rotacion_cursor`.
- The legacy `agentes` flow should be retired as one group.

**Full lists:** `/srv/medellin-social/cleanup-logs/`.

## Codex review

Codex found 1 high, 5 medium and 3 low issues. All were fixed except one medium, which was rejected with a reason (the `/solicitudes` email link above). Details: `codex-review.md`.

## Needs Israel or Talal

1. Push the bundle and open a PR to DEV. Verify in DEV, then merge to main.
2. Set `GHL_ZONA_CHECKOUT_URL` (`_BARRIO` / `_COMUNA`) in Railway. Without it, buying an exclusive zone returns 403. The panel now shows a plain message instead of an error.
3. Decide whether the old $299 "Featured Realtor" card stays on `/planes`. It is a third product next to the two zone products.
4. Realtors can't edit their profile or visit hours: `PerfilTab` and `DisponibilidadTab` have been unreachable since `d36f192`. The code was kept, not deleted.
5. Decide whether to retire the legacy `agentes` flow and whether to drop the candidates above.
6. Drop the `social_cleanup` database on the VPS when it's no longer needed.
