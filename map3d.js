(() => {
  'use strict';

  // The 3D weather map (/3d). The mountains are a real 3D map (satellite imagery on elevation tiles) that zooms
  // from the whole country down to a single valley. On it: the forecast as colours draped over the ground, wind
  // particles, isobars, and the low, medium and high cloud as three layers floating at their heights.
  // The forecast is the same 9 km / 3-hourly data as the Live map, read straight from its files.
  const DATA = 'https://wapk-forecast.pages.dev/';
  const ZONE = 'Asia/Karachi';
  // The forecast is drawn over this box (Pakistan with its neighbours' edges).
  const R = { west: 58, east: 80, south: 21, north: 39 };
  const START = { center: [70.3, 30.2], zoom: 5.55, pitch: 57, bearing: -12 };
  // A phone screen is narrow, so it starts further out to fit the country.
  const startView = () => (window.innerWidth < 760 ? { ...START, center: [69.6, 30.6], zoom: 4.35, pitch: 50 } : START);
  const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const PLACES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
  const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  const ATTRIBUTION = 'Imagery &copy; Esri, Maxar, Earthstar Geographics · <a href="/about#data-sources" target="_blank" rel="noopener">Data licences</a>';

  const TEMP_STOPS = [[-40, '#542a9a'], [-20, '#6e40aa'], [-10, '#4c6edb'], [0, '#23abd8'], [10, '#1ddfa3'], [20, '#b8f735'], [28, '#f2c931'], [35, '#fd7d27'], [42, '#e0301e'], [50, '#8f0c26']];
  const WIND_STOPS = [[0, '#3b5bab'], [10, '#3a8fd6'], [20, '#3fbfb0'], [30, '#7fd157'], [40, '#e9d43b'], [55, '#f39a2d'], [70, '#e4532d'], [90, '#b8216b'], [120, '#7a1f9c']];
  const RAIN_STOPS = [[0.1, '#7fb9f0'], [0.5, '#4f9ae8'], [1, '#2f7fdc'], [2, '#2aa76a'], [5, '#d9cf3a'], [10, '#f0882d'], [20, '#e5322d'], [50, '#b3189b']];
  const SNOW_STOPS = [[0.1, '#eef3ff'], [0.5, '#d4dcfb'], [1, '#b7bff3'], [2, '#a294ea'], [5, '#b26fdc'], [10, '#d04fb5']];
  const MIX_STOPS = [[0.1, '#c9b6f5'], [1, '#a57cf0'], [5, '#8a4fe0']];
  const DEPTH_STOPS = [[1, '#d6ecff', 0.55], [10, '#9ccaff'], [30, '#5b8cf0'], [60, '#6c4fd0'], [120, '#a63fc0'], [250, '#e04f9c'], [500, '#fbd0e4']];
  const PRESSURE_STOPS = [[990, '#5b3fa8'], [1000, '#3d7bd9'], [1008, '#4fb3c4'], [1013, '#9ad18a'], [1018, '#e8d36a'], [1024, '#f0a14a'], [1032, '#d9534f'], [1040, '#8f1d3a']];

  const ICONS = {
    cloud: '<path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 9.2 4.5 4.5 0 0 0 7 18Z"/>',
    wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>',
    temp: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z"/>',
    rain: '<path d="M7 14h10.5a3.5 3.5 0 0 0 .5-6.96A5.5 5.5 0 0 0 7.2 6.5 3.8 3.8 0 0 0 7 14ZM8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
    snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>',
    pressure: '<circle cx="12" cy="12" r="8.5"/><path d="M12 12l4-3M12 5.5v1.5M5.5 12H7M17 12h1.5"/>',
    none: '<path d="M3 19 9 9l4 6 3-4 5 8Z"/><circle cx="17" cy="6" r="2"/>',
  };
  // Each layer: the fields it reads and how a point's colour is worked out. Clouds also turn on the 3D decks.
  const LAYERS = {
    clouds: { label: 'Clouds', fields: ['cloud'], shadow: true },
    wind: { label: 'Wind', fields: ['u10', 'v10'], unit: 'km/h', stops: WIND_STOPS, opacity: 0.55, title: 'Wind speed' },
    temp: { label: 'Temperature', fields: ['temp'], unit: '°C', stops: TEMP_STOPS, opacity: 0.58, title: 'Temperature' },
    rain: { label: 'Rain and snow', fields: ['precip', 'ptype'], unit: 'mm/h', stops: RAIN_STOPS, log: true, opacity: 0.85, title: 'Rain and snow' },
    snow: { label: 'Snow depth', fields: ['snowdepth'], unit: 'cm', stops: DEPTH_STOPS, log: true, opacity: 0.8, transparentBelow: 1, title: 'Snow depth' },
    pressure: { label: 'Pressure', fields: ['pressure'], unit: 'hPa', stops: PRESSURE_STOPS, opacity: 0.38, isobars: true, title: 'Sea-level pressure' },
    none: { label: 'Satellite', fields: [] },
  };
  // The three cloud layers: the field, the height of the deck's base (from the model's ground height, in metres
  // above sea level), its look, and the wind level that moves its texture.
  const DECKS = {
    low: { field: 'lowcloud', label: 'Low', base: (ground) => Math.max(ground + 900, 1300), colour: [0.9, 0.92, 0.95], opacity: 0.88, scale: 15, wind: ['u850', 'v850'], about: 'about 1–2 km up' },
    mid: { field: 'midcloud', label: 'Medium', base: (ground) => Math.max(ground + 2400, 4500), colour: [0.93, 0.95, 0.98], opacity: 0.74, scale: 10, wind: ['u500', 'v500'], about: 'about 3–6 km up' },
    high: { field: 'highcloud', label: 'High', base: (ground) => Math.max(ground + 4000, 9500), colour: [0.97, 0.98, 1], opacity: 0.5, scale: 6, wind: ['u250', 'v250'], about: 'about 8–12 km up' },
  };
  const DECK_ORDER = ['low', 'mid', 'high'];

  const byId = (id) => document.getElementById(id);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const state = {
    meta: null, hour: 0, layer: 'clouds', playing: false, cache: new Map(), inflight: new Map(),
    decks: { low: true, mid: true, high: true }, particles: true, exaggeration: 1.5, data: null, drawId: 0,
  };
  const status = (text) => { byId('m3Status').textContent = text || ''; };

  if (!window.maplibregl) { status('The 3D map could not load. Check your connection and refresh the page.'); return; }

  // ── Forecast data ─────────────────────────────────────────────────────────────
  const gridOf = (field) => {
    const spec = state.meta.fields[field];
    return (spec?.grid && state.meta.grids?.[spec.grid]) || state.meta.grid;
  };
  function decodeTable(spec, missing) {
    const table = new Float32Array(256);
    for (let code = 0; code < 256; code += 1) table[code] = code === missing ? NaN : spec.encoding === 'sqrt' ? (code * spec.scale) ** 2 : spec.offset + code * spec.scale;
    return table;
  }
  async function loadMeta() {
    const response = await fetch(`${DATA}latest.json`, { cache: 'no-cache', signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`forecast index returned ${response.status}`);
    const meta = await response.json();
    meta.offsets = meta.times.map((time) => (time - meta.times[0]) / 3600);
    meta.lastHour = meta.offsets[meta.offsets.length - 1];
    meta.decoders = Object.fromEntries(Object.entries(meta.fields).map(([name, spec]) => [name, decodeTable(spec, meta.missing)]));
    state.meta = meta;
  }
  function fieldStep(field, step) {
    const meta = state.meta;
    const spec = meta.fields[field];
    if (!spec) return Promise.resolve(null);
    const key = `${field}:${spec.static ? 0 : step}`;
    if (state.cache.has(key)) return Promise.resolve(state.cache.get(key));
    if (state.inflight.has(key)) return state.inflight.get(key);
    const grid = gridOf(field);
    const url = DATA + meta.path.replace('{field}', field).replace('{step}', String(spec.static ? 0 : step));
    const request = fetch(url, { signal: AbortSignal.timeout(30000) })
      .then((response) => { if (!response.ok) throw new Error(`forecast data returned ${response.status}`); return response.arrayBuffer(); })
      .then((buffer) => {
        const bytes = new Uint8Array(buffer);
        if (bytes.length !== grid.nx * grid.ny) throw new Error('the forecast file was not valid');
        const table = meta.decoders[field], values = new Float32Array(bytes.length);
        for (let i = 0; i < bytes.length; i += 1) values[i] = table[bytes[i]];
        values.grid = grid;
        state.cache.set(key, values);
        // Keep memory in check: the oldest fields go first.
        while (state.cache.size > 60) state.cache.delete(state.cache.keys().next().value);
        return values;
      })
      .finally(() => state.inflight.delete(key));
    state.inflight.set(key, request);
    return request;
  }
  // The steps either side of the chosen hour, and how far between them it is.
  function bracket(hour = state.hour) {
    const { offsets } = state.meta;
    let first = 0;
    while (first < offsets.length - 2 && offsets[first + 1] <= hour) first += 1;
    const second = Math.min(first + 1, offsets.length - 1), span = offsets[second] - offsets[first];
    return { first, second, weight: span ? clamp((hour - offsets[first]) / span, 0, 1) : 0 };
  }
  async function loadFields(fields, hour = state.hour) {
    const { first, second, weight } = bracket(hour);
    const pairs = await Promise.all([...new Set(fields)].map(async (field) => [field, {
      a: await fieldStep(field, first), b: weight > 0 ? await fieldStep(field, second) : null, weight,
    }]));
    return Object.fromEntries(pairs);
  }
  // Bilinear value of a field pair at one point (NaN outside the grid or where missing).
  function valueAt(pair, lat, lon) {
    if (!pair?.a) return NaN;
    const { north, west, step, nx, ny } = pair.a.grid;
    const fx = (lon - west) / step, fy = (north - lat) / step;
    if (fx < 0 || fy < 0 || fx > nx - 1 || fy > ny - 1) return NaN;
    const x0 = Math.min(Math.floor(fx), nx - 2), y0 = Math.min(Math.floor(fy), ny - 2), tx = fx - x0, ty = fy - y0, k = y0 * nx + x0;
    const read = (values) => (values[k] * (1 - tx) + values[k + 1] * tx) * (1 - ty) + (values[k + nx] * (1 - tx) + values[k + nx + 1] * tx) * ty;
    const a = read(pair.a);
    return pair.b && pair.weight > 0 ? a + (read(pair.b) - a) * pair.weight : a;
  }
  function nearestAt(pair, lat, lon) {
    if (!pair?.a) return NaN;
    const { north, west, step, nx, ny } = pair.a.grid;
    const x = Math.round((lon - west) / step), y = Math.round((north - lat) / step);
    if (x < 0 || y < 0 || x >= nx || y >= ny) return NaN;
    return (pair.b && pair.weight >= 0.5 ? pair.b : pair.a)[y * nx + x];
  }

  // ── Colours ───────────────────────────────────────────────────────────────────
  const hex = (value) => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
  // A table of 512 colours along the stops (on a log scale for rain and snow, which matter most when light).
  function palette(stops, log) {
    const f = log ? (value) => Math.log(Math.max(value, 1e-3)) : (value) => value;
    const min = f(stops[0][0]), max = f(stops[stops.length - 1][0]), table = new Uint8ClampedArray(512 * 4);
    for (let i = 0; i < 512; i += 1) {
      const t = min + (max - min) * i / 511;
      let upper = stops.findIndex((stop) => f(stop[0]) >= t);
      if (upper <= 0) upper = Math.max(1, upper === 0 ? 1 : stops.length - 1);
      const from = stops[upper - 1], to = stops[upper], share = clamp((t - f(from[0])) / ((f(to[0]) - f(from[0])) || 1), 0, 1);
      const a = hex(from[1]), b = hex(to[1]), alpha = (from[2] ?? 1) + ((to[2] ?? 1) - (from[2] ?? 1)) * share;
      table.set([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share, alpha * 255], i * 4);
    }
    return { table, at: (value) => Math.round(clamp((f(value) - min) / (max - min), 0, 1) * 511) * 4 };
  }
  const PALETTES = {
    wind: palette(WIND_STOPS), temp: palette(TEMP_STOPS), rain: palette(RAIN_STOPS, true), snowfall: palette(SNOW_STOPS, true),
    mix: palette(MIX_STOPS, true), snow: palette(DEPTH_STOPS, true), pressure: palette(PRESSURE_STOPS),
  };

  // The colour picture is drawn in the map's own (Web Mercator) projection, so each row is placed at its latitude.
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const unmerc = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
  const PICTURE_W = 660;
  const PICTURE_H = Math.round(PICTURE_W * (merc(R.north) - merc(R.south)) / ((R.east - R.west) * Math.PI / 180));
  const picture = document.createElement('canvas');
  picture.width = PICTURE_W; picture.height = PICTURE_H;
  const pen = picture.getContext('2d');
  const image = pen.createImageData(PICTURE_W, PICTURE_H);
  const pixelLat = Float64Array.from({ length: PICTURE_H }, (_, row) => unmerc(merc(R.north) - (merc(R.north) - merc(R.south)) * (row + 0.5) / PICTURE_H));
  const pixelLon = Float64Array.from({ length: PICTURE_W }, (_, col) => R.west + (R.east - R.west) * (col + 0.5) / PICTURE_W);

  function paint(data) {
    const layer = LAYERS[state.layer], px = image.data;
    px.fill(0);
    if (state.layer === 'none') { pen.putImageData(image, 0, 0); return; }
    for (let row = 0, at = 0; row < PICTURE_H; row += 1) {
      const lat = pixelLat[row];
      for (let col = 0; col < PICTURE_W; col += 1, at += 4) {
        const lon = pixelLon[col];
        let colour = null, alpha = 1, table = null;
        if (state.layer === 'clouds') {
          // The shadow of all cloud on the ground, so the decks above sit over a darker land.
          const cover = valueAt(data.cloud, lat, lon);
          if (cover > 3) { px[at + 3] = cover * 1.15; }
          continue;
        } else if (state.layer === 'wind') {
          const speed = Math.hypot(valueAt(data.u10, lat, lon), valueAt(data.v10, lat, lon)) * 3.6;
          if (Number.isNaN(speed)) continue;
          table = PALETTES.wind; colour = table.at(speed);
        } else if (state.layer === 'rain') {
          const rate = valueAt(data.precip, lat, lon);
          if (!(rate >= 0.05)) continue;
          const kind = nearestAt(data.ptype, lat, lon);
          table = kind === 3 ? PALETTES.snowfall : kind === 2 || kind === 4 ? PALETTES.mix : PALETTES.rain;
          colour = table.at(rate); alpha = clamp((rate - 0.05) / 0.2, 0, 1);
        } else {
          const field = layer.fields[0], value = valueAt(data[field], lat, lon);
          if (Number.isNaN(value) || value < (layer.transparentBelow ?? -Infinity)) continue;
          table = PALETTES[state.layer]; colour = table.at(value);
        }
        px[at] = table.table[colour]; px[at + 1] = table.table[colour + 1]; px[at + 2] = table.table[colour + 2];
        px[at + 3] = table.table[colour + 3] * alpha;
      }
    }
    // Soft edges: the colours fade out over the last 1.5° of the box instead of ending in a straight line.
    for (let row = 0, at = 3; row < PICTURE_H; row += 1) {
      const fadeY = clamp(Math.min(pixelLat[row] - R.south, R.north - pixelLat[row]) / 1.5, 0, 1);
      for (let col = 0; col < PICTURE_W; col += 1, at += 4) {
        const fade = Math.min(fadeY, clamp(Math.min(pixelLon[col] - R.west, R.east - pixelLon[col]) / 1.5, 0, 1));
        if (fade < 1) px[at] *= fade * fade * (3 - 2 * fade);
      }
    }
    pen.putImageData(image, 0, 0);
  }

  // ── Isobars and H / L ────────────────────────────────────────────────────────
  // Lines every 4 hPa from the pressure field (smoothed, as weather charts are), by marching squares.
  function isobars(pair) {
    const grid = pair.a.grid, { north, west, step, nx } = grid;
    const i0 = Math.max(0, Math.floor((R.west - west) / step)), i1 = Math.min(nx - 1, Math.ceil((R.east - west) / step));
    const j0 = Math.max(0, Math.floor((north - R.north) / step)), j1 = Math.min(grid.ny - 1, Math.ceil((north - R.south) / step));
    const w = i1 - i0 + 1, h = j1 - j0 + 1;
    let field = new Float32Array(w * h);
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
      const k = (j0 + j) * nx + i0 + i, a = pair.a[k];
      field[j * w + i] = pair.b && pair.weight > 0 ? a + (pair.b[k] - a) * pair.weight : a;
    }
    for (let pass = 0; pass < 3; pass += 1) {
      const next = new Float32Array(w * h);
      for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
        let sum = 0, count = 0;
        for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
          const x = i + a, y = j + b;
          if (x < 0 || y < 0 || x >= w || y >= h || Number.isNaN(field[y * w + x])) continue;
          sum += field[y * w + x]; count += 1;
        }
        next[j * w + i] = count ? sum / count : NaN;
      }
      field = next;
    }
    const lonOf = (i) => west + (i0 + i) * step, latOf = (j) => north - (j0 + j) * step;
    const lines = [];
    let min = Infinity, max = -Infinity;
    for (const value of field) if (!Number.isNaN(value)) { min = Math.min(min, value); max = Math.max(max, value); }
    for (let level = Math.ceil(min / 4) * 4; level <= max; level += 4) {
      for (let j = 0; j < h - 1; j += 1) for (let i = 0; i < w - 1; i += 1) {
        const v = [field[j * w + i], field[j * w + i + 1], field[(j + 1) * w + i + 1], field[(j + 1) * w + i]];
        if (v.some(Number.isNaN)) continue;
        const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
        const cuts = [];
        for (let e = 0; e < 4; e += 1) {
          const a = v[e], b = v[(e + 1) % 4];
          if ((a < level) === (b < level)) continue;
          const t = (level - a) / (b - a), [xa, ya] = corners[e], [xb, yb] = corners[(e + 1) % 4];
          cuts.push([lonOf(xa + (xb - xa) * t), latOf(ya + (yb - ya) * t)]);
        }
        if (cuts.length === 2) lines.push([cuts[0], cuts[1]]);
        else if (cuts.length === 4) lines.push([cuts[0], cuts[1]], [cuts[2], cuts[3]]);
      }
    }
    // Highs and lows: the highest or lowest point within about 2° around it, and clearly so.
    const marks = [], radius = Math.round(2 / step);
    for (let j = radius; j < h - radius; j += 2) for (let i = radius; i < w - radius; i += 2) {
      const value = field[j * w + i];
      if (Number.isNaN(value)) continue;
      let highest = true, lowest = true, sum = 0, count = 0;
      for (let b = -radius; b <= radius && (highest || lowest); b += 1) for (let a = -radius; a <= radius; a += 1) {
        const other = field[(j + b) * w + i + a];
        if (Number.isNaN(other) || (!a && !b)) continue;
        if (other > value) highest = false;
        if (other < value) lowest = false;
        sum += other; count += 1;
      }
      const mean = count ? sum / count : value;
      if (highest && value - mean > 0.8) marks.push({ high: true, value, lon: lonOf(i), lat: latOf(j) });
      if (lowest && mean - value > 0.8) marks.push({ high: false, value, lon: lonOf(i), lat: latOf(j) });
    }
    return { lines, marks };
  }

  // ── 3D cloud decks (a custom WebGL layer inside the map) ────────────────────
  // Each deck is a gently curved sheet following the model's ground height, drawn with the forecast cloud cover
  // and a drifting cloud texture.
  const NOISE_SIZE = 256;
  function noiseTexture() {
    // Tileable fractal noise, made once.
    const size = NOISE_SIZE, out = new Uint8Array(size * size), random = new Float32Array(64 * 64);
    for (let i = 0; i < random.length; i += 1) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; random[i] = x - Math.floor(x); }
    const smooth = (t) => t * t * (3 - 2 * t);
    const lattice = (x, y, period) => {
      const xi = Math.floor(x), yi = Math.floor(y), tx = smooth(x - xi), ty = smooth(y - yi);
      const r = (a, b) => random[((((b % period) + period) % period) * 64 + (((a % period) + period) % period)) % random.length];
      return (r(xi, yi) * (1 - tx) + r(xi + 1, yi) * tx) * (1 - ty) + (r(xi, yi + 1) * (1 - tx) + r(xi + 1, yi + 1) * tx) * ty;
    };
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      let value = 0, amplitude = 0.5, total = 0;
      for (let octave = 0, period = 4; octave < 5; octave += 1, period *= 2) {
        value += lattice(x / size * period, y / size * period, period) * amplitude; total += amplitude; amplitude *= 0.5;
      }
      out[y * size + x] = clamp(value / total * 255, 0, 255);
    }
    return out;
  }
  const VERTEX = `attribute vec3 p;attribute vec2 uv;attribute vec2 g;uniform mat4 m;uniform float ws;varying vec2 vUv;varying vec2 vG;void main(){vUv=uv;vG=g;gl_Position=m*vec4(p*ws,1.);}`;
  const FRAGMENT = `precision highp float;varying vec2 vUv;varying vec2 vG;uniform sampler2D ca,cb,nz;uniform float w,op,sc,tm;uniform vec2 dr;uniform vec3 col;
void main(){float c=mix(texture2D(ca,vUv).r,texture2D(cb,vUv).r,w);
vec2 q=vG*sc+dr*tm;float n=texture2D(nz,q).r*.62+texture2D(nz,q*2.3+vec2(.37,.11)-dr*tm*.6).r*.38;
float a=smoothstep(1.0-c,1.18-c,n+c*.3)*smoothstep(.04,.18,c);
vec2 e=min(vUv,1.-vUv);a*=smoothstep(0.,.09,min(e.x,e.y));
float lit=mix(.68,1.04,smoothstep(.25,.85,n));a*=op;if(a<.01)discard;gl_FragColor=vec4(col*lit*a,a);}`;

  function deckLayer() {
    const layer = { id: 'clouds-3d', type: 'custom', renderingMode: '3d', pending: null, meshes: null, needsMesh: true };
    let gl = null, program = null, noise = null, textures = {}, ground = null, map = null, lastFrame = 0;
    const COLS = 150, ROWS = 120;
    layer.onAdd = (theMap, context) => {
      map = theMap; gl = context;
      const compile = (type, source) => { const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader); return shader; };
      program = gl.createProgram();
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { program = null; return; }
      noise = makeTexture(noiseTexture(), NOISE_SIZE, NOISE_SIZE, true);
    };
    function makeTexture(bytes, width, height, repeat) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, width, height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
      const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return texture;
    }
    // The sheets: a grid over the forecast box, each point raised to its deck's height.
    function buildMeshes() {
      if (!ground) return;
      const exaggeration = state.exaggeration, meshes = {};
      const groundAt = (lat, lon) => {
        let sum = 0, count = 0;
        for (const [a, b] of [[0, 0], [0.18, 0], [-0.18, 0], [0, 0.18], [0, -0.18]]) {
          const value = valueAt(ground, lat + a, lon + b);
          if (!Number.isNaN(value)) { sum += value; count += 1; }
        }
        return count ? Math.max(0, sum / count) : 0;
      };
      const heights = new Float32Array((COLS + 1) * (ROWS + 1));
      for (let j = 0; j <= ROWS; j += 1) for (let i = 0; i <= COLS; i += 1) {
        heights[j * (COLS + 1) + i] = groundAt(R.north - (R.north - R.south) * j / ROWS, R.west + (R.east - R.west) * i / COLS);
      }
      const indices = [];
      for (let j = 0; j < ROWS; j += 1) for (let i = 0; i < COLS; i += 1) {
        const k = j * (COLS + 1) + i;
        indices.push(k, k + COLS + 1, k + 1, k + 1, k + COLS + 1, k + COLS + 2);
      }
      const order = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
      for (const name of DECK_ORDER) {
        const deck = DECKS[name], crop = state.crop, data = new Float32Array((COLS + 1) * (ROWS + 1) * 7);
        for (let j = 0, at = 0; j <= ROWS; j += 1) for (let i = 0; i <= COLS; i += 1, at += 7) {
          const lat = R.north - (R.north - R.south) * j / ROWS, lon = R.west + (R.east - R.west) * i / COLS;
          const point = window.maplibregl.MercatorCoordinate.fromLngLat([lon, lat], deck.base(heights[j * (COLS + 1) + i]) * exaggeration);
          data.set([point.x, point.y, point.z, ((lon - crop.lon0) / crop.step + 0.5) / crop.width, ((crop.lat0 - lat) / crop.step + 0.5) / crop.height,
            (lon - R.west) / (R.east - R.west) * (R.east - R.west) / (R.north - R.south), j / ROWS], at);
        }
        const vertices = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        meshes[name] = vertices;
      }
      layer.meshes = { order, count: indices.length, decks: meshes };
      layer.needsMesh = false;
    }
    layer.setGround = (pair) => { ground = pair; layer.needsMesh = true; map?.triggerRepaint(); };
    layer.setCover = (cover) => { layer.pending = cover; map?.triggerRepaint(); };
    layer.render = (context, options) => {
      if (!program || !state.crop) return;
      if (layer.needsMesh) buildMeshes();
      if (!layer.meshes) return;
      if (layer.pending) {
        for (const name of DECK_ORDER) {
          const cover = layer.pending[name];
          if (!cover) continue;
          textures[name] = { a: makeTexture(cover.a, state.crop.width, state.crop.height), b: makeTexture(cover.b, state.crop.width, state.crop.height), weight: cover.weight, drift: cover.drift };
        }
        layer.pending = null;
      }
      const matrix = options?.modelViewProjectionMatrix || options?.defaultProjectionData?.mainMatrix || options;
      gl.useProgram(program);
      gl.uniformMatrix4fv(gl.getUniformLocation(program, 'm'), false, new Float32Array(matrix));
      // The map's matrix works in pixels of the whole world at this zoom; the sheets are stored as 0–1 Mercator.
      gl.uniform1f(gl.getUniformLocation(program, 'ws'), map.transform?.worldSize || 512 * 2 ** map.getZoom());
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // The map's depth buffer does not line up with these sheets, so they are drawn without it. Each sheet is
      // built above the ground under it (see DECKS), and they are drawn bottom to top.
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      const time = still.matches ? 0 : performance.now() / 1000;
      const attribute = (name, size, offset) => {
        const at = gl.getAttribLocation(program, name);
        if (at < 0) return;
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, 28, offset * 4);
      };
      const uniform = (name) => gl.getUniformLocation(program, name);
      let drawn = false;
      for (const name of DECK_ORDER) {
        const texture = textures[name];
        if (!state.decks[name] || state.layer !== 'clouds' || !texture) continue;
        const deck = DECKS[name];
        gl.bindBuffer(gl.ARRAY_BUFFER, layer.meshes.decks[name]);
        attribute('p', 3, 0); attribute('uv', 2, 3); attribute('g', 2, 5);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, layer.meshes.order);
        [[texture.a, 'ca'], [texture.b, 'cb'], [noise, 'nz']].forEach(([item, key], unit) => {
          gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, item); gl.uniform1i(uniform(key), unit);
        });
        gl.uniform1f(uniform('w'), texture.weight);
        gl.uniform1f(uniform('op'), deck.opacity);
        gl.uniform1f(uniform('sc'), deck.scale / 10);
        gl.uniform1f(uniform('tm'), time);
        gl.uniform2f(uniform('dr'), texture.drift[0], texture.drift[1]);
        gl.uniform3f(uniform('col'), ...deck.colour);
        gl.drawElements(gl.TRIANGLES, layer.meshes.count, gl.UNSIGNED_SHORT, 0);
        drawn = true;
      }
      gl.depthMask(true);
      // The cloud texture drifts with the wind: about 25 frames a second while clouds are shown.
      if (drawn && !still.matches) {
        const now = performance.now();
        if (now - lastFrame > 30) { lastFrame = now; setTimeout(() => map.triggerRepaint(), 40); }
      }
    };
    return layer;
  }

  // ── Map ───────────────────────────────────────────────────────────────────────
  const map = new window.maplibregl.Map({
    container: 'm3Map',
    ...startView(),
    maxPitch: 78,
    minZoom: 3.5,
    maxZoom: 14,
    maxBounds: [[48, 12], [92, 46]],
    attributionControl: { compact: true, customAttribution: ATTRIBUTION },
    style: {
      version: 8,
      sources: {
        satellite: { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 17 },
        places: { type: 'raster', tiles: [PLACES], tileSize: 256, maxzoom: 15 },
        dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: 'terrarium' },
        shade: { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 12, encoding: 'terrarium' },
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#0a1626' } },
        { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-saturation': -0.08, 'raster-contrast': 0.06 } },
        { id: 'shade', type: 'hillshade', source: 'shade', paint: { 'hillshade-exaggeration': 0.32, 'hillshade-shadow-color': '#0b1220', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#0b1220' } },
        { id: 'places', type: 'raster', source: 'places', paint: { 'raster-opacity': 0.9 } },
      ],
      terrain: { source: 'dem', exaggeration: state.exaggeration },
      sky: {
        'sky-color': '#0b2a52', 'horizon-color': '#8fb4d8', 'fog-color': '#c9d8e8',
        'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85, 'atmosphere-blend': 0,
      },
    },
  });
  map.addControl(new window.maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  const decks = deckLayer();
  let marks = [];

  map.on('load', async () => {
    addBorders();
    map.addSource('forecast', { type: 'canvas', canvas: picture, coordinates: [[R.west, R.north], [R.east, R.north], [R.east, R.south], [R.west, R.south]], animate: false });
    map.addLayer({ id: 'forecast', type: 'raster', source: 'forecast', paint: { 'raster-opacity': 0.6, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'places');
    map.addSource('isobars', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'isobars', type: 'line', source: 'isobars', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-opacity': 0.75, 'line-width': 1.2 } });
    map.addLayer(decks);
    try {
      status('Loading the forecast…');
      await loadMeta();
      setupTime();
      const g = gridOf('lowcloud');
      const i0 = Math.max(0, Math.floor((R.west - g.west) / g.step)), i1 = Math.min(g.nx - 1, Math.ceil((R.east - g.west) / g.step));
      const j0 = Math.max(0, Math.floor((g.north - R.north) / g.step)), j1 = Math.min(g.ny - 1, Math.ceil((g.north - R.south) / g.step));
      state.crop = { i0, j0, width: i1 - i0 + 1, height: j1 - j0 + 1, lon0: g.west + i0 * g.step, lat0: g.north - j0 * g.step, step: g.step, nx: g.nx };
      const orog = await loadFields(['orog']);
      decks.setGround(orog.orog);
      await draw();
      status('');
    } catch (error) {
      status(`The forecast could not load (${error instanceof Error ? error.message : 'unknown error'}). Refresh to try again.`);
    }
  });

  async function addBorders() {
    try {
      const response = await fetch('/borders.json?v=20261028-1');
      if (!response.ok) return;
      const data = await response.json();
      const lines = (list) => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: (list || []).map((flat) => {
        const points = [];
        for (let i = 0; i < flat.length; i += 2) points.push([flat[i + 1], flat[i]]);
        return points;
      }) } });
      map.addSource('countries', { type: 'geojson', data: lines(data.countries) });
      map.addSource('provinces', { type: 'geojson', data: lines(data.provinces) });
      const round = { 'line-join': 'round', 'line-cap': 'round' };
      map.addLayer({ id: 'province-line', type: 'line', source: 'provinces', layout: round, paint: { 'line-color': '#f2f6ff', 'line-opacity': 0.6, 'line-width': 1, 'line-dasharray': [3, 2] } }, 'isobars');
      map.addLayer({ id: 'country-line', type: 'line', source: 'countries', layout: round, paint: { 'line-color': '#ffffff', 'line-opacity': 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1, 8, 2] } }, 'isobars');
    } catch { /* the map works without borders */ }
  }

  // Everything for the chosen layer and hour: the colours, isobars, cloud decks and wind.
  async function draw() {
    if (!state.meta) return;
    const id = ++state.drawId, layer = LAYERS[state.layer];
    const fields = [...layer.fields, 'u10', 'v10'];
    if (state.layer === 'clouds') DECK_ORDER.forEach((name) => fields.push(DECKS[name].field, ...DECKS[name].wind));
    let data;
    try { data = await loadFields(fields); } catch (error) { status(`The forecast could not load (${error.message}).`); return; }
    if (id !== state.drawId) return;
    state.data = data;
    paint(data);
    const source = map.getSource('forecast');
    if (source) {
      map.setPaintProperty('forecast', 'raster-opacity', state.layer === 'clouds' ? 0.55 : layer.opacity || 0.6);
      source.play(); requestAnimationFrame(() => source.pause());
    }
    marks.forEach((marker) => marker.remove()); marks = [];
    if (layer.isobars && data.pressure?.a) {
      const result = isobars(data.pressure);
      map.getSource('isobars')?.setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: result.lines } });
      marks = result.marks.map((mark) => {
        const element = document.createElement('div');
        element.className = `m3-hl ${mark.high ? 'is-high' : 'is-low'}`;
        element.innerHTML = `<b>${mark.high ? 'H' : 'L'}</b><span>${Math.round(mark.value)}</span>`;
        return new window.maplibregl.Marker({ element }).setLngLat([mark.lon, mark.lat]).addTo(map);
      });
    } else map.getSource('isobars')?.setData({ type: 'FeatureCollection', features: [] });
    if (state.layer === 'clouds') {
      const crop = state.crop, cover = {};
      for (const name of DECK_ORDER) {
        const pair = data[DECKS[name].field];
        if (!pair?.a) continue;
        const take = (values) => {
          const out = new Uint8Array(crop.width * crop.height);
          if (!values) return out;
          for (let j = 0; j < crop.height; j += 1) for (let i = 0; i < crop.width; i += 1) {
            const value = values[(crop.j0 + j) * crop.nx + crop.i0 + i];
            out[j * crop.width + i] = Number.isNaN(value) ? 0 : clamp(value * 2.55, 0, 255);
          }
          return out;
        };
        // The deck's texture drifts with the average wind at its height over the box.
        const [uField, vField] = DECKS[name].wind;
        let u = 0, v = 0, n = 0;
        for (let lat = R.south + 1; lat < R.north; lat += 2) for (let lon = R.west + 1; lon < R.east; lon += 2) {
          const a = valueAt(data[uField], lat, lon), b = valueAt(data[vField], lat, lon);
          if (!Number.isNaN(a) && !Number.isNaN(b)) { u += a; v += b; n += 1; }
        }
        const speed = 0.00012;
        cover[name] = { a: take(pair.a), b: take(pair.b || pair.a), weight: pair.b ? pair.weight : 0, drift: n ? [-u / n * speed, v / n * speed] : [0, 0] };
      }
      decks.setCover(cover);
    }
    map.triggerRepaint();
    renderLegend();
    resetParticles();
  }

  // ── Wind particles over the terrain ──────────────────────────────────────────
  // As on the Live map's globe: the wind is sampled on a grid of screen points (where they land on the ground),
  // turned into on-screen motion, and short trails are drawn. They pause while the map moves.
  const windCanvas = byId('m3Wind');
  const STRIDE = 10;
  let windFrame = 0;
  function stopParticles() {
    if (windFrame) cancelAnimationFrame(windFrame);
    windFrame = 0;
    windCanvas.getContext('2d').clearRect(0, 0, windCanvas.width, windCanvas.height);
  }
  function resetParticles() {
    stopParticles();
    const data = state.data;
    if (!state.particles || !data?.u10?.a || document.hidden || still.matches) return;
    const width = window.innerWidth, height = window.innerHeight, ratio = Math.min(window.devicePixelRatio || 1, 2);
    windCanvas.width = Math.round(width * ratio); windCanvas.height = Math.round(height * ratio);
    windCanvas.style.width = `${width}px`; windCanvas.style.height = `${height}px`;
    const context = windCanvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const columns = Math.ceil(width / STRIDE) + 1, rows = Math.ceil(height / STRIDE) + 1;
    const field = new Float32Array(columns * rows * 2).fill(NaN);
    const zoom = map.getZoom(), perFrame = 0.11 * Math.pow(1.25, zoom + 1 - 5), metresPerPixel = 40075016 / (256 * Math.pow(2, zoom + 1));
    const step = 0.05;
    for (let row = 0; row < rows; row += 1) for (let col = 0; col < columns; col += 1) {
      const x = col * STRIDE, y = row * STRIDE;
      // Skip the sky: points above the horizon do not land back where they started.
      const point = map.unproject([x, y]), back = map.project(point);
      if (Math.abs(back.x - x) > 2 || Math.abs(back.y - y) > 2) continue;
      const { lat, lng } = point;
      if (lat < R.south || lat > R.north || lng < R.west || lng > R.east) continue;
      const u = valueAt(data.u10, lat, lng), v = valueAt(data.v10, lat, lng);
      if (Number.isNaN(u) || Number.isNaN(v)) continue;
      const east = map.project([lng + step, lat]), north = map.project([lng, lat + step]);
      const eastMetres = step * 111320 * Math.cos(lat * Math.PI / 180), northMetres = step * 110570, scale = perFrame * metresPerPixel;
      const index = (row * columns + col) * 2;
      field[index] = scale * (u * (east.x - back.x) / eastMetres + v * (north.x - back.x) / northMetres);
      field[index + 1] = scale * (u * (east.y - back.y) / eastMetres + v * (north.y - back.y) / northMetres);
    }
    const velocity = (x, y) => {
      const col = Math.round(x / STRIDE), row = Math.round(y / STRIDE);
      if (col < 0 || row < 0 || col >= columns || row >= rows) return null;
      const index = (row * columns + col) * 2;
      return Number.isNaN(field[index]) ? null : [field[index], field[index + 1]];
    };
    const maxAge = 80, count = Math.round(Math.min(3500, width * height / 260));
    const spawn = (particle, randomAge) => {
      for (let tries = 0; tries < 6; tries += 1) {
        particle.x = Math.random() * width; particle.y = Math.random() * height;
        if (velocity(particle.x, particle.y)) break;
      }
      particle.age = randomAge ? Math.floor(Math.random() * maxAge) : 0;
      return particle;
    };
    const particles = Array.from({ length: count }, () => spawn({}, true));
    const colour = state.layer === 'none' || state.layer === 'clouds' ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.88)';
    const tick = () => {
      context.globalCompositeOperation = 'destination-in';
      context.fillStyle = 'rgba(0,0,0,0.95)';
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = 'source-over';
      context.strokeStyle = colour; context.lineWidth = 1.3;
      context.beginPath();
      for (const particle of particles) {
        const move = particle.age < maxAge ? velocity(particle.x, particle.y) : null;
        if (!move) { spawn(particle, false); continue; }
        context.moveTo(particle.x, particle.y);
        particle.x += move[0]; particle.y += move[1];
        context.lineTo(particle.x, particle.y);
        particle.age += 1;
      }
      context.stroke();
      windFrame = requestAnimationFrame(tick);
    };
    windFrame = requestAnimationFrame(tick);
  }
  map.on('movestart', stopParticles);
  map.on('moveend', resetParticles);
  map.on('resize', resetParticles);
  document.addEventListener('visibilitychange', () => (document.hidden ? stopParticles() : resetParticles()));

  // ── What the weather is at a tapped point ────────────────────────────────────
  const popup = new window.maplibregl.Popup({ closeButton: true, maxWidth: '260px', offset: 10 });
  map.on('click', async (event) => {
    if (!state.meta) return;
    const { lat, lng } = event.lngLat;
    const fields = ['temp', 'u10', 'v10', 'gust', 'precip', 'ptype', 'cloud', 'lowcloud', 'midcloud', 'highcloud', 'pressure', 'snowdepth', 'freezing'];
    popup.setLngLat(event.lngLat).setHTML('<div class="m3-pop"><p>Loading…</p></div>').addTo(map);
    let data;
    try { data = await loadFields(fields); } catch { popup.setHTML('<div class="m3-pop"><p>The forecast for this point could not load.</p></div>'); return; }
    const at = (field) => valueAt(data[field], lat, lng);
    const u = at('u10'), v = at('v10'), speed = Math.hypot(u, v) * 3.6;
    const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360) / 45) % 8];
    const rate = at('precip'), kind = nearestAt(data.ptype, lat, lng);
    const elevation = map.queryTerrainElevation(event.lngLat);
    const rows = [
      ['Temperature', `${Math.round(at('temp'))}°C`],
      ['Wind', `${Math.round(speed)} km/h ${compass}`],
      ['Gusts', `${Math.round(at('gust') * 3.6)} km/h`],
      [kind === 3 ? 'Snow' : 'Rain', rate >= 0.05 ? `${rate < 1 ? rate.toFixed(1) : Math.round(rate)} mm/h` : 'None'],
      ['Low cloud', `${Math.round(at('lowcloud'))}%`],
      ['Medium cloud', `${Math.round(at('midcloud'))}%`],
      ['High cloud', `${Math.round(at('highcloud'))}%`],
      ['Pressure', `${Math.round(at('pressure'))} hPa`],
      ['Freezing level', `${Math.round(at('freezing') / 100) * 100} m`],
    ];
    if (at('snowdepth') >= 1) rows.push(['Snow depth', `${Math.round(at('snowdepth'))} cm`]);
    if (elevation !== null && elevation !== undefined) rows.push(['Ground height', `${Math.round(elevation / state.exaggeration).toLocaleString('en')} m`]);
    popup.setHTML(`<div class="m3-pop"><h2>${lat.toFixed(2)}°N ${lng.toFixed(2)}°E</h2><dl>${rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('')}</dl></div>`);
  });

  // ── Layers, settings and legend ──────────────────────────────────────────────
  const rail = byId('m3Layers');
  rail.replaceChildren(...Object.entries(LAYERS).map(([key, layer]) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'm3-layer'; button.dataset.layer = key;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[key === 'clouds' ? 'cloud' : key]}</svg><span>${layer.label}</span>`;
    button.addEventListener('click', () => { state.layer = key; syncRail(); draw(); });
    return button;
  }));
  function syncRail() {
    rail.querySelectorAll('[data-layer]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.layer === state.layer)));
    document.querySelector('.m3-decks').disabled = state.layer !== 'clouds';
  }
  syncRail();
  // The settings sit under the layer list on a computer.
  const placePanel = () => {
    const panel = document.querySelector('.m3-panel');
    if (window.innerWidth > 760) panel.style.top = `${rail.getBoundingClientRect().bottom + 10}px`;
    else panel.style.top = '';
  };
  placePanel();
  window.addEventListener('resize', placePanel);
  byId('m3Particles').addEventListener('change', (event) => { state.particles = event.target.checked; resetParticles(); });
  document.querySelectorAll('[data-deck]').forEach((box) => box.addEventListener('change', () => { state.decks[box.dataset.deck] = box.checked; map.triggerRepaint(); }));
  byId('m3Exaggeration').addEventListener('change', (event) => {
    state.exaggeration = Number(event.target.value);
    map.setTerrain({ source: 'dem', exaggeration: state.exaggeration });
    decks.needsMesh = true;
    map.triggerRepaint();
  });
  byId('m3Reset').addEventListener('click', () => map.flyTo({ ...startView(), duration: 1800 }));
  // On a phone the settings open from a button.
  byId('m3Settings').addEventListener('click', (event) => {
    const open = byId('m3Panel').classList.toggle('is-open');
    event.currentTarget.setAttribute('aria-expanded', String(open));
  });

  function renderLegend() {
    const legend = byId('m3Legend'), layer = LAYERS[state.layer];
    if (state.layer === 'none') { legend.replaceChildren(); return; }
    if (state.layer === 'clouds') {
      legend.innerHTML = `<div class="m3-legend-title">Clouds in 3D</div><ul class="m3-legend-decks">${['high', 'mid', 'low'].map((name) => `<li><b>${DECKS[name].label}</b><span>${DECKS[name].about}</span></li>`).join('')}</ul><p class="m3-legend-note">The darker ground is the shadow of all the cloud. Tap anywhere for each layer's cover.</p>`;
      return;
    }
    const stops = layer.stops, f = layer.log ? (value) => Math.log(value) : (value) => value;
    const min = f(stops[0][0]), max = f(stops[stops.length - 1][0]);
    const gradient = stops.map(([value, colour]) => `${colour} ${((f(value) - min) / (max - min) * 100).toFixed(1)}%`).join(', ');
    const ticks = stops.filter((_, index) => index % Math.ceil(stops.length / 6) === 0 || index === stops.length - 1).map(([value]) => `<span>${value}</span>`).join('');
    const note = state.layer === 'rain' ? '<p class="m3-legend-note">Blue is rain, white and lilac snow, purple sleet.</p>' : state.layer === 'pressure' ? '<p class="m3-legend-note">Lines every 4 hPa; H and L mark highs and lows.</p>' : '';
    legend.innerHTML = `<div class="m3-legend-title">${layer.title}<span>${layer.unit}</span></div><div class="m3-legend-bar" style="background:linear-gradient(90deg, ${gradient})"></div><div class="m3-legend-ticks">${ticks}</div>${note}`;
  }

  // ── Time ──────────────────────────────────────────────────────────────────────
  const slider = byId('m3Slider');
  const whenFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: ZONE });
  const hourFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: true, timeZone: ZONE });
  const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: ZONE });
  const timeOf = (hour) => new Date((state.meta.times[0] + hour * 3600) * 1000);
  function setupTime() {
    const meta = state.meta;
    slider.max = String(meta.lastHour);
    state.hour = clamp(Math.round((Date.now() / 1000 - meta.times[0]) / 3600), 0, meta.lastHour);
    slider.value = String(state.hour);
    // A mark at each midnight in Pakistan.
    const days = byId('m3Days'), labels = [];
    for (let hour = 0; hour <= meta.lastHour; hour += 1) {
      const local = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: ZONE }).format(timeOf(hour)));
      if (local === 0 && hour < meta.lastHour - 6) {
        const label = document.createElement('span');
        label.style.left = `${hour / meta.lastHour * 100}%`;
        label.textContent = dayFormat.format(timeOf(hour));
        labels.push(label);
      }
    }
    days.replaceChildren(...labels);
    renderWhen();
  }
  function renderWhen() {
    const at = timeOf(state.hour);
    byId('m3When').innerHTML = `${whenFormat.format(at)} <span>· ${hourFormat.format(at).toLowerCase()} PKT</span>`;
  }
  let sliderTimer = 0;
  slider.addEventListener('input', () => {
    stopPlaying();
    state.hour = Number(slider.value);
    renderWhen();
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(draw, 60);
  });
  const playButton = byId('m3Play');
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
  function stopPlaying() {
    state.playing = false;
    playButton.innerHTML = PLAY; playButton.setAttribute('aria-label', 'Play the forecast');
  }
  playButton.addEventListener('click', async () => {
    if (state.playing) { stopPlaying(); return; }
    if (!state.meta) return;
    state.playing = true;
    playButton.innerHTML = PAUSE; playButton.setAttribute('aria-label', 'Pause');
    while (state.playing) {
      state.hour = state.hour >= state.meta.lastHour ? 0 : Math.min(state.meta.lastHour, state.hour + 1);
      slider.value = String(state.hour);
      renderWhen();
      const started = performance.now();
      await draw();
      await new Promise((done) => setTimeout(done, Math.max(0, 220 - (performance.now() - started))));
    }
  });
})();
