/**
 * KPSXPLR — Keystone Public Safety XPLR
 * Cloudflare Worker: multi-county CAD relay + PEMA daily report + geocode
 *
 * Routes:
 *   /health
 *   /county/:id          → normalized active incidents for one county
 *   /counties            → list of supported live counties + status
 *   /pema                → latest parsed PEMA significant events (JSON)
 *   /pema/raw            → latest PEMA daily ops PDF (proxy)
 *   /geocode?q=          → Photon OSM geocode (PA bias)
 *   /montco/*            → Montco-specific relays (rss, oos, incidents, units, cadmap)
 *   /overlay/power       → PA county power outage layer (PEMA-derived public FS)
 *   /overlay/road        → Montco 511 / RCRS road conditions (GeoJSON, CORS)
 *   /overlay/winter      → Montco winter road conditions (GeoJSON, CORS)
 *   /overlay/planned     → Montco planned events (GeoJSON, CORS)
 *   /overlay/turnpike    → PA Turnpike travel advisories (parsed + geocoded)
 *   /overlay/511         → Statewide 511PA events (requires PA511_API_KEY)
 * Counties: montgomery, chester, york, lancaster, adams, pike + alertcenter (butler, cumberland, wayne, westmoreland)
 */


const MONTCO = {
  rss: 'https://webapp07.montcopa.org/eoc/cadinfo/livecadrss.asp',
  oos: 'https://webapp07.montcopa.org/eoc/cadinfo/livecad-unitsoos.asp',
  incidents: 'https://webapp07.montcopa.org/eoc/cadinfo/livecad-incidents.asp',
  units: 'https://webapp07.montcopa.org/eoc/cadinfo/livecad-incidents.asp',
  cadmap:
    'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montgomery_County_Active_CAD_Incidents_View/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson'
};

const OVERLAY_URLS = {
  power:
    'https://services2.arcgis.com/xtuWQvb2YQnp0z3F/ArcGIS/rest/services/Pennsylvania_County_Power_Outage_Status/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson',
  // Montco open-data mirror of PennDOT RCRS (Montgomery County scope only)
  road: 'https://gis.montcopa.org/opendata/data/road-conditions.geojson',
  winter: 'https://gis.montcopa.org/opendata/data/winter-conditions.geojson',
  planned: 'https://gis.montcopa.org/opendata/data/planned-events.geojson',
  events: 'https://gis.montcopa.org/opendata/data/planned-events.geojson',
  trains:
    'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montco_SEPTA_Regional_Rail_View/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson',
  wazeAlerts:
    'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montgomery_County_Waze_Alerts/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson',
  wazeJams:
    'https://gis.montcopa.org/arcgis/rest/services/Hosted/Montgomery_County_Waze_Alerts/FeatureServer/1/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson'
};

const COUNTY_FEEDS = {
  montgomery: {
    id: 'montgomery',
    name: 'Montgomery County',
    type: 'arcgis+html',
    hasGeometry: true,
    cadmap: MONTCO.cadmap,
    list: MONTCO.incidents
  },
  chester: {
    id: 'chester',
    name: 'Chester County',
    type: 'html',
    hasGeometry: false,
    list: 'https://webcad.chesco.org/WebCad/webcad.asp',
    geocodeBias: { lat: 39.97, lon: -75.75 }
  },
  york: {
    id: 'york',
    name: 'York County',
    type: 'html',
    hasGeometry: false,
    list: 'https://ycdes.org/webcad/default.aspx',
    geocodeBias: { lat: 39.92, lon: -76.72 },
    // CivicPlus emergency notices (supplement CAD HTML)
    alerts: 'https://yorkcountypa.gov/AlertCenter.aspx?CID=Parks-5'
  },
  lancaster: {
    id: 'lancaster',
    name: 'Lancaster County',
    type: 'rss',
    hasGeometry: false,
    list: 'https://webcad.lcwc911.us/Pages/Public/LiveIncidentsFeed.aspx',
    page: 'https://www.lcwc911.us/live-incident-list',
    geocodeBias: { lat: 40.04, lon: -76.25 }
  },
  adams: {
    id: 'adams',
    name: 'Adams County',
    type: 'json',
    hasGeometry: false,
    list: 'https://incidents.adamscountypa.gov/api/calls',
    page: 'https://incidents.adamscountypa.gov/',
    geocodeBias: { lat: 39.87, lon: -77.29 }
  },
  pike: {
    id: 'pike',
    name: 'Pike County',
    type: 'rss',
    hasGeometry: false,
    list: 'https://webcad.pikepa.org/pages/public/LiveIncidentsFeed.aspx',
    page: 'https://webcad.pikepa.org/pages/public/liveincidents.aspx',
    geocodeBias: { lat: 41.33, lon: -75.0 }
  },
  // CivicPlus / Alert Center emergency notices (HTML scrape → county centroid pins)
  butler: {
    id: 'butler',
    name: 'Butler County',
    type: 'alertcenter',
    hasGeometry: false,
    list: 'https://www.butlercountypa.gov/AlertCenter.aspx?CID=Emergency-Notifications-4',
    page: 'https://www.butlercountypa.gov/AlertCenter.aspx',
    geocodeBias: { lat: 40.91, lon: -79.91 }
  },
  cumberland: {
    id: 'cumberland',
    name: 'Cumberland County',
    type: 'alertcenter',
    hasGeometry: false,
    list: 'https://www.cumberlandcountypa.gov/AlertCenter.aspx?CID=Public-Safety-Emergency-Alerts-2',
    page: 'https://www.cumberlandcountypa.gov/AlertCenter.aspx',
    geocodeBias: { lat: 40.16, lon: -77.26 }
  },
  wayne: {
    id: 'wayne',
    name: 'Wayne County',
    type: 'alertcenter',
    hasGeometry: false,
    list: 'https://www.waynecountypa.gov/AlertCenter.aspx',
    page: 'https://www.waynecountypa.gov/AlertCenter.aspx',
    geocodeBias: { lat: 41.65, lon: -75.25 }
  },
  westmoreland: {
    id: 'westmoreland',
    name: 'Westmoreland County',
    type: 'alertcenter',
    hasGeometry: false,
    list: 'https://www.westmorelandcountypa.gov/AlertCenter.aspx',
    page: 'https://www.westmorelandcountypa.gov/AlertCenter.aspx',
    geocodeBias: { lat: 40.31, lon: -79.47 }
  }
};


/** PA Nixle Wire agencies (public local.nixle.com pages).
 * Official RSS needs per-agency Everbridge IDs (not public).
 * We scrape agency HTML for recent Wire messages.
 * Expand this list as more PA agencies are discovered.
 */
const NIXLE_PA_AGENCIES = [
  { slug: 'philadelphia-office-of-emergency-management', name: "Philadelphia Office of Emergency Management", zips: ["19102", "19103", "19107", "19123", "19130"] },
  { slug: 'west-mifflin-borough', name: "West Mifflin Borough", zips: ["15122"] },
  { slug: 'shenango-township-ema', name: "Shenango Township EMA", zips: ["16101", "16105"] },
  { slug: 'sewickley-township-emergency-management-agency', name: "Sewickley Township Emergency Management Agency", zips: ["15642", "15660"] },
  { slug: 'hempfield-twp-emergency-management-agency', name: "Hempfield Twp. Emergency Management Agency", zips: ["15601", "15642"] },
  { slug: 'whitehall-township-emergency-management-agency', name: "Whitehall Township Emergency Management Agency", zips: ["18052"] },
  { slug: 'lehigh-township-police-department', name: "Lehigh Township Police Department", zips: ["18088"] },
  { slug: 'macungie-police-department', name: "Macungie Police Department", zips: ["18062"] },
  { slug: 'murrysville-police-department', name: "Murrysville Police Department", zips: ["15644", "15668"] },
  { slug: 'alburtis-police-department', name: "Alburtis Police Department", zips: ["18011", "18062"] },
  { slug: 'upper-macungie-township-police-department', name: "Upper Macungie Township Police Department", zips: ["18031", "18062"] },
  { slug: 'solebury-township-police-department', name: "Solebury Township Police Department", zips: ["18933", "18938"] },
  { slug: 'lebanon-city-public-safety', name: "Lebanon City Public Safety", zips: ["17042", "17046"] },
  { slug: 'south-whitehall-township', name: "South Whitehall Township", zips: ["18052", "18101", "18104"] },
  { slug: 'borough-of-freemansburg', name: "Borough of Freemansburg", zips: ["18015", "18017"] },
  { slug: 'lower-saucon-pa-alerts', name: "Lower Saucon Pa Alerts", zips: ["18015"] },
  { slug: 'manor-borough-police-pa', name: "Manor Borough Police PA", zips: ["15642", "15665"] }
];

const CACHE_SECONDS = {
  county: 90,
  pema: 600,
  geocode: 86400,
  montco: 60,
  overlay: 120
};

const PEMA_DAILY_INDEX =
  'https://www.pa.gov/agencies/pema/resources/daily-operations-reports';

const COUNTY_CENTROIDS = {
  adams: [-77.29, 39.87],
  allegheny: [-79.98, 40.44],
  armstrong: [-79.46, 40.81],
  beaver: [-80.35, 40.68],
  bedford: [-78.49, 40.01],
  berks: [-75.93, 40.42],
  blair: [-78.35, 40.48],
  bradford: [-76.51, 41.79],
  bucks: [-75.13, 40.34],
  butler: [-79.91, 40.91],
  cambria: [-78.71, 40.49],
  cameron: [-78.20, 41.44],
  carbon: [-75.71, 40.92],
  centre: [-77.82, 40.91],
  chester: [-75.75, 39.97],
  clarion: [-79.42, 41.19],
  clearfield: [-78.47, 41.00],
  clinton: [-77.64, 41.23],
  columbia: [-76.40, 41.05],
  crawford: [-80.11, 41.68],
  cumberland: [-77.26, 40.16],
  dauphin: [-76.78, 40.41],
  delaware: [-75.40, 39.92],
  elk: [-78.65, 41.42],
  erie: [-80.10, 42.00],
  fayette: [-79.65, 39.92],
  forest: [-79.24, 41.51],
  franklin: [-77.72, 39.93],
  fulton: [-78.11, 39.92],
  greene: [-80.22, 39.86],
  huntingdon: [-77.98, 40.42],
  indiana: [-79.09, 40.65],
  jefferson: [-78.97, 41.13],
  juniata: [-77.40, 40.53],
  lackawanna: [-75.63, 41.44],
  lancaster: [-76.25, 40.04],
  lawrence: [-80.31, 40.99],
  lebanon: [-76.42, 40.37],
  lehigh: [-75.59, 40.61],
  luzerne: [-75.99, 41.18],
  lycoming: [-77.03, 41.34],
  mckean: [-78.57, 41.81],
  mercer: [-80.25, 41.30],
  mifflin: [-77.62, 40.61],
  monroe: [-75.34, 41.06],
  montgomery: [-75.37, 40.21],
  montour: [-76.66, 41.03],
  northampton: [-75.31, 40.75],
  northumberland: [-76.71, 40.85],
  perry: [-77.27, 40.40],
  philadelphia: [-75.13, 39.98],
  pike: [-75.00, 41.33],
  potter: [-77.90, 41.75],
  schuylkill: [-76.22, 40.70],
  snyder: [-77.07, 40.77],
  somerset: [-79.03, 39.97],
  sullivan: [-76.51, 41.45],
  susquehanna: [-75.80, 41.82],
  tioga: [-77.25, 41.77],
  union: [-77.06, 40.96],
  venango: [-79.76, 41.40],
  warren: [-79.27, 41.82],
  washington: [-80.25, 40.19],
  wayne: [-75.30, 41.65],
  westmoreland: [-79.47, 40.31],
  wyoming: [-76.02, 41.52],
  york: [-76.72, 39.92]
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/+|\/+$/g, '');

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders(env) });
    }

    if (path === '' || path === 'health') {
      return json(
        {
          ok: true,
          name: 'KPSXPLR Worker',
          routes: [
            '/health',
            '/counties',
            '/county/:id',
            '/pema',
            '/pema/raw',
            '/geocode?q=',
            '/montco/rss',
            '/montco/oos',
            '/montco/incidents',
            '/montco/units',
            '/montco/cadmap',
            '/overlay/power',
            '/overlay/road',
            '/overlay/winter',
            '/overlay/planned',
            '/overlay/trains',
            '/overlay/nws',
            '/overlay/ipaws',
            '/overlay/power',
            '/overlay/wazeAlerts',
            '/overlay/wazeJams',
            '/overlay/511',
            '/overlay/turnpike',
            '/overlay/crimewatch',
            '/overlay/pirr',
            '/overlay/trains',
            '/overlay/nws',
            '/overlay/ipaws',
            '/overlay/power',
            '/511/events',
            '/oos',
            '/incidents',
            '/rss'
          ],
          liveCounties: Object.keys(COUNTY_FEEDS),
          notes: {
            road: 'Montgomery County RCRS mirror only (statewide PennDOT feed requires credentials)'
          }
        },
        200,
        env
      );
    }

    if (path === 'counties') {
      const list = Object.values(COUNTY_FEEDS).map((c) => ({
        id: c.id,
        name: c.name,
        hasGeometry: c.hasGeometry,
        type: c.type,
        centroid: COUNTY_CENTROIDS[c.id] || null
      }));
      return json({ counties: list, centroids: COUNTY_CENTROIDS }, 200, env);
    }

    if (path.startsWith('county/')) {
      const id = path.slice('county/'.length).toLowerCase();
      const feed = COUNTY_FEEDS[id];
      if (!feed) {
        return json(
          {
            error: `Unknown or unsupported county: ${id}. Live feeds: ${Object.keys(COUNTY_FEEDS).join(', ')}`
          },
          404,
          env
        );
      }
      return handleCounty(feed, env, ctx);
    }

    if (path === 'pema') {
      return handlePema(env, ctx);
    }

    if (path === 'pema/raw') {
      const forced = url.searchParams.get('url');
      if (forced) {
        return proxyUpstream(forced, 'application/pdf', CACHE_SECONDS.pema, env, ctx, url);
      }
      const found = await discoverLatestPemaPdf();
      if (!found) {
        return json({ error: 'No recent PEMA daily report PDF found', index: PEMA_DAILY_INDEX }, 404, env);
      }
      return proxyUpstream(found.url, 'application/pdf', CACHE_SECONDS.pema, env, ctx, url);
    }

    if (path === 'geocode') {
      const q = url.searchParams.get('q') || '';
      if (!q.trim()) return json({ error: 'geocode requires q' }, 400, env);
      const limit = Math.min(Number(url.searchParams.get('limit') || 3), 5);
      const lat = url.searchParams.get('lat') || '40.5';
      const lon = url.searchParams.get('lon') || '-77.5';
      return handleGeocode(q, limit, lat, lon, env);
    }

    if (path.startsWith('montco/')) {
      const key = path.slice('montco/'.length);
      if (key === 'units') {
        const eid = url.searchParams.get('eid') || '';
        const num = url.searchParams.get('num') || '';
        const upstream = `${MONTCO.units}?units=1&eid=${encodeURIComponent(eid)}&num=${encodeURIComponent(num)}`;
        return proxyUpstream(upstream, 'text/html; charset=utf-8', 30, env, ctx, url);
      }
      if (MONTCO[key]) {
        const ctype =
          key === 'cadmap' ? 'application/geo+json; charset=utf-8' : 'text/html; charset=utf-8';
        return proxyUpstream(MONTCO[key], ctype, CACHE_SECONDS.montco, env, ctx, url);
      }
    }

    if (path === '511/events' || path === 'overlay/511') {
      return handlePa511(env, ctx, url);
    }

    if (path.startsWith('overlay/')) {
      const key = path.slice('overlay/'.length).toLowerCase();
      if (key === '511') return handlePa511(env, ctx, url);
      if (key === 'turnpike') return handleTurnpike(env, ctx);
      if (key === 'crimewatch') return handleCrimewatch(env, ctx);
      if (key === 'pirr') return handlePirr(env, ctx);
      if (key === 'trains' || key === 'rail') return handleTrains(env, ctx);
      if (key === 'nws' || key === 'ipaws' || key === 'alerts') return handleNwsAlerts(env, ctx);
      if (key === 'power' || key === 'outages') return handlePowerOutages(env, ctx);
      if (key === 'county-alerts' || key === 'alerts-rss') return handleCountyAlertsOverlay(env, ctx);
      if (key === 'nixle') return handleNixle(env, ctx);
      const upstream = OVERLAY_URLS[key];
      if (!upstream) {
        return json(
          {
            error: `Unknown overlay: ${key}. Available: ${Object.keys(OVERLAY_URLS).join(', ')}, 511, turnpike, crimewatch, pirr`
          },
          404,
          env
        );
      }
      return proxyUpstream(upstream, 'application/geo+json; charset=utf-8', CACHE_SECONDS.overlay, env, ctx, url);
    }

    // Legacy / short paths the frontend still requests
    if (path === 'oos' || path === 'incidents' || path === 'rss' || path === 'units' || path === 'cadmap') {
      const key = path;
      if (key === 'units') {
        const eid = url.searchParams.get('eid') || '';
        const num = url.searchParams.get('num') || '';
        const upstream = `${MONTCO.units}?units=1&eid=${encodeURIComponent(eid)}&num=${encodeURIComponent(num)}`;
        return proxyUpstream(upstream, 'text/html; charset=utf-8', 30, env, ctx, url);
      }
      if (MONTCO[key]) {
        const ctype =
          key === 'cadmap' ? 'application/geo+json; charset=utf-8' : 'text/html; charset=utf-8';
        return proxyUpstream(MONTCO[key], ctype, CACHE_SECONDS.montco, env, ctx, url);
      }
    }

    return json({ error: 'Unknown route. See /health' }, 404, env);
  }
};


async function handleGeocode(q, limit, lat, lon, env) {
  const query = q.includes('Pennsylvania') ? q : q + ', Pennsylvania, USA';

  // Photon
  try {
    const u =
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=${limit}` +
      `&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    const r = await fetch(u, { headers: { 'User-Agent': 'KPSXPLR/1.0' } });
    if (r.ok) {
      const data = await r.json();
      if (data.features && data.features.length) {
        return json({ provider: 'photon', ...data }, 200, env, CACHE_SECONDS.geocode);
      }
    }
  } catch (_) {}

  // Nominatim
  try {
    const u =
      `https://nominatim.openstreetmap.org/search?format=json&limit=${limit}` +
      `&countrycodes=us&q=${encodeURIComponent(query)}`;
    const r = await fetch(u, { headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' } });
    if (r.ok) {
      const arr = await r.json();
      if (arr && arr.length) {
        const features = arr.map((a) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [Number(a.lon), Number(a.lat)] },
          properties: { name: a.display_name, osm_id: a.osm_id }
        }));
        return json(
          { provider: 'nominatim', type: 'FeatureCollection', features },
          200,
          env,
          CACHE_SECONDS.geocode
        );
      }
    }
  } catch (_) {}

  // Open-Meteo
  try {
    const u =
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.slice(0, 80))}` +
      `&count=${limit}&language=en&format=json&countryCode=US`;
    const r = await fetch(u, { headers: { 'User-Agent': 'KPSXPLR/1.0' } });
    if (r.ok) {
      const data = await r.json();
      const results = data.results || [];
      if (results.length) {
        const features = results.map((a) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [Number(a.longitude), Number(a.latitude)] },
          properties: { name: a.name, admin1: a.admin1, country: a.country }
        }));
        return json(
          { provider: 'open-meteo', type: 'FeatureCollection', features },
          200,
          env,
          CACHE_SECONDS.geocode
        );
      }
    }
  } catch (_) {}

  return json({ provider: 'none', type: 'FeatureCollection', features: [], error: 'no results' }, 200, env, 60);
}

/**
 * Optional statewide 511PA traffic events (Infolog platform).
 * Requires Cloudflare secret/var PA511_API_KEY from https://511pa.com/developers
 * Route: /overlay/511 or /511/events
 */
async function handlePa511(env, ctx, requestUrl) {
  const key = (env && (env.PA511_API_KEY || env.CLOUDFLARE_PA511_KEY)) || '';
  if (!key) {
    // Soft empty response — not 5xx (avoids Cloudflare error metrics).
    // Statewide 511PA requires a developer key; Montco road + Turnpike still cover traffic.
    return json(
      {
        type: 'FeatureCollection',
        features: [],
        count: 0,
        disabled: true,
        note: 'PA511_API_KEY not set. Optional: https://511pa.com/developers → Worker secret PA511_API_KEY'
      },
      200,
      env,
      600
    );
  }
  const upstream =
    `https://www.511pa.com/api/v2/get/event?key=${encodeURIComponent(key)}&format=json`;
  try {
    const res = await fetch(upstream, {
      headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
    });
    if (!res.ok) {
      const text = await res.text();
      return json(
        {
          type: 'FeatureCollection',
          features: [],
          count: 0,
          upstreamStatus: res.status,
          note: text.slice(0, 200)
        },
        200,
        env,
        120
      );
    }
    const raw = await res.json();
    // Infolog returns an array of events
    const list = Array.isArray(raw) ? raw : raw.events || raw.Events || raw.d || [];
    const features = list.map((ev, i) => {
      const lat = Number(ev.Latitude || ev.latitude || ev.Lat || 0) || null;
      const lon = Number(ev.Longitude || ev.longitude || ev.Lon || 0) || null;
      const desc =
        ev.Description || ev.description || ev.EventDescription || ev.Headline || '511 event';
      const road = ev.RoadwayName || ev.roadwayName || ev.Road || '';
      const etype = ev.EventType || ev.eventType || ev.Type || 'incident';
      return {
        type: 'Feature',
        geometry:
          lat != null && lon != null
            ? { type: 'Point', coordinates: [lon, lat] }
            : null,
        properties: {
          eventID: ev.ID || ev.Id || ev.id || i,
          eventType: etype,
          facility: road,
          description: desc,
          severity: ev.Severity || ev.severity || '',
          countyName: ev.County || ev.county || '',
          lastUpdate: ev.LastUpdated || ev.lastUpdated || ev.CreateTime || '',
          direction: ev.DirectionOfTravel || ev.direction || '',
          source: '511pa'
        }
      };
    });
    return json(
      {
        type: 'FeatureCollection',
        attribution: '511PA / PennDOT',
        count: features.length,
        features
      },
      200,
      env,
      120
    );
  } catch (err) {
    return json(
      {
        type: 'FeatureCollection',
        features: [],
        count: 0,
        note: String(err && err.message || err)
      },
      200,
      env,
      60
    );
  }
}

async function handleCounty(feed, env, ctx) {
  try {
    if (feed.id === 'montgomery') {
      const res = await fetch(feed.cadmap, {
        headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
      });
      if (!res.ok) throw new Error(`Montco CAD map ${res.status}`);
      const geo = await res.json();
      const incidents = (geo.features || []).map((f, i) => {
        const p = f.properties || {};
        const coords = f.geometry && f.geometry.coordinates;
        return normalizeIncident({
          id: p.incidentno || p.OBJECTID || `montco-${i}`,
          county: 'montgomery',
          type: p.type || p.incidenttype || '',
          nature: p.incidenttype || p.type || '',
          location: p.location || '',
          municipality: p.mun || '',
          station: p.station || '',
          dispatched: p.dispatched || p.DispatchTime || null,
          lat: coords ? coords[1] : null,
          lon: coords ? coords[0] : null,
          source: 'montco-cadmap'
        });
      });
      return json(
        {
          county: feed.id,
          name: feed.name,
          updated: new Date().toISOString(),
          count: incidents.length,
          incidents
        },
        200,
        env,
        CACHE_SECONDS.county
      );
    }

    if (feed.id === 'chester') {
      const res = await fetch(feed.list, {
        headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
      });
      if (!res.ok) throw new Error(`Chester WebCAD ${res.status}`);
      const html = await res.text();
      let incidents = parseChesterHtml(html);
      incidents = await geocodeIncidents(incidents, feed.geocodeBias || { lat: 39.97, lon: -75.75 }, 40, feed.id);
      return json(
        {
          county: feed.id,
          name: feed.name,
          updated: new Date().toISOString(),
          count: incidents.length,
          geocoded: incidents.filter((i) => i.lat != null).length,
          incidents
        },
        200,
        env,
        CACHE_SECONDS.county
      );
    }

    if (feed.id === 'york') {
      const res = await fetch(feed.list, {
        headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
      });
      if (!res.ok) throw new Error(`York WebCAD ${res.status}`);
      const html = await res.text();
      let incidents = parseYorkHtml(html);
      incidents = await geocodeIncidents(incidents, feed.geocodeBias || { lat: 39.92, lon: -76.72 }, 40, feed.id);
      return json(
        {
          county: feed.id,
          name: feed.name,
          updated: new Date().toISOString(),
          count: incidents.length,
          geocoded: incidents.filter((i) => i.lat != null).length,
          incidents
        },
        200,
        env,
        CACHE_SECONDS.county
      );
    }

    
    if (feed.type === 'alertcenter') {
      const items = await scrapeAlertCenter(feed);
      return json(
        {
          county: feed.id,
          name: feed.name,
          source: 'alertcenter',
          count: items.length,
          fetchedAt: new Date().toISOString(),
          features: items.map((it) => ({
            type: 'Feature',
            geometry:
              it.lon != null && it.lat != null
                ? { type: 'Point', coordinates: [it.lon, it.lat] }
                : null,
            properties: it
          }))
        },
        200,
        env,
        CACHE_SECONDS.county
      );
    }

    if (feed.type === 'rss' || feed.id === 'lancaster' || feed.id === 'pike') {
      const res = await fetch(feed.list, {
        headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
      });
      if (!res.ok) throw new Error(`${feed.name} RSS ${res.status}`);
      const xml = await res.text();
      let incidents = parseCadRss(xml, feed.id);
      incidents = await geocodeIncidents(
        incidents,
        feed.geocodeBias || { lat: 40.5, lon: -77.5 },
        40,
        feed.id
      );
      return json(
        {
          county: feed.id,
          name: feed.name,
          updated: new Date().toISOString(),
          count: incidents.length,
          geocoded: incidents.filter((i) => i.lat != null).length,
          source: feed.list,
          incidents
        },
        200,
        env,
        CACHE_SECONDS.county
      );
    }

    if (feed.id === 'adams' || feed.type === 'json') {
      const res = await fetch(feed.list, {
        headers: {
          'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
          Accept: 'application/json'
        }
      });
      if (!res.ok) throw new Error(`Adams API ${res.status}`);
      const data = await res.json();
      let incidents = parseAdamsCalls(data);
      incidents = await geocodeIncidents(
        incidents,
        feed.geocodeBias || { lat: 39.87, lon: -77.29 },
        40,
        feed.id
      );
      return json(
        {
          county: feed.id,
          name: feed.name,
          updated: data.timestamp || new Date().toISOString(),
          monitoring_active: data.monitoring_active,
          count: incidents.length,
          geocoded: incidents.filter((i) => i.lat != null).length,
          source: feed.list,
          incidents
        },
        200,
        env,
        CACHE_SECONDS.county
      );
    }

    return json({ error: 'Parser not implemented for ' + feed.id }, 501, env);
  } catch (err) {
    return json({ error: String(err.message || err), county: feed.id }, 502, env);
  }
}

/**
 * Geocode incidents missing coordinates.
 * Order: Photon → Nominatim → Open-Meteo → county centroid (always places a pin).
 */
async function geocodeIncidents(incidents, bias, maxGeocode, countyId) {
  const need = incidents.filter((i) => i.lat == null || i.lon == null);
  if (!need.length) return incidents;

  const lat = bias && bias.lat != null ? bias.lat : 40.5;
  const lon = bias && bias.lon != null ? bias.lon : -77.5;
  const centroid = COUNTY_CENTROIDS[countyId] || [lon, lat];
  const toTry = need.slice(0, maxGeocode || 20);

  const batchSize = 3;
  for (let i = 0; i < toTry.length; i += batchSize) {
    const batch = toTry.slice(i, i + Math.min(batchSize, 4));
    await Promise.all(batch.map((inc) => geocodeOne(inc, lat, lon, centroid)));
  }
  for (const inc of need) {
    if (inc.lat == null) applyCentroid(inc, centroid);
  }
  return incidents;
}

async function geocodeOne(inc, biasLat, biasLon, centroid) {
  const parts = [inc.location, inc.municipality, 'Pennsylvania'].filter(Boolean);
  const q = parts.join(', ');
  if (!q || q.length < 4) {
    applyCentroid(inc, centroid);
    return;
  }

  // 1) Photon
  try {
    const u =
      `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1` +
      `&lat=${biasLat}&lon=${biasLon}`;
    const gRes = await fetch(u, {
      headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
    });
    if (gRes.ok) {
      const g = await gRes.json();
      const feat = g.features && g.features[0];
      if (feat && feat.geometry && feat.geometry.coordinates) {
        inc.lon = feat.geometry.coordinates[0];
        inc.lat = feat.geometry.coordinates[1];
        return;
      }
    }
  } catch (_) {}

  // 2) Nominatim
  try {
    const u =
      `https://nominatim.openstreetmap.org/search?format=json&limit=1` +
      `&countrycodes=us&q=${encodeURIComponent(q)}`;
    const gRes = await fetch(u, {
      headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
    });
    if (gRes.ok) {
      const arr = await gRes.json();
      if (arr && arr[0] && arr[0].lat != null) {
        inc.lat = Number(arr[0].lat);
        inc.lon = Number(arr[0].lon);
        return;
      }
    }
  } catch (_) {}

  // 3) Open-Meteo geocoding (no key)
  try {
    const short = [inc.location, inc.municipality].filter(Boolean).join(', ').slice(0, 80);
    const u =
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(short)}` +
      `&count=1&language=en&format=json&countryCode=US`;
    const gRes = await fetch(u, {
      headers: { 'User-Agent': 'KPSXPLR/1.0' }
    });
    if (gRes.ok) {
      const g = await gRes.json();
      const r = g.results && g.results[0];
      if (r && r.latitude != null) {
        // Prefer PA results
        if (!r.admin1 || /pennsylvania|pa/i.test(r.admin1) || r.country_code === 'US') {
          inc.lat = Number(r.latitude);
          inc.lon = Number(r.longitude);
          return;
        }
      }
    }
  } catch (_) {}

  applyCentroid(inc, centroid);
}

function applyCentroid(inc, centroid) {
  const h = hashStr(inc.id || inc.location || 'x');
  const jlat = ((h % 100) - 50) * 0.002;
  const jlon = (((h >> 7) % 100) - 50) * 0.002;
  inc.lat = centroid[1] + jlat;
  inc.lon = centroid[0] + jlon;
  inc._approx = true;
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < String(s).length; i++) h = ((h << 5) - h + String(s).charCodeAt(i)) | 0;
  return h >>> 0;
}

function parseChesterHtml(html) {
  const incidents = [];
  // Flexible cell match — live page may include whitespace/newlines inside cells
  const rowRe =
    /<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/gi;
  const strip = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  let m;
  while ((m = rowRe.exec(html)) !== null) {
    const id = strip(m[1]);
    const nature = strip(m[2]);
    const location = strip(m[3]);
    const mun = strip(m[4]);
    const dispatched = strip(m[5]);
    const station = strip(m[6]);
    if (/incident\s*no/i.test(id) || !id) continue;
    incidents.push(
      normalizeIncident({
        id,
        county: 'chester',
        type: guessCategory(nature),
        nature,
        location,
        municipality: mun,
        station,
        dispatched,
        lat: null,
        lon: null,
        source: 'chester-webcad'
      })
    );
  }
  return incidents;
}

function parseYorkHtml(html) {
  const incidents = [];
  const tableMatch = html.match(/Active Incidents[\s\S]*?<table[\s\S]*?<\/table>/i);
  const block = tableMatch ? tableMatch[0] : html;
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = rowRe.exec(block)) !== null) {
    const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    );
    if (cells.length < 5) continue;
    if (/incident\s*type|dispatch\s*time/i.test(cells[0])) continue;
    if (/currently no active/i.test(cells[0])) continue;
    const nature = cells[3] || cells[0] || '';
    const street = cells[4] || '';
    const cross = cells[5] || '';
    const location = cells[7] || cells[6] || '';
    const dispatched = cells[1] || '';
    const locParts = [street, cross ? `near ${cross}` : '', location].filter(Boolean);
    incidents.push(
      normalizeIncident({
        id: `york-${dispatched}-${street}`.replace(/\s+/g, '_').slice(0, 48),
        county: 'york',
        type: guessCategory(nature + ' ' + cells[0]),
        nature,
        location: locParts.join(', '),
        municipality: location,
        station: cells[2] || '',
        dispatched,
        lat: null,
        lon: null,
        source: 'york-webcad'
      })
    );
  }
  return incidents;
}

function guessCategory(text) {
  const t = (text || '').toLowerCase();
  if (/\bfire\b|smoke|structure|brush|alarm|explosion|hazmat|gas\s*leak|house\b|building\b/.test(t))
    return 'fire';
  if (/\bmva\b|vehicle|accident|collision|crash|traffic|disabled|road\s*closure|motorist/.test(t))
    return 'traffic';
  if (
    /\bems\b|medical|cardiac|respiratory|stroke|cva|fall|overdose|injury|seizure|unconscious|syncope|hemorrhag|sick person|emotional/.test(
      t
    )
  )
    return 'ems';
  if (/police|assault|weapon|shooting|robbery|domestic/.test(t)) return 'police';
  return 'other';
}

function normalizeIncident(raw) {
  return {
    id: String(raw.id),
    county: raw.county,
    category: (raw.type || guessCategory(raw.nature)).toLowerCase(),
    nature: raw.nature || raw.type || 'Unknown',
    location: raw.location || '',
    municipality: raw.municipality || '',
    station: raw.station || '',
    dispatched: raw.dispatched || null,
    lat: raw.lat != null ? Number(raw.lat) : null,
    lon: raw.lon != null ? Number(raw.lon) : null,
    source: raw.source || 'unknown'
  };
}


/** Lancaster County-Wide Communications public RSS */
function parseCadRss(xml, countyId) {
  const county = countyId || 'lancaster';
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRe.exec(xml))) {
    const block = m[1];
    const title = (block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const desc = (block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '';
    const guid = (block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i) || [])[1] || '';
    const pub = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '';
    const clean = (s) =>
      String(s || '')
        .replace(/<!\[CDATA\[|\]\]>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .trim();
    const nature = clean(title);
    const d = clean(desc);
    // DESCRIPTION: MUNICIPALITY; LOCATION; UNIT;
    const parts = d.split(';').map((x) => x.trim()).filter(Boolean);
    const municipality = parts[0] || '';
    const location = parts[1] || parts[0] || '';
    const station = parts[2] || '';
    items.push(
      normalizeIncident({
        id: clean(guid) || `lanc-${items.length}`,
        county: county,
        type: nature,
        nature,
        location,
        municipality,
        station,
        dispatched: pub ? new Date(pub).toISOString() : null,
        lat: null,
        lon: null,
        source: county + '-rss'
      })
    );
  }
  return items;
}

/** Adams County live CAD JSON */
function parseAdamsCalls(data) {
  const calls = (data && data.calls) || [];
  return calls.map((c, i) => {
    const nature = c.type || c.nature || c.call_type || c.incident_type || 'Call';
    const location =
      c.location || c.address || c.street || c.intersection || c.place || '';
    const municipality = c.municipality || c.city || c.township || c.boro || '';
    const lat =
      c.lat != null
        ? Number(c.lat)
        : c.latitude != null
          ? Number(c.latitude)
          : c.y != null
            ? Number(c.y)
            : null;
    const lon =
      c.lon != null
        ? Number(c.lon)
        : c.longitude != null
          ? Number(c.longitude)
          : c.x != null
            ? Number(c.x)
            : null;
    return normalizeIncident({
      id: c.call_number || c.id || c.call_id || `adams-${i}`,
      county: 'adams',
      type: nature,
      nature,
      location,
      municipality,
      station: c.unit || c.units || c.station || '',
      dispatched: c.time || c.dispatched || c.timestamp || data.timestamp || null,
      lat: Number.isFinite(lat) ? lat : null,
      lon: Number.isFinite(lon) ? lon : null,
      source: 'adams-api'
    });
  });
}

/**
 * PA Turnpike travel advisories page → GeoJSON points (geocoded from free text).
 * Source: https://www.paturnpike.com/traveling/travel-advisories
 */

/**
 * Crimewatch PA — scrape statewide incident list, geocode by address or county centroid.
 * These are press blotters / agency posts (not live CAD). Pins are approximate.
 * Source: https://crimewatch.net/us/pa/incidents
 */

/**
 * Statewide passenger rail positions:
 *  - SEPTA Regional Rail (TrainView JSON, free)
 *  - Amtrak trains currently inside PA bbox (Amtraker community API)
 */

/**
 * NWS active alerts for Pennsylvania (CAP via api.weather.gov).
 * These are the public, free alerts that also flow through IPAWS for weather.
 * True live IPAWS All-Hazards non-weather feed requires a FEMA MOA (ipaws@fema.dhs.gov).
 *
 * Also merges recent OpenFEMA IPAWS Archived Alerts that intersect PA bbox when available.
 * Routes: /overlay/nws  /overlay/ipaws  /overlay/alerts
 */

/**
 * Statewide PA power outages.
 * Primary: MassOutage free public API (no key) — county-level customers out.
 * Optional: PowerOutage.us if POWEROUTAGE_API_KEY secret is set.
 * Note: PEMA ArcGIS outage layers currently require a token.
 * PJM reports transmission/equipment outages, not customer meter outages.
 */
async function handlePowerOutages(env, ctx) {
  const features = [];
  let attribution = 'MassOutage.com';
  let note = '';

  // Optional PowerOutage.us (paid/key)
  const poKey = (env && (env.POWEROUTAGE_API_KEY || env.POWEROUTAGE_KEY)) || '';
  if (poKey) {
    try {
      // PA stateId is typically looked up; try common query
      const u =
        'https://poweroutage.us/api/v2/outages/counties?include=fips&minCustomersOut=1';
      const res = await fetch(u, {
        headers: {
          Authorization: 'Bearer ' + poKey,
          'User-Agent': 'KPSXPLR/1.0',
          Accept: 'application/json'
        }
      });
      if (res.ok) {
        const payload = await res.json();
        const rows = payload.data || payload || [];
        for (const row of rows) {
          const fips = (row.fips && (row.fips.full || row.fips)) || '';
          if (fips && !String(fips).startsWith('42')) continue;
          const countyName = (row.name || '').replace(/\s+County$/i, '').toLowerCase();
          const centroid = COUNTY_CENTROIDS[countyName];
          if (!centroid) continue;
          const out = Number(row.customersOut || row.customers_out || 0);
          if (out <= 0) continue;
          const tracked = Number(row.customersTracked || row.customers_tracked || 0);
          const pct = tracked > 0 ? ((out / tracked) * 100).toFixed(2) : '';
          features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [centroid[0], centroid[1]] },
            properties: {
              eventID: 'po-' + (fips || countyName),
              eventType: 'outage',
              category: 'outage',
              customers_out: out,
              customers_tracked: tracked,
              percent_out: pct,
              municipality: row.name || countyName,
              countyName: row.name || countyName,
              primary_utility: row.utilityName || '',
              last_updated: row.lastUpdatedAt || '',
              source: 'poweroutage.us',
              severity: outageSeverityPct(Number(pct) || 0, out)
            }
          });
        }
        if (features.length) attribution = 'PowerOutage.us';
      }
    } catch (_) {}
  }

  // MassOutage free fallback / primary
  if (!features.length) {
    try {
      const res = await fetch('https://massoutage.com/api/v1/live/map', {
        headers: {
          'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
          Accept: 'application/json'
        }
      });
      if (!res.ok) throw new Error('MassOutage ' + res.status);
      const payload = await res.json();
      const counties = (payload.data && payload.data.counties) || {};
      // Array schema: [customers_out, pct, ?, ?, ?, ?, customers_tracked]
      for (const [fips, arr] of Object.entries(counties)) {
        if (!String(fips).startsWith('42')) continue;
        if (!Array.isArray(arr) || arr.length < 1) continue;
        const out = Number(arr[0]) || 0;
        if (out <= 0) continue;
        const pct = Number(arr[1]) || 0;
        const tracked = Number(arr[6]) || 0;
        const countyName = fipsToCountyName(fips);
        const centroid = COUNTY_CENTROIDS[countyName] || countyCentroidFromFips(fips);
        if (!centroid) continue;
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [centroid[0], centroid[1]] },
          properties: {
            eventID: 'mo-' + fips,
            eventType: 'outage',
            category: 'outage',
            customers_out: out,
            customers_tracked: tracked,
            percent_out: pct,
            municipality: countyName,
            countyName: countyName,
            fips,
            primary_utility: '',
            last_updated: (payload.data && payload.data.generated_at) || '',
            source: 'massoutage',
            severity: outageSeverityPct(pct, out)
          }
        });
      }
      attribution = 'MassOutage.com (aggregated utility reports)';
      note =
        'County-level pins at county centroids. poweroutage.us needs API key (info@poweroutage.com). PJM is transmission-only, not customer meters.';
    } catch (err) {
      return json({ error: String(err.message || err), features: [] }, 502, env);
    }
  }

  return json(
    {
      type: 'FeatureCollection',
      attribution,
      note,
      count: features.length,
      features
    },
    200,
    env,
    180
  );
}

function outageSeverityPct(pct, customersOut) {
  if (pct >= 20 || customersOut >= 10000) return 'extreme';
  if (pct >= 5 || customersOut >= 2000) return 'severe';
  if (pct >= 1 || customersOut >= 500) return 'moderate';
  return 'minor';
}

/** Map PA county FIPS (42xxx) to COUNTY_CENTROIDS key */
function fipsToCountyName(fips) {
  const map = {
    '42001': 'adams',
    '42003': 'allegheny',
    '42005': 'armstrong',
    '42007': 'beaver',
    '42009': 'bedford',
    '42011': 'berks',
    '42013': 'blair',
    '42015': 'bradford',
    '42017': 'bucks',
    '42019': 'butler',
    '42021': 'cambria',
    '42023': 'cameron',
    '42025': 'carbon',
    '42027': 'centre',
    '42029': 'chester',
    '42031': 'clarion',
    '42033': 'clearfield',
    '42035': 'clinton',
    '42037': 'columbia',
    '42039': 'crawford',
    '42041': 'cumberland',
    '42043': 'dauphin',
    '42045': 'delaware',
    '42047': 'elk',
    '42049': 'erie',
    '42051': 'fayette',
    '42053': 'forest',
    '42055': 'franklin',
    '42057': 'fulton',
    '42059': 'greene',
    '42061': 'huntingdon',
    '42063': 'indiana',
    '42065': 'jefferson',
    '42067': 'juniata',
    '42069': 'lackawanna',
    '42071': 'lancaster',
    '42073': 'lawrence',
    '42075': 'lebanon',
    '42077': 'lehigh',
    '42079': 'luzerne',
    '42081': 'lycoming',
    '42083': 'mckean',
    '42085': 'mercer',
    '42087': 'mifflin',
    '42089': 'monroe',
    '42091': 'montgomery',
    '42093': 'montour',
    '42095': 'northampton',
    '42097': 'northumberland',
    '42099': 'perry',
    '42101': 'philadelphia',
    '42103': 'pike',
    '42105': 'potter',
    '42107': 'schuylkill',
    '42109': 'snyder',
    '42111': 'somerset',
    '42113': 'sullivan',
    '42115': 'susquehanna',
    '42117': 'tioga',
    '42119': 'union',
    '42121': 'venango',
    '42123': 'warren',
    '42125': 'washington',
    '42127': 'wayne',
    '42129': 'westmoreland',
    '42131': 'wyoming',
    '42133': 'york'
  };
  return map[String(fips)] || '';
}

function countyCentroidFromFips(fips) {
  const name = fipsToCountyName(fips);
  return COUNTY_CENTROIDS[name] || null;
}



/** Pull a calendar date from Alert Center titles like "Meeting - 9/8/2025". */
function parseAlertCenterDate(text) {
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
    const d = new Date(`${m[1]} ${m[2]}, ${m[3]}`);
    if (!isNaN(d.getTime())) return d.getTime();
  }
  return null;
}

/** CivicPlus Alert Center HTML → normalized incidents at county centroid */
async function scrapeAlertCenter(feed) {
  const url = feed.list || feed.page;
  if (!url) return [];
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
      Accept: 'text/html,application/xhtml+xml'
    }
  });
  if (!res.ok) throw new Error('AlertCenter ' + res.status);
  const html = await res.text();
  const items = [];
  const seen = new Set();

  // AID links: /AlertCenter.aspx?AID=Some-Title-123
  const re = /href="(\/AlertCenter\.aspx\?AID=([^"]+))"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const href = m[1];
    const aid = decodeURIComponent(m[2]).replace(/\+/g, ' ');
    let title = String(m[3] || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!title || title.length < 4) {
      title = aid.replace(/-\d+$/, '').replace(/-/g, ' ');
    }
    // Skip nav chrome
    if (/^(RSS|Notify Me|Home|Alert Center)$/i.test(title)) continue;
    if (/loading/i.test(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    // Strip "Read On..." tails and require recent dates when present
    title = title.replace(/\s*Read On\.?\.?\.?\s*$/i, '').trim();
    if (/^Read On/i.test(title)) continue;
    const ts = parseAlertCenterDate(title);
    // Drop clearly historical posts (older than 30 days). Keep undated (may be live notices).
    if (ts != null && Date.now() - ts > 30 * 864e5) continue;
    // Future dates more than 1 year out → skip junk
    if (ts != null && ts - Date.now() > 366 * 864e5) continue;

    const cat = classifyAlertTitle(title);
    const bias = feed.geocodeBias || {};
    const lon = bias.lon != null ? bias.lon : (COUNTY_CENTROIDS[feed.id] || [null, null])[0];
    const lat = bias.lat != null ? bias.lat : (COUNTY_CENTROIDS[feed.id] || [null, null])[1];
    const j = (items.length % 7) * 0.004;
    items.push({
      eventID: `${feed.id}-alert-${aid}`.slice(0, 120),
      eventType: title.slice(0, 100),
      category: cat,
      municipality: feed.name.replace(/ County$/i, ''),
      countyName: feed.name.replace(/ County$/i, ''),
      county: feed.id,
      address: title.slice(0, 160),
      description: `County Alert Center · ${feed.name}`,
      sent: ts != null ? new Date(ts).toISOString() : '',
      lat: lat != null ? lat + j * 0.5 : null,
      lon: lon != null ? lon + j : null,
      source: 'alertcenter',
      url: new URL(href, url).toString(),
      _approx: true
    });
    if (items.length >= 25) break;
  }

  // Fallback: strong alert headings on page
  if (!items.length) {
    const hre = /<(?:h[1-4]|div|span)[^>]*class="[^"]*alert[^"]*"[^>]*>([\s\S]*?)<\/(?:h[1-4]|div|span)>/gi;
    while ((m = hre.exec(html)) !== null) {
      const title = String(m[1] || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (title.length < 6 || title.length > 120) continue;
      if (/subscribe|notify me|rss/i.test(title)) continue;
      const key = title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const bias = feed.geocodeBias || {};
      const lon = bias.lon != null ? bias.lon : null;
      const lat = bias.lat != null ? bias.lat : null;
      items.push({
        eventID: `${feed.id}-alert-${items.length}`,
        eventType: title.slice(0, 100),
        category: classifyAlertTitle(title),
        municipality: feed.name.replace(/ County$/i, ''),
        countyName: feed.name.replace(/ County$/i, ''),
        county: feed.id,
        address: title.slice(0, 160),
        description: `County Alert Center · ${feed.name}`,
        lat,
        lon,
        source: 'alertcenter',
        url: feed.page || url,
        _approx: true
      });
      if (items.length >= 15) break;
    }
  }
  return items;
}

function classifyAlertTitle(title) {
  const t = String(title || '').toLowerCase();
  if (/\b(fire|smoke|structure|wildfire|evacuat)/.test(t)) return 'fire';
  if (/\b(ems|medic|ambulance|rescue|cardiac)/.test(t)) return 'ems';
  if (/\b(road|bridge|closure|traffic|accident|crash|detour)/.test(t)) return 'traffic';
  if (/\b(flood|watch|warning|advisory|weather|tornado|winter|storm|snow|ice)/.test(t)) return 'ipaws';
  if (/\b(outage|power|electric)/.test(t)) return 'outage';
  return 'other';
}

/** Aggregate all CivicPlus alert-center counties into one overlay FeatureCollection */
async function handleCountyAlertsOverlay(env, ctx) {
  const alertFeeds = Object.values(COUNTY_FEEDS).filter((f) => f.type === 'alertcenter' || f.alerts);
  const features = [];
  // sequential to stay under CPU limit
  for (const feed of alertFeeds.slice(0, 6)) {
    try {
      const f = feed.type === 'alertcenter' ? feed : { ...feed, list: feed.alerts, type: 'alertcenter' };
      const items = await scrapeAlertCenter(f);
      for (const it of items) {
        features.push({
          type: 'Feature',
          geometry:
            it.lon != null && it.lat != null
              ? { type: 'Point', coordinates: [it.lon, it.lat] }
              : null,
          properties: it
        });
      }
    } catch (_) {}
  }
  return json(
    {
      type: 'FeatureCollection',
      attribution: 'County CivicPlus Alert Centers',
      count: features.length,
      features
    },
    200,
    env,
    180
  );
}


/**
 * Nixle Wire for Pennsylvania — scrape local.nixle.com agency pages.
 * Optional: NIXLE_AGENCY_IDS secret = comma-separated Everbridge RSS agency IDs
 *   for https://rss.nixle.com/pubs/feeds/latest/{id}/
 */
async function handleNixle(env, ctx) {
  const features = [];
  const seen = new Set();

  // Optional official RSS if agency IDs configured
  const idCsv = (env && (env.NIXLE_AGENCY_IDS || env.NIXLE_RSS_IDS)) || '';
  const rssIds = idCsv.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  for (const id of rssIds.slice(0, 30)) {
    try {
      const url = `https://rss.nixle.com/pubs/feeds/latest/${id}/`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)', Accept: 'application/rss+xml,application/xml,text/xml' }
      });
      if (!res.ok) continue;
      const xml = await res.text();
      if (!/<item/i.test(xml)) continue;
      const items = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
      for (const item of items.slice(0, 15)) {
        const title = (item.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
        const desc = (item.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '';
        const link = (item.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '';
        const pub = (item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '';
        const clean = (s) =>
          String(s || '')
            .replace(/<!\[CDATA\[|\]\]>/g, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const t = clean(title);
        const d = clean(desc);
        if (!t) continue;
        const key = t.slice(0, 80);
        if (seen.has(key)) continue;
        seen.add(key);
        features.push({
          type: 'Feature',
          geometry: null,
          properties: {
            eventID: `nixle-rss-${id}-${features.length}`,
            eventType: t.slice(0, 120),
            category: classifyAlertTitle(t + ' ' + d),
            description: d.slice(0, 500),
            sent: pub,
            source: 'nixle',
            channel: 'Nixle RSS',
            url: clean(link),
            agencyId: id
          }
        });
      }
    } catch (_) {}
  }

  // Public HTML scrape — batched (avoids Worker CPU limit / 5xx)
  const list = NIXLE_PA_AGENCIES.slice(0, 12);
  const batchSize = 3;
  for (let i = 0; i < list.length; i += batchSize) {
    const batch = list.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (ag) => {
        try {
          const res = await fetch(`https://local.nixle.com/${ag.slug}/`, {
            headers: {
              'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
              Accept: 'text/html'
            }
          });
          if (!res.ok) return;
          const html = await res.text();
          const zipMatch = html.match(/,\s*PA\s+(\d{5})\b/i);
          const zip = (ag.zips && ag.zips[0]) || (zipMatch && zipMatch[1]) || null;
          const re =
            /<(?:h2|p)[^>]*class="time"[^>]*>Entered:\s*([^<]+)<\/(?:h2|p)>\s*<p class="headline_agency">([\s\S]*?)<\/p>/gi;
          let m;
          let n = 0;
          while ((m = re.exec(html)) !== null && n < 8) {
            const when = m[1].trim();
            // Only keep recent Wire items (hours/days/weeks). Drop months/years history.
            if (/year/i.test(when) || /month/i.test(when)) continue;
            if (/\d+\s*weeks?/i.test(when)) {
              const wm = when.match(/(\d+)\s*weeks?/i);
              if (wm && Number(wm[1]) > 2) continue; // > 2 weeks
            }
            let headline = m[2]
              .replace(/<[^>]+>/g, ' ')
              .replace(/&nbsp;/gi, ' ')
              .replace(/&raquo;/gi, '')
              .replace(/&laquo;/gi, '')
              .replace(/&amp;/gi, '&')
              .replace(/&quot;/gi, '"')
              .replace(/&#\d+;/g, ' ')
              .replace(/\s+/g, ' ')
              .replace(/More\s*»?\s*$/i, '')
              .replace(/More\s*$/i, '')
              .trim();
            if (!headline || headline.length < 4) continue;
            const key = ag.slug + '|' + headline.slice(0, 60);
            if (seen.has(key)) continue;
            seen.add(key);
            n++;
            const cat = classifyAlertTitle(headline);
            const coords = nixleZipCentroid(zip || (ag.zips && ag.zips[0]));
            features.push({
              type: 'Feature',
              geometry: coords
                ? { type: 'Point', coordinates: [coords[0], coords[1]] }
                : null,
              properties: {
                eventID: `nixle-${ag.slug}-${n}`,
                eventType: headline.slice(0, 120),
                category: cat,
                description: `${ag.name} · Entered: ${when}`,
                municipality: ag.name,
                countyName: ag.name,
                address: headline.slice(0, 160),
                sent: when,
                source: 'nixle',
                channel: 'Nixle Wire',
                url: `https://local.nixle.com/${ag.slug}/`,
                zips: ag.zips || [],
                zip: zip,
                _approx: true
              }
            });
          }
        } catch (_) {}
      })
    );
  }

    return json(
    {
      type: 'FeatureCollection',
      attribution: 'Nixle Wire (local.nixle.com public pages)',
      note:
        'Official RSS requires agency IDs from Everbridge. HTML scrape covers known PA agencies. Set NIXLE_AGENCY_IDS for RSS.',
      agencies: NIXLE_PA_AGENCIES.length,
      count: features.length,
      features
    },
    200,
    env,
    300
  );
}

/** Approximate map point from PA ZIP (centroid of common prefixes) */
function nixleZipCentroid(zip) {
  if (!zip) return null;
  const z = String(zip);
  // coarse regional centroids by ZIP3
  const map = {
    '150': [-80.0, 40.45], // Allegheny W
    '151': [-79.9, 40.35],
    '152': [-79.99, 40.44], // Pittsburgh
    '153': [-80.2, 40.1],
    '154': [-79.7, 39.95],
    '155': [-78.9, 39.95],
    '156': [-79.55, 40.3], // Westmoreland
    '157': [-79.15, 40.6],
    '158': [-78.7, 41.2],
    '159': [-78.9, 40.3],
    '160': [-79.9, 40.85],
    '161': [-80.35, 41.0], // Lawrence
    '162': [-79.4, 40.95],
    '163': [-79.8, 41.5],
    '164': [-80.1, 41.9],
    '165': [-80.08, 42.11], // Erie
    '166': [-78.4, 40.5],
    '167': [-78.5, 41.8],
    '168': [-77.85, 40.8],
    '169': [-77.0, 41.85],
    '170': [-76.9, 40.3], // Harrisburg area
    '171': [-76.88, 40.27],
    '172': [-77.7, 39.95],
    '173': [-76.8, 39.85],
    '174': [-76.73, 39.96], // York
    '175': [-76.25, 40.05],
    '176': [-76.3, 40.04], // Lancaster
    '177': [-76.9, 41.25],
    '178': [-76.6, 40.9],
    '179': [-76.2, 40.7],
    '180': [-75.5, 40.65], // Lehigh Valley
    '181': [-75.48, 40.60],
    '182': [-75.95, 40.95],
    '183': [-75.3, 41.1],
    '184': [-75.5, 41.45],
    '185': [-75.66, 41.41], // Scranton
    '186': [-75.9, 41.25],
    '187': [-75.85, 41.25],
    '188': [-76.4, 41.85],
    '189': [-75.15, 40.35], // Bucks
    '190': [-75.3, 40.05],
    '191': [-75.16, 39.95], // Philadelphia
    '193': [-75.65, 39.95],
    '194': [-75.4, 40.15], // Montco
    '195': [-75.9, 40.35],
    '196': [-75.93, 40.34]
  };
  const p3 = z.slice(0, 3);
  return map[p3] || null;
}

async function handleNwsAlerts(env, ctx) {
  const features = [];

  // 1) Live NWS CAP/GeoJSON for PA
  try {
    const res = await fetch('https://api.weather.gov/alerts/active?area=PA', {
      headers: {
        'User-Agent': 'KPSXPLR/1.0 (public-safety awareness; contact: github.com/kpsxplr)',
        Accept: 'application/geo+json'
      }
    });
    if (res.ok) {
      const data = await res.json();
      for (const f of data.features || []) {
        const p = f.properties || {};
        const g = f.geometry;
        // Prefer centroid of polygon for pin; keep geometry for optional polygon layer
        let lon = null;
        let lat = null;
        if (g && g.type === 'Point' && g.coordinates) {
          lon = g.coordinates[0];
          lat = g.coordinates[1];
        } else if (g) {
          const c = roughCentroid(g);
          if (c) {
            lon = c[0];
            lat = c[1];
          }
        }
        features.push({
          type: 'Feature',
          geometry: lon != null ? { type: 'Point', coordinates: [lon, lat] } : null,
          properties: {
            eventID: p.id || p['@id'] || features.length,
            eventType: p.event || 'Alert',
            category: 'ipaws',
            severity: p.severity || '',
            urgency: p.urgency || '',
            certainty: p.certainty || '',
            title: p.headline || p.event || 'NWS Alert',
            description: (p.description || '').slice(0, 400),
            instruction: (p.instruction || '').slice(0, 200),
            areaDesc: p.areaDesc || '',
            countyName: (p.areaDesc || '').split(';')[0] || '',
            sent: p.sent || p.effective || '',
            ends: p.ends || p.expires || '',
            sender: p.senderName || p.sender || 'NWS',
            url: p['@id'] || p.id || '',
            source: 'nws-cap',
            channel: 'IPAWS/NWS',
            _polygon: g || null
          }
        });
      }
    }
  } catch (_) {}

  // 2) OpenFEMA IPAWS archive — last 24h, keep those whose geometry hits PA bbox
  try {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, '.000z');
    const u =
      'https://www.fema.gov/api/open/v1/IpawsArchivedAlerts' +
      `?$top=40&$orderby=sent%20desc&$filter=sent%20ge%20%27${since}%27`;
    const res = await fetch(u, {
      headers: {
        'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
        Accept: 'application/json'
      }
    });
    if (res.ok) {
      const data = await res.json();
      const recs = data.IpawsArchivedAlerts || [];
      for (const r of recs) {
        const g = r.searchGeometry;
        const c = g ? roughCentroid(g) : null;
        if (!c) continue;
        const [lon, lat] = c;
        // PA loose bbox
        if (lat < 39.5 || lat > 42.3 || lon < -80.6 || lon > -74.5) continue;
        const infos = r.infos || [];
        const info = infos[0] || {};
        const areas = info.areas || [];
        const areaDesc = (areas[0] && areas[0].description) || '';
        const id = r.id || r.identifier;
        // de-dupe vs NWS by rough location+event
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: {
            eventID: 'ipaws-' + id,
            eventType: info.event || r.msgType || 'IPAWS',
            category: 'ipaws',
            severity: info.severity || '',
            urgency: info.urgency || '',
            title: info.headline || info.event || 'IPAWS Alert',
            description: (info.description || '').slice(0, 400),
            areaDesc,
            sent: r.sent || '',
            sender: r.sender || '',
            source: 'openfema-ipaws',
            channel: 'IPAWS Archive',
            _approx: false
          }
        });
      }
    }
  } catch (_) {}

  return json(
    {
      type: 'FeatureCollection',
      attribution: 'NWS api.weather.gov + OpenFEMA IPAWS Archived Alerts',
      note:
        'Live weather CAP is public. Full non-weather IPAWS All-Hazards feed requires FEMA MOA (ipaws@fema.dhs.gov).',
      count: features.length,
      features
    },
    200,
    env,
    120
  );
}

/** Very small centroid helper for Polygon / MultiPolygon GeoJSON */
function roughCentroid(g) {
  if (!g) return null;
  let coords = null;
  if (g.type === 'Point') return g.coordinates;
  if (g.type === 'Polygon') coords = g.coordinates && g.coordinates[0];
  if (g.type === 'MultiPolygon')
    coords = g.coordinates && g.coordinates[0] && g.coordinates[0][0];
  if (!coords || !coords.length) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const pt of coords) {
    if (!pt || pt.length < 2) continue;
    sx += Number(pt[0]);
    sy += Number(pt[1]);
    n++;
  }
  if (!n) return null;
  return [sx / n, sy / n];
}

async function handleTrains(env, ctx) {
  const features = [];
  // SEPTA
  try {
    const res = await fetch('https://www3.septa.org/api/TrainView/index.php', {
      headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
    });
    if (res.ok) {
      const trains = await res.json();
      (trains || []).forEach((tr, i) => {
        const lat = Number(tr.lat);
        const lon = Number(tr.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        const late = Number(tr.late) || 0;
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: {
            eventID: 'septa-' + (tr.trainno || i),
            eventType: 'train',
            category: 'train',
            facility: tr.line || 'SEPTA',
            description:
              `SEPTA ${tr.trainno || ''} ${tr.line || ''} → ${tr.dest || ''}`.trim() +
              (late > 0 ? ` (${late} min late)` : ''),
            title: `SEPTA ${tr.trainno || ''} ${tr.dest || ''}`.trim(),
            nextstop: tr.nextstop || '',
            currentstop: tr.currentstop || '',
            late,
            operator: 'SEPTA',
            source: 'septa-trainview'
          }
        });
      });
    }
  } catch (_) {}

  // Amtrak via Amtraker (filter to PA-ish bbox)
  try {
    const res = await fetch('https://api-v3.amtraker.com/v3/trains', {
      headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
    });
    if (res.ok) {
      const data = await res.json();
      const entries = Array.isArray(data) ? data : Object.values(data || {}).flat();
      for (const tr of entries) {
        if (!tr || tr.lat == null || tr.lon == null) continue;
        const lat = Number(tr.lat);
        const lon = Number(tr.lon);
        // Pennsylvania bounding box (loose)
        if (lat < 39.5 || lat > 42.3 || lon < -80.6 || lon > -74.5) continue;
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: {
            eventID: 'amtrak-' + (tr.trainID || tr.trainNum || features.length),
            eventType: 'train',
            category: 'train',
            facility: tr.routeName || 'Amtrak',
            description: `Amtrak ${tr.trainNum || ''} ${tr.routeName || ''}`.trim(),
            title: `Amtrak ${tr.trainNum || ''} ${tr.routeName || ''}`.trim(),
            late: tr.trainTimely || '',
            operator: 'Amtrak',
            source: 'amtraker'
          }
        });
      }
    }
  } catch (_) {}

  return json(
    {
      type: 'FeatureCollection',
      attribution: 'SEPTA TrainView + Amtraker (Amtrak)',
      count: features.length,
      features
    },
    200,
    env,
    60
  );
}

async function handleCrimewatch(env, ctx) {
  try {
    const res = await fetch('https://crimewatch.net/us/pa/incidents', {
      headers: {
        'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
        Accept: 'text/html'
      }
    });
    if (!res.ok) throw new Error('Crimewatch ' + res.status);
    const html = await res.text();
    const items = parseCrimewatchList(html);

    // Enrich a few detail pages for street addresses (cap to stay within CPU limits)
    const toEnrich = items.slice(0, 8);
    await Promise.all(
      toEnrich.map(async (it) => {
        try {
          const r = await fetch(it.url, {
            headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
          });
          if (!r.ok) return;
          const page = await r.text();
          const addr = extractCrimewatchAddress(page);
          if (addr) {
            it.address = addr;
            it.location = addr;
          }
        } catch (_) {}
      })
    );

    const asInc = items.map((it, i) =>
      normalizeIncident({
        id: it.id || `cw-${i}`,
        county: it.county,
        type: 'crimewatch',
        nature: it.title,
        location: it.location || it.address || it.agency.replace(/-/g, ' '),
        municipality: it.agency.replace(/-/g, ' '),
        station: '',
        dispatched: it.date || null,
        lat: null,
        lon: null,
        source: 'crimewatch'
      })
    );

    // Geocode in small batches; fall back to county centroid
    await geocodeIncidents(asInc, { lat: 40.5, lon: -77.5 }, 20, 'dauphin');
    for (let i = 0; i < asInc.length; i++) {
      if (asInc[i].lat == null) {
        const c = COUNTY_CENTROIDS[items[i].county];
        if (c) applyCentroid(asInc[i], c);
      }
    }

    const features = asInc
      .filter((inc) => inc.lat != null && inc.lon != null)
      .map((inc, i) => {
        const it = items[i] || {};
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [inc.lon, inc.lat] },
          properties: {
            eventID: inc.id,
            eventType: 'crimewatch',
            category: 'crimewatch',
            title: it.title || inc.nature,
            description: it.title || '',
            location: inc.location,
            address: it.address || inc.location,
            agency: it.agency,
            countyName: it.county,
            county: it.county,
            date: it.date || '',
            url: it.url,
            source: 'crimewatch',
            _approx: !!inc._approx
          }
        };
      });

    return json(
      {
        type: 'FeatureCollection',
        attribution: 'Crimewatch.net (agency press posts — not live CAD)',
        note: 'Pins use street address when found, otherwise county centroid',
        count: features.length,
        features
      },
      200,
      env,
      600
    );
  } catch (err) {
    return json({ error: String(err.message || err) }, 502, env);
  }
}

function parseCrimewatchList(html) {
  const items = [];
  const seen = new Set();
  const re =
    /href="(\/us\/pa\/([a-z0-9-]+)\/([a-z0-9-]+)\/(\d+)\/incidents\/([a-z0-9-]+))"/gi;
  let m;
  while ((m = re.exec(html))) {
    const path = m[1];
    if (seen.has(path)) continue;
    seen.add(path);
    const county = m[2];
    const agency = m[3];
    const agencyId = m[4];
    const slug = m[5];
    // Find title near this href
    const idx = m.index;
    const window = html.slice(Math.max(0, idx - 50), idx + 400);
    let title = slug.replace(/-/g, ' ');
    const tMatch = window.match(/>([^<]{10,120})</);
    if (tMatch) {
      const cand = tMatch[1].trim();
      if (cand && !/subscribe|login|sign/i.test(cand)) title = cand;
    }
    items.push({
      id: `cw-${agencyId}-${slug}`.slice(0, 80),
      county,
      agency,
      title,
      slug,
      url: 'https://crimewatch.net' + path,
      location: `${agency.replace(/-/g, ' ')}, ${county} County, Pennsylvania`,
      address: '',
      date: ''
    });
    if (items.length >= 25) break;
  }
  return items;
}

function extractCrimewatchAddress(pageHtml) {
  const clean = pageHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const text = clean.replace(/<[^>]+>/g, '\n');
  // Prefer "N block of Street, City, PA ZIP"
  const block = text.match(
    /(\d+\s+block of\s+[A-Za-z0-9 .'-]+,\s*[A-Za-z .'-]+,\s*PA\s*\d{5})/i
  );
  if (block) return block[1].replace(/\s+/g, ' ').trim();
  const street = text.match(
    /(\d+\s+[A-Za-z0-9 .'-]+\s(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Blvd|Pike|Hwy|Highway)[.,]?\s*[A-Za-z .'-]*,\s*PA\s*\d{5})/i
  );
  if (street) return street[1].replace(/\s+/g, ' ').trim();
  return '';
}

/**
 * PSP Public Information Release Reports — best-effort scrape of the listing page.
 * Coveo search API requires a rotating token; static scrape is limited.
 * We pull any linked report titles and place at county centroid when county is known.
 */
async function handlePirr(env, ctx) {
  try {
    const res = await fetch(
      'https://www.pa.gov/agencies/psp/resources/public-information-release-reports',
      {
        headers: {
          'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
          Accept: 'text/html'
        }
      }
    );
    if (!res.ok) throw new Error('PSP PIRR page ' + res.status);
    const html = await res.text();

    // Try to find result cards if server-rendered; often empty (client-side Coveo).
    const items = parsePirrHtml(html);

    if (!items.length) {
      return json(
        {
          type: 'FeatureCollection',
          attribution: 'Pennsylvania State Police PIRR',
          note:
            'PIRR results load via Coveo (client-side). No static list available to scrape. Open the official page for reports.',
          official:
            'https://www.pa.gov/agencies/psp/resources/public-information-release-reports',
          count: 0,
          features: []
        },
        200,
        env,
        900
      );
    }

    const asInc = items.map((it, i) =>
      normalizeIncident({
        id: it.id || `pirr-${i}`,
        county: it.county || '',
        type: 'pirr',
        nature: it.title,
        location: it.location,
        municipality: it.station || '',
        station: it.station || '',
        dispatched: it.date || null,
        lat: null,
        lon: null,
        source: 'psp-pirr'
      })
    );
    await geocodeIncidents(asInc, { lat: 40.5, lon: -77.5 }, 15, 'dauphin');
    for (let i = 0; i < asInc.length; i++) {
      if (asInc[i].lat == null && items[i].county && COUNTY_CENTROIDS[items[i].county]) {
        applyCentroid(asInc[i], COUNTY_CENTROIDS[items[i].county]);
      }
    }

    const features = asInc
      .filter((inc) => inc.lat != null)
      .map((inc, i) => {
        const it = items[i] || {};
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [inc.lon, inc.lat] },
          properties: {
            eventID: inc.id,
            eventType: 'pirr',
            category: 'pirr',
            title: it.title || inc.nature,
            description: it.title || '',
            location: inc.location,
            countyName: it.county,
            county: it.county,
            station: it.station,
            date: it.date || '',
            url: it.url || '',
            source: 'psp-pirr',
            _approx: !!inc._approx
          }
        };
      });

    return json(
      {
        type: 'FeatureCollection',
        attribution: 'Pennsylvania State Police PIRR',
        count: features.length,
        features
      },
      200,
      env,
      900
    );
  } catch (err) {
    return json({ error: String(err.message || err) }, 502, env);
  }
}

function parsePirrHtml(html) {
  const items = [];
  const seen = new Set();
  // Match common result link patterns if any are SSR'd
  const re = /href="([^"]+(?:pirr|public-information|release)[^"]*)"[^>]*>([^<]{15,160})/gi;
  let m;
  while ((m = re.exec(html))) {
    const url = m[1].startsWith('http') ? m[1] : 'https://www.pa.gov' + m[1];
    const title = m[2].replace(/\s+/g, ' ').trim();
    if (seen.has(url) || /public-information-release-reports\/?$/i.test(url)) continue;
    if (/subscribe|login|search|facet/i.test(title)) continue;
    seen.add(url);
    // Try county name in title
    let county = '';
    const cm = title.match(
      /\b(Adams|Allegheny|Armstrong|Beaver|Bedford|Berks|Blair|Bradford|Bucks|Butler|Cambria|Cameron|Carbon|Centre|Chester|Clarion|Clearfield|Clinton|Columbia|Crawford|Cumberland|Dauphin|Delaware|Elk|Erie|Fayette|Forest|Franklin|Fulton|Greene|Huntingdon|Indiana|Jefferson|Juniata|Lackawanna|Lancaster|Lawrence|Lebanon|Lehigh|Luzerne|Lycoming|McKean|Mercer|Mifflin|Monroe|Montgomery|Montour|Northampton|Northumberland|Perry|Philadelphia|Pike|Potter|Schuylkill|Snyder|Somerset|Sullivan|Susquehanna|Tioga|Union|Venango|Warren|Washington|Wayne|Westmoreland|Wyoming|York)\b/i
    );
    if (cm) county = cm[1].toLowerCase();
    items.push({
      id: 'pirr-' + items.length,
      title,
      url,
      county,
      station: '',
      location: county ? county + ' County, Pennsylvania' : 'Pennsylvania',
      date: ''
    });
    if (items.length >= 20) break;
  }
  return items;
}

async function handleTurnpike(env, ctx) {
  try {
    const res = await fetch('https://www.paturnpike.com/traveling/travel-advisories', {
      headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
    });
    if (!res.ok) throw new Error('Turnpike page ' + res.status);
    const html = await res.text();
    const advisories = parseTurnpikeHtml(html);
    // Geocode as incidents then map to features
    const asInc = advisories.map((a, i) =>
      normalizeIncident({
        id: a.id || `ptc-${i}`,
        county: '',
        type: 'turnpike',
        nature: a.title || 'Turnpike advisory',
        location: a.query,
        municipality: '',
        station: '',
        dispatched: null,
        lat: null,
        lon: null,
        source: 'paturnpike'
      })
    );
    await geocodeIncidents(asInc, { lat: 40.15, lon: -77.0 }, 25, 'dauphin');
    const features = asInc.map((inc, i) => {
      const a = advisories[i];
      return {
        type: 'Feature',
        geometry:
          inc.lat != null && inc.lon != null
            ? { type: 'Point', coordinates: [inc.lon, inc.lat] }
            : null,
        properties: {
          eventID: inc.id,
          eventType: 'turnpike',
          facility: a.road || 'PA Turnpike',
          description: a.text,
          title: a.title,
          source: 'paturnpike',
          url: 'https://www.paturnpike.com/traveling/travel-advisories',
          _approx: !!inc._approx
        }
      };
    });
    return json(
      {
        type: 'FeatureCollection',
        attribution: 'PA Turnpike Commission',
        count: features.length,
        features
      },
      200,
      env,
      300
    );
  } catch (err) {
    return json({ error: String(err.message || err) }, 502, env);
  }
}

function parseTurnpikeHtml(html) {
  const clean = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const out = [];
  const seen = new Set();
  // Prefer structured cards / list items mentioning road work / closures
  const blocks = clean.match(
    /<(?:p|div|li|h[1-6]|td)[^>]*>[\s\S]{15,400}?<\/(?:p|div|li|h[1-6]|td)>/gi
  ) || [];
  for (const b of blocks) {
    let text = b.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    text = text.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
    if (text.length < 25 || text.length > 320) continue;
    if (!/(road work|shoulder|lane|closed|closure|accident|incident|delay|I-\d+|milepost|MP\s*\d+)/i.test(text))
      continue;
    if (/cookie|javascript|subscribe|twitter|follow|menu|navigation/i.test(text)) continue;
    const key = text.slice(0, 80).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const roadM = text.match(/\b(I-?\d+|PA\s*Turnpike|Northeast Extension|I-276|I-76|I-95)\b/i);
    const road = roadM ? roadM[1] : 'PA Turnpike';
    // Build geocode query
    const mp = text.match(/\b(?:milepost|MP)\s*(\d+(?:\.\d+)?)/i);
    const query = mp
      ? `${road} milepost ${mp[1]}, Pennsylvania`
      : `${text.slice(0, 120)}, Pennsylvania`;
    out.push({
      id: 'ptc-' + out.length,
      title: text.slice(0, 80),
      text,
      road,
      query
    });
    if (out.length >= 30) break;
  }
  return out;
}

async function handlePema(env, ctx) {
  try {
    const found = await discoverLatestPemaPdf();
    if (!found) {
      return json(
        {
          updated: null,
          period: null,
          pdfUrl: null,
          status: {},
          significantEvents: [],
          error: 'No recent PEMA daily report PDF found (probed last 14 days)'
        },
        200,
        env,
        300
      );
    }

    const res = await fetch(found.url, {
      headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)' }
    });
    if (!res.ok) throw new Error('PDF fetch ' + res.status);
    const buf = new Uint8Array(await res.arrayBuffer());
    const text = await extractPdfTextAsync(buf);
    const cleaned = text
      .replace(/\s*en-US\s*/g, ' ')
      .replace(/\\([()])/g, '$1')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n');
    const parsed = parsePemaText(cleaned, found);

    const toGeo = parsed.significantEvents.filter((e) => e.lat == null && e.geocodeQuery).slice(0, 12);
    await Promise.all(
      toGeo.map(async (ev) => {
        try {
          const q = encodeURIComponent(ev.geocodeQuery + ', Pennsylvania, USA');
          const gRes = await fetch(
            `https://photon.komoot.io/api/?q=${q}&limit=1&lat=40.5&lon=-77.5`,
            { headers: { 'User-Agent': 'KPSXPLR/1.0' } }
          );
          if (!gRes.ok) return;
          const g = await gRes.json();
          const feat = g.features && g.features[0];
          if (feat && feat.geometry && feat.geometry.coordinates) {
            ev.lon = feat.geometry.coordinates[0];
            ev.lat = feat.geometry.coordinates[1];
          }
        } catch (_) {}
      })
    );

    return json(parsed, 200, env, CACHE_SECONDS.pema);
  } catch (err) {
    return json({ error: String(err.message || err), significantEvents: [] }, 502, env);
  }
}

async function discoverLatestPemaPdf() {
  // PEMA posts under content/dam; some dates may lag on holidays.
  // Validate real PDFs (Content-Type / magic) — HTML "200" search pages are not PDFs.
  const bases = [
    'https://www.pa.gov/content/dam/copapwp-pagov/en/pema/documents/daily-operations-reports',
    'https://www.pa.gov/content/dam/copapwp-pagov/en/pema/documents/preparedness-and-recovery/daily-operations-reports'
  ];
  // Build candidate dates in America/New_York (report names are Eastern calendar dates)
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const now = new Date();
  for (let ago = 0; ago <= 16; ago++) {
    const probe = new Date(now.getTime() - ago * 86400000);
    const parts = {};
    for (const p of fmt.formatToParts(probe)) {
      if (p.type !== 'literal') parts[p.type] = p.value;
    }
    const yy = parts.year;
    const mm = parts.month;
    const dd = parts.day;
    const mmddyy = `${mm}${dd}${yy.slice(2)}`;
    const names = [
      `daily%20report%20${mmddyy}.pdf`,
      `Daily%20Report%20${mmddyy}.pdf`,
      `daily-report-${mmddyy}.pdf`,
      `Daily_Report_${mmddyy}.pdf`
    ];
    for (const base of bases) {
      for (const name of names) {
        const url = `${base}/${yy}/${name}`;
        try {
          // Prefer GET range to confirm PDF magic — HEAD is unreliable on some edges
          const res = await fetch(url, {
            headers: {
              'User-Agent': 'KPSXPLR/1.0 (public-safety awareness)',
              Range: 'bytes=0-7'
            }
          });
          if (!res.ok && res.status !== 206) continue;
          const ct = (res.headers.get('Content-Type') || '').toLowerCase();
          const buf = new Uint8Array(await res.arrayBuffer());
          const isPdf =
            ct.includes('pdf') ||
            (buf.length >= 4 &&
              buf[0] === 0x25 &&
              buf[1] === 0x50 &&
              buf[2] === 0x44 &&
              buf[3] === 0x46); // %PDF
          if (isPdf) return { url, date: `${yy}-${mm}-${dd}`, mmddyy };
        } catch (_) {}
      }
    }
  }
  return null;
}

async function inflateZlib(u8) {
  for (const format of ['deflate', 'deflate-raw']) {
    try {
      const ds = new DecompressionStream(format);
      const ab = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
      return new Uint8Array(ab);
    } catch (_) {}
  }
  return null;
}

async function extractPdfTextAsync(bytes) {
  let raw = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    raw += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  }
  const out = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  const jobs = [];
  while ((m = streamRe.exec(raw)) !== null) {
    const payload = m[1];
    const u8 = new Uint8Array(payload.length);
    for (let i = 0; i < payload.length; i++) u8[i] = payload.charCodeAt(i) & 0xff;
    jobs.push(
      (async () => {
        const dec = await inflateZlib(u8);
        if (!dec) return;
        const text = new TextDecoder('iso-8859-1').decode(dec);
        const strs = text.match(/\((?:\\.|[^\\)])*\)/g) || [];
        if (strs.length) out.push(strs.map((s) => s.slice(1, -1)).join(''));
        const tjs = text.match(/\[([\s\S]*?)\]\s*TJ/g) || [];
        for (const tj of tjs) {
          const bits = tj.match(/\((?:\\.|[^\\)])*\)/g) || [];
          if (bits.length) out.push(bits.map((s) => s.slice(1, -1)).join(''));
        }
      })()
    );
  }
  await Promise.all(jobs);
  return out.join('\n');
}

function parsePemaText(text, found) {
  const periodMatch = text.match(/TIME PERIOD:\s*This report covers the period from ([^.]+)\./i);
  const period = periodMatch ? periodMatch[1].trim() : null;

  const crcc = (text.match(/Commonwealth Response Coordination Center \(CRCC\) Status:\s*([^\n]+)/i) ||
    [])[1];
  const cwwc = (text.match(/Commonwealth Watch and Warning Center \(CWWC\) Status:\s*([^\n]+)/i) ||
    [])[1];
  const power = (text.match(/Power Outage Reports:\s*([^\n]+)/i) || [])[1];
  const roads = (text.match(/Major Road Closures:\s*([^\n]+)/i) || [])[1];

  let countyEoc = [];
  const eocBlock = text.match(
    /County EOC Activations:\s*([\s\S]*?)(?:Municipal EOC|CAPABILITIES|SIGNIFICANT)/i
  );
  if (eocBlock) {
    const body = eocBlock[1].trim();
    if (!/^None\b/i.test(body)) {
      countyEoc = body
        .split(/\n|;/)
        .map((s) => s.trim())
        .filter((s) => s && !/^None$/i.test(s));
    }
  }

  const events = [];
  const sigIdx = text.search(/SIGNIFICANT EVENTS:/i);
  let sig = sigIdx >= 0 ? text.slice(sigIdx) : text;
  sig = sig.split(/CLOSED:|DISASTER DECLARATIONS:/i)[0];

  const eventRe =
    /([A-Z][A-Z0-9 \/()\-]{3,100}?)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)\s+County,\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\s+([\s\S]*?)(?=(?:[A-Z][A-Z0-9 \/()\-]{3,100}?\s+[A-Za-z]+(?:\s+[A-Za-z]+)?\s+County,\s*\d{1,2}\/\d{1,2}\/\d{2,4})|$)/g;
  let em;
  while ((em = eventRe.exec(sig)) !== null) {
    const title = em[1].replace(/\s+/g, ' ').trim();
    const countyName = em[2].trim();
    const date = em[3].trim();
    const narrative = em[4].replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (/^OPEN$/i.test(title) || /^SIGNIFICANT/i.test(title)) continue;
    pushPemaEvent(events, found, title, countyName, date, narrative);
  }

  if (events.length === 0) {
    const altRe =
      /([A-Z][A-Z0-9 \/()\-]{3,80}?)\s*[–\-—]\s*([A-Za-z]+(?:\s+[A-Za-z]+)?|Statewide),?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\s*[–\-—]?\s*([\s\S]*?)(?=(?:[A-Z][A-Z0-9 \/()\-]{3,80}?\s*[–\-—]\s*(?:[A-Za-z]+(?:\s+[A-Za-z]+)?|Statewide))|$)/g;
    while ((em = altRe.exec(sig)) !== null) {
      const title = em[1].replace(/\s+/g, ' ').trim();
      const countyName = em[2].trim();
      const date = em[3].trim();
      const narrative = em[4].replace(/\s+/g, ' ').trim().slice(0, 1200);
      if (/^OPEN$/i.test(title) || /^SIGNIFICANT/i.test(title)) continue;
      pushPemaEvent(events, found, title, countyName, date, narrative);
    }
  }

  if (events.length === 0 && (power || roads)) {
    events.push({
      id: `pema-${found.mmddyy}-summary`,
      title: 'Daily Operations Summary',
      county: 'statewide',
      countyName: 'Statewide',
      date: found.date,
      narrative: [power && `Power: ${power.trim()}`, roads && `Roads: ${roads.trim()}`]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 800),
      category: 'other',
      lat: 40.5,
      lon: -77.5,
      geocodeQuery: null,
      source: 'pema-daily',
      pdfUrl: found.url
    });
  }

  return {
    updated: new Date().toISOString(),
    reportDate: found.date,
    period,
    pdfUrl: found.url,
    status: {
      crcc: crcc ? crcc.trim() : null,
      cwwc: cwwc ? cwwc.trim() : null,
      countyEoc,
      majorRoadClosures: roads && !/^None/i.test(roads.trim()) ? [roads.trim()] : [],
      powerOutages: power ? power.trim() : null
    },
    significantEvents: events,
    eventCount: events.length
  };
}

function pushPemaEvent(events, found, title, countyName, date, narrative) {
  const countyId =
    /^statewide$/i.test(countyName) ? 'statewide' : countyName.toLowerCase().replace(/\s+/g, '');
  const category = guessPemaCategory(title + ' ' + narrative);
  const centroid = COUNTY_CENTROIDS[countyId];
  events.push({
    id: `pema-${found.mmddyy}-${events.length}-${countyId}`,
    title,
    county: countyId,
    countyName: /^statewide$/i.test(countyName) ? 'Statewide' : countyName + ' County',
    date,
    narrative,
    category,
    lat: centroid ? centroid[1] : null,
    lon: centroid ? centroid[0] : null,
    geocodeQuery: /^statewide$/i.test(countyName) ? null : `${countyName} County Pennsylvania`,
    source: 'pema-daily',
    pdfUrl: found.url
  });
}

function guessPemaCategory(text) {
  const t = (text || '').toLowerCase();
  if (/road closure|lane restriction|interstate|traffic/.test(t)) return 'traffic';
  if (/fire|wildfire|explosion/.test(t)) return 'fire';
  if (/mepa|missing|endangered/.test(t)) return 'other';
  if (/cyber|ransomware/.test(t)) return 'other';
  if (/weather|flood|storm|snow|ice|adverse/.test(t)) return 'winter';
  if (/power outage|outage/.test(t)) return 'outage';
  if (/hazmat|chemical|spill/.test(t)) return 'fire';
  return 'other';
}

function corsHeaders(env) {
  const origin = (env && env.ALLOWED_ORIGIN) || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  };
}

function json(body, status, env, cacheSeconds) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(env)
  };
  if (cacheSeconds) {
    headers['Cache-Control'] = `public, max-age=${cacheSeconds}`;
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function proxyUpstream(upstreamUrl, contentType, cacheSeconds, env, ctx, requestUrl) {
  const cache = caches.default;
  const cacheKey = new Request(requestUrl.toString(), { method: 'GET' });
  let cached = await cache.match(cacheKey);
  if (cached) {
    const h = new Headers(cached.headers);
    Object.entries(corsHeaders(env)).forEach(([k, v]) => h.set(k, v));
    return new Response(cached.body, { status: cached.status, headers: h });
  }

  const res = await fetch(upstreamUrl, {
    headers: { 'User-Agent': 'KPSXPLR/1.0 (public-safety awareness; CORS relay)' }
  });
  const buf = await res.arrayBuffer();
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': `public, max-age=${cacheSeconds}`,
    ...corsHeaders(env)
  };
  const out = new Response(buf, { status: res.status, headers });
  if (res.ok && cacheSeconds > 0) {
    ctx.waitUntil(cache.put(cacheKey, out.clone()));
  }
  return out;
}
