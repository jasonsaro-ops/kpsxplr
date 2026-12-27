# Deploy KPSXPLR (GitHub Pages + Cloudflare Worker)

**Suggested repo name:** `kpsxplr`  
Example Pages URL: `https://jasonsaro-ops.github.io/kpsxplr/`  
Example Worker URL: `https://kpsxplr.<your-subdomain>.workers.dev`

---

## A. Create the GitHub repo

1. Go to GitHub → **New repository**
2. Name: **`kpsxplr`**
3. Public (or private if you prefer)
4. **Do not** initialize with README if you will upload the zip contents
5. Create repository
6. Upload the zip:
   - **Add file → Upload files** → drop all files from the zip  
   - Or: unzip locally, `git init`, remote add, push to `main`
7. **Settings → Pages**
   - Source: **Deploy from a branch**
   - Branch: `main` / `/ (root)`
   - Save — wait ~1 minute for the site URL

---

## B. Create the Cloudflare Worker

### Option 1 — GitHub Actions (recommended)

1. Cloudflare account (free): https://dash.cloudflare.com/sign-up  
2. **My Profile → API Tokens → Create Token**  
   - Use template: **Edit Cloudflare Workers**  
   - Create → copy token (once)
3. Cloudflare dashboard → **Workers & Pages** → copy **Account ID** (right sidebar)
4. In GitHub repo **Settings → Secrets and variables → Actions**:
   - `CLOUDFLARE_API_TOKEN` = the token
   - `CLOUDFLARE_ACCOUNT_ID` = the account ID
5. Edit `wrangler.toml` in the repo:
   ```toml
   name = "kpsxplr"
   main = "worker/src/index.js"
   compatibility_date = "2025-01-01"

   [vars]
   ALLOWED_ORIGIN = "https://jasonsaro-ops.github.io"
   ```
   (Use your actual Pages origin; no trailing slash. For project Pages  
   `https://USER.github.io/kpsxplr` the browser origin is still `https://USER.github.io`.)
6. Push to `main`. Workflow `.github/workflows/deploy-worker.yml` deploys the Worker.
7. In Cloudflare → Workers & Pages → open `kpsxplr` → copy `*.workers.dev` URL.

### Option 2 — Cloudflare dashboard (manual)

1. Workers & Pages → **Create → Create Worker**
2. Name: `kpsxplr`
3. Paste contents of `worker/src/index.js` into the editor (or use Wrangler CLI)
4. Settings → Variables → add `ALLOWED_ORIGIN` = your Pages origin
5. Deploy → copy Worker URL

### Option 3 — Wrangler CLI

```bash
npm i -g wrangler
cd kpsxplr
wrangler login
wrangler deploy
```

---

## C. Point the dashboard at the Worker

1. Edit `app.js` → find:
   ```js
   worker: {
     baseUrl: ''  // set after deploy, e.g. https://kpsxplr.<subdomain>.workers.dev
   },
   ```
2. Set `baseUrl` to your Worker URL (**no trailing slash**).
3. Commit and push. Pages will update in ~1 minute.

---

## D. Verify

| Check | URL / action |
|-------|----------------|
| Pages site loads | `https://USER.github.io/kpsxplr/` |
| Worker health | `https://kpsxplr.….workers.dev/health` |
| Counties | `…/counties` |
| Montco live | `…/county/montgomery` |
| Chester live | `…/county/chester` |
| York live | `…/county/york` |
| PEMA parsed | `…/pema` |
| PEMA PDF | `…/pema/raw` |
| Power outages | `…/overlay/power` |

On the map you should see:

- Statewide PA with county outlines  
- Live CAD pins (Montco has geometry; Chester/York list + geocode when possible)  
- PEMA significant events as majors (after Worker is live)  
- County click → zoom + filter  

---

## Notes

- **CORS:** Worker only allows `ALLOWED_ORIGIN`. Mismatch = browser blocks API calls.
- **PEMA:** Reports lag ~1 day; Worker probes the last 14 days of  
  `daily report MMDDYY.pdf` under the official PEMA path.
- **Cameras:** PennDOT stills/streams not included (access denied).
- Side-by-side with MONTCOXPLR: keep Montco zoomed on one monitor; this app stays statewide.

---

## Worker overlay routes (v0.1+)

| Route | Source |
|-------|--------|
| `/overlay/power` | Statewide PEMA-derived county outages (ArcGIS) |
| `/overlay/road` | Montco open-data RCRS road conditions (county only) |
| `/overlay/winter` | Montco winter road conditions |
| `/overlay/planned` / `/overlay/events` | Montco planned events |

Chester/York CAD rows are geocoded server-side so map pins appear without client-side geocoding.


---

## Optional: statewide 511PA traffic events

511PA uses the Infolog platform (same family as 511NY / FL511). Free developer registration:

1. Open https://511pa.com/developers (or https://www.511pa.com/developers)
2. Create an account / request an API key
3. In Cloudflare Worker → Settings → Variables → add secret **`PA511_API_KEY`** = your key  
   (or: `wrangler secret put PA511_API_KEY`)
4. Worker route: `GET /overlay/511` (or `/511/events`) returns a GeoJSON FeatureCollection
5. Dashboard already requests `overlay/511` and maps it through the road-conditions normalizer

Without the key the route returns HTTP 503 with setup instructions (map still works via Montco Waze / road layers).

Official alternate (requires PennDOT RCRS approval you already were denied):  
`https://eventsdata.dot.pa.gov/liveEvents`


---

## Additional live feeds (v0.4)

| Source | Worker route | Notes |
|--------|--------------|-------|
| Lancaster LCWC CAD | `/county/lancaster` | Public RSS → geocoded pins |
| Adams County CAD | `/county/adams` | `incidents.adamscountypa.gov/api/calls` |
| PA Turnpike advisories | `/overlay/turnpike` | Parsed from travel-advisories page |
| 511PA statewide | `/overlay/511` | Needs free key → secret `PA511_API_KEY` |

### Not wired (and why)

| Source | Reason |
|--------|--------|
| `511pa.com/list/events` / `List/Alerts` | CloudFront 403 without session/key; use `/overlay/511` with API key |
| Crimewatch PA incidents | Agency press blotters (not live CAD); no public bulk JSON |
| PSP Public Information Release Reports | Coveo search UI; press releases, not live map pins |

Register 511PA key: https://511pa.com/developers


---

## v0.6 — Speed, Pike, trains

### Load speed
- Map paints **CAD first**; county polygons and heavy scrapers load after
- Overlays split: **fast** (power/road/waze/511/trains) on main refresh; **slow** (Crimewatch/PIRR/Turnpike) after first paint
- PEMA/OOS refresh interval doubled vs CAD
- Worker geocodes county feeds so the browser skips a second geocode pass when multi-county succeeds

### New sources
| Route | Source |
|-------|--------|
| `/county/pike` | Pike County CAD RSS (`webcad.pikepa.org`) |
| `/overlay/trains` | **SEPTA TrainView** + **Amtrak in PA** (Amtraker) |

bash
# optional region id:
```


---

## IPAWS / NWS alerts (v0.7)

| Route | What it is |
|-------|------------|
| `/overlay/nws` (aliases: `/overlay/ipaws`, `/overlay/alerts`) | **Live** NWS CAP GeoJSON for PA via `api.weather.gov/alerts/active?area=PA`, plus recent OpenFEMA IPAWS archive points that fall in PA |

### Access reality
- **Weather alerts (NWS)** — free, public, near real-time → wired now
- **Full IPAWS All-Hazards feed** (non-weather WEA/EAS from local authorities) — requires a **FEMA MOA**; email **ipaws@fema.dhs.gov**
- **OpenFEMA `IpawsArchivedAlerts`** — public historical/recent CAP; used as a supplement (not a substitute for the live All-Hazards feed)

UI filter chip: **IPAWS/NWS**


---

## Statewide power outages (v0.8)

| Source | Access | Role |
|--------|--------|------|
| **MassOutage.com** `/api/v1/live/map` | Free, no key | **Primary** — PA county customers-out → `/overlay/power` |
| **PowerOutage.us** API v2 | Key via info@poweroutage.com | Optional — set Worker secret `POWEROUTAGE_API_KEY` |
| PEMA ArcGIS county/muni layers | Token required (as of late 2026) | Not used until public again |
| **PJM** | GridStatus/API | Transmission/equipment outages — **not** residential meters |

Pins are placed at **county centroids** (MassOutage is county-aggregated). Filter chip: **Outage**.


---

## County Alert Center RSS / HTML (v0.10)

CivicPlus **does not** publish a dedicated emergency RSS for most Alert Centers (only general newsflash/news). KPSXPLR scrapes:

| County | Source |
|--------|--------|
| Butler | `/AlertCenter.aspx?CID=Emergency-Notifications-4` |
| Cumberland | `/AlertCenter.aspx?CID=Public-Safety-Emergency-Alerts-2` |
| Wayne | `/AlertCenter.aspx` |
| Westmoreland | `/AlertCenter.aspx` |

Plus live CAD RSS already: Montgomery, Lancaster, Pike; HTML CAD: Chester, York; JSON: Adams.

**NWS CAP** remains the statewide coverage for all 67 counties via `/overlay/nws`.

Routes: `/county/butler` … `/overlay/county-alerts`


---

## Nixle Wire (PA) — v0.12

Nixle does **not** publish a free statewide ZIP directory or open RSS for all agencies.

| Method | Access |
|--------|--------|
| `local.nixle.com/{agency}/` HTML | Public — Worker scrapes known PA agencies |
| `rss.nixle.com/pubs/feeds/latest/{agencyId}/` | Requires Everbridge-issued agency ID |
| Text ZIP to **888777** | Resident opt-in only |

**Worker:** `GET /overlay/nixle`  
**Secret (optional):** `NIXLE_AGENCY_IDS=id1,id2` for official RSS  

Seed PA agencies and zips are listed in `nixle-pa-agencies.json` / Worker `NIXLE_PA_AGENCIES`.
