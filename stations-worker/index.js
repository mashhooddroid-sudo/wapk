// WeatherPK station feed.
// Every 5 minutes the cron signs in to the station network's dashboard, reads its live feed, checks the
// readings and stores a compact list in KV. The website asks GET /stations for that list.
// The sign-in and the dashboard's address are Worker secrets (STATIONS_BASE, STATIONS_USER, STATIONS_PASS),
// never in this code.

import REGIONS from './regions.json';

// Networks shown on WeatherPK (the feed also carries air-quality sensors, which are left out).
const NETWORKS = new Set(['Davis', 'Ecowitt', 'WU', 'GLOF', 'IMD', 'PMD', 'Others', 'Dynasys', 'Zomato']);
const RAIN_ONLY = new Set(['Dynasys', 'Zomato']);
// Column numbers in the dashboard's feed, once its rows are put back in order.
const COL = {
  id: 0, name: 1, lat: 2, lon: 3, network: 4, temp: 5, dew: 25, humidity: 73, wind: 91, windDir: 92,
  gust: 95, rain24h: 105, rainToday: 106, rainRate: 121, pressure: 127, synced: 161, pressureSynced: 162
};
const KEEP_HOURS = 3; // Older readings are dropped.
const KV_KEY = 'stations:v1';
const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?weatherpk\.com$/, /^https:\/\/([a-z0-9-]+\.)?wapk\.pages\.dev$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refresh(env));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin') || '';
    const cors = ALLOWED_ORIGINS.some((pattern) => pattern.test(origin))
      ? { 'access-control-allow-origin': origin, vary: 'origin' } : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET', 'access-control-max-age': '86400' } });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    if (url.pathname !== '/stations') return new Response('Not found', { status: 404 });

    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}/stations`);
    let response = await cache.match(cacheKey);
    if (!response) {
      let stored = await env.STATIONS.get(KV_KEY, 'json');
      // If the cron has not run for 15 minutes, refresh now (and keep the old list if that fails).
      if (!stored || Date.now() - stored.updated > 15 * 60000) {
        try { stored = await refresh(env); } catch (error) { console.log('refresh failed', error.message); }
      }
      if (!stored) return json({ error: 'Station readings are not available right now.' }, 503, cors);
      response = json(stored, 200, { 'cache-control': 'public, max-age=60' });
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    }
    const out = new Response(response.body, response);
    for (const [key, value] of Object.entries(cors)) out.headers.set(key, value);
    // The edge keeps its copy for a minute; browsers ask again each time (the zone's 4-hour browser cache
    // setting would otherwise stretch max-age=60 to 4 hours).
    out.headers.set('cache-control', 'no-cache');
    return out;
  }
};

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...headers } });
}

async function refresh(env) {
  const rows = await readFeed(env);
  const stations = clean(rows);
  if (stations.length < 20) throw new Error(`only ${stations.length} usable stations; keeping the previous list`);
  markRecentRain(stations, await env.STATIONS.get(KV_KEY, 'json'));
  const payload = { updated: Date.now(), stations };
  await env.STATIONS.put(KV_KEY, JSON.stringify(payload));
  return payload;
}

async function readFeed(env) {
  const base = String(env.STATIONS_BASE || '').replace(/\/+$/, '');
  if (!base || !env.STATIONS_USER || !env.STATIONS_PASS) throw new Error('station secrets are missing');
  const agent = { 'user-agent': 'WeatherPK station reader' };
  const login = await fetch(`${base}/login`, {
    method: 'POST', redirect: 'manual',
    headers: { ...agent, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: env.STATIONS_USER, password: env.STATIONS_PASS })
  });
  const cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  // A redirect means signed in (302 before the dashboard moved servers on 21 Dec 2026, 303 since).
  if (![301, 302, 303, 307, 308].includes(login.status) ||/error=/.test(login.headers.get('location') || '') || !cookie) throw new Error(`sign-in failed (${login.status})`);

  const page = await fetch(`${base}/Realtime`, { headers: { ...agent, cookie } });
  const match = (await page.text()).match(/__WW_BOOT__\s*=\s*(\{.*?\})\s*;/s);
  if (!page.ok || !match) throw new Error(`dashboard page changed (${page.status})`);
  const boot = JSON.parse(match[1]);
  if (!Array.isArray(boot.perm)) throw new Error('dashboard column order missing');

  const feed = await fetch(base + (boot.endpoint || '/feed/current'), {
    headers: { ...agent, cookie, 'x-requested-with': 'XMLHttpRequest', 'x-ww-token': boot.token || '' }
  });
  if (!feed.ok) throw new Error(`feed ${feed.status}`);
  const { rows } = await feed.json();
  return (rows || []).map((wire) => {
    const row = new Array(boot.perm.length);
    boot.perm.forEach((to, from) => { row[to] = wire[from]; });
    return row;
  });
}

const MONTHS = { January: 0, February: 1, March: 2, April: 3, May: 4, June: 5, July: 6, August: 7, September: 8, October: 9, November: 10, December: 11 };
// The feed writes times like "06:47 AM, 18 December" in Pakistan time (UTC+5), without a year.
function syncedAt(value, now) {
  const m = /^(\d{1,2}):(\d{2}) (AM|PM), (\d{1,2}) ([A-Za-z]+)/.exec(String(value || ''));
  if (!m || !(m[5] in MONTHS)) return null;
  const hour = (Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0);
  const at = (year) => Date.UTC(year, MONTHS[m[5]], Number(m[4]), hour - 5, Number(m[2]));
  const year = new Date(now).getUTCFullYear();
  return at(year) > now + 3600000 ? at(year - 1) : at(year);
}

const num = (value, min, max) => (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null);
const round = (value, step = 10) => (value === null ? null : Math.round(value * step) / step);

function clean(rows) {
  const now = Date.now();
  const list = [];
  const seen = new Set();
  for (const row of rows) {
    const network = row[COL.network];
    if (!NETWORKS.has(network)) continue;
    const lat = num(row[COL.lat], 5, 45), lon = num(row[COL.lon], 55, 95);
    const at = syncedAt(row[COL.synced], now);
    if (lat === null || lon === null || !at || now - at > KEEP_HOURS * 3600000) continue;
    const rainOnly = RAIN_ONLY.has(network);
    const station = {
      id: String(row[COL.id] ?? `${lat},${lon}`),
      name: String(row[COL.name] || 'Weather station').trim().slice(0, 80),
      lat: round(lat, 1e4), lon: round(lon, 1e4), at,
      kind: rainOnly ? 'rain' : 'full',
      temp: rainOnly ? null : round(num(row[COL.temp], -45, 55)),
      dew: rainOnly ? null : round(num(row[COL.dew], -60, 40)),
      humidity: rainOnly ? null : round(num(row[COL.humidity], 1, 100), 1),
      wind: rainOnly ? null : round(num(row[COL.wind], 0, 200)),
      windDir: rainOnly ? null : round(num(row[COL.windDir], 0, 360), 1),
      gust: rainOnly ? null : round(num(row[COL.gust], 0, 250)),
      pressure: rainOnly ? null : round(num(row[COL.pressure], 870, 1090)),
      rainRate: round(num(row[COL.rainRate], 0, 400)),
      rainToday: round(num(row[COL.rainToday], 0, 1000)),
      rain24h: round(num(row[COL.rain24h], 0, 1000))
    };
    if (station.dew !== null && station.temp !== null && station.dew > station.temp + 0.5) station.dew = null;
    if (station.temp === null && station.rainRate === null && station.rainToday === null) continue;
    const key = `${station.lat},${station.lon},${station.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(station);
  }
  dropOutliers(list);
  checkRain(list);
  for (const station of list) Object.assign(station, regionOf(station.lat, station.lon));
  return list;
}

// Rain a gauge reports but cannot be real (a blocked or tipping bucket, cleaning or a test): a "today" total
// larger than the last-24-hours total means its totals are broken, so its rain is dropped; rain falling now
// while the station's own humidity is under 60 % is dropped too (real rain brings humidity well above 80 %).
function checkRain(list) {
  for (const station of list) {
    const brokenTotals = station.rainToday !== null && station.rain24h !== null && station.rainToday > station.rain24h + 0.5;
    if (brokenTotals) {
      station.rainToday = null; station.rain24h = null; station.rainRate = null; station.rainSuspect = true;
    } else if (station.rainRate > 0 && station.humidity !== null && station.humidity < 60) {
      station.rainRate = 0; station.rainSuspect = true;
    }
  }
}

// A temperature far from every nearby station's (more than 8 °C from the median within 30 km) is a sensor fault.
function dropOutliers(list) {
  const withTemp = list.filter((s) => s.temp !== null);
  const bad = [];
  for (const station of withTemp) {
    const near = withTemp.filter((other) => other !== station && km(station, other) < 30).map((other) => other.temp).sort((a, b) => a - b);
    if (near.length < 3) continue;
    const median = near[Math.floor(near.length / 2)];
    if (Math.abs(station.temp - median) > 8) bad.push(station);
  }
  for (const station of bad) { station.temp = null; station.dew = null; station.humidity = null; }
}

// Some gauges report no rain rate, so a rain total that went up since the last run also counts as rain.
// lastRainAt is when the station last showed rain (rate above zero or a rising total); kept between runs.
function markRecentRain(stations, previous) {
  const before = new Map((previous?.stations || []).map((station) => [station.id, station]));
  const now = Date.now();
  for (const station of stations) {
    const old = before.get(station.id);
    if (station.rainSuspect) continue; // Its rain is not trusted, including any it "had" a moment ago.
    const tooDry = station.humidity !== null && station.humidity < 60;
    // Only against a reading from the last 30 minutes: after a gap (the feed was down 21–23 Dec 2026) a total
    // that rose over hours or days, often just dew or fog in the gauge, is not rain falling now.
    const recent = old && station.at - old.at <= 30 * 60000;
    const rising = !tooDry && recent && station.rainToday !== null && old.rainToday !== null && station.rainToday > old.rainToday && station.at > old.at;
    if (station.rainRate > 0 || rising) station.lastRainAt = Math.min(now, station.at);
    else if (old?.lastRainAt) station.lastRainAt = old.lastRainAt;
  }
}

// Province (or state) and country for a point, from Natural Earth's admin-1 shapes (regions.json, built by
// pipeline/build_regions.py). A point just off a coast or a simplified border takes the nearest region within ~20 km.
const REGION_BOXES = REGIONS.map((region) => {
  let w = 180, e = -180, s = 90, n = -90;
  for (const ring of region.rings) for (let i = 0; i < ring.length; i += 2) {
    w = Math.min(w, ring[i]); e = Math.max(e, ring[i]); s = Math.min(s, ring[i + 1]); n = Math.max(n, ring[i + 1]);
  }
  return { region, w, e, s, n };
});
function regionOf(lat, lon) {
  let nearest = null, best = 0.2;
  for (const { region, w, e, s, n } of REGION_BOXES) {
    if (lon < w - best || lon > e + best || lat < s - best || lat > n + best) continue;
    for (const ring of region.rings) {
      let inside = false;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
        if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
        const d = Math.hypot(xi - lon, yi - lat);
        if (d < best) { best = d; nearest = region; }
      }
      if (inside) return { region: region.name, country: region.country };
    }
  }
  return nearest ? { region: nearest.name, country: nearest.country } : { region: 'Other', country: 'Other' };
}

function km(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
