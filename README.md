# Keystone Public Safety XPLR (KPSXPLR)

Statewide Pennsylvania public-safety incident monitor.

**Suggested GitHub repo name:** `kpsxplr`

## Features (v0)

- Statewide PA map (default load) — all 67 counties, click to zoom + filter
- Live CAD: Montgomery, Chester, York (via Cloudflare Worker)
- PEMA daily operations report — auto-discovers latest PDF, extracts significant events, geocodes, plots on map
- Power outage county layer (PEMA-derived public service)
- Same dark ops-console UI lineage as MONTCOXPLR (for side-by-side monitors)

## Quick deploy

See **DEPLOY.md** for full steps. Summary:

1. Create GitHub repo `kpsxplr`, upload this zip / push files
2. Enable GitHub Pages (branch `main` / root)
3. Create Cloudflare Worker (via dashboard or `wrangler` + GitHub Actions)
4. Set `ALLOWED_ORIGIN` in `wrangler.toml` to your Pages URL
5. Set `CONFIG.sources.worker.baseUrl` in `app.js` to the Worker URL
6. Commit + push

## Local files

| File | Role |
|------|------|
| `index.html` | UI shell |
| `app.js` | Map, multi-county merge, PEMA merge, filters |
| `pa-counties.geojson` | 67 PA counties |
| `worker/src/index.js` | CAD relay + PEMA PDF parse + geocode + power |
| `wrangler.toml` | Worker config |
| `DEPLOY.md` | Deploy walkthrough |
