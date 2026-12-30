/* =========================================================================
   KPSXPLR — KEYSTONE PUBLIC SAFETY XPLR
   -------------------------------------------------------------------------
   Statewide Pennsylvania public-safety monitor.

   Default view: full Commonwealth (not locked to Montco).
   Live CAD phase 1: Montgomery, Chester, York (via Worker /county/:id).
   Without Worker: falls back to Montco public CAD endpoints only.
   County polygons from pa-counties.geojson — click to zoom + filter.
   ========================================================================= */

const CONFIG = {
  refreshIntervalMs: 120000,  // 2 minutes — matches user preference; county CAD updates ~5 min
  clockUpdateMs: 1000,
  demoAfterFailedSources: true, // show clearly-labeled demo data if everything fails
  // Fire / EMS / Traffic newer than this stay pinned at the top of the
  // live feed column, newest first. After the window they fall into the
  // normal category-priority list below.
  feedPinMs: 5 * 60 * 1000, // 5 minutes
  // Re-sort the feed (without refetching) so pinned items drop on time.
  feedResortMs: 30 * 1000,
  // If the newest ArcGIS incident is older than this, treat the feed as
  // frozen and fall through to the live RSS CAD feed.
  staleMaxAgeMs: 45 * 60 * 1000, // 45 minutes

  map: {
    center: [40.90, -77.75], // Pennsylvania centroid
    zoom: 7,
    minZoom: 6,
    maxZoom: 18,
    // Full Commonwealth of Pennsylvania
    // [SW lat, SW lon], [NE lat, NE lon]
    maxBounds: [[39.60, -80.70], [42.30, -74.60]],
    maxBoundsViscosity: 0.6,
    // OpenStreetMap raster tiles (full zoom 0–19, no API key).
    // Dark theme is applied via CSS filter on .leaflet-tile-pane in
    // index.html — invert + hue-rotate keeps the map dark at every zoom
    // without depending on a provider that limits max zoom or requires a key.
    // (CARTO watermarks without a key; Esri Dark Gray stops around z16.)
    tileUrl: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    tileSubdomains: 'abc',
    tileAttribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    // Fallback mirror if the primary OSM CDN is blocked/unreachable
    fallbackTileUrl: 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png',
    fallbackTileSubdomains: 'abc',
    fallbackTileAttribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  },

  sources: {
    // Your Cloudflare Worker relay. Set this once it's deployed — see
    // DEPLOY.md. Format: https://<worker-name>.<your-subdomain>.workers.dev
    // (no trailing slash). Leave as '' to skip straight to the public
    // CORS-proxy fallbacks below.
    worker: {
      baseUrl: 'https://kpsxplr.jasonsaro.workers.dev'  // live Worker
    },
  // Multi-county live feeds (Worker routes). Order = poll order.
  liveCounties: ['montgomery', 'chester', 'york', 'lancaster', 'adams', 'pike', 'butler', 'cumberland', 'wayne', 'westmoreland'],
  countiesGeoJson: 'pa-counties.geojson',
  // Approximate zoom when jumping to a county
  countyZoom: 10,


    // Tried in order; first one that returns usable *fresh* geometry wins.
    // #1 — NEW live FeatureServer behind the county's Active Incidents
    //      Map View (gis.montcopa.org). Same schema: type = Fire|EMS|Traffic,
    //      incidenttype = actual nature, location/mun/station/dispatched.
    // #2 — Legacy services1 FeatureServer (often frozen / retired).
    // #3–#5 — Esri Hub snapshot exports — last-resort only.
    arcgisCandidates: [
      'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montgomery_County_Active_CAD_Incidents_View/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson',
      'https://services1.arcgis.com/kOChldNuKsox8qZD/arcgis/rest/services/Montgomery_County_911_Incidents/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&f=geojson',
      'https://hub.arcgis.com/api/v3/datasets/b438c9b5aa684ccc87c6f0058d3ff6f6_0/downloads/data?format=geojson&spatialRefId=4326',
      'https://opendata.arcgis.com/api/v3/datasets/b438c9b5aa684ccc87c6f0058d3ff6f6_0/downloads/data?format=geojson&spatialRefId=4326',
      'https://data-montcopa.opendata.arcgis.com/datasets/montcopa::montgomery-county-911-incidents.geojson'
    ],

    // Live WebCAD RSS — used when ArcGIS is down OR stale. Same data as
    // https://www.montgomerycountypa.gov/departments/department-public-safety/webcad-active-incidents
    // No coordinates; list/stats/ticker only.
    rss: {
      url: 'https://webapp07.montcopa.org/eoc/cadinfo/livecadrss.asp',
      corsProxies: [
        (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
        (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`
      ]
    },

    // WebCAD incident list (HTML) — provides eid↔incidentno mapping used
    // to fetch assigned units for the detail panel.
    incidents: {
      url: 'https://webapp07.montcopa.org/eoc/cadinfo/livecad-incidents.asp',
      corsProxies: [
        (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
        (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`
      ]
    },

    // Assigned units for one incident. Worker builds the query string;
    // public CORS proxies append ?units=1&eid=&num= to the base URL.
    units: {
      url: 'https://webapp07.montcopa.org/eoc/cadinfo/livecad-incidents.asp',
      corsProxies: [
        (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
        (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`
      ]
    },

    oos: {
      url: 'https://webapp07.montcopa.org/eoc/cadinfo/livecad-unitsoos.asp',
      corsProxies: [
        (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
        (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`
      ]
    },

    // County open-data overlays (same feeds as the WebCAD side pages).
    overlays: {
      powerOutages: 'https://gis.montcopa.org/opendata/data/power-outages.geojson',
      roadConditions: 'https://gis.montcopa.org/opendata/data/road-conditions.geojson',
      winterConditions: 'https://gis.montcopa.org/opendata/data/winter-conditions.geojson',
      plannedEvents: 'https://gis.montcopa.org/opendata/data/planned-events.geojson',
      // SEPTA Regional Rail positions (county Train View)
      trains: 'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montco_SEPTA_Regional_Rail_View/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson',
      // Waze for Cities (county Waze Traffic map) — alerts (0) + jams (1)
      wazeAlerts: 'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montgomery_County_Waze_Alerts/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson',
      wazeJams: 'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montgomery_County_Waze_Alerts/FeatureServer/1/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson'
    }
  }
};

// Category keyword → class map. Montco CAD "content"/type text looks like
// "FIRE SPECIAL SERVICE", "EMS - MEDICAL", "VEHICLE ACCIDENT", etc. This
// scans whatever text fields exist rather than depending on one field name.
const CATEGORY_RULES = [
  { cat: 'fire',    test: /\bfire\b|\bfd\b|smoke|structure\s*fire|brush\s*fire|explosion/i },
  { cat: 'traffic', test: /traffic|\bmva\b|vehicle accident|collision|crash|road|highway|disabled veh/i },
  { cat: 'ems',     test: /\bems\b|medical|ambulance|rescue|cardiac|respiratory|fall victim|overdose|injury/i }
];

const COLORS = {
  fire: '#ff4438',
  ems: '#2f8fff',
  traffic: '#f5c142',
  outage: '#ff6b00',
  road511: '#c44dff',
  winter: '#7ec8ff',
  planned: '#ff4d9a',
  train: '#00f0c8',   // standout teal for regional rail
  waze: '#b8ff2e',    // lime — contrasts with CAD/outage/511 colors
  other: '#9c7cf0'
};

// County-style outage severity fills (None / Minor / Moderate / Major / Severe)
const OUTAGE_SEVERITY_COLORS = {
  none: '#c5cdd6',
  minor: '#f7e08a',
  moderate: '#f0b429',
  major: '#e67e22',
  severe: '#c0392b'
};

// ---------------------------------------------------------------------
// STATE
// ---------------------------------------------------------------------
const state = {
  incidents: [],       // normalized incident objects currently displayed
  markers: new Map(),  // id -> Leaflet marker
  activeFilter: 'all',
  alertsSort: 'date-desc',
  alertsAgeDays: 7,
  alertsAgency: 'all',
  selectedAlertId: null,
  unitStatusFilter: 'all',   // unit status: all | enroute | arrived | dispatched | other
  selectedId: null,
  sourceStatus: { arcgis: 'connecting', rss: 'connecting', oos: 'connecting' },
  activeIncidentSource: null, // 'arcgis' | 'rss' | 'demo' | null
  isDemo: false,
  map: null,
  oosUnits: [],
  audioEnabled: false,
  knownIncidentIds: new Set(), // ids seen as of the last non-demo refresh
  hasBaseline: false,          // true once we've established a starting set to diff against
  // incident number (e.g. E2671198) → { eid, num } from WebCAD list HTML
  incidentEidByNum: new Map(),
  // incident number → { units: [...], fetchedAt, status: 'loading'|'ok'|'empty'|'error' }
  unitsCache: new Map(),
  // Feed card currently expanded to show assigned units (toggle on click)
  expandedId: null,
  // Leaflet layer group for polygon/line overlays (outages, winter roads)
  overlayLayer: null,
  // address|muni → {lat,lon} | null (Photon geocode cache)
  geocodeCache: new Map(),
  // Optional map layers (fetched always; visibility controlled here)
  layerToggles: {
    waze: false   // Waze traffic alerts — OFF by default
  },
  // Cached Waze items so toggling on doesn't require a full refresh
  wazeItems: [],
  // Statewide multi-county
  activeCounty: 'all',          // 'all' | montgomery | chester | york | ...
  countyLayer: null,            // L.geoJSON layer
  countyLayersById: new Map(),  // id -> Leaflet layer
  liveCountyStatus: {}          // id -> 'live'|'down'|'unknown'
};

// ---------------------------------------------------------------------
// BOOT
// ---------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  initLayerToggles();
  initMap();
  initCountyFilterBar();
  initClock();
  initFilters();
  initResetView();
  initAudioToggle();
  initCrestRefresh();
  initAlertModal();
  initAlertsToolbar();
  // Fast path: paint CAD immediately; polygons + heavy overlays load in parallel
  refreshAll();
  loadCountyPolygons().catch((e) => console.warn('[kpsxplr] counties geojson', e));
  refreshOos();
  setInterval(refreshAll, CONFIG.refreshIntervalMs);
  // PEMA/OOS less often than CAD
  setInterval(refreshOos, Math.max(CONFIG.refreshIntervalMs * 2, 180000));
  setInterval(resortFeedList, CONFIG.feedResortMs || 30000);

  // Re-render OOS when crossing the half-monitor ↔ full-screen breakpoint so
  // the list switches between horizontal marquee and vertical scroll.
  let wasHalf = isHalfMonitorMode();
  window.addEventListener('resize', () => {
    const nowHalf = isHalfMonitorMode();
    if (nowHalf !== wasHalf) {
      wasHalf = nowHalf;
      renderOosList();
    }
  });
});

// ---------------------------------------------------------------------
// RESET VIEW
// ---------------------------------------------------------------------
function initResetView() {
  const btn = document.getElementById('reset-view-btn');
  if (!btn) return;
  btn.addEventListener('click', resetMapView);
}

function resetMapView() {
  state.selectedId = null;
  state.expandedId = null;
  document.querySelectorAll('.incident-card').forEach((c) => {
    c.classList.remove('selected', 'expanded');
  });
  document.querySelectorAll('.incident-card .card-units').forEach((el) => {
    el.hidden = true;
  });
  document.querySelectorAll('.incident-card .expand-hint').forEach((el) => {
    el.textContent = '▼ Units / zoom';
  });
  state.map.closePopup();
  setActiveCounty('all', { fly: true });
  const list = document.getElementById('feed-list');
  if (list) list.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------------
// AUDIO ALERTS
// Synthesized with the Web Audio API (no audio files to host) — three
// distinct chimes so Fire, EMS, and Traffic are recognizable by ear
// without looking at the screen.
// ---------------------------------------------------------------------
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

// Schedules a single tone: quick fade in, hold, fade out (avoids the
// clicking pop a hard on/off would cause).
function scheduleTone(freq, startTime, duration, waveType, peakGain) {
  const ctx = getAudioCtx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = waveType;
  osc.frequency.setValueAtTime(freq, startTime);
  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.02);
  gain.gain.linearRampToValueAtTime(0, startTime + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

// FIRE — urgent alternating two-tone wail (sawtooth, higher edge)
function playFireTone() {
  const ctx = getAudioCtx();
  const now = ctx.currentTime;
  [880, 660, 880, 660].forEach((freq, i) => {
    scheduleTone(freq, now + i * 0.15, 0.14, 'sawtooth', 0.2);
  });
}

// EMS — calm rising two-note chime (sine, gentle)
function playEmsTone() {
  const ctx = getAudioCtx();
  const now = ctx.currentTime;
  scheduleTone(523.25, now, 0.32, 'sine', 0.2);       // C5
  scheduleTone(784.0, now + 0.28, 0.4, 'sine', 0.2);   // G5
}

// TRAFFIC — short flat double-beep (triangle, neutral)
function playTrafficTone() {
  const ctx = getAudioCtx();
  const now = ctx.currentTime;
  scheduleTone(440, now, 0.1, 'triangle', 0.2);
  scheduleTone(440, now + 0.17, 0.1, 'triangle', 0.2);
}

// Soft refresh ping — short rising blip (used by the crest radar click)
function playRefreshTone() {
  const ctx = getAudioCtx();
  const now = ctx.currentTime;
  scheduleTone(660, now, 0.08, 'sine', 0.12);
  scheduleTone(990, now + 0.09, 0.12, 'sine', 0.1);
}

const CATEGORY_TONES = { fire: playFireTone, ems: playEmsTone, traffic: playTrafficTone };

// Plays one chime per category that has a new arrival, staggered so
// simultaneous fire+EMS+traffic dispatches don't blur into noise.
function playAlertsForCategories(categorySet) {
  let delay = 0;
  ['fire', 'ems', 'traffic'].forEach((cat) => {
    if (!categorySet.has(cat)) return;
    setTimeout(() => CATEGORY_TONES[cat](), delay);
    delay += 850;
  });
}

// Compares this refresh's incident IDs against the last known set. The
// very first real (non-demo) load just establishes the baseline —
// otherwise every incident already active when you open the page would
// trigger an alert.
function detectAndAlertNewIncidents(incidents) {
  const currentIds = new Set(incidents.map((i) => i.id));

  if (state.hasBaseline) {
    const newCats = new Set();
    incidents.forEach((i) => {
      if (!state.knownIncidentIds.has(i.id)) newCats.add(i.cat);
    });
    if (newCats.size > 0 && state.audioEnabled) {
      playAlertsForCategories(newCats);
    }
  } else {
    state.hasBaseline = true;
  }

  state.knownIncidentIds = currentIds;
}

function initAudioToggle() {
  const btn = document.getElementById('audio-toggle-btn');
  if (!btn) return;

  let stored = null;
  try { stored = localStorage.getItem('kpsxplr_audio_enabled'); } catch (err) { /* ignore */ }
  state.audioEnabled = stored === 'true';
  updateAudioToggleUI();

  btn.addEventListener('click', () => {
    state.audioEnabled = !state.audioEnabled;
    try { localStorage.setItem('kpsxplr_audio_enabled', String(state.audioEnabled)); } catch (err) { /* ignore */ }

    if (state.audioEnabled) {
      // This click is the required user gesture to unlock audio — use it
      // to both resume the context and give an audible confirmation.
      getAudioCtx();
      playTrafficTone();
    }
    updateAudioToggleUI();
  });
}

function updateAudioToggleUI() {
  const btn = document.getElementById('audio-toggle-btn');
  const lbl = document.getElementById('lbl-audio');
  if (!btn || !lbl) return;
  btn.classList.toggle('on', state.audioEnabled);
  lbl.textContent = state.audioEnabled ? 'ALERT TONES ON' : 'ALERT TONES OFF';
}


// ---------------------------------------------------------------------
// COUNTY POLYGONS + JUMP / FILTER
// ---------------------------------------------------------------------
const COUNTY_NAME_TO_ID = {
  'montgomery': 'montgomery', 'chester': 'chester', 'york': 'york', 'lancaster': 'lancaster', 'adams': 'adams', 'pike': 'pike',
  'bucks': 'bucks', 'lancaster': 'lancaster', 'cumberland': 'cumberland',
  'dauphin': 'dauphin', 'lebanon': 'lebanon', 'adams': 'adams',
  'philadelphia': 'philadelphia', 'delaware': 'delaware', 'berks': 'berks',
  'lehigh': 'lehigh', 'northampton': 'northampton', 'pike': 'pike',
  'indiana': 'indiana'
};

function countyIdFromFeature(props) {
  const name = (props && (props.NAME || props.name || props.county || '')).toString().toLowerCase().trim();
  if (!name) return null;
  const key = name.replace(/\s+county$/i, '').trim();
  return COUNTY_NAME_TO_ID[key] || key.replace(/\s+/g, '');
}

async function loadCountyPolygons() {
  if (!state.map) return;
  try {
    const res = await fetch(CONFIG.countiesGeoJson || 'pa-counties.geojson');
    if (!res.ok) throw new Error('counties geojson ' + res.status);
    const geo = await res.json();

    if (state.countyLayer) {
      state.map.removeLayer(state.countyLayer);
      state.countyLayer = null;
      state.countyLayersById.clear();
    }

    const styleDefault = {
      color: '#3b82f6',
      weight: 1,
      opacity: 0.55,
      fillColor: '#1e3a5f',
      fillOpacity: 0.08
    };
    const styleLive = {
      color: '#35d07f',
      weight: 1.5,
      opacity: 0.75,
      fillColor: '#0f3d2a',
      fillOpacity: 0.12
    };
    const styleActive = {
      color: '#ffb020',
      weight: 2.5,
      opacity: 1,
      fillColor: '#6b4d16',
      fillOpacity: 0.22
    };

    state.countyLayer = L.geoJSON(geo, {
      style: (feat) => {
        const id = countyIdFromFeature(feat.properties);
        if (state.activeCounty && state.activeCounty !== 'all' && id === state.activeCounty) {
          return styleActive;
        }
        if ((CONFIG.liveCounties || []).includes(id)) return styleLive;
        return styleDefault;
      },
      onEachFeature: (feat, layer) => {
        const id = countyIdFromFeature(feat.properties);
        const label = (feat.properties && feat.properties.NAME) || id || 'County';
        if (id) state.countyLayersById.set(id, layer);
        layer.bindTooltip(label + ((CONFIG.liveCounties || []).includes(id) ? ' · LIVE' : ''), {
          sticky: true,
          opacity: 0.9,
          className: 'county-tooltip'
        });
        layer.on('click', () => {
          setActiveCounty(id || 'all', { fly: true });
        });
        layer.on('mouseover', () => {
          if (state.activeCounty === id) return;
          layer.setStyle({ weight: 2, fillOpacity: 0.18 });
        });
        layer.on('mouseout', () => {
          restyleCountyLayers();
        });
      }
    }).addTo(state.map);

    // Keep counties under markers
    if (state.countyLayer.bringToBack) state.countyLayer.bringToBack();
    console.info('[kpsxplr] loaded', geo.features.length, 'PA counties');
  } catch (err) {
    console.warn('[kpsxplr] county polygons failed', err);
  }
}

function restyleCountyLayers() {
  if (!state.countyLayer) return;
  state.countyLayer.eachLayer((layer) => {
    const id = countyIdFromFeature(layer.feature && layer.feature.properties);
    const isActive = state.activeCounty && state.activeCounty !== 'all' && id === state.activeCounty;
    const isLive = (CONFIG.liveCounties || []).includes(id);
    layer.setStyle(
      isActive
        ? { color: '#ffb020', weight: 2.5, opacity: 1, fillColor: '#6b4d16', fillOpacity: 0.22 }
        : isLive
          ? { color: '#35d07f', weight: 1.5, opacity: 0.75, fillColor: '#0f3d2a', fillOpacity: 0.12 }
          : { color: '#3b82f6', weight: 1, opacity: 0.55, fillColor: '#1e3a5f', fillOpacity: 0.08 }
    );
  });
}

function setActiveCounty(id, opts) {
  const fly = !opts || opts.fly !== false;
  state.activeCounty = id || 'all';

  // Chip UI
  document.querySelectorAll('.county-chip').forEach((btn) => {
    const c = btn.getAttribute('data-county');
    btn.classList.toggle('active', c === state.activeCounty);
  });

  restyleCountyLayers();

  if (fly && state.map) {
    if (state.activeCounty === 'all') {
      state.map.flyTo(CONFIG.map.center, CONFIG.map.zoom, { animate: true, duration: 0.85 });
    } else {
      const layer = state.countyLayersById.get(state.activeCounty);
      if (layer && layer.getBounds) {
        state.map.flyToBounds(layer.getBounds().pad(0.08), { maxZoom: CONFIG.countyZoom || 10, duration: 0.85 });
      }
    }
  }

  renderMarkers();
  renderFeedList();
      try { renderAlertsList(); } catch (_) {}

  // Map is half-width inside .map-stage — fix Leaflet size after layout
  requestAnimationFrame(() => {
    try {
      if (state.map) state.map.invalidateSize({ animate: false });
    } catch (_) {}
  });
  renderStats();
}

function initCountyFilterBar() {
  const bar = document.getElementById('county-filter-bar');
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('.county-chip');
    if (!btn) return;
    const id = btn.getAttribute('data-county') || 'all';
    setActiveCounty(id, { fly: true });
  });
}

// ---------------------------------------------------------------------
// MULTI-COUNTY LIVE FETCH (Worker)
// ---------------------------------------------------------------------
function normalizeWorkerIncident(raw, countyId) {
  const cat = (raw.category || raw.type || 'other').toLowerCase();
  let mapped = 'other';
  if (cat === 'fire' || /fire/.test(cat)) mapped = 'fire';
  else if (cat === 'ems' || /ems|medical/.test(cat)) mapped = 'ems';
  else if (cat === 'traffic' || /traffic|mva|vehicle/.test(cat)) mapped = 'traffic';
  else if (cat === 'police') mapped = 'other';

  const lat = raw.lat != null ? Number(raw.lat) : null;
  const lon = raw.lon != null ? Number(raw.lon) : null;
  const id = `${countyId}:${raw.id || raw.nature || Math.random().toString(36).slice(2)}`;

  return {
    id,
    cat: mapped,
    nature: raw.nature || raw.type || 'Incident',
    address: raw.location || '',
    municipality: raw.municipality || '',
    station: raw.station || '',
    dispatched: raw.dispatched || null,
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    county: countyId,
    source: raw.source || `county-${countyId}`,
    _sortKey: (typeof toSortKey === "function" ? toSortKey(raw.dispatched) : Date.parse(raw.dispatched) || Date.now()) || Date.now()
  };
}

async function fetchCountyFromWorker(countyId) {
  const base = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (!base) return null;
  try {
    const res = await fetch(`${base.replace(/\/$/, '')}/county/${countyId}`, {
      cache: 'no-store'
    });
    if (!res.ok) throw new Error(`county ${countyId} ${res.status}`);
    const data = await res.json();
    const list = (data.incidents || []).map((r) => normalizeWorkerIncident(r, countyId));
    state.liveCountyStatus[countyId] = 'live';
    return list;
  } catch (err) {
    console.warn('[kpsxplr] worker county failed', countyId, err);
    state.liveCountyStatus[countyId] = 'down';
    return null;
  }
}

async function fetchMultiCountyIncidents() {
  const base = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (!base) return null;

  const ids = CONFIG.liveCounties || ['montgomery', 'chester', 'york', 'lancaster', 'adams', 'pike'];
  const results = await Promise.all(ids.map((id) => fetchCountyFromWorker(id)));
  let combined = [];
  let any = false;
  results.forEach((list, i) => {
    if (list && list.length) {
      any = true;
      combined = combined.concat(list);
    } else if (list && list.length === 0) {
      any = true; // empty but live
    }
  });

  // Update chip "has-live" indicators
  document.querySelectorAll('.county-chip').forEach((btn) => {
    const c = btn.getAttribute('data-county');
    if (c === 'all') return;
    btn.classList.toggle('has-live', state.liveCountyStatus[c] === 'live');
  });

  return any ? combined : null;
}


// ---------------------------------------------------------------------
// PEMA DAILY MAJOR EVENTS
// ---------------------------------------------------------------------
async function fetchPemaMajors() {
  const base = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (!base) return [];
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
    const res = await fetch(`${base.replace(/\/$/, '')}/pema`, {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) throw new Error('pema ' + res.status);
    const data = await res.json();
    const events = data.significantEvents || [];
    // Surface status chip
    const lbl = document.getElementById('lbl-pema');
    if (lbl) {
      lbl.textContent = data.reportDate
        ? `PEMA ${data.reportDate} · ${events.length} events`
        : 'PEMA —';
    }
    return events.map((ev) => ({
      id: ev.id,
      nature: ev.title || 'PEMA Event',
      type: ev.title || 'PEMA',
      address: (ev.narrative || '').slice(0, 160),
      municipality: ev.countyName || '',
      station: '',
      dispatched: ev.date || data.reportDate || null,
      lat: ev.lat != null ? Number(ev.lat) : null,
      lon: ev.lon != null ? Number(ev.lon) : null,
      county: ev.county || null,
      source: 'pema',
      cat: 'pema',
      description: ev.narrative || '',
      _sortKey: Date.now(),
      _pema: true
    }));
  } catch (err) {
    console.warn('[kpsxplr] PEMA fetch failed', err);
    return [];
  }
}

// ---------------------------------------------------------------------
// MAP
// ---------------------------------------------------------------------
function initMap() {
  const mapEl = document.getElementById('map');
  const wrap = document.querySelector('.map-wrap');
  if (wrap) {
    wrap.style.minWidth = '0';
    wrap.style.maxWidth = '100%';
    wrap.style.overflow = 'hidden';
  }
  if (mapEl) {
    mapEl.style.width = '100%';
    mapEl.style.height = '100%';
  }

  const m = L.map('map', {
    zoomControl: false,
    attributionControl: true,
    maxBounds: CONFIG.map.maxBounds || null,
    maxBoundsViscosity: CONFIG.map.maxBoundsViscosity != null ? CONFIG.map.maxBoundsViscosity : 0.8
  }).setView(CONFIG.map.center, CONFIG.map.zoom);

  // Zoom control top-right under Reset View (see CSS).
  L.control.zoom({ position: 'topright' }).addTo(m);

  // Dark console basemap: OSM tiles + CSS invert filter in index.html
  const primaryTiles = L.tileLayer(CONFIG.map.tileUrl, {
    subdomains: CONFIG.map.tileSubdomains,
    minZoom: CONFIG.map.minZoom,
    maxZoom: CONFIG.map.maxZoom,
    attribution: CONFIG.map.tileAttribution
  });

  let fallenBack = false;
  primaryTiles.on('tileerror', () => {
    if (fallenBack) return;
    fallenBack = true;
    m.removeLayer(primaryTiles);
    L.tileLayer(CONFIG.map.fallbackTileUrl, {
      subdomains: CONFIG.map.fallbackTileSubdomains,
      minZoom: CONFIG.map.minZoom,
      maxZoom: CONFIG.map.maxZoom,
      attribution: CONFIG.map.fallbackTileAttribution
    }).addTo(m);
  });

  primaryTiles.addTo(m);

  // Overlay pane above tiles for outage polygons / 511 lines
  if (!m.getPane('overlays')) {
    m.createPane('overlays');
    m.getPane('overlays').style.zIndex = 450;
  }
  state.overlayLayer = L.layerGroup([], { pane: 'overlays' }).addTo(m);
  state.map = m;

  // Drop any leftover style preference from the multi-basemap experiment
  try { localStorage.removeItem('kpsxplr_basemap'); } catch (err) { /* ignore */ }

  // One layout settle, then lock to Montco PA. Resize only invalidates size
  // (does not jump the camera).
  const fixView = () => {
    if (!state.map) return;
    state.map.invalidateSize(false);
    state.map.setView(CONFIG.map.center, CONFIG.map.zoom, { animate: false });
  };
  requestAnimationFrame(() => {
    requestAnimationFrame(fixView);
  });
  setTimeout(fixView, 300);
  window.addEventListener('resize', () => {
    if (!state.map) return;
    const c = state.map.getCenter();
    const z = state.map.getZoom();
    state.map.invalidateSize(false);
    if (isInCountyRegion(c.lat, c.lng)) {
      state.map.setView(c, z, { animate: false });
    } else {
      state.map.setView(CONFIG.map.center, CONFIG.map.zoom, { animate: false });
    }
  });
}

// Small SVG glyph per category (fire truck, ambulance, cone, keystone, train…)
function markerGlyphSvg(cat) {
  // 18×18 viewBox, white stroke/fill on transparent — drawn over colored disc
  const c = 'currentColor';
  switch (cat) {
    case 'fire': // simple fire truck
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><path fill="${c}" d="M3 14h1.5l1-3h8l1.2 3H18v2h-1.2a1.8 1.8 0 0 1-3.6 0H9.8a1.8 1.8 0 0 1-3.6 0H4v-2zm3.2 3.2a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm8.6 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM6 10V7h3v3H6zm9.5-1.5L14 6h3.5l1.2 2.5H15.5z"/></svg>`;
    case 'ems': // ambulance
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><path fill="${c}" d="M3 13h2l1.5-4h6L14 13h3v2h-1.1a1.7 1.7 0 0 1-3.4 0H9.5a1.7 1.7 0 0 1-3.4 0H4v-2zm3.2 3a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm8.6 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM11 6v2H9v2h2v2h2v-2h2V8h-2V6h-2z"/></svg>`;
    case 'traffic': // traffic cone
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><path fill="${c}" d="M10.2 3h3.6l.6 2H9.6l.6-2zm-1.2 4h6l.9 3H8.1l.9-3zm-1.5 5h9l1.2 4H6.3l1.2-4zM4 19h16v2H4v-2z"/></svg>`;
    case 'road511':
    case 'planned':
    case 'winter': // Pennsylvania keystone
      return `<svg viewBox="0 0 24 24" width="7" height="7" aria-hidden="true"><path fill="${c}" d="M12 2.5l7 3.2v5.6c0 4.4-2.9 8.4-7 10.2-4.1-1.8-7-5.8-7-10.2V5.7l7-3.2z"/></svg>`;
    case 'train': // train
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><path fill="${c}" d="M7 4h10a3 3 0 0 1 3 3v8a2 2 0 0 1-2 2h-1l2 3h-2l-1.5-2h-5L8 20H6l2-3H7a2 2 0 0 1-2-2V7a3 3 0 0 1 3-3zm0 3v4h10V7H7zm2 7.5a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4zm6 0a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z"/></svg>`;
    case 'waze-closed': // do-not-enter
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="${c}" stroke-width="2"/><rect x="6" y="10.5" width="7" height="7" rx="1" fill="${c}"/></svg>`;
    case 'waze-hazard': // warning triangle + !
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><path fill="${c}" d="M12 3l10 18H2L12 3zm0 5.5a1 1 0 0 0-1 1v5a1 1 0 1 0 2 0v-5a1 1 0 0 0-1-1zm0 9.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z"/></svg>`;
    case 'waze-accident': // crash-ish X in circle
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="${c}" stroke-width="2"/><path stroke="${c}" stroke-width="2" stroke-linecap="round" d="M8 8l8 8M16 8l-8 8"/></svg>`;
    case 'waze-police': // shield
      return `<svg viewBox="0 0 24 24" width="7" height="7" aria-hidden="true"><path fill="${c}" d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5l8-3z"/></svg>`;
    case 'waze-jam': // jam bars
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><path fill="${c}" d="M4 7h16v3H4V7zm0 5h16v3H4v-3zm0 5h16v3H4v-3z"/></svg>`;
    case 'waze':
      return `<svg viewBox="0 0 24 24" width="8" height="8" aria-hidden="true"><path fill="${c}" d="M12 3l10 18H2L12 3zm0 5.5a1 1 0 0 0-1 1v5a1 1 0 1 0 2 0v-5a1 1 0 0 0-1-1zm0 9.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z"/></svg>`;
    case 'outage': // lightning
      return `<svg viewBox="0 0 24 24" width="7" height="7" aria-hidden="true"><path fill="${c}" d="M13 2L6 13h5l-1 9 8-12h-5l0-8z"/></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" width="7" height="7" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="${c}"/></svg>`;
  }
}


// Greater Montgomery County / SEPTA regional envelope
function isInCountyRegion(lat, lon) {
  if (lat == null || lon == null || isNaN(lat) || isNaN(lon)) return false;
  const b = CONFIG.map.maxBounds;
  if (!b) return true;
  const sw = b[0];
  const ne = b[1];
  return lat >= sw[0] && lat <= ne[0] && lon >= sw[1] && lon <= ne[1];
}

function makeDivIcon(cat, iconKey) {
  const color = COLORS[cat] || COLORS.other;
  const glyph = markerGlyphSvg(iconKey || cat);
  // ~50% of previous size (was 26–28px)
  const size = (cat === 'train' || cat === 'waze') ? 14 : 13;
  return L.divIcon({
    className: 'mx-marker-icon',
    html: `<div class="mx-marker" style="--mx:${color}">
             <span class="mx-marker-disc">${glyph}</span>
           </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2]
  });
}

function renderMarkers() {
  // clear stale markers
  state.markers.forEach((marker) => state.map.removeLayer(marker));
  state.markers.clear();
  if (state.overlayLayer) state.overlayLayer.clearLayers();

  const visible = state.incidents.filter((i) => {
    if (i.lat == null || i.lon == null) return false;
    if (!isInCountyRegion(i.lat, i.lon)) return false;
    if (i.cat === 'waze' && !(state.layerToggles && state.layerToggles.waze)) return false;
    if (state.activeFilter !== 'all' && i.cat !== state.activeFilter) return false;
    if (state.activeCounty && state.activeCounty !== 'all' && i.county && i.county !== state.activeCounty) return false;
    return true;
  });

  visible.forEach((inc) => {
    // Polygon / line overlays (power outages, winter road segments, waze jams)
    if (inc.geometry && state.overlayLayer) {
      try {
        const style = overlayStyleFor(inc);
        const layer = L.geoJSON(inc.geometry, {
          style: () => style,
          pane: 'overlays'
        });
        layer.on('click', () => selectIncident(inc.id));
        layer.bindPopup(buildPopupHtml(inc));
        layer.addTo(state.overlayLayer);
      } catch (err) { /* ignore bad geometry */ }
    }

    // Point / centroid markers (always — outage polygons also get a pin)
    const marker = L.marker([inc.lat, inc.lon], {
      icon: makeDivIcon(inc.cat, inc.iconKey || inc.cat)
    });
    marker.bindPopup(buildPopupHtml(inc));
    marker.on('click', () => selectIncident(inc.id));
    marker.addTo(state.map);
    state.markers.set(inc.id, marker);
  });

  document.getElementById('badge-count').textContent = visible.length;
  document.getElementById('badge-time').textContent = new Date().toLocaleTimeString();
}

function buildPopupHtml(inc) {
  const color = COLORS[inc.cat] || COLORS.other;
  return `
    <div class="popup-inner">
      <div class="p-type" style="color:${color}">${escapeHtml(inc.type)}</div>
      ${inc.incidentno ? `<div class="p-row">${escapeHtml(inc.incidentno)}</div>` : ''}
      <div class="p-row">${escapeHtml(inc.address || '')}</div>
      <div class="p-row">${escapeHtml(inc.municipality || '')}</div>
      ${inc.station ? `<div class="p-row">Station: ${escapeHtml(inc.station)}</div>` : ''}
      ${inc.description ? `<div class="p-row">${escapeHtml(inc.description)}</div>` : ''}
      ${inc.dispatched ? `<div class="p-row">${escapeHtml(inc.dispatched)}</div>` : ''}
    </div>
  `;
}

function overlayStyleFor(inc) {
  if (inc.cat === 'waze') {
    const level = inc.jamLevel != null ? Number(inc.jamLevel) : 3;
    const alpha = 0.35 + Math.min(0.5, level * 0.08);
    return {
      color: COLORS.waze,
      weight: 3 + Math.min(4, level),
      opacity: 0.9,
      fillColor: COLORS.waze,
      fillOpacity: alpha
    };
  }
  if (inc.cat === 'outage') {
    const fill = OUTAGE_SEVERITY_COLORS[inc.severity] || OUTAGE_SEVERITY_COLORS.moderate;
    return {
      color: '#ff6b00',
      weight: 1.5,
      fillColor: fill,
      fillOpacity: 0.45,
      opacity: 0.9
    };
  }
  if (inc.cat === 'winter') {
    const isClear = /clear/i.test(inc.severity || inc.type || '');
    return {
      color: isClear ? '#7ec8ff' : '#3d9be9',
      weight: isClear ? 2 : 4,
      opacity: isClear ? 0.35 : 0.85
    };
  }
  return { color: COLORS[inc.cat] || COLORS.other, weight: 2, fillOpacity: 0.3 };
}

function outageSeverity(percentOut, customersOut) {
  const pct = Number(percentOut) || 0;
  const n = Number(customersOut) || 0;
  if (n <= 0 && pct <= 0) return 'none';
  if (pct < 0.5 && n < 50) return 'minor';
  if (pct < 2 || n < 200) return 'moderate';
  if (pct < 10 || n < 1000) return 'major';
  return 'severe';
}

function centroidOfGeometry(geom) {
  if (!geom) return null;
  const pts = [];
  const walk = (c) => {
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      pts.push(c);
      return;
    }
    if (Array.isArray(c)) c.forEach(walk);
  };
  walk(geom.coordinates);
  if (!pts.length) return null;
  let sx = 0, sy = 0;
  pts.forEach(([x, y]) => { sx += x; sy += y; });
  return { lon: sx / pts.length, lat: sy / pts.length };
}

// ---------------------------------------------------------------------
// DATA FETCHING — ArcGIS (primary, has coordinates)
// ---------------------------------------------------------------------
async function fetchArcgis() {
  for (const url of CONFIG.sources.arcgisCandidates) {
    try {
      const bustedUrl = url + (url.includes('?') ? '&' : '?') + '_ts=' + Date.now();
      const res = await fetch(bustedUrl, { cache: 'no-store' });
      if (!res.ok) continue;
      const json = await res.json();
      const features = json.features || [];
      if (!Array.isArray(features) || features.length === 0) continue;

      const incidents = features.map((f, idx) => normalizeArcgisFeature(f, idx)).filter(Boolean);
      if (incidents.length === 0) continue;

      // Reject silently-frozen snapshots (yesterday's data while CAD is live).
      if (isIncidentSetStale(incidents)) {
        console.warn('[kpsxplr] ArcGIS data is stale — falling through to RSS');
        setSourceStatus('arcgis', 'down');
        return null;
      }

      setSourceStatus('arcgis', 'live');
      setSourceStatus('rss', 'down'); // not needed when ArcGIS is good
      return incidents;
    } catch (err) {
      continue;
    }
  }
  setSourceStatus('arcgis', 'down');
  return null;
}


// County map geometry index (WebCAD 911 Incidents map on gis.montcopa.org).
// Used ONLY to attach lat/lon onto WebCAD list rows by incident number —
// list/units still come from livecad-incidents.asp.
async function fetchCadCoordIndex() {
  const queryPath =
    '/arcgis/rest/services/Hosted/Montgomery_County_Active_CAD_Incidents_View/FeatureServer/0/query'
    + '?where=1%3D1&outFields=incidentno,lat,lon,location,mun&returnGeometry=true&outSR=4326&f=geojson';
  const urls = [];
  const workerBase = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (workerBase) {
    urls.push(`${workerBase.replace(/\/+$/, '')}/cadmap`);
  }
  urls.push('https://gis.montcopa.org' + queryPath);
  for (const u of CONFIG.sources.arcgisCandidates || []) {
    if (/Active_CAD_Incidents/i.test(u) || /gis\.montcopa\.org/i.test(u)) urls.push(u);
  }

  for (const url of urls) {
    try {
      const busted = url + (url.includes('?') ? '&' : '?') + '_ts=' + Date.now();
      const res = await fetch(busted, { cache: 'no-store', mode: 'cors' });
      if (!res.ok) continue;
      const json = await res.json();
      const features = json.features || [];
      if (!features.length) continue;
      const map = new Map();
      for (const f of features) {
        const props = f.properties || f.attributes || {};
        const num = String(props.incidentno || props.IncidentNo || '').trim().toUpperCase();
        if (!num) continue;
        let lat = props.lat != null ? parseFloat(props.lat) : null;
        let lon = props.lon != null ? parseFloat(props.lon) : null;
        const g = f.geometry;
        if ((lat == null || lon == null) && g) {
          if (g.type === 'Point' && Array.isArray(g.coordinates)) {
            lon = g.coordinates[0];
            lat = g.coordinates[1];
          } else if (g.x != null && g.y != null) {
            lon = g.x;
            lat = g.y;
          }
        }
        if (lat != null && lon != null && !isNaN(lat) && !isNaN(lon)) {
          map.set(num, { lat, lon });
        }
      }
      if (map.size > 0) {
        console.info('[kpsxplr] CAD map coords', map.size, 'from', url.slice(0, 80));
        setSourceStatus('arcgis', 'live');
        return map;
      }
    } catch (err) {
      console.warn('[kpsxplr] CAD map coord fetch failed', err);
      continue;
    }
  }
  setSourceStatus('arcgis', 'down');
  return new Map();
}

function applyCadCoords(incidents, coordMap) {
  if (!incidents || !coordMap || !coordMap.size) return 0;
  let n = 0;
  for (const inc of incidents) {
    if (inc.lat != null && inc.lon != null) continue;
    const num = String(inc.incidentno || '').trim().toUpperCase();
    if (!num) continue;
    const c = coordMap.get(num);
    if (c) {
      inc.lat = c.lat;
      inc.lon = c.lon;
      n += 1;
    }
  }
  return n;
}

function isIncidentSetStale(incidents) {
  if (!incidents || incidents.length === 0) return true;
  let newest = 0;
  for (const i of incidents) {
    if (i._sortKey && i._sortKey > newest) newest = i._sortKey;
  }
  if (!newest) return true;
  return (Date.now() - newest) > CONFIG.staleMaxAgeMs;
}

function normalizeArcgisFeature(feature, idx) {
  const props = feature.properties || {};
  const geom = feature.geometry;
  if (!geom) return null;

  let lon, lat;
  if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
    [lon, lat] = geom.coordinates;
  } else {
    return null;
  }

  // Coarse category field is exactly 'Fire' | 'EMS' | 'Traffic'.
  const rawCategory = firstDefined(props, ['type', 'Type']);

  // Actual call nature lives in incidenttype (e.g. CARDIAC EMERGENCY,
  // FIRE ALARM, VEHICLE ACCIDENT). Prefer that over the coarse type.
  const nature = firstDefined(props, [
    'incidenttype', 'IncidentType', 'incident_type',
    'content', 'Content', 'nature', 'Nature',
    'cad_type', 'CallType', 'call_type'
  ]);
  // If nature is missing or is just the coarse category, fall back.
  let displayType = nature;
  if (!displayType || /^(fire|ems|traffic)$/i.test(String(displayType).trim())) {
    displayType = firstDefined(props, [
      'content', 'Content', 'category', 'Category',
      'incidenttype', 'IncidentType'
    ]) || rawCategory || 'INCIDENT';
  }

  const address = firstDefined(props, [
    'address', 'Address', 'location', 'Location', 'full_address', 'street'
  ]) || 'Address unavailable';

  const municipality = firstDefined(props, [
    'mun', 'Mun', 'municipality', 'Municipality', 'city', 'City', 'twp', 'township'
  ]) || '';

  const station = firstDefined(props, [
    'station', 'Station', 'unit', 'Unit', 'responding_station'
  ]) || '';

  const dispatched = firstDefined(props, [
    'dispatched', 'Dispatched', 'dispatch_time', 'DispatchTime', 'date', 'Date', 'time_dispatched'
  ]) || '';

  const description = firstDefined(props, [
    'description', 'Description', 'descr', 'remarks', 'Remarks', 'details',
    'incidentsubtype', 'IncidentSubtype'
  ]) || '';

  // Prefer epoch-ms fields for sorting when present (new layer uses
  // dispatched_dt / updated_dt; legacy used GE_UPDATETIME).
  const sortRaw = firstDefined(props, [
    'dispatched_dt', 'updated_dt', 'GE_UPDATETIME', 'ge_updatetime'
  ]) || dispatched;

  const incidentno = firstDefined(props, [
    'incidentno', 'IncidentNo', 'incident_no', 'INCIDENTNO'
  ]) || '';

  return {
    id: `ag-${props.OBJECTID || props.objectid || props.FID || incidentno || idx}`,
    incidentno: incidentno ? String(incidentno).trim() : '',
    type: String(displayType).toUpperCase().replace(/^NULL$/i, 'INCIDENT'),
    address,
    municipality,
    station,
    dispatched: formatMaybeDate(dispatched),
    description: description && String(description).toLowerCase() !== 'null' ? String(description) : '',
    cat: classifyIncident(rawCategory, `${displayType} ${description}`),
    lat, lon,
    source: 'arcgis',
    _sortKey: toSortKey(sortRaw)
  };
}

// ---------------------------------------------------------------------
// DATA FETCHING — WebCAD RSS (primary live CAD source from county site)
// ---------------------------------------------------------------------
async function fetchRss() {
  setSourceStatus('rss', 'connecting');
  for (const url of buildCandidateUrls('rss')) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const text = await res.text();
      const incidents = parseRssFeed(text);
      if (incidents && incidents.length > 0) {
        setSourceStatus('rss', 'live');
        return incidents;
      }
    } catch (err) {
      continue;
    }
  }
  setSourceStatus('rss', 'down');
  return null;
}

// ---------------------------------------------------------------------
// DATA FETCHING — WebCAD HTML list (PRIMARY county source)
// livecad-incidents.asp — same page embedded on montgomerycountypa.gov
// Provides: nature, location, municipality, station, time, incident #, eid
// ---------------------------------------------------------------------
async function fetchWebcadIncidents() {
  setSourceStatus('rss', 'connecting');
  const urls = buildCandidateUrls('incidents');
  // Prefer embed mode (lighter chrome) as an extra try
  const workerBase = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (workerBase) {
    const base = workerBase.replace(/\/+$/, '');
    urls.unshift(`${base}/incidents`);
  }

  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store', mode: 'cors' });
      if (!res.ok) {
        console.warn('[kpsxplr] webcad HTML HTTP', res.status, url);
        continue;
      }
      const html = await res.text();
      if (!html || html.length < 200) continue;
      const { incidents, index } = parseWebcadIncidentsHtml(html);
      console.info('[kpsxplr] webcad HTML parsed', incidents.length, 'incidents from', url);
      if (incidents.length > 0) {
        if (index.size) state.incidentEidByNum = index;
        setSourceStatus('rss', 'live');
        return incidents;
      }
    } catch (err) {
      console.warn('[kpsxplr] webcad HTML fetch failed', url, err);
      continue;
    }
  }
  setSourceStatus('rss', 'down');
  return null;
}

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function parseWebcadIncidentsHtml(html) {
  const incidents = [];
  const index = new Map();
  if (!html) return { incidents, index };

  // Split on each incident button — county uses class='inc' with data-eid/data-num
  const chunks = html.split(/(?=<button\b)/i);
  for (const chunk of chunks) {
    if (!/\bclass\s*=\s*['"]inc['"]/i.test(chunk) && !/\bclass\s*=\s*['"][^'"]*\binc\b/i.test(chunk)) {
      continue;
    }
    const eidM = chunk.match(/data-eid\s*=\s*['"](\d+)['"]/i);
    const numM = chunk.match(/data-num\s*=\s*['"]([^'"]+)['"]/i);
    if (!eidM || !numM) continue;
    const eid = eidM[1];
    const num = String(numM[1]).trim().toUpperCase();
    const catM = chunk.match(/data-cat\s*=\s*['"]([^'"]+)['"]/i);
    const rawCat = (catM && catM[1]) || '';

    const typeM = chunk.match(/class\s*=\s*['"]inc-type['"][^>]*>([^<]+)/i);
    const locM = chunk.match(/class\s*=\s*['"]inc-loc['"][^>]*>([^<]+)/i);

    let municipality = '';
    let station = '';
    let dispatched = '';
    const metaInner = chunk.match(/class\s*=\s*['"]inc-meta['"][^>]*>([\s\S]*)/i);
    if (metaInner) {
      const spans = [...metaInner[1].matchAll(/<span[^>]*>([^<]*)<\/span>/gi)]
        .map((x) => decodeHtmlEntities(x[1]).trim())
        .filter(Boolean);
      for (const s of spans) {
        if (/^station\b/i.test(s)) station = s.replace(/^station\s*/i, '').trim();
        else if (/dispatched/i.test(s)) {
          const tm = s.match(/(\d{4}-\d{2}-\d{2}\s*@\s*\d{1,2}:\d{2}:\d{2})/);
          dispatched = tm ? tm[1] : s.replace(/^dispatched\s*/i, '').trim();
        } else if (!municipality) {
          municipality = s;
        }
      }
    }

    const nature = decodeHtmlEntities(typeM ? typeM[1] : 'INCIDENT').trim().toUpperCase();
    const address = decodeHtmlEntities(locM ? locM[1] : '').trim() || 'Address unavailable';
    index.set(num, { eid, num });
    incidents.push({
      id: `webcad-${num}`,
      incidentno: num,
      eid,
      type: nature,
      address,
      municipality,
      station,
      dispatched: formatMaybeDate(dispatched),
      description: '',
      cat: classifyIncident(rawCat, `${nature} ${rawCat}`),
      lat: null,
      lon: null,
      source: 'webcad',
      _sortKey: toSortKey(dispatched) || Date.now()
    });
  }

  // Attribute-only index backup
  const re = /data-eid\s*=\s*['"](\d+)['"][^>]*data-num\s*=\s*['"]([^'"]+)['"]/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const eid = m[1];
    const num = String(m[2]).trim().toUpperCase();
    if (eid && num && !index.has(num)) index.set(num, { eid, num });
  }
  const re2 = /data-num\s*=\s*['"]([^'"]+)['"][^>]*data-eid\s*=\s*['"](\d+)['"]/gi;
  while ((m = re2.exec(html)) !== null) {
    const num = String(m[1]).trim().toUpperCase();
    const eid = m[2];
    if (eid && num && !index.has(num)) index.set(num, { eid, num });
  }

  return { incidents, index };
}

// ---------------------------------------------------------------------
// GEOCODING — Photon (OSM, no API key) for RSS addresses → map pins
// County WebCAD RSS has no coordinates; ArcGIS FeatureServer is often
// frozen. Photon is free and keyless. Worker /geocode is a CORS fallback.
// ---------------------------------------------------------------------
function loadGeocodeCacheFromStorage() {
  try {
    const raw = localStorage.getItem('kpsxplr_geocode_v1');
    if (!raw) return;
    const obj = JSON.parse(raw);
    Object.keys(obj).forEach((k) => {
      if (obj[k] && typeof obj[k].lat === 'number') state.geocodeCache.set(k, obj[k]);
    });
  } catch (err) { /* ignore */ }
}

function persistGeocodeCache() {
  try {
    const obj = {};
    let n = 0;
    state.geocodeCache.forEach((v, k) => {
      if (v && n < 400) {
        obj[k] = v;
        n += 1;
      }
    });
    localStorage.setItem('kpsxplr_geocode_v1', JSON.stringify(obj));
  } catch (err) { /* ignore */ }
}

function buildGeocodeQueries(address, municipality) {
  let street = String(address || '')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\bDEAD END\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Expand common CAD abbreviations so Photon can resolve more pins
  street = street
    .replace(/\bLN\b/gi, 'Lane')
    .replace(/\bRD\b/gi, 'Road')
    .replace(/\bST\b/gi, 'Street')
    .replace(/\bAVE\b/gi, 'Avenue')
    .replace(/\bDR\b/gi, 'Drive')
    .replace(/\bCT\b/gi, 'Court')
    .replace(/\bCIR\b/gi, 'Circle')
    .replace(/\bBLVD\b/gi, 'Boulevard')
    .replace(/\bPKWY\b/gi, 'Parkway')
    .replace(/\bHWY\b/gi, 'Highway')
    .replace(/\bPIKE\b/gi, 'Pike')
    .replace(/\bPL\b/gi, 'Place')
    .replace(/\bTER\b/gi, 'Terrace')
    .replace(/\bRAMP\b/gi, 'Ramp');
  let muni = String(municipality || '').trim();
  const isOtherCounty = /\bCOUNTY\b/i.test(muni);
  if (isOtherCounty) muni = muni.replace(/\s+COUNTY$/i, ' County');
  const queries = [];
  if (street && muni) {
    queries.push(`${street}, ${muni}, Pennsylvania, USA`);
    if (!isOtherCounty) {
      queries.push(`${street}, ${muni}, Montgomery County, Pennsylvania, USA`);
      queries.push(`${street}, ${muni} Township, Montgomery County, Pennsylvania, USA`);
      queries.push(`${street}, ${muni} Borough, Montgomery County, Pennsylvania, USA`);
    }
  }
  if (street) {
    if (!isOtherCounty) queries.push(`${street}, Montgomery County, Pennsylvania, USA`);
    queries.push(`${street}, Pennsylvania, USA`);
  }
  return [...new Set(queries.filter(Boolean))];
}

function inRegion(lat, lon) {
  // Montgomery + adjacent counties (mutual aid)
  return lat > 39.7 && lat < 40.7 && lon > -76.0 && lon < -74.7;
}

async function fetchPhoton(query) {
  const paths = [];
  const workerBase = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (workerBase) {
    paths.push(
      `${workerBase.replace(/\/+$/, '')}/geocode?q=${encodeURIComponent(query)}&limit=1`
    );
  }
  paths.push(
    `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=3&lat=40.14&lon=-75.32`
  );
  paths.push(
    `https://corsproxy.io/?url=${encodeURIComponent(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=3&lat=40.14&lon=-75.32`
    )}`
  );

  for (const url of paths) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      if (!res.ok) continue;
      const data = await res.json();
      const features = (data && data.features) || [];
      for (const f of features) {
        if (!f.geometry || !Array.isArray(f.geometry.coordinates)) continue;
        const [lon, lat] = f.geometry.coordinates;
        if (typeof lat === 'number' && typeof lon === 'number' && inRegion(lat, lon)) {
          return { lat, lon };
        }
      }
    } catch (err) {
      continue;
    }
  }
  return null;
}

async function geocodeAddress(address, municipality) {
  if (!address || address === 'Address unavailable') return null;
  const key = `${address}|${municipality || ''}`.toLowerCase().trim();
  if (state.geocodeCache.has(key)) return state.geocodeCache.get(key);

  const queries = buildGeocodeQueries(address, municipality);
  for (const q of queries) {
    const result = await fetchPhoton(q);
    if (result) {
      state.geocodeCache.set(key, result);
      persistGeocodeCache();
      return result;
    }
  }
  state.geocodeCache.set(key, null);
  return null;
}

async function geocodeIncidents(incidents) {
  if (!incidents || !incidents.length) return incidents;
  loadGeocodeCacheFromStorage();

  // Apply cache hits immediately
  for (const inc of incidents) {
    if (inc.lat != null) continue;
    if (inc.source !== 'rss' && inc.source !== 'webcad') continue;
    const key = `${inc.address}|${inc.municipality || ''}`.toLowerCase().trim();
    const cached = state.geocodeCache.get(key);
    if (cached && cached.lat != null) {
      inc.lat = cached.lat;
      inc.lon = cached.lon;
    }
  }

  const need = incidents.filter(
    (i) => i.lat == null && i.lon == null && (i.source === 'rss' || i.source === 'webcad')
  );
  if (!need.length) return incidents;

  // Parallel batches of 4 — faster, progressive pins on the map
  const concurrency = 4;
  for (let i = 0; i < need.length; i += concurrency) {
    const batch = need.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (inc) => {
        const geo = await geocodeAddress(inc.address, inc.municipality);
        if (geo) {
          const live = state.incidents.find((x) => x.id === inc.id) || inc;
          live.lat = geo.lat;
          live.lon = geo.lon;
          inc.lat = geo.lat;
          inc.lon = geo.lon;
        }
      })
    );
    renderMarkers();
    renderFeedList();
    updateBadge();
  }
  return incidents;
}

function updateBadge() {
  const badgeCount = document.getElementById('badge-count');
  if (!badgeCount) return;
  const plotted = state.incidents.filter((i) => i.lat != null && i.lon != null).length;
  badgeCount.textContent = String(plotted);
}

function parseRssFeed(xmlText) {
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    const items = Array.from(doc.querySelectorAll('item'));
    return items.map((item, idx) => normalizeRssItem(item, idx)).filter(Boolean);
  } catch (err) {
    return [];
  }
}

function normalizeRssItem(item, idx) {
  const title = (item.querySelector('title')?.textContent || '').trim();
  const description = (item.querySelector('description')?.textContent || '').trim();
  const pubDate = (item.querySelector('pubDate')?.textContent || '').trim();

  // title examples: "Fire: FIRE INVESTIGATION", "EMS: CARDIAC EMERGENCY",
  // "Traffic: VEHICLE ACCIDENT"
  let rawCategory = '';
  let nature = title;
  const titleMatch = title.match(/^(Fire|EMS|Traffic)\s*:\s*(.+)$/i);
  if (titleMatch) {
    rawCategory = titleMatch[1];
    nature = titleMatch[2].trim();
  }

  // description examples:
  // "COMMERCE DR & DEAD END; UPPER POTTSGROVE; 2026-09-24 @ 16:53:08-Station:STA79;"
  // "LEEDOM ST & GREENWOOD AVE;  JENKINTOWN; Station 382; 2026-09-24 @ 17:04:06;"
  let address = '';
  let municipality = '';
  let station = '';
  let dispatched = '';

  const parts = description.split(';').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 1) address = parts[0];
  if (parts.length >= 2) {
    // Second part is usually municipality, sometimes "Station XXX"
    if (/^station\b/i.test(parts[1])) {
      station = parts[1].replace(/^station\s*/i, '').trim();
    } else {
      municipality = parts[1];
    }
  }
  for (const p of parts) {
    const staMatch = p.match(/station\s*:?\s*(.+)/i);
    if (staMatch) station = staMatch[1].trim();
    const timeMatch = p.match(/(\d{4}-\d{2}-\d{2}\s*@\s*\d{1,2}:\d{2}:\d{2})/);
    if (timeMatch) dispatched = timeMatch[1];
  }
  if (!dispatched && pubDate) dispatched = pubDate;

  const displayType = (nature || title || 'INCIDENT').toUpperCase();

  return {
    id: `rss-${idx}-${hashStr(title + description)}`,
    type: displayType,
    address: address || 'Address unavailable',
    municipality,
    station,
    dispatched: formatMaybeDate(dispatched),
    description: '',
    cat: classifyIncident(rawCategory, `${displayType} ${title} ${description}`),
    lat: null,
    lon: null,
    source: 'rss',
    _sortKey: toSortKey(dispatched || pubDate)
  };
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// Builds the ordered list of URLs to try for a given feed ('rss' | 'oos' |
// 'incidents'): Worker relay first (if configured), then public CORS proxies.
function buildCandidateUrls(kind) {
  const urls = [];
  const workerBase = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (workerBase) {
    const base = workerBase.replace(/\/+$/, '');
    // Prefer /montco/* then legacy short paths the Worker also accepts
    urls.push(`${base}/montco/${kind}`);
    urls.push(`${base}/${kind}`);
  }

  const src = CONFIG.sources[kind];
  if (src && Array.isArray(src.corsProxies)) {
    src.corsProxies.forEach((buildProxyUrl) => urls.push(buildProxyUrl(src.url)));
  }
  return urls;
}

// Units endpoint needs eid + num query params. Worker accepts them on /units;
// public proxies wrap the full upstream URL including the query string.
function buildUnitCandidateUrls(eid, num) {
  const urls = [];
  const workerBase = CONFIG.sources.worker.baseUrl;
  if (workerBase) {
    const base = workerBase.replace(/\/+$/, '');
    urls.push(
      `${base}/montco/units?eid=${encodeURIComponent(eid)}&num=${encodeURIComponent(num)}`
    );
    urls.push(
      `${base}/units?eid=${encodeURIComponent(eid)}&num=${encodeURIComponent(num)}`
    );
  }
  const upstream =
    `https://webapp07.montcopa.org/eoc/cadinfo/livecad-incidents.asp` +
    `?units=1&eid=${encodeURIComponent(eid)}&num=${encodeURIComponent(num)}`;
  const src = CONFIG.sources.units;
  if (src && Array.isArray(src.corsProxies)) {
    src.corsProxies.forEach((buildProxyUrl) => urls.push(buildProxyUrl(upstream)));
  }
  return urls;
}

// ---------------------------------------------------------------------
// DATA FETCHING — Units Out of Service (OOS)
// ---------------------------------------------------------------------
async function refreshOos() {
  // Side panel: PEMA significant events (replaces Montco Units OOS)
  setSourceStatus('oos', 'connecting');
  try {
    const base = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
    if (!base) {
      setSourceStatus('oos', 'down');
      state.oosUnits = [];
      renderOosList();
      return;
    }
    const res = await fetch(base.replace(/\/$/, '') + '/pema', { cache: 'no-store' });
    if (!res.ok) throw new Error('pema ' + res.status);
    const data = await res.json();
    const events = data.significantEvents || [];
    state.oosUnits = events.map(function (ev, idx) {
      const id = String(ev.id || ('pema-panel-' + idx));
      return {
        unit: ev.title || 'PEMA',
        status: String(ev.countyName || ev.county || '').toUpperCase(),
        detail: [ev.date, (ev.narrative || '').slice(0, 140)].filter(Boolean).join(' · '),
        _pema: true,
        id: id,
        title: ev.title || 'PEMA',
        narrative: ev.narrative || '',
        date: ev.date || '',
        countyName: ev.countyName || ev.county || '',
        lat: ev.lat != null ? ev.lat : null,
        lon: ev.lon != null ? ev.lon : null
      };
    });
    // Mirror into incidents so openAlertModal can find them
    const existing = new Set((state.incidents || []).map((x) => String(x.id)));
    state.oosUnits.forEach(function (u) {
      if (existing.has(String(u.id))) return;
      state.incidents.push({
        id: u.id,
        type: u.title,
        nature: u.title,
        description: u.narrative || u.detail || '',
        address: u.countyName || '',
        municipality: u.countyName || '',
        county: '',
        dispatched: u.date || '',
        cat: 'pema',
        source: 'pema',
        agency: 'PEMA',
        lat: u.lat,
        lon: u.lon,
        _pema: true,
        _sortKey: relativeOrDateToMs(u.date) || parseEmbeddedDateMs(u.date) || parseEmbeddedDateMs(u.title) || Date.now()
      });
    });
    state.pemaMeta = {
      reportDate: data.reportDate,
      status: data.status || {},
      eventCount: events.length,
      pdfUrl: data.pdfUrl
    };
    var lbl = document.getElementById('lbl-pema');
    if (lbl) {
      lbl.textContent = data.reportDate
        ? ('PEMA ' + data.reportDate + ' · ' + events.length + ' events')
        : 'PEMA —';
    }
    var titleEl = document.querySelector('#oos-panel-title, .oos-panel .panel-head span, .oos-block .panel-title span');
    if (titleEl) titleEl.textContent = 'PEMA Significant Events';
    setSourceStatus('oos', 'live');
    renderOosList();
  } catch (err) {
    console.warn('[kpsxplr] PEMA panel fetch failed', err);
    if (!state.oosUnits || state.oosUnits.length === 0) setSourceStatus('oos', 'down');
    renderOosList();
  }
}

async function fetchOos() {
  // Same source as:
  // https://www.montgomerycountypa.gov/.../webcad-units-out-service-oos
  // → embeds https://webapp07.montcopa.org/eoc/cadinfo/livecad-unitsoos.asp
  for (const url of buildCandidateUrls('oos')) {
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(url + sep + '_ts=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) continue;
      const html = await res.text();
      if (!html || html.length < 50) continue;
      const units = parseOosHtml(html);
      // Accept parse even when zero units; reject only if markup looks wrong
      if (units.length > 0 || /out of service|no units|unitsoos|class=['"]unit['"]/i.test(html)) {
        return units;
      }
    } catch (err) {
      console.warn('[kpsxplr] OOS fetch failed', url, err);
      continue;
    }
  }
  return null;
}

// Parse the county livecad-unitsoos.asp table:
// Unit | Comment | Status | Special Instructions | Unit Type
function parseOosHtml(html) {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const units = [];
    const rows = Array.from(doc.querySelectorAll('table tbody tr, table tr'));

    rows.forEach((row) => {
      const tds = Array.from(row.querySelectorAll('td'));
      if (tds.length === 0) return;

      const cellText = (el) =>
        (el && el.textContent ? el.textContent : '')
          .replace(/\u00a0/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

      // Prefer class="unit" cell when present (county markup)
      const unitEl = row.querySelector('td.unit, td[data-label="Unit"]');
      let unit = unitEl ? cellText(unitEl) : cellText(tds[0]);
      if (!unit || /^unit$/i.test(unit)) return;

      const comment = tds[1] ? cellText(tds[1]) : '';
      const status = tds[2] ? cellText(tds[2]) : '';
      const special = tds[3] ? cellText(tds[3]) : '';
      const utype = tds[4] ? cellText(tds[4]) : '';

      const parts = [status, comment, special, utype].filter(Boolean);
      units.push({
        unit,
        status,
        comment,
        special,
        utype,
        detail: parts.join(' · ')
      });
    });

    // Alphabetical by unit id (natural-ish: letters+digits)
    units.sort((a, b) =>
      String(a.unit).localeCompare(String(b.unit), undefined, {
        numeric: true,
        sensitivity: 'base'
      })
    );

    return units;
  } catch (err) {
    console.warn('[kpsxplr] OOS parse failed', err);
    return [];
  }
}

function isHalfMonitorMode() {
  return window.matchMedia('(max-width: 960px)').matches;
}

function renderOosList() {
  const list = document.getElementById('oos-list');
  if (!list) return;

  if (state.sourceStatus.oos === 'down' && (!state.oosUnits || state.oosUnits.length === 0)) {
    list.innerHTML = `<div class="oos-empty">PEMA FEED UNAVAILABLE</div>`;
    list.classList.remove('oos-scrolling');
    return;
  }
  if (!state.oosUnits || state.oosUnits.length === 0) {
    list.innerHTML = `<div class="oos-empty">NO PEMA SIGNIFICANT EVENTS</div>`;
    list.classList.remove('oos-scrolling');
    return;
  }

  const items = state.oosUnits.map((u) => `
    <button type="button" class="oos-item oos-item-btn" data-pema-id="${escapeHtml(String(u.id))}" title="Open full PEMA event">
      <div class="oos-unit">${escapeHtml(u.unit)}${u.status ? ` <span class="oos-status">${escapeHtml(u.status)}</span>` : ''}</div>
      ${u.detail ? `<div class="oos-detail">${escapeHtml(u.detail)}</div>` : ''}
    </button>
  `).join('');

  // Half-monitor (≤960px): horizontal marquee strip under the map.
  // Full-screen desktop: plain vertical list that scrolls inside the OOS pane.
  if (isHalfMonitorMode()) {
    list.innerHTML = `<div class="oos-marquee">${items}${items}</div>`;
    list.classList.add('oos-scrolling');
    const n = state.oosUnits.length;
    const duration = Math.max(40, n * 3.5);
    const marquee = list.querySelector('.oos-marquee');
    if (marquee) marquee.style.animationDuration = `${duration}s`;
  } else {
    list.innerHTML = items;
    list.classList.remove('oos-scrolling');
  }
  list.querySelectorAll('.oos-item-btn[data-pema-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.getAttribute('data-pema-id');
      if (!id) return;
      try { openAlertModal(id); } catch (err) {
        console.warn('[kpsxplr] PEMA modal', err);
      }
    });
  });
}

// ---------------------------------------------------------------------
// DATA FETCHING — WebCAD incident index (eid ↔ incident number)
// ---------------------------------------------------------------------
async function fetchIncidentIndex() {
  for (const url of buildCandidateUrls('incidents')) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const html = await res.text();
      const map = parseIncidentIndexHtml(html);
      if (map.size > 0) {
        state.incidentEidByNum = map;
        return map;
      }
    } catch (err) {
      continue;
    }
  }
  return state.incidentEidByNum;
}

// Parses data-eid / data-num attributes from the county's WebCAD list HTML.
function parseIncidentIndexHtml(html) {
  const map = new Map();
  const re = /data-eid=['"](\d+)['"]\s+data-num=['"]([^'"]+)['"]/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const eid = m[1];
    const num = String(m[2]).trim().toUpperCase();
    if (eid && num) map.set(num, { eid, num });
  }
  // Also accept reversed attribute order
  const re2 = /data-num=['"]([^'"]+)['"]\s+data-eid=['"](\d+)['"]/gi;
  while ((m = re2.exec(html)) !== null) {
    const num = String(m[1]).trim().toUpperCase();
    const eid = m[2];
    if (eid && num && !map.has(num)) map.set(num, { eid, num });
  }
  return map;
}

// ---------------------------------------------------------------------
// DATA FETCHING — units assigned to one incident (lazy, on click)
// ---------------------------------------------------------------------
async function fetchUnitsForIncident(incidentno, eidHint) {
  const num = String(incidentno || '').trim().toUpperCase();
  if (!num) return { status: 'error', units: [] };

  let resolved = null;
  if (eidHint) {
    resolved = { eid: String(eidHint), num };
  } else {
    const meta = state.incidentEidByNum.get(num);
    if (!meta || !meta.eid) {
      await fetchIncidentIndex();
    }
    resolved = state.incidentEidByNum.get(num) || null;
  }
  if (!resolved || !resolved.eid) {
    return { status: 'error', units: [], message: 'Incident not found in WebCAD unit index' };
  }

  for (const url of buildUnitCandidateUrls(resolved.eid, resolved.num)) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const html = await res.text();
      const units = parseUnitsHtml(html);
      // County returns a short message when none assigned
      if (/no units are currently assigned/i.test(html)) {
        return { status: 'empty', units: [] };
      }
      if (/invalid incident/i.test(html)) {
        continue;
      }
      if (units.length > 0) return { status: 'ok', units };
      if (units.length === 0 && /u-table|u-msg/i.test(html)) {
        return { status: 'empty', units: [] };
      }
    } catch (err) {
      continue;
    }
  }
  return { status: 'error', units: [], message: 'Could not load unit assignments' };
}

function parseUnitsHtml(html) {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const rows = Array.from(doc.querySelectorAll('table.u-table tbody tr, table tbody tr'));
    const units = [];
    rows.forEach((row) => {
      const cells = Array.from(row.querySelectorAll('td'));
      if (cells.length < 2) return;
      const unit = (cells[0].textContent || '').replace(/\s+/g, ' ').trim();
      const statusEl = cells[1].querySelector('.u-badge, span') || cells[1];
      const status = (statusEl.textContent || '').replace(/\s+/g, ' ').trim();
      const time = cells[2]
        ? (cells[2].textContent || '').replace(/\s+/g, ' ').trim()
        : '';
      if (unit) units.push({ unit, status, time });
    });
    return units;
  } catch (err) {
    return [];
  }
}

// ---------------------------------------------------------------------
// FEED CARD EXPAND — assigned units inline in the live feed column
// ---------------------------------------------------------------------
async function loadAndRenderUnits(inc, unitsEl) {
  if (!unitsEl || !inc) return;

  const num = (inc.incidentno || '').trim().toUpperCase();
  if (!num) {
    unitsEl.innerHTML =
      `<div class="card-units-empty">No incident number — unit list unavailable for this source.</div>`;
    return;
  }

  const cached = state.unitsCache.get(num);
  if (cached && (cached.status === 'ok' || cached.status === 'empty') &&
      (Date.now() - cached.fetchedAt) < 45000) {
    if (cached.status === 'ok') renderUnitsList(unitsEl, cached.units);
    else unitsEl.innerHTML =
      `<div class="card-units-empty">No units currently assigned to this incident.</div>`;
    return;
  }

  unitsEl.innerHTML = `<div class="card-units-loading">Loading assigned units…</div>`;
  state.unitsCache.set(num, { status: 'loading', units: [], fetchedAt: Date.now() });

  const result = await fetchUnitsForIncident(num, inc.eid);
  // Ignore if this card is no longer the expanded one
  if (state.expandedId !== inc.id) return;

  state.unitsCache.set(num, {
    status: result.status,
    units: result.units || [],
    fetchedAt: Date.now()
  });

  if (result.status === 'ok') {
    renderUnitsList(unitsEl, result.units);
  } else if (result.status === 'empty') {
    unitsEl.innerHTML =
      `<div class="card-units-empty">No units currently assigned to this incident.</div>`;
  } else {
    unitsEl.innerHTML =
      `<div class="card-units-empty">${escapeHtml(result.message || 'Unit information unavailable.')}</div>`;
  }
}

function renderUnitsList(container, units) {
  if (!units || units.length === 0) {
    container.innerHTML =
      `<div class="card-units-empty">No units currently assigned to this incident.</div>`;
    return;
  }

  const filtered = filterUnitsByStatus(units, state.unitStatusFilter);
  if (filtered.length === 0) {
    container.innerHTML =
      `<div class="card-units-empty">No units match the “${escapeHtml(state.unitStatusFilter)}” status filter.</div>`;
    return;
  }

  container.innerHTML = `
    <table class="card-units-table">
      <thead><tr><th>Unit</th><th>Status</th><th>Time</th></tr></thead>
      <tbody>
        ${filtered.map((u) => `
          <tr>
            <td class="du-unit">${escapeHtml(u.unit)}</td>
            <td><span class="du-status ${statusClass(u.status)}">${escapeHtml(u.status || '—')}</span></td>
            <td class="du-time">${escapeHtml(u.time || '')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

// Normalize a unit status string into a filter key.
function unitStatusKey(status) {
  const s = String(status || '').toLowerCase();
  if (/arriv|on\s*scene|onscene/.test(s)) return 'arrived';
  if (/enroute|en\s*route|respond/.test(s)) return 'enroute';
  if (/dispatch|assigned|queued/.test(s)) return 'dispatched';
  if (/clear|available|transport|returning/.test(s)) return 'clear';
  return 'other';
}

function statusClass(status) {
  const key = unitStatusKey(status);
  if (key === 'arrived') return 's-arrived';
  if (key === 'enroute') return 's-enroute';
  if (key === 'dispatched') return 's-dispatched';
  if (key === 'clear') return 's-clear';
  return 's-other';
}

function filterUnitsByStatus(units, filter) {
  if (!filter || filter === 'all') return units || [];
  return (units || []).filter((u) => unitStatusKey(u.status) === filter);
}

// True if cached unit data for this incident includes at least one unit
// matching the active unit-status filter (or filter is "all").
function incidentMatchesUnitFilter(inc) {
  if (!state.unitStatusFilter || state.unitStatusFilter === 'all') return true;
  const num = (inc.incidentno || '').trim().toUpperCase();
  if (!num) return false;
  const cached = state.unitsCache.get(num);
  if (!cached || cached.status === 'loading' || cached.status === 'error') {
    // Unknown — still show so the user can expand and load units
    return true;
  }
  if (cached.status === 'empty') return false;
  return filterUnitsByStatus(cached.units, state.unitStatusFilter).length > 0;
}

// ---------------------------------------------------------------------
// OVERLAYS — power outages + 511 road / winter / planned events
// ---------------------------------------------------------------------
// gis.montcopa.org GeoJSON has no Access-Control-Allow-Origin, so the
// browser blocks a direct fetch from GitHub Pages. Prefer the Worker
// relay, then public CORS proxies, then a direct attempt last.
function overlayCandidateUrls(key, upstreamUrl) {
  const list = [];
  const workerBase = CONFIG.sources.worker && CONFIG.sources.worker.baseUrl;
  if (workerBase) {
    list.push(workerBase.replace(/\/+$/, '') + '/overlay/' + key);
  }
  // Worker-only overlays (e.g. statewide 511PA) have no public upstream
  if (!upstreamUrl || upstreamUrl === 'worker-only') return list;
  list.push('https://api.allorigins.win/raw?url=' + encodeURIComponent(upstreamUrl));
  list.push('https://corsproxy.io/?url=' + encodeURIComponent(upstreamUrl));
  list.push(upstreamUrl);
  return list;
}

async function fetchJsonOverlay(key, upstreamUrl, timeoutMs) {
  const candidates = overlayCandidateUrls(key, upstreamUrl);
  const limit = timeoutMs == null ? 8000 : timeoutMs;
  let lastErr = null;
  for (const url of candidates) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), limit) : null;
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(url + sep + '_ts=' + Date.now(), {
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
      const data = JSON.parse(cleaned);
      if (!data || typeof data !== 'object') throw new Error('not an object');
      return data;
    } catch (err) {
      lastErr = err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastErr || new Error('overlay fetch failed: ' + key);
}

function normalizeTrains(geojson) {
  const features = (geojson && geojson.features) || [];
  return features.map((f, idx) => {
    const p = f.properties || {};
    let lat = null, lon = null;
    if (f.geometry && f.geometry.type === 'Point' && f.geometry.coordinates) {
      lon = f.geometry.coordinates[0];
      lat = f.geometry.coordinates[1];
    } else {
      const c = centroidOfGeometry(f.geometry);
      if (c) { lat = c.lat; lon = c.lon; }
    }
    if (lat == null || lon == null) return null;
    const op = p.operator || p.facility || 'Rail';
    const title = p.title || p.description || p.facility || 'Train';
    return {
      id: p.eventID ? String(p.eventID) : `train-${idx}`,
      incidentno: '',
      type: String(title).slice(0, 100),
      address: p.currentstop || p.nextstop || p.facility || '',
      municipality: p.facility || op,
      station: p.nextstop || '',
      dispatched: '',
      description: p.description || '',
      cat: 'train',
      severity: Number(p.late) > 0 ? 'late' : 'ok',
      lat, lon,
      geometry: null,
      source: p.source || 'train',
      _sortKey: Date.now()
    };
  }).filter(Boolean);
}


function wazeIconKey(alertType) {
  const t = String(alertType || '').toUpperCase();
  if (/ROAD_CLOSED|CLOSED/.test(t)) return 'waze-closed';
  if (/ACCIDENT/.test(t)) return 'waze-accident';
  if (/POLICE/.test(t)) return 'waze-police';
  if (/JAM/.test(t)) return 'waze-jam';
  if (/HAZARD|WEATHER/.test(t)) return 'waze-hazard';
  return 'waze';
}

function normalizeWazeAlerts(geojson) {
  const features = (geojson && geojson.features) || [];
  return features.map((f, idx) => {
    const p = f.properties || {};
    const g = f.geometry;
    let lat = null;
    let lon = null;
    if (g && g.type === 'Point' && Array.isArray(g.coordinates)) {
      lon = g.coordinates[0];
      lat = g.coordinates[1];
    }
    if (lat == null || lon == null) return null;
    const alertType = p.alert_type || p.type || 'ALERT';
    const subtype = p.subtype || '';
    const street = p.street || '';
    const city = p.city || '';
    const label = String(alertType).replace(/_/g, ' ');
    return {
      id: `waze-a-${p.uuid || p.objectid || idx}`,
      incidentno: '',
      type: subtype ? `WAZE · ${label} · ${String(subtype).replace(/_/g, ' ')}` : `WAZE · ${label}`,
      address: street || 'Waze alert',
      municipality: city,
      station: '',
      dispatched: '',
      description: [
        p.report_desc || '',
        p.reliability != null ? `Reliability ${p.reliability}` : '',
        p.confidence != null ? `Confidence ${p.confidence}` : ''
      ].filter(Boolean).join(' · '),
      cat: 'waze',
      iconKey: wazeIconKey(alertType),
      lat,
      lon,
      source: 'waze',
      _sortKey: p.pub_utc || Date.now()
    };
  }).filter(Boolean);
}

function normalizeWazeJams(geojson) {
  const features = (geojson && geojson.features) || [];
  return features.map((f, idx) => {
    const p = f.properties || {};
    const g = f.geometry;
    // Centroid of line for marker
    let lat = null;
    let lon = null;
    if (g && g.type === 'LineString' && Array.isArray(g.coordinates) && g.coordinates.length) {
      const mid = g.coordinates[Math.floor(g.coordinates.length / 2)];
      lon = mid[0];
      lat = mid[1];
    } else if (g && g.type === 'Point' && Array.isArray(g.coordinates)) {
      lon = g.coordinates[0];
      lat = g.coordinates[1];
    }
    if (lat == null || lon == null) return null;
    const level = p.level != null ? Number(p.level) : 0;
    const street = p.street || '';
    const city = p.city || '';
    const speed = p.speed_kmh != null ? `${p.speed_kmh} km/h` : '';
    const delay = p.delay_s != null && Number(p.delay_s) > 0 ? `${Math.round(p.delay_s / 60)} min delay` : '';
    return {
      id: `waze-j-${p.uuid || p.objectid || idx}`,
      incidentno: '',
      type: `WAZE · JAM L${level}`,
      address: street || 'Traffic jam',
      municipality: city,
      station: '',
      dispatched: '',
      description: [speed, delay, p.length_m != null ? `${Math.round(p.length_m)} m` : ''].filter(Boolean).join(' · '),
      cat: 'waze',
      iconKey: 'waze-jam',
      jamLevel: level,
      lat,
      lon,
      geometry: g || null,
      source: 'waze',
      _sortKey: p.pub_utc || Date.now()
    };
  }).filter(Boolean);
}



async function fetchSlowOverlays() {
  const jobs = [
    ['turnpike', 'worker-only', normalizeTurnpike],
    ['crimewatch', 'worker-only', normalizePressReports],
    ['pirr', 'worker-only', normalizePressReports],
  ];
  const results = await Promise.allSettled(
    jobs.map(([key, upstream]) => fetchJsonOverlay(key, upstream))
  );
  const items = [];
  results.forEach((result, i) => {
    if (result.status !== 'fulfilled' || !result.value) return;
    try {
      const normalized = jobs[i][2](result.value);
      items.push(...normalized);
    } catch (err) {
      console.warn('[kpsxplr] slow overlay failed:', jobs[i][0], err);
    }
  });
  return items;
}

async function fetchOverlays() {
  // Ticker-critical Worker JSON only — short timeout, no CORS proxy chain
  const jobs = [
    ['power', 'worker-only', normalizePowerOutages],
    ['trains', 'worker-only', normalizeTrains],
    // 511 statewide skipped unless PA511_API_KEY is set (was flooding CF 5xx metrics)
    ['nws', 'worker-only', normalizeIpawsAlerts],
    ['county-alerts', 'worker-only', normalizeCountyAlerts]
  ];

  const results = await Promise.allSettled(
    jobs.map(([key, upstream]) => fetchJsonOverlay(key, upstream, 7000))
  );

  const items = [];
  results.forEach((result, i) => {
    if (result.status !== 'fulfilled' || !result.value) {
      if (result.status === 'rejected') {
        console.warn('[kpsxplr] overlay failed:', jobs[i][0], result.reason);
      }
      return;
    }
    try {
      items.push(...jobs[i][2](result.value));
    } catch (err) {
      console.warn('[kpsxplr] overlay normalize failed:', jobs[i][0], err);
    }
  });
  return items;
}

/** Montco GIS / Waze — deferred so tickers are not blocked by CORS proxies */
async function fetchDeferredOverlays() {
  const urls = CONFIG.sources.overlays || {};
  const jobs = [
    ['road', urls.roadConditions, normalizeRoadConditions],
    ['winter', urls.winterConditions, normalizeWinterConditions],
    ['events', urls.plannedEvents, normalizePlannedEvents],
    ['wazeAlerts', urls.wazeAlerts, normalizeWazeAlerts],
    ['wazeJams', urls.wazeJams, normalizeWazeJams],
    ['nixle', 'worker-only', normalizeNixle]
  ].filter((j) => j[1] || j[0] === 'nixle');

  const results = await Promise.allSettled(
    jobs.map(([key, upstream]) => fetchJsonOverlay(key, upstream, 10000))
  );
  const items = [];
  results.forEach((result, i) => {
    if (result.status !== 'fulfilled' || !result.value) return;
    try {
      items.push(...jobs[i][2](result.value));
    } catch (_) {}
  });
  return items;
}

function mergeIncidentsIncremental(extra) {
  if (!extra || !extra.length) return false;
  const ids = new Set(state.incidents.map((i) => i.id));
  const add = extra.filter((i) => i && i.id && !ids.has(i.id));
  if (!add.length) return false;
  state.incidents = state.incidents.concat(add);
  state.incidents.sort(compareFeedOrder);
  return true;
}

function paintAfterMerge() {
  try { renderMarkers(); } catch (_) {}
  try { renderStats(); } catch (_) {}
  try { renderFeedList(); } catch (_) {}
  try { renderAlertsList(); } catch (_) {}
  try { renderTicker(); } catch (_) {}
  try { updateBadge(); } catch (_) {}
}

function normalizePowerOutages(fc) {
  const features = (fc && fc.features) || [];
  return features.map((f, idx) => {
    const p = f.properties || {};
    const customersOut = Number(p.customers_out || p.customersOut || p.CUSTOMERS_OUT || 0) || 0;
    if (customersOut <= 0) return null;

    let lat = null, lon = null;
    if (f.geometry && f.geometry.type === 'Point' && f.geometry.coordinates) {
      lon = f.geometry.coordinates[0];
      lat = f.geometry.coordinates[1];
    } else {
      const c = centroidOfGeometry(f.geometry);
      if (c) { lat = c.lat; lon = c.lon; }
    }
    if (lat == null || lon == null) return null;

    const pctRaw = p.percent_out != null ? p.percent_out : p.pct;
    const pct = pctRaw != null && pctRaw !== '' ? `${pctRaw}%` : '';
    const util = p.primary_utility || p.utilities || p.utility || 'Utility';
    const etr = p.etr && p.etr !== 'ETR-NULL' ? `ETR ${p.etr}` : '';
    const muni = p.municipality || p.countyName || p.COUNTY || p.name || '';
    const severity = p.severity || outageSeverity(pctRaw, customersOut);

    return {
      id: p.eventID || `outage-${muni || idx}`,
      incidentno: '',
      type: `POWER OUTAGE — ${String(util).toUpperCase()}`.slice(0, 80),
      address: `${customersOut.toLocaleString()} customers out${pct ? ` (${pct})` : ''}`,
      municipality: muni,
      county: String(muni || '').toLowerCase().replace(/\s+county$/, ''),
      station: '',
      dispatched: p.last_updated || p.last_updated || '',
      description: [etr, p.source ? `source: ${p.source}` : ''].filter(Boolean).join(' · '),
      cat: 'outage',
      severity,
      lat, lon,
      geometry: f.geometry && f.geometry.type !== 'Point' ? f.geometry : null,
      source: 'outage',
      _sortKey: toSortKey(p.last_updated) || Date.now()
    };
  }).filter(Boolean);
}





function normalizeNixle(geojson) {
  const features = (geojson && geojson.features) || [];
  const maxAge = 14 * 864e5; // hard drop older than 14d even if Worker slips
  return features.map((f, i) => {
    const p = f.properties || {};
    const coords = f.geometry && f.geometry.coordinates;
    let lon = null, lat = null;
    if (coords) { lon = coords[0]; lat = coords[1]; }
    const title = cleanAlertText(p.eventType || 'Nixle alert');
    const sent = p.sent || '';
    const sortKey = relativeOrDateToMs(sent);
    // Drop ancient relative posts (years/months)
    if (/year|month/i.test(String(sent))) return null;
    if (sortKey && Date.now() - sortKey > maxAge) return null;
    return {
      id: p.eventID ? String(p.eventID) : `nixle-${i}`,
      incidentno: '',
      type: String(title).slice(0, 120),
      address: cleanAlertText(p.address || title),
      municipality: p.municipality || p.countyName || '',
      station: '',
      dispatched: sent,
      description: cleanAlertText(p.description || ''),
      cat: 'nixle',
      lat, lon,
      source: 'nixle',
      agency: p.municipality || p.countyName || 'Nixle',
      url: p.url || '',
      _approx: !!p._approx,
      _sortKey: sortKey || Date.now()
    };
  }).filter((x) => x && x.type);
}

function parseEmbeddedDateMs(text) {
  const s = String(text || '');
  let m = s.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    const d = new Date(y, Number(m[1]) - 1, Number(m[2]));
    if (!isNaN(d.getTime())) return d.getTime();
  }
  m = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(\d{4})\b/i
  );
  if (m) {
    const d = new Date(m[1] + ' ' + m[2] + ', ' + m[3]);
    if (!isNaN(d.getTime())) return d.getTime();
  }
  return 0;
}

function normalizeCountyAlerts(geojson) {
  const features = (geojson && geojson.features) || [];
  const maxAge = 30 * 864e5;
  return features.map((f, i) => {
    const p = f.properties || {};
    const coords = f.geometry && f.geometry.coordinates;
    let lon = null, lat = null;
    if (coords) { lon = coords[0]; lat = coords[1]; }
    if (lat == null || lon == null) return null;
    let title = cleanAlertText(String(p.eventType || 'COUNTY ALERT')).replace(/\s*Read On\.?\.?\.?\s*$/i, '').trim();
    if (!title) return null;
    const cat = p.category || 'other';
    const sent = p.sent || '';
    let sortKey = relativeOrDateToMs(sent) || parseEmbeddedDateMs(title) || parseEmbeddedDateMs(p.address || '');
    // Drop historical Alert Center posts
    if (sortKey && Date.now() - sortKey > maxAge) return null;
    return {
      id: p.eventID ? String(p.eventID) : `alert-${i}`,
      incidentno: '',
      type: title.slice(0, 100),
      address: cleanAlertText(p.address || title).slice(0, 160),
      municipality: p.municipality || p.countyName || '',
      station: '',
      dispatched: sent || (sortKey ? new Date(sortKey).toISOString() : ''),
      description: p.description || '',
      cat: cat === 'other' ? 'traffic' : cat,
      lat, lon,
      county: p.county || null,
      source: 'alertcenter',
      agency: (p.countyName || p.municipality || 'Alert Center') + ' Alert Center',
      url: p.url || '',
      _approx: !!p._approx,
      _sortKey: sortKey || 0
    };
  }).filter(Boolean);
}

function normalizeIpawsAlerts(geojson) {
  const features = (geojson && geojson.features) || [];
  return features.map((f, i) => {
    const p = f.properties || {};
    const coords = f.geometry && f.geometry.coordinates;
    if (!coords) return null;
    const [lon, lat] = coords;
    const sev = String(p.severity || '').toLowerCase();
    return {
      id: p.eventID ? String(p.eventID) : `ipaws-${i}`,
      incidentno: '',
      type: `ALERT — ${p.eventType || p.title || 'IPAWS'}`.slice(0, 100),
      address: p.areaDesc || p.countyName || '',
      municipality: p.countyName || '',
      station: p.sender || '',
      dispatched: p.sent || '',
      description: p.title || p.description || '',
      cat: 'ipaws',
      severity: sev,
      lat, lon,
      geometry: p._polygon || null,
      source: p.source || 'ipaws',
      url: p.url || '',
      _sortKey: toSortKey(p.sent) || Date.now()
    };
  }).filter(Boolean);
}

function normalizePressReports(geojson) {
  const features = (geojson && geojson.features) || [];
  return features.map((f, i) => {
    const p = f.properties || {};
    const coords = f.geometry && f.geometry.coordinates;
    if (!coords) return null;
    const [lon, lat] = coords;
    if (lat == null || lon == null) return null;
    const src = (p.source || '').toLowerCase();
    const cat = src.includes('pirr') || src.includes('psp')
      ? 'pirr'
      : src.includes('crimewatch')
        ? 'crimewatch'
        : (p.category || 'crimewatch');
    const prefix = cat === 'pirr' ? 'PSP' : 'CW';
    return {
      id: `${cat}-${p.eventID || p.id || i}`,
      incidentno: p.eventID ? String(p.eventID) : '',
      type: `${prefix} — ${(p.title || p.description || 'Press report').slice(0, 80)}`,
      address: p.location || p.address || p.agency || '',
      municipality: p.municipality || p.agency || p.countyName || '',
      station: '',
      dispatched: p.date || p.lastUpdate || '',
      description: p.description || p.title || '',
      cat,
      severity: p.severity || 'info',
      lat,
      lon,
      county: (p.countyName || p.county || '').toLowerCase().replace(/\s+county$/, ''),
      geometry: null,
      source: cat,
      url: p.url || '',
      _approx: !!p._approx,
      _sortKey: toSortKey(p.date || p.lastUpdate) || Date.now()
    };
  }).filter(Boolean);
}


function normalizeTurnpike(fc) {
  const items = normalizeRoadConditions(fc) || [];
  return items.map((it) => ({
    ...it,
    id: String(it.id || '').replace(/^road511-/, 'turnpike-'),
    cat: 'turnpike',
    source: 'turnpike',
    type: String(it.type || '').replace(/^511 /, 'TURNPIKE ')
  }));
}

function normalizeRoadConditions(fc) {
  const features = fc.features || [];
  return features.map((f, idx) => {
    const p = f.properties || {};
    let lat = null, lon = null;
    if (f.geometry && f.geometry.type === 'Point') {
      [lon, lat] = f.geometry.coordinates;
    } else {
      const c = centroidOfGeometry(f.geometry);
      if (c) { lat = c.lat; lon = c.lon; }
    }
    if (lat == null || lon == null) return null;
    const eventType = (p.eventType || p.severity || 'road condition').toUpperCase();
    const lane = p.laneStatus || p.severity || '';
    return {
      id: `road511-${p.eventID || idx}`,
      incidentno: p.eventID ? String(p.eventID) : '',
      type: `511 ${eventType}${lane ? ' — ' + String(lane).toUpperCase() : ''}`,
      address: p.facility || p.description || 'Road condition',
      municipality: p.incidentMuniName || p.countyName || '',
      station: '',
      dispatched: p.lastUpdate || p.createTime || '',
      description: p.description || '',
      cat: 'road511',
      severity: String(p.severity || lane || '').toLowerCase(),
      lat, lon,
      geometry: null,
      source: 'road511',
      _sortKey: toSortKey(p.lastUpdate || p.createTime) || Date.now()
    };
  }).filter(Boolean);
}

function normalizeWinterConditions(fc) {
  const features = fc.features || [];
  return features.map((f, idx) => {
    const p = f.properties || {};
    const cond = String(p.condition || p.condClass || 'Unknown');
    // Skip fully clear segments to reduce map noise (still available if filter set)
    const isClear = /^clear$/i.test(cond) || /^clear$/i.test(p.condClass || '');
    if (isClear) return null;
    const c = centroidOfGeometry(f.geometry);
    if (!c) return null;
    return {
      id: `winter-${p.roadSectionID || idx}`,
      incidentno: p.roadSectionID ? String(p.roadSectionID) : '',
      type: `WINTER — ${cond.toUpperCase()}`,
      address: p.facility || [p.fromLoc, p.toLoc].filter(Boolean).join(' → ') || 'Road section',
      municipality: p.countyName || '',
      station: '',
      dispatched: p.lastUpdate || '',
      description: [p.fromLoc, p.toLoc].filter(Boolean).join(' → '),
      cat: 'winter',
      severity: String(p.condClass || cond).toLowerCase(),
      lat: c.lat,
      lon: c.lon,
      geometry: f.geometry,
      source: 'winter',
      _sortKey: toSortKey(p.lastUpdate) || Date.now()
    };
  }).filter(Boolean);
}

function normalizePlannedEvents(fc) {
  const features = fc.features || [];
  return features.map((f, idx) => {
    const p = f.properties || {};
    let lat = null, lon = null;
    if (f.geometry && f.geometry.type === 'Point') {
      [lon, lat] = f.geometry.coordinates;
    } else {
      const c = centroidOfGeometry(f.geometry);
      if (c) { lat = c.lat; lon = c.lon; }
    }
    if (lat == null || lon == null) return null;
    const title = p.eventType || p.description || p.facility || 'Planned event';
    return {
      id: `planned-${p.eventID || idx}`,
      incidentno: p.eventID ? String(p.eventID) : '',
      type: `PLANNED — ${String(title).toUpperCase()}`,
      address: p.facility || p.description || 'Planned event',
      municipality: p.incidentMuniName || p.countyName || '',
      station: '',
      dispatched: p.lastUpdate || p.createTime || '',
      description: p.description || '',
      cat: 'planned',
      severity: String(p.severity || '').toLowerCase(),
      lat, lon,
      geometry: f.geometry && f.geometry.type !== 'Point' ? f.geometry : null,
      source: 'planned',
      _sortKey: toSortKey(p.lastUpdate || p.createTime) || Date.now()
    };
  }).filter(Boolean);
}

// ---------------------------------------------------------------------
// REFRESH ORCHESTRATION
// ---------------------------------------------------------------------
async function refreshAll() {
  setRefreshCountdown();

  // Refresh eid↔incidentno index in parallel (used by the units panel).
  fetchIncidentIndex().catch(() => {});

  let combined = [];
  let activeSource = null;

  // 0) Multi-county via Worker (Montgomery + Chester + York, …)
  const multi = await fetchMultiCountyIncidents();
  if (multi && multi.length) {
    combined = multi;
    activeSource = 'multi';
    setSourceStatus('arcgis', 'live');
    setSourceStatus('rss', 'live');
    const lbl = document.getElementById('lbl-arcgis');
    if (lbl) {
      const liveN = Object.values(state.liveCountyStatus).filter((s) => s === 'live').length;
      lbl.textContent = `LIVE · ${liveN} COUNTIES`;
    }
  }

  // 1) Fallback: Montco WebCAD HTML list (incident # + eid → units work).
  if (combined.length === 0) {
    const webcadIncidents = await fetchWebcadIncidents();
    if (webcadIncidents && webcadIncidents.length) {
      combined = webcadIncidents.map((inc) => ({ ...inc, county: inc.county || 'montgomery' }));
      activeSource = 'webcad';
      setSourceStatus('arcgis', 'down');
      setSourceStatus('rss', 'live');
    }
  }

  // 2) Fallback: RSS (no incident numbers → units unavailable)
  if (combined.length === 0) {
    const rssIncidents = await fetchRss();
    if (rssIncidents && rssIncidents.length) {
      combined = rssIncidents.map((inc) => ({ ...inc, county: inc.county || 'montgomery' }));
      activeSource = 'rss';
    }
  }

  // 3) Last resort list: ArcGIS FeatureServer if WebCAD HTML + RSS both fail
  if (combined.length === 0) {
    const arcgisIncidents = await fetchArcgis();
    if (arcgisIncidents && arcgisIncidents.length) {
      combined = arcgisIncidents.map((inc) => ({ ...inc, county: inc.county || 'montgomery' }));
      activeSource = 'arcgis';
    }
  }

  // 3b) Attach map pins from Montco WebCAD 911 map FeatureServer (by incident #)
  if (combined.length && activeSource !== 'arcgis' && activeSource !== 'multi') {
    try {
      const coordMap = await fetchCadCoordIndex();
      const applied = applyCadCoords(combined, coordMap);
      console.info('[kpsxplr] applied', applied, 'coords from county map feed');
    } catch (err) {
      console.warn('[kpsxplr] coord merge failed', err);
    }
  }

  // First paint ASAP with CAD only so Live Dispatch ticker is not empty
  if (combined.length === 0 && CONFIG.demoAfterFailedSources) {
    combined = getDemoIncidents();
    activeSource = 'demo';
    state.isDemo = true;
  } else {
    state.isDemo = false;
  }
  state.activeIncidentSource = activeSource;

  if (activeSource === 'rss' || activeSource === 'webcad') {
    loadGeocodeCacheFromStorage();
    for (const inc of combined) {
      if (inc.lat != null || (inc.source !== 'rss' && inc.source !== 'webcad')) continue;
      const key = `${inc.address}|${inc.municipality || ''}`.toLowerCase().trim();
      const cached = state.geocodeCache.get(key);
      if (cached && cached.lat != null) {
        inc.lat = cached.lat;
        inc.lon = cached.lon;
      }
    }
  }

  combined.sort(compareFeedOrder);
  if (!state.isDemo) detectAndAlertNewIncidents(combined);
  state.incidents = combined;

  // Kick ticker + alerts + map from CAD immediately
  try { renderTicker(); } catch (_) {}
  try { renderAlertsList(); } catch (_) {}

  // Parallel: ticker overlays + PEMA (do not serialize behind PDF parse)
  const [overlaySettled, pemaSettled] = await Promise.allSettled([
    fetchOverlays(),
    fetchPemaMajors()
  ]);
  if (overlaySettled.status === 'fulfilled' && overlaySettled.value && overlaySettled.value.length) {
    mergeIncidentsIncremental(overlaySettled.value);
  } else if (overlaySettled.status === 'rejected') {
    console.warn('[kpsxplr] overlay fetch failed', overlaySettled.reason);
  }
  if (pemaSettled.status === 'fulfilled' && pemaSettled.value && pemaSettled.value.length) {
    mergeIncidentsIncremental(pemaSettled.value);
  } else if (pemaSettled.status === 'rejected') {
    console.warn('[kpsxplr] PEMA merge failed', pemaSettled.reason);
  }
  try { renderTicker(); } catch (_) {}
  try { renderAlertsList(); } catch (_) {}

  if (activeSource === 'arcgis' || activeSource === 'rss' || activeSource === 'webcad' || activeSource === 'multi') {
    if (activeSource === 'webcad') setSourceStatus('rss', 'live');
    else setSourceStatus(activeSource, 'live');
  } else if (activeSource === 'demo') {
    const primaryLbl = document.getElementById('lbl-arcgis');
    const primaryDot = document.getElementById('dot-arcgis');
    if (primaryLbl) primaryLbl.textContent = 'DEMO DATA · OFFLINE';
    if (primaryDot) primaryDot.className = 'dot down';
  }

  const demoBanner = document.getElementById('demo-banner');
  if (demoBanner) {
    if (state.isDemo) {
      demoBanner.textContent = '⚠ Live feeds unreachable — showing sample data';
      demoBanner.classList.add('show');
    } else {
      demoBanner.classList.remove('show');
    }
  }

  // Preserve map camera across data refresh (do NOT invalidateSize here —
  // that was recentering the map on a broken layout mid-reflow).
  let savedView = null;
  if (state.map) {
    try {
      const c = state.map.getCenter();
      savedView = { lat: c.lat, lon: c.lng, zoom: state.map.getZoom() };
    } catch (err) { /* ignore */ }
  }

  // Paint list + pins; isolate failures so a ticker/feed error cannot blank the UI
  try { renderMarkers(); } catch (err) { console.warn('[kpsxplr] renderMarkers', err); }
  try { renderStats(); } catch (err) { console.warn('[kpsxplr] renderStats', err); }
  try { renderFeedList(); } catch (err) { console.warn('[kpsxplr] renderFeedList', err); }
  try { renderAlertsList(); } catch (err) { console.warn('[kpsxplr] renderAlertsList', err); }
  try { renderTicker(); } catch (err) { console.warn('[kpsxplr] renderTicker', err); }
  try { updateBadge(); } catch (err) { /* ignore */ }

  if (state.map) {
    try {
      if (savedView && isInCountyRegion(savedView.lat, savedView.lon)) {
        state.map.setView([savedView.lat, savedView.lon], savedView.zoom, { animate: false });
      } else {
        state.map.setView(CONFIG.map.center, CONFIG.map.zoom, { animate: false });
      }
    } catch (err) { /* ignore */ }
  }

  // Re-assert layout after paint (guards against transient grid collapse)
  requestAnimationFrame(() => {
    const feed = document.querySelector('.feed-rail');
    const stack = document.querySelector('.ticker-stack');
    if (feed) feed.style.display = 'flex';
    if (stack) stack.style.display = 'flex';
    try {
      if (state.map) state.map.invalidateSize({ animate: false });
    } catch (_) {}
  });

  // 4) Geocode remaining RSS addresses in background (pins fill in progressively)
  if (activeSource === 'rss' || activeSource === 'webcad') {
    geocodeIncidents(state.incidents)
      .then(() => {
        renderMarkers();
        renderFeedList();
        try { renderAlertsList(); } catch (_) {}
        updateBadge();
      })
      .catch((err) => console.warn('[kpsxplr] geocode batch failed', err));
  }

  // Deferred: Montco GIS / Waze (CORS proxies) + scrapers — keep tickers snappy
  Promise.allSettled([fetchDeferredOverlays(), fetchSlowOverlays()])
    .then((results) => {
      let changed = false;
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value && r.value.length) {
          if (mergeIncidentsIncremental(r.value)) changed = true;
        }
      }
      if (changed) paintAfterMerge();
    })
    .catch((err) => console.warn('[kpsxplr] deferred overlays', err));
}

// ---------------------------------------------------------------------
// RENDER: stats / feed list / ticker
// ---------------------------------------------------------------------
function renderStats() {
  const counts = {
    fire: 0, ems: 0, traffic: 0,
    outage: 0, road511: 0, winter: 0, planned: 0, train: 0, waze: 0, other: 0
  };
  const visible = state.incidents.filter((i) => {
    if (state.activeCounty && state.activeCounty !== 'all' && i.county && i.county !== state.activeCounty) return false;
    return true;
  });
  visible.forEach((i) => { counts[i.cat] = (counts[i.cat] || 0) + 1; });
  const set = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
  set('stat-all', visible.length);
  set('stat-fire', counts.fire);
  set('stat-ems', counts.ems);
  set('stat-traffic', counts.traffic);
  set('stat-outage', counts.outage);
  set('stat-road511', counts.road511);
  set('stat-winter', counts.winter);
  set('stat-planned', counts.planned);
  set('stat-train', counts.train);
  set('stat-waze', counts.waze);
}

function renderFeedList() {
  const list = document.getElementById('feed-list');
  const filtered = state.incidents.filter((i) => {
    if (i.cat === 'waze' && !(state.layerToggles && state.layerToggles.waze)) return false;
    if (state.activeFilter !== 'all' && i.cat !== state.activeFilter) return false;
    if (state.activeCounty && state.activeCounty !== 'all' && i.county && i.county !== state.activeCounty) return false;
    return incidentMatchesUnitFilter(i);
  });

  if (filtered.length === 0) {
    const catBit = state.activeFilter === 'all' ? '' : state.activeFilter.toUpperCase() + ' ';
    const unitBit = state.unitStatusFilter === 'all' ? '' : ` WITH UNIT STATUS “${state.unitStatusFilter.toUpperCase()}”`;
    const coBit = state.activeCounty && state.activeCounty !== 'all' ? state.activeCounty.toUpperCase() + ' ' : '';
    list.innerHTML = `<div class="feed-empty">NO ${coBit}${catBit}INCIDENTS${unitBit} ACTIVE</div>`;
    return;
  }

  list.innerHTML = filtered.slice(0, 80).map((i) => {
    const expanded = i.id === state.expandedId;
    return `
    <div class="incident-card ${i.id === state.selectedId ? 'selected' : ''} ${expanded ? 'expanded' : ''}"
         data-cat="${i.cat}" data-id="${i.id}" aria-expanded="${expanded}">
      <div class="top-row">
        <div class="type">${escapeHtml(i.nature || i.type || i.cat || 'INCIDENT')}</div>
        <div class="time">${escapeHtml(relativeTime(i._sortKey))}</div>
      </div>
      <div class="loc">${i.county ? `<span class="county-tag">${escapeHtml(String(i.county).toUpperCase())}</span> ` : ''}${escapeHtml(i.address || '')}${i.municipality ? ' · ' + escapeHtml(i.municipality) : ''}</div>
      ${i.description ? `<div class="desc">${escapeHtml(i.description)}</div>` : ''}
      <div class="meta">
        ${i.incidentno ? `<span>${escapeHtml(i.incidentno)}</span>` : ''}
        ${i.station ? `<span>STA ${escapeHtml(i.station)}</span>` : ''}
        ${i.dispatched ? `<span>${escapeHtml(i.dispatched)}</span>` : ''}
        <span class="${i.lat != null ? 'geo-yes' : 'geo-no'}">${i.lat != null ? 'MAPPED' : 'NO GEO'}</span>
        <span>${i.source === 'webcad' ? 'WEBCAD' : i.source === 'rss' ? 'RSS' : escapeHtml(String(i.source || '').toUpperCase())}</span>
      </div>
      <div class="expand-hint">${expanded ? '▲ Hide units' : '▼ Units / zoom'}</div>
      <div class="card-units" ${expanded ? '' : 'hidden'}>
        <div class="card-units-label">Assigned units</div>
        <div class="card-units-body">
          ${expanded ? '<div class="card-units-loading">Loading assigned units…</div>' : ''}
        </div>
      </div>
    </div>
  `;
  }).join('');

  list.querySelectorAll('.incident-card').forEach((card) => {
    card.addEventListener('click', () => selectIncident(card.dataset.id));
  });

  // Lazy-load units into the expanded card (if any)
  if (state.expandedId) {
    const inc = state.incidents.find((i) => i.id === state.expandedId);
    const body = list.querySelector(
      `.incident-card[data-id="${CSS.escape(state.expandedId)}"] .card-units-body`
    );
    if (inc && body) loadAndRenderUnits(inc, body);
  }
}

function selectIncident(id) {
  const inc = state.incidents.find((i) => i.id === id);
  if (!inc) return;

  // Ticker click on Waze → turn the layer on so the pin is visible
  if (inc.cat === 'waze' && state.layerToggles && !state.layerToggles.waze) {
    state.layerToggles.waze = true;
    const btn = document.getElementById('toggle-waze');
    if (btn) {
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    }
  }

  // Toggle expand in the feed list: click again collapses.
  const collapsing = state.expandedId === id;
  state.expandedId = collapsing ? null : id;
  state.selectedId = collapsing ? null : id;

  // Zoom / popup when opening. Geocode on demand if pin not ready yet.
  if (!collapsing) {
    const zoomTo = (lat, lon) => {
      if (!state.map || lat == null || lon == null) return;
      state.map.flyTo([lat, lon], Math.max(state.map.getZoom(), 15), {
        animate: true,
        duration: 0.6
      });
      const marker = state.markers.get(inc.id);
      if (marker) setTimeout(() => marker.openPopup(), 350);
    };

    if (inc.lat != null && inc.lon != null) {
      zoomTo(inc.lat, inc.lon);
    } else if (inc.address && inc.address !== 'Address unavailable') {
      geocodeAddress(inc.address, inc.municipality).then((geo) => {
        if (!geo) return;
        // Still the selected/expanded card?
        const current = state.incidents.find((i) => i.id === id);
        if (!current) return;
        current.lat = geo.lat;
        current.lon = geo.lon;
        renderMarkers();
        renderFeedList();
        if (state.selectedId === id) zoomTo(geo.lat, geo.lon);
      });
    }
  }

  renderFeedList();

  // Keep the expanded card in view inside the feed column
  if (state.expandedId) {
    const card = document.querySelector(
      `.incident-card[data-id="${CSS.escape(state.expandedId)}"]`
    );
    if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function tickerClassFor(cat) {
  if (cat === 'fire') return 'tk-fire';
  if (cat === 'ems') return 'tk-ems';
  if (cat === 'traffic') return 'tk-traffic';
  if (cat === 'road511' || cat === 'turnpike') return 'tk-road511';
  if (cat === 'winter') return 'tk-winter';
  if (cat === 'planned') return 'tk-planned';
  if (cat === 'waze') return 'tk-waze';
  if (cat === 'train') return 'tk-train';
  if (cat === 'pema') return 'tk-pema';
  if (cat === 'nixle') return 'tk-nixle';
  if (cat === 'outage') return 'tk-outage';
  if (cat === 'ipaws') return 'tk-traffic';
  return '';
}

function tickerItemHtml(i) {
  const cls = tickerClassFor(i.cat);
  const loc = `${i.address || ''}${i.municipality ? ', ' + i.municipality : ''}`;
  return `<span class="tk-item ${cls}" data-id="${escapeHtml(i.id)}" role="button" tabindex="0" title="Zoom to on map">● ${escapeHtml(i.type)} — ${escapeHtml(loc)}</span>`;
}

function fillTicker(el, items, emptyMsg) {
  if (!el) return;

  const list = items || [];
  const sig = list.length
    ? list.map((i) => i.id).join('|')
    : 'empty:' + emptyMsg;
  // Skip DOM rebuild when nothing changed — prevents layout thrash on each refresh
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;

  if (list.length === 0) {
    el.innerHTML = `<span class="tk-empty">${emptyMsg}</span>`;
    el.style.animationDuration = '80s';
    return;
  }
  // Duplicate content so the loop feels continuous (-50% keyframes)
  const html = list.map(tickerItemHtml).join('');
  el.innerHTML = html + html;
  // Readable pace: ~8s per item, floor 60s
  el.style.animationDuration = `${Math.max(60, list.length * 8)}s`;
  el.querySelectorAll('.tk-item[data-id]').forEach((node) => {
    const go = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = node.getAttribute('data-id');
      if (!id) return;
      if (state.map) {
        const c = state.map.getCenter();
        if (!isInCountyRegion(c.lat, c.lng)) {
          state.map.setView(CONFIG.map.center, CONFIG.map.zoom, { animate: false });
        }
      }
      try { selectIncident(id); } catch (_) {}
      try { openAlertModal(id); } catch (_) {}
    };
    node.addEventListener('click', go);
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') go(e);
    });
  });
}

function renderTicker() {
  const overlayCats = new Set([
    'road511', 'winter', 'planned', 'turnpike', 'ipaws', 'waze', 'outage', 'train', 'pema'
  ]);

  const pema = state.incidents
    .filter((i) => i.cat === 'pema' || i.source === 'pema' || i._pema)
    .slice(0, 25);
  const power = state.incidents.filter((i) => i.cat === 'outage').slice(0, 30);
  const traffic = state.incidents
    .filter((i) =>
      ['traffic', 'road511', 'winter', 'planned', 'turnpike', 'ipaws', 'waze'].includes(i.cat)
    )
    .slice(0, 40);
  // Live Dispatch = county CAD fire/EMS/traffic (exclude pure overlay sources)
  const dispatch = state.incidents
    .filter((i) => {
      if (!['fire', 'ems', 'traffic'].includes(i.cat)) return false;
      if (overlayCats.has(i.cat) && i.cat !== 'traffic') return false;
      const s = String(i.source || '');
      if (['outage', 'train', 'pema', 'waze', 'road', 'winter', 'planned', '511', 'nws', 'turnpike'].includes(s)) {
        return false;
      }
      return true;
    })
    .slice(0, 40);
  const nixle = state.incidents
    .filter((i) => i.cat === 'nixle' || i.source === 'nixle')
    .slice(0, 40);

  fillTicker(document.getElementById('ticker-pema'), pema, 'No PEMA significant events in latest report…');
  fillTicker(document.getElementById('ticker-power'), power, 'No active power outages reported…');
  fillTicker(document.getElementById('ticker-traffic'), traffic, 'No traffic / road alerts…');
  fillTicker(document.getElementById('ticker-dispatch'), dispatch, 'No active fire / EMS / CAD traffic…');
  fillTicker(document.getElementById('ticker-nixle'), nixle, 'No Nixle alerts…');
}


// ---------------------------------------------------------------------
// TEXT ALERTS COLUMN + FLOATING READER
// ---------------------------------------------------------------------

/** Parse absolute dates or Nixle-style relative ("3 days ago", "2 years, 7 months") → epoch ms */
function relativeOrDateToMs(raw) {
  if (raw == null || raw === '') return 0;
  const s = String(raw).trim();
  const abs = Date.parse(s);
  if (!isNaN(abs)) return abs;
  let ms = 0;
  const y = s.match(/(\d+)\s*years?/i);
  const mo = s.match(/(\d+)\s*months?/i);
  const w = s.match(/(\d+)\s*weeks?/i);
  const d = s.match(/(\d+)\s*days?/i);
  const h = s.match(/(\d+)\s*hours?/i);
  const mi = s.match(/(\d+)\s*min/i);
  if (y) ms += Number(y[1]) * 365.25 * 864e5;
  if (mo) ms += Number(mo[1]) * 30.4 * 864e5;
  if (w) ms += Number(w[1]) * 7 * 864e5;
  if (d) ms += Number(d[1]) * 864e5;
  if (h) ms += Number(h[1]) * 3600e3;
  if (mi) ms += Number(mi[1]) * 60e3;
  if (ms > 0) return Date.now() - ms;
  if (/just now|moments? ago|seconds? ago/i.test(s)) return Date.now();
  return 0;
}

function alertAgeMs(inc) {
  if (inc && inc._sortKey != null && Number(inc._sortKey) > 1e11) return Number(inc._sortKey);
  return relativeOrDateToMs(inc && (inc.dispatched || inc.sent || ''));
}

function cleanAlertText(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&raquo;/gi, '')
    .replace(/&laquo;/gi, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#\d+;/g, ' ')
    .replace(/More\s*»?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function alertSortKey(inc) {
  let t = alertAgeMs(inc);
  if (!t && inc) {
    t = parseEmbeddedDateMs(inc.type || '') || parseEmbeddedDateMs(inc.address || '') || parseEmbeddedDateMs(inc.description || '');
  }
  return t || 0;
}

function formatAlertWhen(inc) {
  const raw = inc.dispatched || inc.sent || '';
  if (!raw) return '';
  try {
    const d = new Date(raw);
    if (!isNaN(d.getTime()) && d.getFullYear() > 2000) {
      return d.toLocaleString('en-US', {
        month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit'
      });
    }
  } catch (_) {}
  // Relative Nixle strings already human-readable
  return String(raw).replace(/\s+ago$/i, ' ago').slice(0, 24);
}

function alertBodyText(inc) {
  const parts = [];
  if (inc.description) parts.push(String(inc.description).trim());
  if (inc.address && (!inc.description || !String(inc.description).includes(inc.address))) {
    parts.push(String(inc.address).trim());
  }
  if (inc.nature && inc.nature !== inc.type) parts.push(String(inc.nature).trim());
  if (inc.instruction) parts.push(String(inc.instruction).trim());
  if (!parts.length) parts.push('(No additional text for this alert.)');
  return parts.join('\n\n');
}

function agencyLabel(inc) {
  return (
    inc.agency ||
    inc.municipality ||
    (inc.source && String(inc.source).toUpperCase()) ||
    (inc.cat && String(inc.cat).toUpperCase()) ||
    'Unknown'
  );
}

function rebuildAgencyDropdown(list) {
  const sel = document.getElementById('alerts-agency');
  if (!sel) return;
  const current = state.alertsAgency || 'all';
  const names = [...new Set(list.map(agencyLabel).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );
  const opts =
    `<option value="all">All agencies (${names.length})</option>` +
    names
      .map(
        (n) =>
          `<option value="${escapeHtml(n)}"${n === current ? ' selected' : ''}>${escapeHtml(n)}</option>`
      )
      .join('');
  // Preserve selection if still valid
  sel.innerHTML = opts;
  if (current !== 'all' && !names.includes(current)) {
    state.alertsAgency = 'all';
    sel.value = 'all';
  } else {
    sel.value = current;
  }
}

function renderAlertsList() {
  const el = document.getElementById('alerts-list');
  const countEl = document.getElementById('alerts-count');
  if (!el) return;

  let list = (state.incidents || []).slice();
  // County filter
  if (state.activeCounty && state.activeCounty !== 'all') {
    list = list.filter((i) => !i.county || i.county === state.activeCounty);
  }
  // Category filter (same as feed)
  if (state.activeFilter && state.activeFilter !== 'all') {
    list = list.filter((i) => i.cat === state.activeFilter);
  }

  // Age filter (default 7 days) — absolute, relative, or date embedded in title
  const ageDays = Number(state.alertsAgeDays);
  if (ageDays && ageDays > 0) {
    const cutoff = Date.now() - ageDays * 864e5;
    list = list.filter((i) => {
      const t = alertSortKey(i);
      const src = String(i.source || '');
      // Alert Center / Nixle / PEMA must be dated and recent
      if (src === 'alertcenter' || src === 'nixle' || i.cat === 'nixle' || i.cat === 'pema' || i._pema) {
        if (!t) return false;
        return t >= cutoff;
      }
      // Live CAD without timestamp: keep
      if (!t) return true;
      return t >= cutoff;
    });
  } else {
    // Even on "All", hard-drop Alert Center items older than 1 year
    const hard = Date.now() - 365 * 864e5;
    list = list.filter((i) => {
      if (i.source !== 'alertcenter' && i.source !== 'nixle') return true;
      const t = alertSortKey(i);
      if (!t) return i.source !== 'alertcenter';
      return t >= hard;
    });
  }

  // Rebuild agency list from age/county-filtered set
  rebuildAgencyDropdown(list);

  if (state.alertsAgency && state.alertsAgency !== 'all') {
    list = list.filter((i) => agencyLabel(i) === state.alertsAgency);
  }

  const sort = state.alertsSort || 'date-desc';
  if (sort === 'agency') {
    list.sort((a, b) => {
      const aa = agencyLabel(a).localeCompare(agencyLabel(b), undefined, { sensitivity: 'base' });
      if (aa) return aa;
      return alertSortKey(b) - alertSortKey(a);
    });
  } else if (sort === 'date-asc') {
    list.sort((a, b) => alertSortKey(a) - alertSortKey(b));
  } else {
    list.sort((a, b) => alertSortKey(b) - alertSortKey(a));
  }

  if (countEl) countEl.textContent = String(list.length) + (list.length === 1 ? ' alert' : ' alerts');

  if (!list.length) {
    el.innerHTML = '<div class="alerts-empty">No alerts for this sort / age / agency filter…</div>';
    return;
  }

  const maxRows = 200;
  const shown = list.slice(0, maxRows);
  const selected = state.selectedAlertId || state.expandedId || null;

  el.innerHTML =
    shown
      .map((inc) => {
        const cat = escapeHtml(inc.cat || 'other');
        const title = escapeHtml(cleanAlertText(inc.type || inc.nature || 'Alert'));
        const agency = escapeHtml(agencyLabel(inc));
        const meta = escapeHtml(
          cleanAlertText([inc.address].filter(Boolean).join(' · ').slice(0, 140))
        );
        const src = escapeHtml(String(inc.source || inc.cat || '').toUpperCase());
        const when = escapeHtml(formatAlertWhen(inc));
        const active = selected && String(selected) === String(inc.id) ? ' active' : '';
        const sev = String(inc.severity || '').toLowerCase();
        const sevCls = sev && ['extreme','severe','moderate','minor'].includes(sev) ? ` sev-${sev}` : '';
        return (
          `<button type="button" class="alert-row cat-${cat}${sevCls}${active}" data-alert-id="${escapeHtml(String(inc.id))}">` +
          `<div class="ar-top"><span class="ar-cat ${cat}">${cat}</span>` +
          (when ? `<span class="ar-time">${when}</span>` : '') +
          `</div>` +
          `<div class="ar-title">${title}</div>` +
          (agency ? `<div class="ar-meta">${agency}</div>` : '') +
          (meta ? `<div class="ar-meta">${meta}</div>` : '') +
          (src ? `<div class="ar-src">${src}</div>` : '') +
          `</button>`
        );
      })
      .join('') +
    (list.length > maxRows
      ? `<div class="alerts-empty">Showing ${maxRows} of ${list.length}…</div>`
      : '');

  el.querySelectorAll('.alert-row[data-alert-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-alert-id');
      openAlertModal(id);
    });
  });
}

function initAlertsToolbar() {
  const sortEl = document.getElementById('alerts-sort');
  const ageEl = document.getElementById('alerts-age');
  const agencyEl = document.getElementById('alerts-agency');
  if (sortEl && !sortEl.dataset.bound) {
    sortEl.dataset.bound = '1';
    sortEl.addEventListener('change', () => {
      state.alertsSort = sortEl.value || 'date-desc';
      renderAlertsList();
    });
  }
  if (ageEl && !ageEl.dataset.bound) {
    ageEl.dataset.bound = '1';
    ageEl.addEventListener('change', () => {
      const v = ageEl.value;
      state.alertsAgeDays = v === 'all' ? 0 : Number(v) || 7;
      renderAlertsList();
    });
  }
  if (agencyEl && !agencyEl.dataset.bound) {
    agencyEl.dataset.bound = '1';
    agencyEl.addEventListener('change', () => {
      state.alertsAgency = agencyEl.value || 'all';
      renderAlertsList();
    });
  }
}


function openAlertModal(id) {
  const inc = (state.incidents || []).find((i) => String(i.id) === String(id));
  if (!inc) return;
  state.selectedAlertId = String(id);

  const backdrop = document.getElementById('alert-modal');
  const titleEl = document.getElementById('alert-modal-title');
  const metaEl = document.getElementById('alert-modal-meta');
  const bodyEl = document.getElementById('alert-modal-body');
  const actionsEl = document.getElementById('alert-modal-actions');
  if (!backdrop || !titleEl || !metaEl || !bodyEl || !actionsEl) return;

  titleEl.textContent = inc.type || inc.nature || 'Alert';
  // Category / severity edge on the floating panel
  const modalPanel = backdrop.querySelector('.alert-modal');
  if (modalPanel) {
    modalPanel.className = 'alert-modal';
    const c = String(inc.cat || 'other').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (c) modalPanel.classList.add('cat-' + c);
    const sev = String(inc.severity || '').toLowerCase();
    if (['extreme', 'severe', 'moderate', 'minor'].includes(sev)) {
      modalPanel.classList.add('sev-' + sev);
    }
  }
  const metaBits = [];
  if (inc.cat) metaBits.push(`<span>CAT ${escapeHtml(String(inc.cat).toUpperCase())}</span>`);
  if (inc.source) metaBits.push(`<span>SRC ${escapeHtml(String(inc.source).toUpperCase())}</span>`);
  if (inc.county || inc.municipality) {
    metaBits.push(`<span>${escapeHtml(String(inc.municipality || inc.county || '').toUpperCase())}</span>`);
  }
  const when = formatAlertWhen(inc);
  if (when) metaBits.push(`<span>${escapeHtml(when)}</span>`);
  if (inc.severity) metaBits.push(`<span>SEV ${escapeHtml(String(inc.severity))}</span>`);
  metaEl.innerHTML = metaBits.join('');

  bodyEl.textContent = alertBodyText(inc);

  const actions = [];
  if (inc.lat != null && inc.lon != null && state.map) {
    actions.push(`<button type="button" id="alert-modal-zoom">Zoom on map</button>`);
  }
  if (inc.url) {
    actions.push(
      `<a href="${escapeHtml(inc.url)}" target="_blank" rel="noopener noreferrer">Open source</a>`
    );
  }
  actions.push(`<button type="button" id="alert-modal-close-2">Close</button>`);
  actionsEl.innerHTML = actions.join('');

  const zoomBtn = document.getElementById('alert-modal-zoom');
  if (zoomBtn) {
    zoomBtn.addEventListener('click', () => {
      if (state.map && inc.lat != null && inc.lon != null) {
        state.map.setView([inc.lat, inc.lon], Math.max(state.map.getZoom(), 11), { animate: true });
      }
      try { selectIncident(String(inc.id)); } catch (_) {}
    });
  }

  // Bind Close every time we open (button is recreated via innerHTML)
  const close2 = document.getElementById('alert-modal-close-2');
  if (close2) {
    close2.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeAlertModal();
    };
  }

  // Bind X every time as well (idempotent)
  const closeX = document.getElementById('alert-modal-close');
  if (closeX) {
    closeX.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeAlertModal();
    };
  }

  backdrop.hidden = false;
  backdrop.classList.add('open');
  try { renderAlertsList(); } catch (_) {}
  try { selectIncident(String(inc.id)); } catch (_) {}
}

function closeAlertModal() {
  const backdrop = document.getElementById('alert-modal');
  if (backdrop) {
    backdrop.classList.remove('open');
    backdrop.hidden = true;
  }
  state.selectedAlertId = null;
  try { renderAlertsList(); } catch (_) {}
}

function initAlertModal() {
  const backdrop = document.getElementById('alert-modal');
  if (backdrop && !backdrop.dataset.closeBound) {
    backdrop.dataset.closeBound = '1';
    backdrop.addEventListener('click', (e) => {
      // click outside panel (on dimmed backdrop only)
      if (e.target === backdrop) {
        closeAlertModal();
        return;
      }
      const btn = e.target && e.target.closest
        ? e.target.closest('#alert-modal-close, #alert-modal-close-2, [data-close-alert]')
        : null;
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        closeAlertModal();
      }
    });
  }
  const closeX = document.getElementById('alert-modal-close');
  if (closeX) {
    closeX.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeAlertModal();
    };
  }
  if (!window.__kpsxplrEscBound) {
    window.__kpsxplrEscBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAlertModal();
    });
  }
  // Expose for debugging / inline handlers
  window.closeAlertModal = closeAlertModal;
}



// ---------------------------------------------------------------------
// FILTERS
// ---------------------------------------------------------------------
function initFilters() {
  document.querySelectorAll('.filter-btn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn[data-filter]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeFilter = btn.dataset.filter;
      // Keep stat cards in sync
      document.querySelectorAll('.stat-card').forEach((c) => {
        c.classList.toggle('active', c.dataset.cat === state.activeFilter);
      });
      renderMarkers();
      renderFeedList();
      try { renderAlertsList(); } catch (_) {}
    });
  });

  document.querySelectorAll('.filter-btn[data-unit-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn[data-unit-status]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.unitStatusFilter = btn.dataset.unitStatus;
      renderFeedList();
    });
  });

  document.querySelectorAll('.stat-card').forEach((card) => {
    card.addEventListener('click', () => {
      const cat = card.dataset.cat;
      document.querySelectorAll('.stat-card').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      const matchingFilterBtn = document.querySelector(`.filter-btn[data-filter="${cat}"]`);
      if (matchingFilterBtn) matchingFilterBtn.click();
    });
  });
}

// Crest radar icon — soft refresh + same reset as Reset View
function initCrestRefresh() {
  const crest = document.getElementById('crest-refresh');
  if (!crest) return;

  crest.addEventListener('click', () => {
    crest.classList.add('spinning');
    try { playRefreshTone(); } catch (err) { /* audio may be blocked until gesture unlock */ }

    // Same as Reset View: county map, clear selection, feed scroll to top
    if (state.map) resetMapView();

    // Soft refresh: incidents + OOS
    Promise.all([
      refreshAll(),
      refreshOos()
    ]).finally(() => {
      setTimeout(() => crest.classList.remove('spinning'), 600);
    });
  });
}

// ---------------------------------------------------------------------
// CLOCK + STATUS CHIPS
// ---------------------------------------------------------------------
function initClock() {
  tickClock();
  setInterval(tickClock, CONFIG.clockUpdateMs);
}

function tickClock() {
  const now = new Date();
  document.getElementById('clock-local').textContent = now.toLocaleTimeString('en-US', { hour12: false });
  document.getElementById('clock-date').textContent = now.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
  });
}

let nextSyncAt = 0;
function setRefreshCountdown() {
  nextSyncAt = Date.now() + CONFIG.refreshIntervalMs;
}
setInterval(() => {
  const secsLeft = Math.max(0, Math.round((nextSyncAt - Date.now()) / 1000));
  const el = document.getElementById('lbl-refresh');
  if (el) el.textContent = `NEXT SYNC ${secsLeft}S`;
  const dot = document.getElementById('dot-refresh');
  if (dot) dot.className = 'dot live';
}, 1000);

const SOURCE_LABELS = {
  arcgis: 'CAD MAP FEED',
  rss: 'WEBCAD LIVE',
  webcad: 'WEBCAD LIVE'
};

function setSourceStatus(source, status) {
  state.sourceStatus[source] = status;
  const dot = document.getElementById(`dot-${source}`);
  if (dot) {
    dot.className = 'dot ' + (status === 'live' ? 'live' : status === 'connecting' ? 'degraded' : 'down');
  }

  const lbl = document.getElementById(`lbl-${source}`);
  if (lbl && SOURCE_LABELS[source]) {
    const statusText = status === 'live' ? 'LIVE' : status === 'connecting' ? 'SYNCING' : 'OFFLINE';
    lbl.textContent = `${SOURCE_LABELS[source]} · ${statusText}`;
  }

  // Keep the primary header chip reflecting whichever incident source is active.
  if (source === 'arcgis' || source === 'rss') {
    const primaryDot = document.getElementById('dot-arcgis');
    const primaryLbl = document.getElementById('lbl-arcgis');
    if (primaryLbl && state.activeIncidentSource) {
      const active = state.activeIncidentSource;
      const activeStatus = state.sourceStatus[active] || status;
      const label = (active === 'rss' || active === 'webcad') ? 'WEBCAD LIVE' : active === 'demo' ? 'DEMO DATA' : 'CAD MAP FEED';
      const statusText = activeStatus === 'live' ? 'LIVE'
        : activeStatus === 'connecting' ? 'SYNCING' : 'OFFLINE';
      primaryLbl.textContent = `${label} · ${statusText}`;
      if (primaryDot) {
        primaryDot.className = 'dot ' + (activeStatus === 'live' ? 'live'
          : activeStatus === 'connecting' ? 'degraded' : 'down');
      }
    }
  }
}

// ---------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------
// Prefers the county's own exact category field ('Fire' | 'EMS' | 'Traffic')
// over keyword-guessing. Falls back to the fuzzy text heuristic only when
// that field is missing or holds something unrecognized (e.g. a source
// with a different schema, like the Hub snapshot fallbacks).
function classifyIncident(rawCategory, fallbackText) {
  if (rawCategory) {
    const norm = String(rawCategory).trim().toLowerCase();
    if (norm === 'fire') return 'fire';
    if (norm === 'ems') return 'ems';
    if (norm === 'traffic') return 'traffic';
  }
  return classify(fallbackText);
}

function classify(text) {
  for (const rule of CATEGORY_RULES) {
    if (rule.test.test(text)) return rule.cat;
  }
  return 'other';
}

function firstDefined(obj, keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') return obj[k];
  }
  return null;
}

function toSortKey(value) {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  const d = new Date(value);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

// Lower number = higher in the live feed column (after pin tier).
function categoryPriority(cat) {
  switch (cat) {
    case 'fire': return 1;
    case 'ems': return 2;
    case 'traffic': return 3;
    case 'road511': return 4;
    case 'ipaws': return 2;
    case 'crimewatch': return 5;
    case 'pirr': return 5;
    case 'turnpike': return 4;
    case 'outage': return 5;
    case 'winter': return 6;
    case 'planned': return 7;
    case 'train': return 8;
    default: return 8;
  }
}

// True for Fire/EMS/Traffic still inside the pin window (default 5 min).
function isPinnedRecent(inc) {
  if (!inc) return false;
  if (inc.cat !== 'fire' && inc.cat !== 'ems' && inc.cat !== 'traffic') return false;
  const t = inc._sortKey || 0;
  if (!t) return false;
  const pinMs = CONFIG.feedPinMs || 5 * 60 * 1000;
  const age = Date.now() - t;
  return age >= 0 && age < pinMs;
}

// Feed sort:
//  1) Pinned recent Fire/EMS/Traffic at the very top (newest first)
//  2) Everything else by category priority, then newest first
function compareFeedOrder(a, b) {
  const pinA = isPinnedRecent(a) ? 0 : 1;
  const pinB = isPinnedRecent(b) ? 0 : 1;
  if (pinA !== pinB) return pinA - pinB;
  if (pinA === 0) {
    // Within the pin band: pure recency so the newest call jumps to #1
    return (b._sortKey || 0) - (a._sortKey || 0);
  }
  const pa = categoryPriority(a.cat);
  const pb = categoryPriority(b.cat);
  if (pa !== pb) return pa - pb;
  return (b._sortKey || 0) - (a._sortKey || 0);
}

// Re-apply pin/priority order without refetching (lets pins expire on time).
function resortFeedList() {
  if (!state.incidents || state.incidents.length === 0) return;
  state.incidents.sort(compareFeedOrder);
  renderFeedList();
  renderTicker();
}

function relativeTime(ms) {
  if (!ms) return '';
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 0) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

function formatMaybeDate(value) {
  if (!value) return '';
  // ArcGIS often returns epoch millis for date fields
  if (typeof value === 'number') {
    const d = new Date(value);
    if (!isNaN(d.getTime())) return d.toLocaleString('en-US', { hour12: false });
  }
  const d = new Date(value);
  if (!isNaN(d.getTime())) return d.toLocaleString('en-US', { hour12: false });
  return String(value);
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// ---------------------------------------------------------------------
// DEMO DATA — only ever shown when both live sources fail, with a banner
// ---------------------------------------------------------------------
function getDemoIncidents() {
  const base = CONFIG.map.center;
  const now = Date.now();
  const sample = [
    { type: 'FIRE SPECIAL SERVICE', address: 'Ridge Pike & Butler Pike', municipality: 'Plymouth Twp', station: 'STA28', mins: 4, dLat: 0.02, dLon: 0.01 },
    { type: 'EMS - MEDICAL', address: '400 Fayette St', municipality: 'Conshohocken', station: 'STA30', mins: 9, dLat: -0.015, dLon: 0.02 },
    { type: 'VEHICLE ACCIDENT', address: 'US-202 & DeKalb Pike', municipality: 'Whitpain Twp', station: '—', mins: 14, dLat: 0.03, dLon: -0.03 },
    { type: 'STRUCTURE FIRE', address: 'Germantown Pike', municipality: 'East Norriton', station: 'STA26', mins: 22, dLat: -0.03, dLon: -0.015 },
    { type: 'EMS - FALL VICTIM', address: 'W Main St', municipality: 'Norristown', station: 'STA1', mins: 27, dLat: 0.008, dLon: -0.025 },
    { type: 'TRAFFIC HAZARD', address: 'PA-476 NB', municipality: 'Plymouth Twp', station: '—', mins: 33, dLat: 0.018, dLon: 0.03 }
  ];
  return sample.map((s, idx) => ({
    id: `demo-${idx}`,
    type: s.type,
    address: s.address,
    municipality: s.municipality,
    station: s.station,
    dispatched: new Date(now - s.mins * 60000).toLocaleString('en-US', { hour12: false }),
    description: '',
    cat: classify(s.type),
    lat: base[0] + s.dLat,
    lon: base[1] + s.dLon,
    source: 'demo',
    _sortKey: now - s.mins * 60000
  }));
}


// ---------------------------------------------------------------------
// LAYER TOGGLES (Waze off-by-default)
// ---------------------------------------------------------------------
function initLayerToggles() {
  const btn = document.getElementById('toggle-waze');
  if (!btn) return;
  const sync = () => {
    const on = !!(state.layerToggles && state.layerToggles.waze);
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on ? 'Hide Waze traffic alerts' : 'Show Waze traffic alerts (off by default)';
  };
  sync();
  btn.addEventListener('click', () => {
    state.layerToggles.waze = !state.layerToggles.waze;
    sync();
    renderMarkers();
    renderFeedList();
    renderStats();
  });
}
