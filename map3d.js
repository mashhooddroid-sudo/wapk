(() => {
  'use strict';

  // The 3D weather map (/3d): the home page's 3D model of Pakistan (carved out, with its earth walls, shadow and
  // puffy clouds), full screen, with the week's forecast on it. Zooming in loads sharper mountains and satellite
  // pictures in tiles, down to a single valley. The forecast is the Live map's 9 km, 3-hourly data.
  const DATA = 'https://wapk-forecast.pages.dev/';
  const OUTLOOK = 'https://wapk-forecast.pages.dev/outlook.json';
  const ELEVATION = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  const IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const ZONE = 'Asia/Karachi';

  // The model's box, as on the home page (terrain.json): drawn 1.2 wide (west to east) and 1 deep (north to south).
  const BOX = { west: 60.5, north: 37.3 };
  BOX.east = BOX.west + 1002 / (0.866 * 60);
  BOX.south = BOX.north - 836 / 60;
  const LON_SPAN = BOX.east - BOX.west, LAT_SPAN = BOX.north - BOX.south;
  const toModel = (lon, lat) => [((lon - BOX.west) / LON_SPAN - 0.5) * 1.2, (BOX.north - lat) / LAT_SPAN - 0.5];
  const toLonLat = (x, z) => [BOX.west + (x / 1.2 + 0.5) * LON_SPAN, BOX.north - (z + 0.5) * LAT_SPAN];
  // Model height per metre: the home page's relief (about 38 times real), which flattens as you zoom in.
  const METRE = 0.2 / 8600;

  const TEMP_STOPS = [[-40, '#542a9a'], [-20, '#6e40aa'], [-10, '#4c6edb'], [0, '#23abd8'], [10, '#1ddfa3'], [20, '#b8f735'], [28, '#f2c931'], [35, '#fd7d27'], [42, '#e0301e'], [50, '#8f0c26']];
  const WIND_STOPS = [[0, '#3b5bab'], [10, '#3a8fd6'], [20, '#3fbfb0'], [30, '#7fd157'], [40, '#e9d43b'], [55, '#f39a2d'], [70, '#e4532d'], [90, '#b8216b'], [120, '#7a1f9c']];
  const RAIN_STOPS = [[0.1, '#7fb9f0'], [0.5, '#4f9ae8'], [1, '#2f7fdc'], [2, '#2aa76a'], [5, '#d9cf3a'], [10, '#f0882d'], [20, '#e5322d'], [50, '#b3189b']];
  const SNOW_STOPS = [[0.1, '#eef3ff'], [0.5, '#d4dcfb'], [1, '#b7bff3'], [2, '#a294ea'], [5, '#b26fdc'], [10, '#d04fb5']];
  const MIX_STOPS = [[0.1, '#c9b6f5'], [1, '#a57cf0'], [5, '#8a4fe0']];
  const DEPTH_STOPS = [[1, '#d6ecff', 0.55], [10, '#9ccaff'], [30, '#5b8cf0'], [60, '#6c4fd0'], [120, '#a63fc0'], [250, '#e04f9c'], [500, '#fbd0e4']];
  const PRESSURE_STOPS = [[990, '#5b3fa8'], [1000, '#3d7bd9'], [1008, '#4fb3c4'], [1013, '#9ad18a'], [1018, '#e8d36a'], [1024, '#f0a14a'], [1032, '#d9534f'], [1040, '#8f1d3a']];

  const ICONS = {
    clouds: '<path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 9.2 4.5 4.5 0 0 0 7 18Z"/>',
    wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>',
    temp: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z"/>',
    rain: '<path d="M7 14h10.5a3.5 3.5 0 0 0 .5-6.96A5.5 5.5 0 0 0 7.2 6.5 3.8 3.8 0 0 0 7 14ZM8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
    snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>',
    pressure: '<circle cx="12" cy="12" r="8.5"/><path d="M12 12l4-3M12 5.5v1.5M5.5 12H7M17 12h1.5"/>',
    none: '<path d="M3 19 9 9l4 6 3-4 5 8Z"/><circle cx="17" cy="6" r="2"/>',
  };
  const LAYERS = {
    clouds: { label: 'Clouds', fields: ['cloud'] },
    wind: { label: 'Wind', fields: ['u10', 'v10'], unit: 'km/h', stops: WIND_STOPS, title: 'Wind speed' },
    temp: { label: 'Temperature', fields: ['temp'], unit: '°C', stops: TEMP_STOPS, title: 'Temperature' },
    rain: { label: 'Rain and snow', fields: ['precip', 'ptype'], unit: 'mm/h', stops: RAIN_STOPS, log: true, title: 'Rain and snow' },
    snow: { label: 'Snow depth', fields: ['snowdepth'], unit: 'cm', stops: DEPTH_STOPS, log: true, transparentBelow: 1, title: 'Snow depth' },
    pressure: { label: 'Pressure', fields: ['pressure'], unit: 'hPa', stops: PRESSURE_STOPS, isobars: true, title: 'Sea-level pressure' },
    none: { label: 'Satellite', fields: [] },
  };
  // The cloud layers: where their puffs float (metres above sea level, from the ground under them) and how they look.
  const DECKS = {
    low: { field: 'lowcloud', label: 'Low', about: 'about 1–2 km up', spacing: 0.22, base: (g) => Math.max(g + 1300, 1700), size: 0.03, flat: 1, shade: 0.55, alpha: 0.95 },
    mid: { field: 'midcloud', label: 'Medium', about: 'about 3–6 km up', spacing: 0.3, base: (g) => Math.max(g + 2600, 5200), size: 0.036, flat: 0.8, shade: 0.7, alpha: 0.8 },
    high: { field: 'highcloud', label: 'High', about: 'about 8–12 km up', spacing: 0.42, base: () => 9800, size: 0.05, flat: 0.32, shade: 0.9, alpha: 0.42 },
  };
  const DECK_ORDER = ['low', 'mid', 'high'];
  // Places on the model, most important first; more appear as you zoom in.
  const PRIORITY = ['Islamabad', 'Lahore', 'Karachi', 'Peshawar', 'Quetta', 'Multan', 'Gilgit', 'Skardu', 'Gwadar', 'Chitral', 'Sukkur', 'Faisalabad', 'Hyderabad', 'Muzaffarabad', 'Murree'];

  const byId = (id) => document.getElementById(id);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const state = {
    meta: null, hour: 0, layer: 'clouds', playing: false, cache: new Map(), inflight: new Map(), places: [],
    decks: { low: true, mid: true, high: true }, particles: true, relief: 1, data: null, drawId: 0,
  };
  const status = (text) => { byId('m3Status').textContent = text || ''; };
  const canvas = byId('m3Canvas');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
  if (!gl) { status('Your browser cannot show the 3D map. Try another browser, or the Live map on the main site.'); return; }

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
  async function getJSON(url) {
    const once = async () => { const response = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(20000) }); if (!response.ok) throw new Error(`${response.status}`); return response.json(); };
    try { return await once(); } catch { await new Promise((done) => setTimeout(done, 800)); return once(); }
  }
  async function loadMeta() {
    const meta = await getJSON(`${DATA}latest.json`);
    meta.offsets = meta.times.map((time) => (time - meta.times[0]) / 3600);
    meta.lastHour = meta.offsets[meta.offsets.length - 1];
    meta.decoders = Object.fromEntries(Object.entries(meta.fields).map(([name, spec]) => [name, decodeTable(spec, meta.missing)]));
    state.meta = meta;
  }
  function fieldStep(field, step) {
    const meta = state.meta, spec = meta.fields[field];
    if (!spec) return Promise.resolve(null);
    const key = `${field}:${spec.static ? 0 : step}`;
    if (state.cache.has(key)) return Promise.resolve(state.cache.get(key));
    if (state.inflight.has(key)) return state.inflight.get(key);
    const grid = gridOf(field);
    const request = fetch(DATA + meta.path.replace('{field}', field).replace('{step}', String(spec.static ? 0 : step)), { signal: AbortSignal.timeout(30000) })
      .then((response) => { if (!response.ok) throw new Error(`forecast data returned ${response.status}`); return response.arrayBuffer(); })
      .then((buffer) => {
        const bytes = new Uint8Array(buffer);
        if (bytes.length !== grid.nx * grid.ny) throw new Error('the forecast file was not valid');
        const table = meta.decoders[field], values = new Float32Array(bytes.length);
        for (let i = 0; i < bytes.length; i += 1) values[i] = table[bytes[i]];
        values.grid = grid;
        state.cache.set(key, values);
        while (state.cache.size > 60) state.cache.delete(state.cache.keys().next().value);
        return values;
      })
      .finally(() => state.inflight.delete(key));
    state.inflight.set(key, request);
    return request;
  }
  function bracket(hour = state.hour) {
    const { offsets } = state.meta;
    let first = 0;
    while (first < offsets.length - 2 && offsets[first + 1] <= hour) first += 1;
    const second = Math.min(first + 1, offsets.length - 1), span = offsets[second] - offsets[first];
    return { first, second, weight: span ? clamp((hour - offsets[first]) / span, 0, 1) : 0 };
  }
  async function loadFields(fields, hour = state.hour) {
    const { first, second, weight } = bracket(hour);
    const pairs = await Promise.all([...new Set(fields)].map(async (field) => [field, { a: await fieldStep(field, first), b: weight > 0 ? await fieldStep(field, second) : null, weight }]));
    return Object.fromEntries(pairs);
  }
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
  function palette(stops, log) {
    const f = log ? (value) => Math.log(Math.max(value, 1e-3)) : (value) => value;
    const min = f(stops[0][0]), max = f(stops[stops.length - 1][0]), table = new Uint8ClampedArray(512 * 4);
    for (let i = 0; i < 512; i += 1) {
      const t = min + (max - min) * i / 511;
      let upper = stops.findIndex((stop) => f(stop[0]) >= t);
      if (upper <= 0) upper = upper === 0 ? 1 : stops.length - 1;
      const from = stops[upper - 1], to = stops[upper], share = clamp((t - f(from[0])) / ((f(to[0]) - f(from[0])) || 1), 0, 1);
      const a = hex(from[1]), b = hex(to[1]), alpha = (from[2] ?? 1) + ((to[2] ?? 1) - (from[2] ?? 1)) * share;
      table.set([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share, alpha * 255], i * 4);
    }
    return { table, at: (value) => Math.round(clamp((f(value) - min) / (max - min), 0, 1) * 511) * 4 };
  }
  const PALETTES = { wind: palette(WIND_STOPS), temp: palette(TEMP_STOPS), rain: palette(RAIN_STOPS, true), snowfall: palette(SNOW_STOPS, true), mix: palette(MIX_STOPS, true), snow: palette(DEPTH_STOPS, true), pressure: palette(PRESSURE_STOPS) };

  // ── WebGL ─────────────────────────────────────────────────────────────────────
  const SHADERS = {
    // The land: satellite picture (the base picture, or a sharper tile when zoomed in), forecast colours, sunlight.
    land: ['attribute vec3 a;attribute vec2 b;uniform mat4 m;uniform float vs;varying vec3 n;varying vec2 u;varying float y;void main(){u=vec2(a.x/1.2+.5,a.z+.5);y=a.y;n=normalize(vec3(-b.x*vs,1.,-b.y*vs));gl_Position=m*vec4(a.x,a.y*vs,a.z,1.);}',
      'precision highp float;varying vec3 n;varying vec2 u;varying float y;uniform sampler2D im,mk,fd,ti;uniform float has,tile,mode;uniform vec3 rc;uniform vec3 L;void main(){if(texture2D(mk,u).r<.5)discard;vec3 q=mix(mix(vec3(.5,.52,.34),vec3(.62,.52,.38),smoothstep(0.,.03,y)),vec3(.95),smoothstep(.07,.1,y));vec3 s=tile>.5?pow(texture2D(ti,(u-rc.xy)/rc.z).rgb,vec3(.92))*1.12:pow(texture2D(im,u).rgb,vec3(.9))*1.18;vec3 c=mix(q,s,has);vec4 f=texture2D(fd,u);float g=dot(c,vec3(.3,.5,.2));if(mode>1.5)c*=1.-f.a*.34;else if(mode>.5)c=mix(c,f.rgb*(.62+g*.75),f.a*.82);vec3 N=normalize(n);float d=max(0.,dot(N,L));c*=.42+d*.98;c+=vec3(.03,.04,.06)*(1.-N.y);gl_FragColor=vec4(c,1.);}'],
    edge: ['attribute vec3 a;attribute vec3 b;uniform mat4 m;uniform float vs;varying vec3 n;varying float y;void main(){n=b;y=a.y;gl_Position=m*vec4(a.x,a.y*vs,a.z,1.);}',
      'precision highp float;varying vec3 n;varying float y;uniform vec3 L;void main(){float d=max(0.,dot(normalize(n),L));float s=sin(y*420.)*.025;vec3 c=mix(vec3(.3,.21,.15),vec3(.6,.47,.34),smoothstep(-.06,.02,y)+s);gl_FragColor=vec4(c*(.5+d*.7),1.);}'],
    shade: ['attribute vec3 a;uniform mat4 m;varying vec2 u;void main(){u=vec2(a.x/1.2+.5,a.z+.5);gl_Position=m*vec4(a,1.);}',
      'precision highp float;varying vec2 u;uniform sampler2D sh;void main(){gl_FragColor=vec4(.04,.07,.1,texture2D(sh,(u-.5)/1.5+.5).a*.42);}'],
    cloud: ['attribute vec3 a;attribute vec3 b;attribute float o;uniform mat4 m;uniform vec3 rt,up,eye;uniform float t,vs,fl;varying vec2 q;varying float al,sd;void main(){q=b.xy;sd=b.y;vec3 c=vec3(a.x,a.y*vs,a.z);c.x+=sin(t*.11+a.z*9.)*.012;c.z+=cos(t*.09+a.x*7.)*.007;float e=distance(eye,c);al=o*smoothstep(b.z*1.2,b.z*5.,e);gl_Position=m*vec4(c+(rt*b.x+up*b.y*.62*fl)*b.z,1.);}',
      'precision highp float;varying vec2 q;varying float al,sd;uniform sampler2D pf;uniform float sh;void main(){float a=texture2D(pf,q*.5+.5).a*al;if(a<.004)discard;gl_FragColor=vec4(mix(vec3(sh,sh+.04,sh+.09),vec3(1.),smoothstep(-.75,.35,sd)),a*.62);}'],
    fall: ['attribute vec4 a;attribute vec4 b;uniform mat4 m;uniform float t,vs;varying float al;varying float sn;void main(){float sp=b.z>.5?.16:1.1;float f=fract(a.w+t*sp);float y=mix(a.y,b.x,f)+b.w*(b.z>.5?.003:.014);float x=a.x+(b.z>.5?sin(t*2.+a.w*30.)*.002:0.);sn=b.z;al=b.y*smoothstep(0.,.1,f);gl_Position=m*vec4(x,y*vs,a.z,1.);gl_PointSize=b.z>.5?2.5:1.;}',
      'precision highp float;varying float al;varying float sn;void main(){gl_FragColor=sn>.5?vec4(.95,.97,1.,al*.9):vec4(.2,.48,.78,al*.9);}'],
    line: ['attribute vec4 a;uniform mat4 m;uniform float vs;varying vec2 u;varying float al;void main(){u=vec2(a.x/1.2+.5,a.z+.5);al=a.w;gl_Position=m*vec4(a.x,a.y*vs,a.z,1.);gl_Position.z-=.0015*gl_Position.w;}',
      'precision highp float;varying vec2 u;varying float al;uniform sampler2D mk;uniform vec3 col;void main(){if(texture2D(mk,u).r<.5)discard;gl_FragColor=vec4(col,al);}'],
  };
  const programs = {};
  for (const name of Object.keys(SHADERS)) {
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, SHADERS[name][0]], [gl.FRAGMENT_SHADER, SHADERS[name][1]]].forEach(([type, source]) => {
      const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { status('The 3D map could not start in this browser.'); return; }
    const found = {};
    programs[name] = { program, uniform: (key) => (key in found ? found[key] : (found[key] = gl.getUniformLocation(program, key))), attribute: (key) => gl.getAttribLocation(program, key) };
  }
  const buffer = (data, target = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) => { const item = gl.createBuffer(); gl.bindBuffer(target, item); gl.bufferData(target, data, usage); return item; };
  function texture(unit, source, repeat) {
    const item = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, item);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    return item;
  }
  const paper = (width, height, paint) => { const item = document.createElement('canvas'); item.width = width; item.height = height; paint(item.getContext('2d', { willReadFrequently: true })); return item; };
  const random = (value) => { const x = Math.sin(value * 127.1 + 11.7) * 43758.5; return x - Math.floor(x); };

  // Textures: 0 base satellite, 1 country mask, 2 forecast colours, 3 shadow, 4 cloud puff, 5 the tile being drawn.
  const T = { base: texture(0), mask: null, field: texture(2), shadow: null, puff: null };
  let hasPhoto = 0;

  // ── The model (from the home page) ───────────────────────────────────────────
  let shape = null, baseHeights = null, GX = 0, GY = 0, maskPixels = null;
  const MASK_W = 1024, MASK_H = 853;
  // Height under a point, in model units before the relief is applied, from the home page's model.
  function heightAt(x, z) {
    if (!baseHeights) return 0;
    const i = clamp((x / 1.2 + 0.5) * (GX - 1), 0, GX - 1.001), j = clamp((z + 0.5) * (GY - 1), 0, GY - 1.001), a = Math.floor(i), b = Math.floor(j), k = b * GX + a;
    return lerp(lerp(baseHeights[k], baseHeights[k + 1], i - a), lerp(baseHeights[k + GX], baseHeights[k + GX + 1], i - a), j - b);
  }
  function inside(x, z) {
    if (!maskPixels) return false;
    const a = Math.floor((x / 1.2 + 0.5) * (MASK_W - 1)), b = Math.floor((z + 0.5) * (MASK_H - 1));
    return a >= 0 && b >= 0 && a < MASK_W && b < MASK_H && maskPixels[(b * MASK_W + a) * 4] > 128;
  }
  const base = { vertices: null, order: null, count: 0, wall: null, wallCount: 0, floor: null };
  function buildModel() {
    const { gx, gy, width: MAP_W, height: MAP_H, outline } = shape;
    GX = gx; GY = gy;
    const raw = atob(shape.heights), first = new Float32Array(GX * GY);
    baseHeights = new Float32Array(GX * GY);
    for (let i = 0; i < first.length; i += 1) first[i] = (raw.charCodeAt(i) / 255) ** 2 * 0.2;
    for (let j = 0; j < GY; j += 1) for (let i = 0; i < GX; i += 1) {
      let sum = 0, weight = 0;
      for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
        const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= GX || y >= GY) continue;
        const share = a || b ? 1 : 5; sum += first[y * GX + x] * share; weight += share;
      }
      baseHeights[j * GX + i] = sum / weight;
    }
    const vertices = new Float32Array(GX * GY * 5), order = new Uint16Array((GX - 1) * (GY - 1) * 6);
    let count = 0;
    for (let j = 0; j < GY; j += 1) for (let i = 0; i < GX; i += 1) {
      const at = j * GX + i;
      const gxv = (baseHeights[j * GX + Math.min(GX - 1, i + 1)] - baseHeights[j * GX + Math.max(0, i - 1)]) / (2.4 / (GX - 1));
      const gzv = (baseHeights[Math.min(GY - 1, j + 1) * GX + i] - baseHeights[Math.max(0, j - 1) * GX + i]) / (2 / (GY - 1));
      vertices.set([(i / (GX - 1) - 0.5) * 1.2, baseHeights[at], j / (GY - 1) - 0.5, gxv, gzv], at * 5);
      if (i < GX - 1 && j < GY - 1) { order.set([at, at + GX, at + 1, at + 1, at + GX, at + GX + 1], count); count += 6; }
    }
    base.vertices = buffer(vertices); base.order = buffer(order, gl.ELEMENT_ARRAY_BUFFER); base.count = count;

    // The cut edge around the country.
    const ring = outline.slice(1, -1).split('L').map((pair) => { const [x, y] = pair.split(' ').map(Number); return [x / MAP_W * 1.2 - 0.6, y / MAP_H - 0.5]; });
    ring.push(ring[0]);
    let area = 0;
    for (let i = 0; i < ring.length - 1; i += 1) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    const side = area > 0 ? -1 : 1, wall = [];
    for (let i = 0; i < ring.length - 1; i += 1) {
      const [a, b] = [ring[i], ring[i + 1]], dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz) || 1, parts = Math.max(1, Math.ceil(length / 0.004)), normal = [-dz / length * side, 0, dx / length * side];
      for (let part = 0; part < parts; part += 1) {
        const x0 = a[0] + dx * part / parts, z0 = a[1] + dz * part / parts, x1 = a[0] + dx * (part + 1) / parts, z1 = a[1] + dz * (part + 1) / parts, y0 = heightAt(x0, z0) + 0.0012, y1 = heightAt(x1, z1) + 0.0012, under = -0.055;
        [[x0, y0, z0], [x0, under, z0], [x1, y1, z1], [x1, y1, z1], [x0, under, z0], [x1, under, z1]].forEach((point) => wall.push(...point, ...normal));
      }
    }
    base.wall = buffer(new Float32Array(wall)); base.wallCount = wall.length / 6;
    base.floor = buffer(new Float32Array([-0.9, -0.057, -0.75, 0.9, -0.057, -0.75, -0.9, -0.057, 0.75, 0.9, -0.057, 0.75]));

    const path = new Path2D(outline);
    const mask = paper(2048, 1708, (pen) => { pen.fillStyle = '#000'; pen.fillRect(0, 0, 2048, 1708); pen.scale(2048 / MAP_W, 1708 / MAP_H); pen.fillStyle = '#fff'; pen.fill(path); });
    T.mask = texture(1, mask);
    const small = paper(MASK_W, MASK_H, (pen) => { pen.drawImage(mask, 0, 0, MASK_W, MASK_H); });
    maskPixels = small.getContext('2d').getImageData(0, 0, MASK_W, MASK_H).data;
    T.shadow = texture(3, paper(512, 512, (pen) => { pen.shadowColor = '#000'; pen.shadowBlur = 34; pen.shadowOffsetX = 2000; pen.translate(-2000 + 512 / 6 + 14, 512 / 6 + 16); pen.scale(512 / 1.5 / MAP_W, 512 / 1.5 / MAP_H); pen.fill(path); }));
    T.puff = texture(4, paper(128, 128, (pen) => {
      for (let i = 0; i < 46; i += 1) {
        const angle = random(i) * 6.28, away = Math.sqrt(random(i + 50)) * 34, x = 64 + Math.cos(angle) * away, y = 64 + Math.sin(angle) * away, size = 12 + random(i + 90) * 17, glow = pen.createRadialGradient(x, y, 0, x, y, size);
        glow.addColorStop(0, 'rgba(255,255,255,.2)'); glow.addColorStop(1, 'rgba(255,255,255,0)'); pen.fillStyle = glow; pen.fillRect(0, 0, 128, 128);
      }
    }));
    const photo = new Image();
    photo.onload = () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.base); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo); hasPhoto = 1; };
    photo.src = '/terrain.webp?v=1';
  }

  // ── Sharper tiles when zoomed in ─────────────────────────────────────────────
  // The box is split into a tree of tiles (level L has 2^L × 2^L). Each has a 64 × 64 mesh from real elevation
  // tiles and, from level 4, its own satellite picture. Nearer tiles are drawn at finer levels.
  const N = 64, LEVEL_MIN = 2, LEVEL_MAX = 8;
  const chunks = new Map();
  const lonToX = (lon, z) => (lon + 180) / 360 * 2 ** z;
  const latToY = (lat, z) => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
  const xToLon = (x, z) => x / 2 ** z * 360 - 180;
  const yToLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  const tileCache = new Map();
  function loadImage(url) {
    return new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = url;
    });
  }
  function elevationTile(z, x, y) {
    const key = `e${z}/${x}/${y}`;
    if (!tileCache.has(key)) {
      tileCache.set(key, loadImage(ELEVATION.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then((image) => {
        if (!image) return null;
        const pixels = paper(256, 256, (pen) => pen.drawImage(image, 0, 0)).getContext('2d').getImageData(0, 0, 256, 256).data, out = new Float32Array(65536);
        for (let i = 0; i < 65536; i += 1) out[i] = Math.max(0, pixels[i * 4] * 256 + pixels[i * 4 + 1] + pixels[i * 4 + 2] / 256 - 32768);
        return out;
      }));
      while (tileCache.size > 400) tileCache.delete(tileCache.keys().next().value);
    }
    return tileCache.get(key);
  }
  function chunkInfo(L, i, j) {
    const key = `${L}/${i}/${j}`;
    let chunk = chunks.get(key);
    if (chunk) return chunk;
    const size = 1 / 2 ** L, u0 = i * size, v0 = j * size;
    let any = false;
    for (let b = 0; b <= 8 && !any; b += 1) for (let a = 0; a <= 8; a += 1) if (inside((u0 + size * a / 8 - 0.5) * 1.2, v0 + size * b / 8 - 0.5)) { any = true; break; }
    chunk = { key, L, i, j, size, u0, v0, inside: any, state: any ? 'new' : 'out', used: 0, top: 0, priority: 0 };
    chunks.set(key, chunk);
    return chunk;
  }
  let building = 0;
  const queue = [];
  function request(chunk) {
    if (chunk.state !== 'new') return;
    chunk.state = 'queued';
    queue.push(chunk);
  }
  function pump() {
    queue.sort((a, b) => a.L - b.L || a.priority - b.priority);
    while (building < 6 && queue.length) {
      const chunk = queue.shift();
      building += 1;
      build(chunk).catch(() => { chunk.state = 'failed'; }).finally(() => { building -= 1; });
    }
  }
  async function build(chunk) {
    const { L, size, u0, v0 } = chunk;
    const west = BOX.west + u0 * LON_SPAN, east = BOX.west + (u0 + size) * LON_SPAN, north = BOX.north - v0 * LAT_SPAN, south = BOX.north - (v0 + size) * LAT_SPAN;
    const z = Math.min(L + 3, 12);
    const x0 = Math.floor(lonToX(west, z)), x1 = Math.floor(lonToX(east, z)), y0 = Math.floor(latToY(north, z)), y1 = Math.floor(latToY(south, z));
    const tiles = new Map();
    await Promise.all([...Array((x1 - x0 + 1) * (y1 - y0 + 1)).keys()].map(async (n) => {
      const x = x0 + n % (x1 - x0 + 1), y = y0 + Math.floor(n / (x1 - x0 + 1));
      tiles.set(`${x}/${y}`, await elevationTile(z, x, y));
    }));
    const pixel = (gx, gy) => {
      const tile = tiles.get(`${Math.floor(gx / 256)}/${Math.floor(gy / 256)}`);
      return tile ? tile[(gy & 255) * 256 + (gx & 255)] : 0;
    };
    const elevation = (lon, lat) => {
      const fx = lonToX(lon, z) * 256 - 0.5, fy = latToY(lat, z) * 256 - 0.5, ax = Math.floor(fx), ay = Math.floor(fy), tx = fx - ax, ty = fy - ay;
      return lerp(lerp(pixel(ax, ay), pixel(ax + 1, ay), tx), lerp(pixel(ax, ay + 1), pixel(ax + 1, ay + 1), tx), ty);
    };
    // Heights with a one-cell border, softened as on the home page's model (so tiles still meet exactly).
    const S = N + 1, B = S + 2, raw = new Float32Array(B * B), heights = new Float32Array(S * S);
    for (let b = 0; b < B; b += 1) for (let a = 0; a < B; a += 1) raw[b * B + a] = elevation(west + (east - west) * (a - 1) / N, north - (north - south) * (b - 1) / N) * METRE;
    let top = 0;
    for (let b = 0; b < S; b += 1) for (let a = 0; a < S; a += 1) {
      const k = (b + 1) * B + a + 1;
      const value = (raw[k] * 5 + raw[k - 1] + raw[k + 1] + raw[k - B] + raw[k + B] + raw[k - B - 1] + raw[k - B + 1] + raw[k + B - 1] + raw[k + B + 1]) / 13;
      heights[b * S + a] = value; top = Math.max(top, value);
    }
    const dx = size * 1.2 / N, dz = size / N, skirt = Math.max(size * 0.03, 0.0015);
    const vertices = new Float32Array((S * S + 4 * S) * 5);
    for (let b = 0; b < S; b += 1) for (let a = 0; a < S; a += 1) {
      const k = b * S + a;
      const gxv = (heights[b * S + Math.min(N, a + 1)] - heights[b * S + Math.max(0, a - 1)]) / (dx * (a > 0 && a < N ? 2 : 1));
      const gzv = (heights[Math.min(N, b + 1) * S + a] - heights[Math.max(0, b - 1) * S + a]) / (dz * (b > 0 && b < N ? 2 : 1));
      vertices.set([(u0 + size * a / N - 0.5) * 1.2, heights[k], v0 + size * b / N - 0.5, gxv, gzv], k * 5);
    }
    // Skirts: a strip hanging down from each edge, so no gaps show where tiles of different detail meet.
    const range = [...Array(S).keys()];
    const edges = [range.map((a) => a), range.map((b) => b * S + N), range.map((a) => N * S + N - a), range.map((b) => (N - b) * S)];
    const order = [];
    for (let b = 0; b < N; b += 1) for (let a = 0; a < N; a += 1) { const k = b * S + a; order.push(k, k + S, k + 1, k + 1, k + S, k + S + 1); }
    let next = S * S;
    for (const edge of edges) {
      const start = next;
      for (const k of edge) {
        vertices.set([vertices[k * 5], vertices[k * 5 + 1] - skirt, vertices[k * 5 + 2], vertices[k * 5 + 3], vertices[k * 5 + 4]], next * 5);
        next += 1;
      }
      for (let n = 0; n < S - 1; n += 1) order.push(edge[n], start + n, edge[n + 1], edge[n + 1], start + n, start + n + 1);
    }
    chunk.vertices = buffer(vertices);
    chunk.order = buffer(new Uint16Array(order), gl.ELEMENT_ARRAY_BUFFER);
    chunk.count = order.length;
    chunk.top = top;
    chunk.state = 'ready';
    // From level 4, a satellite picture of its own (512 pixels), drawn from imagery tiles.
    if (L >= 4) {
      const zi = Math.min(L + 5, 16);
      const ix0 = Math.floor(lonToX(west, zi)), ix1 = Math.floor(lonToX(east, zi)), iy0 = Math.floor(latToY(north, zi)), iy1 = Math.floor(latToY(south, zi));
      const images = await Promise.all([...Array((ix1 - ix0 + 1) * (iy1 - iy0 + 1)).keys()].map(async (n) => {
        const x = ix0 + n % (ix1 - ix0 + 1), y = iy0 + Math.floor(n / (ix1 - ix0 + 1));
        return { x, y, image: await loadImage(IMAGERY.replace('{z}', zi).replace('{x}', x).replace('{y}', y)) };
      }));
      if (images.some((item) => !item.image) || !chunks.has(chunk.key)) return;
      const picture = paper(512, 512, (pen) => {
        for (const { x, y, image } of images) {
          const lw = xToLon(x, zi), le = xToLon(x + 1, zi), ln = yToLat(y, zi), ls = yToLat(y + 1, zi);
          pen.drawImage(image, (lw - west) / (east - west) * 512, (north - ln) / (north - south) * 512, (le - lw) / (east - west) * 512, (ln - ls) / (north - south) * 512);
        }
      });
      chunk.picture = texture(5, picture);
    }
  }
  function forget(chunk) {
    if (chunk.vertices) gl.deleteBuffer(chunk.vertices);
    if (chunk.order) gl.deleteBuffer(chunk.order);
    if (chunk.picture) gl.deleteTexture(chunk.picture);
    chunks.delete(chunk.key);
  }

  // ── Camera ────────────────────────────────────────────────────────────────────
  const HOME = { x: 0.02, z: 0.02, dist: 2.15, yaw: -0.2, pitch: 0.84 };
  // Low enough to look at the model from the side and see the cloud layers stacked over the land.
  const PITCH_MIN = 0.03;
  const view = { ...HOME, to: { ...HOME } };
  let matrix = new Float32Array(16), eye = [0, 0, 0], right = [1, 0, 0], upward = [0, 1, 0];
  // The relief flattens as you zoom in, so valleys look like valleys rather than spikes.
  const relief = () => state.relief * Math.pow(clamp(view.dist / 2.15, 0.06, 1), 0.72);
  const multiply = (a, b) => { const out = new Float32Array(16); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) { let sum = 0; for (let k = 0; k < 4; k += 1) sum += a[k * 4 + r] * b[c * 4 + k]; out[c * 4 + r] = sum; } return out; };
  function invert(m) {
    const inv = new Float32Array(16), [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    inv.set([(a11 * b11 - a12 * b10 + a13 * b09) * det, (a02 * b10 - a01 * b11 - a03 * b09) * det, (a31 * b05 - a32 * b04 + a33 * b03) * det, (a22 * b04 - a21 * b05 - a23 * b03) * det,
      (a12 * b08 - a10 * b11 - a13 * b07) * det, (a00 * b11 - a02 * b08 + a03 * b07) * det, (a32 * b02 - a30 * b05 - a33 * b01) * det, (a20 * b05 - a22 * b02 + a23 * b01) * det,
      (a10 * b10 - a11 * b08 + a13 * b06) * det, (a01 * b08 - a00 * b10 - a03 * b06) * det, (a30 * b04 - a31 * b02 + a33 * b00) * det, (a21 * b02 - a20 * b04 - a23 * b00) * det,
      (a11 * b07 - a10 * b09 - a12 * b06) * det, (a00 * b09 - a01 * b07 + a02 * b06) * det, (a31 * b01 - a30 * b03 - a32 * b00) * det, (a20 * b03 - a21 * b01 + a22 * b00) * det]);
    return inv;
  }
  function camera(width, height) {
    const aspect = width / height, focus = 1 / Math.tan(0.27);
    // On a narrow screen the whole country needs more distance to fit.
    const fit = Math.max(1, 1.02 / aspect);
    const dist = view.dist * fit, vs = relief();
    const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    const target = [view.x, Math.max(0, heightAt(view.x, view.z)) * vs, view.z];
    right = [cy, 0, -sy];
    const ahead = [-sy * cp, -sp, -cy * cp];
    upward = [-sy * sp, cp, -cy * sp];
    eye = [target[0] + sy * cp * dist, target[1] + sp * dist, target[2] + cy * cp * dist];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const look = [right[0], upward[0], -ahead[0], 0, right[1], upward[1], -ahead[1], 0, right[2], upward[2], -ahead[2], 0, -dot(right, eye), -dot(upward, eye), dot(ahead, eye), 1];
    const near = Math.max(0.0004, dist * 0.04), far = dist * 6 + 2.5;
    const lens = [focus / aspect, 0, 0, 0, 0, focus, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
    matrix = multiply(lens, look);
    return { vs, dist };
  }
  const project = (x, y, z) => {
    const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
    return { x: (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w, y: (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w, w };
  };
  // Where a screen point meets the land (marching along the ray over the home page model's heights).
  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect(), nx = (clientX - rect.left) / rect.width * 2 - 1, ny = 1 - (clientY - rect.top) / rect.height * 2;
    const inv = invert(matrix);
    const unproject = (zc) => { const v = [nx, ny, zc, 1], out = [0, 0, 0, 0]; for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) out[r] += inv[k * 4 + r] * v[k]; return [out[0] / out[3], out[1] / out[3], out[2] / out[3]]; };
    const from = unproject(-1), to = unproject(1), dir = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], length = Math.hypot(...dir);
    const vs = relief(), step = view.dist / 300;
    for (let t = 0; t < Math.min(length, view.dist * 8); t += step) {
      const x = from[0] + dir[0] / length * t, y = from[1] + dir[1] / length * t, z = from[2] + dir[2] / length * t;
      if (y <= heightAt(x, z) * vs) return inside(x, z) ? [x, z] : null;
    }
    return null;
  }

  // Mouse: drag to turn and tilt (as on the home page), right-drag (or Shift-drag) to move, wheel to zoom.
  // Touch: one finger turns and tilts, two fingers move, pinch and twist.
  const pointers = new Map();
  let gesture = null, downAt = null;
  const panBy = (dx, dy) => {
    const scale = view.to.dist * 1.15 / canvas.clientHeight, cy = Math.cos(view.to.yaw), sy = Math.sin(view.to.yaw), tilt = Math.max(0.35, Math.sin(view.to.pitch));
    view.to.x = clamp(view.to.x - (dx * cy + dy * sy / tilt) * scale, -0.62, 0.62);
    view.to.z = clamp(view.to.z - (-dx * sy + dy * cy / tilt) * scale, -0.52, 0.52);
  };
  const zoomBy = (factor, clientX, clientY) => {
    const before = view.to.dist;
    view.to.dist = clamp(view.to.dist * factor, 0.025, 3.2);
    // Zoom towards the point under the pointer.
    const spot = clientX !== undefined ? pick(clientX, clientY) : null;
    if (spot && factor < 1) { const share = 1 - view.to.dist / before; view.to.x += (spot[0] - view.to.x) * share; view.to.z += (spot[1] - view.to.z) * share; }
  };
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    downAt = { x: event.clientX, y: event.clientY, time: performance.now() };
    gesture = { move: event.button === 2 || event.shiftKey || event.ctrlKey };
  });
  canvas.addEventListener('pointermove', (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    const dx = event.clientX - last.x, dy = event.clientY - last.y;
    if (pointers.size >= 2) {
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1];
      const before = Math.hypot(last.x - other.x, last.y - other.y), after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (before > 10 && after > 10) zoomBy(before / after);
      view.to.yaw -= Math.atan2(event.clientY - other.y, event.clientX - other.x) - Math.atan2(last.y - other.y, last.x - other.x);
      panBy(dx / 2, dy / 2);
    } else if (gesture?.move) panBy(dx, dy);
    else {
      view.to.yaw -= dx * 0.006;
      view.to.pitch = clamp(view.to.pitch + dy * 0.005, PITCH_MIN, 1.45);
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  const release = (event) => {
    pointers.delete(event.pointerId);
    if (downAt && pointers.size === 0 && Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y) < 6 && performance.now() - downAt.time < 500) tapped(event.clientX, event.clientY);
    if (pointers.size === 0) downAt = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', (event) => pointers.delete(event.pointerId));
  // On the whole page, so the place labels over the land do not stop the zoom (but not over the panels).
  window.addEventListener('wheel', (event) => {
    if (event.target.closest?.('.m3-glass')) return;
    event.preventDefault();
    zoomBy(Math.exp(event.deltaY * 0.0012), event.clientX, event.clientY);
  }, { passive: false });
  canvas.addEventListener('dblclick', (event) => zoomBy(0.45, event.clientX, event.clientY));
  window.addEventListener('keydown', (event) => {
    if (event.target.closest?.('input, select, button')) return;
    const keys = { ArrowLeft: () => panBy(40, 0), ArrowRight: () => panBy(-40, 0), ArrowUp: () => panBy(0, 40), ArrowDown: () => panBy(0, -40), '+': () => zoomBy(0.7), '=': () => zoomBy(0.7), '-': () => zoomBy(1.4) };
    if (keys[event.key]) { keys[event.key](); event.preventDefault(); }
  });

  // ── Weather on the model ─────────────────────────────────────────────────────
  // Forecast colours over the box, 0.025° a pixel (the box is plain longitude and latitude).
  const FW = 772, FH = 558;
  const fieldPicture = document.createElement('canvas');
  fieldPicture.width = FW; fieldPicture.height = FH;
  const fieldPen = fieldPicture.getContext('2d');
  const fieldImage = fieldPen.createImageData(FW, FH);
  function paint(data) {
    const px = fieldImage.data;
    px.fill(0);
    const key = state.layer, layer = LAYERS[key];
    if (key !== 'none') {
      for (let row = 0, at = 0; row < FH; row += 1) {
        const lat = BOX.north - LAT_SPAN * (row + 0.5) / FH;
        for (let col = 0; col < FW; col += 1, at += 4) {
          const lon = BOX.west + LON_SPAN * (col + 0.5) / FW;
          let table = null, index = 0, alpha = 1;
          if (key === 'clouds') { const cover = valueAt(data.cloud, lat, lon); if (cover > 3) px[at + 3] = cover * 2.2; continue; }
          if (key === 'wind') {
            const speed = Math.hypot(valueAt(data.u10, lat, lon), valueAt(data.v10, lat, lon)) * 3.6;
            if (Number.isNaN(speed)) continue;
            table = PALETTES.wind; index = table.at(speed);
          } else if (key === 'rain') {
            const rate = valueAt(data.precip, lat, lon);
            if (!(rate >= 0.05)) continue;
            const kind = nearestAt(data.ptype, lat, lon);
            table = kind === 3 ? PALETTES.snowfall : kind === 2 || kind === 4 ? PALETTES.mix : PALETTES.rain;
            index = table.at(rate); alpha = clamp((rate - 0.05) / 0.2, 0, 1);
          } else {
            const value = valueAt(data[layer.fields[0]], lat, lon);
            if (Number.isNaN(value) || value < (layer.transparentBelow ?? -Infinity)) continue;
            table = PALETTES[key]; index = table.at(value);
          }
          px[at] = table.table[index]; px[at + 1] = table.table[index + 1]; px[at + 2] = table.table[index + 2]; px[at + 3] = table.table[index + 3] * alpha;
        }
      }
    }
    fieldPen.putImageData(fieldImage, 0, 0);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.field);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fieldPicture);
  }

  // Cloud puffs for each layer, where its cover is: more and bigger puffs where it is cloudier.
  const CORNERS = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];
  const deckBuffers = {};
  function buildClouds(data) {
    for (const name of DECK_ORDER) {
      const deck = DECKS[name], pair = data[deck.field], list = [];
      if (pair?.a) {
        let seed = name.length * 1000;
        for (let lat = BOX.south + deck.spacing / 2; lat < BOX.north; lat += deck.spacing) {
          for (let lon = BOX.west + deck.spacing / 2; lon < BOX.east; lon += deck.spacing) {
            seed += 1;
            const jLon = lon + (random(seed) - 0.5) * deck.spacing, jLat = lat + (random(seed + 0.5) - 0.5) * deck.spacing;
            const [x, z] = toModel(jLon, jLat);
            if (!inside(x, z)) continue;
            const cover = valueAt(pair, jLat, jLon);
            if (!(cover > 8 + random(seed + 0.25) * 35)) continue;
            const y = deck.base(heightAt(x, z) / METRE) * METRE;
            const parts = name === 'high' ? 2 : 4;
            for (let part = 0; part < parts; part += 1) {
              list.push([x + (random(seed + part * 31) - 0.5) * deck.spacing * 0.03, y + (random(seed + part * 57) - 0.3) * (name === 'high' ? 0.004 : 0.014), z + (random(seed + part * 77) - 0.5) * deck.spacing * 0.03,
                deck.size * (0.55 + 0.45 * cover / 100) * (0.75 + random(seed + part * 13) * 0.5), deck.alpha * clamp(0.35 + cover / 120, 0, 1)]);
            }
          }
        }
      }
      const out = new Float32Array(list.length * 42);
      let at = 0;
      for (const puff of list) for (const corner of CORNERS) { out.set([puff[0], puff[1], puff[2], corner[0], corner[1], puff[3], puff[4]], at); at += 7; }
      if (deckBuffers[name]) gl.deleteBuffer(deckBuffers[name].buffer);
      deckBuffers[name] = { buffer: buffer(out), count: list.length * 6 };
    }
  }

  // Rain and snow falling from where the model has them.
  let drops = { buffer: null, count: 0 };
  function buildFall(data) {
    const list = [];
    if (data.precip?.a) {
      let seed = 5000;
      for (let lat = BOX.south + 0.06; lat < BOX.north; lat += 0.12) for (let lon = BOX.west + 0.06; lon < BOX.east; lon += 0.12) {
        seed += 1;
        const rate = valueAt(data.precip, lat, lon);
        if (!(rate >= 0.1)) continue;
        const [x, z] = toModel(lon + (random(seed) - 0.5) * 0.12, lat + (random(seed + 0.3) - 0.5) * 0.12);
        if (!inside(x, z)) continue;
        const snow = nearestAt(data.ptype, lat, lon) === 3 ? 1 : 0, ground = heightAt(x, z), top = ground + 0.03;
        const count = Math.min(4, 1 + Math.floor(rate)), amount = clamp(0.3 + rate / 4, 0, 1);
        for (let n = 0; n < count; n += 1) {
          [0, 1].forEach((end) => list.push(x + (random(seed + n) - 0.5) * 0.004, top, z + (random(seed + n + 0.7) - 0.5) * 0.004, random(seed + n * 3), ground, amount, snow, end));
        }
      }
    }
    if (drops.buffer) gl.deleteBuffer(drops.buffer);
    drops = { buffer: buffer(new Float32Array(list)), count: list.length / 8 };
  }

  // Isobars as lines lying on the land, every 4 hPa, and the highs and lows.
  let isobarLines = { buffer: null, count: 0 }, marks = [];
  function buildIsobars(pair) {
    const out = [];
    marks = [];
    if (pair?.a) {
      const grid = pair.a.grid, { north, west, step, nx } = grid;
      const i0 = Math.max(0, Math.floor((BOX.west - 1 - west) / step)), i1 = Math.min(nx - 1, Math.ceil((BOX.east + 1 - west) / step));
      const j0 = Math.max(0, Math.floor((north - BOX.north - 1) / step)), j1 = Math.min(grid.ny - 1, Math.ceil((north - BOX.south + 1) / step));
      const w = i1 - i0 + 1, h = j1 - j0 + 1;
      let field = new Float32Array(w * h);
      for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) { const k = (j0 + j) * nx + i0 + i, a = pair.a[k]; field[j * w + i] = pair.b && pair.weight > 0 ? a + (pair.b[k] - a) * pair.weight : a; }
      for (let pass = 0; pass < 3; pass += 1) {
        const next = new Float32Array(w * h);
        for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
          let sum = 0, count = 0;
          for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= w || y >= h || Number.isNaN(field[y * w + x])) continue; sum += field[y * w + x]; count += 1; }
          next[j * w + i] = count ? sum / count : NaN;
        }
        field = next;
      }
      const lonOf = (i) => west + (i0 + i) * step, latOf = (j) => north - (j0 + j) * step;
      const put = (lon, lat) => { const [x, z] = toModel(lon, lat); out.push(x, heightAt(x, z) + 0.0025, z, 0.8); };
      let min = Infinity, max = -Infinity;
      for (const value of field) if (!Number.isNaN(value)) { min = Math.min(min, value); max = Math.max(max, value); }
      for (let level = Math.ceil(min / 4) * 4; level <= max; level += 4) {
        for (let j = 0; j < h - 1; j += 1) for (let i = 0; i < w - 1; i += 1) {
          const v = [field[j * w + i], field[j * w + i + 1], field[(j + 1) * w + i + 1], field[(j + 1) * w + i]];
          if (v.some(Number.isNaN)) continue;
          const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], cuts = [];
          for (let e = 0; e < 4; e += 1) {
            const a = v[e], b = v[(e + 1) % 4];
            if ((a < level) === (b < level)) continue;
            const t = (level - a) / (b - a), [xa, ya] = corners[e], [xb, yb] = corners[(e + 1) % 4];
            cuts.push([lonOf(xa + (xb - xa) * t), latOf(ya + (yb - ya) * t)]);
          }
          for (let c = 0; c + 1 < cuts.length; c += 2) { put(...cuts[c]); put(...cuts[c + 1]); }
        }
      }
      const radius = Math.round(2 / step);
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
        const mean = count ? sum / count : value, [x, z] = toModel(lonOf(i), latOf(j));
        if (!inside(x, z)) continue;
        if (highest && value - mean > 0.8) marks.push({ high: true, value, x, z });
        if (lowest && mean - value > 0.8) marks.push({ high: false, value, x, z });
      }
    }
    if (isobarLines.buffer) gl.deleteBuffer(isobarLines.buffer);
    isobarLines = { buffer: buffer(new Float32Array(out)), count: out.length / 4 };
    renderMarks();
  }

  // ── Wind trails over the land ────────────────────────────────────────────────
  const TRAIL = 9, PARTICLES = 2600;
  const particles = Array.from({ length: PARTICLES }, () => ({ x: 0, z: 0, age: 999, trail: new Float32Array(TRAIL * 2), life: 60 }));
  const trailData = new Float32Array(PARTICLES * (TRAIL - 1) * 2 * 4);
  const trailBuffer = buffer(trailData, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
  function respawn(particle) {
    const reach = Math.min(0.75, view.dist * 0.55);
    for (let tries = 0; tries < 8; tries += 1) {
      particle.x = view.x + (Math.random() - 0.5) * reach * 2.2;
      particle.z = view.z + (Math.random() - 0.5) * reach * 1.6;
      if (inside(particle.x, particle.z)) break;
    }
    particle.age = 0; particle.life = 40 + Math.random() * 60;
    for (let n = 0; n < TRAIL; n += 1) { particle.trail[n * 2] = particle.x; particle.trail[n * 2 + 1] = particle.z; }
  }
  function stepParticles(vs) {
    const data = state.data;
    if (!data?.u10?.a) return 0;
    const pace = 0.000055 * Math.max(0.05, view.dist), lift = 0.0015 / Math.max(vs, 0.1);
    let at = 0;
    for (const particle of particles) {
      if (particle.age > particle.life || !inside(particle.x, particle.z)) respawn(particle);
      const [lon, lat] = toLonLat(particle.x, particle.z);
      const u = valueAt(data.u10, lat, lon), v = valueAt(data.v10, lat, lon);
      if (Number.isNaN(u)) { particle.age = 999; continue; }
      particle.trail.copyWithin(2, 0, (TRAIL - 1) * 2);
      particle.x += u * pace * 0.866 / Math.cos(lat * Math.PI / 180);
      particle.z -= v * pace;
      particle.trail[0] = particle.x; particle.trail[1] = particle.z;
      particle.age += 1;
      const fadeIn = clamp(particle.age / 8, 0, 1), fadeOut = clamp((particle.life - particle.age) / 10, 0, 1), strength = clamp(Math.hypot(u, v) / 6, 0.35, 1);
      for (let n = 0; n < TRAIL - 1; n += 1) {
        const ax = particle.trail[n * 2], az = particle.trail[n * 2 + 1], bx = particle.trail[n * 2 + 2], bz = particle.trail[n * 2 + 3];
        const alpha = (1 - n / (TRAIL - 1)) * fadeIn * fadeOut * strength * 0.85;
        trailData.set([ax, heightAt(ax, az) + lift, az, alpha, bx, heightAt(bx, bz) + lift, bz, alpha * 0.85], at);
        at += 8;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, trailBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, trailData.subarray(0, at));
    return at / 4;
  }

  // ── Drawing ───────────────────────────────────────────────────────────────────
  const SUN = [-0.52, 0.6, -0.6];
  function use(item, source, list, stride) {
    gl.useProgram(item.program);
    for (let i = 0; i < 6; i += 1) gl.disableVertexAttribArray(i);
    gl.bindBuffer(gl.ARRAY_BUFFER, source);
    list.forEach(([name, size, offset]) => { const at = item.attribute(name); if (at < 0) return; gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4); });
    gl.uniformMatrix4fv(item.uniform('m'), false, matrix);
  }
  let frameNumber = 0, rootsReady = false;
  // The tiles to draw: from level 2, split where the camera is close, as far as each tile's children are ready.
  function visibleChunks(vs) {
    const out = [];
    const visible = (chunk) => {
      const x0 = (chunk.u0 - 0.5) * 1.2, x1 = x0 + chunk.size * 1.2, z0 = chunk.v0 - 0.5, z1 = z0 + chunk.size, top = (chunk.top || 0.2) * vs;
      let left = 0, rightSide = 0, below = 0, above = 0, behind = 0;
      for (const [x, y, z] of [[x0, 0, z0], [x1, 0, z0], [x0, 0, z1], [x1, 0, z1], [x0, top, z0], [x1, top, z0], [x0, top, z1], [x1, top, z1]]) {
        const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15], cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12], cyv = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
        if (w <= 0) behind += 1;
        if (cx < -w) left += 1;
        if (cx > w) rightSide += 1;
        if (cyv < -w) below += 1;
        if (cyv > w) above += 1;
      }
      return !(left === 8 || rightSide === 8 || below === 8 || above === 8 || behind === 8);
    };
    const visit = (chunk) => {
      if (!chunk.inside || !visible(chunk)) return;
      chunk.used = frameNumber;
      const cx = (chunk.u0 + chunk.size / 2 - 0.5) * 1.2, cz = chunk.v0 + chunk.size / 2 - 0.5, cyv = (chunk.top || 0) * vs * 0.5;
      const distance = Math.hypot(eye[0] - cx, eye[1] - cyv, eye[2] - cz);
      chunk.priority = distance;
      if (chunk.L < LEVEL_MAX && distance < chunk.size * 1.2 * 2.4) {
        const live = [0, 1, 2, 3].map((n) => chunkInfo(chunk.L + 1, chunk.i * 2 + (n & 1), chunk.j * 2 + (n >> 1))).filter((child) => child.inside);
        live.forEach((child) => { child.priority = distance; child.used = frameNumber; request(child); });
        if (live.length && live.every((child) => child.state === 'ready' || child.state === 'failed') && live.some((child) => child.state === 'ready')) {
          for (const child of live) if (child.state === 'ready') visit(child);
          return;
        }
      }
      if (chunk.state === 'ready') out.push(chunk);
    };
    const count = 2 ** LEVEL_MIN;
    for (let j = 0; j < count; j += 1) for (let i = 0; i < count; i += 1) visit(chunkInfo(LEVEL_MIN, i, j));
    return out;
  }
  function draw(now) {
    requestAnimationFrame(draw);
    if (document.hidden || !shape) return;
    frameNumber += 1;
    const calm = still.matches, ease = calm ? 1 : 0.16;
    for (const key of ['x', 'z', 'dist', 'yaw', 'pitch']) view[key] = lerp(view[key], view.to[key], ease);
    const ratio = Math.min(1.75, window.devicePixelRatio || 1), width = Math.max(2, Math.round(canvas.clientWidth * ratio)), height = Math.max(2, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const { vs } = camera(width, height);
    const time = calm ? 0 : (now / 1000) % 1000;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Shadow under the model, then its earth walls.
    gl.disable(gl.DEPTH_TEST);
    use(programs.shade, base.floor, [['a', 3, 0]], 3); gl.uniform1i(programs.shade.uniform('sh'), 3); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    use(programs.edge, base.wall, [['a', 3, 0], ['b', 3, 3]], 6);
    gl.uniform1f(programs.edge.uniform('vs'), vs); gl.uniform3f(programs.edge.uniform('L'), 0.35, 0.5, 0.79);
    gl.drawArrays(gl.TRIANGLES, 0, base.wallCount);

    // The land: the home page's model until the first sharper tiles are in, then the tiles.
    const land = programs.land;
    const mode = state.layer === 'none' ? 0 : state.layer === 'clouds' ? 2 : 1;
    const landUniforms = () => {
      [['im', 0], ['mk', 1], ['fd', 2], ['ti', 5]].forEach(([name, unit]) => gl.uniform1i(land.uniform(name), unit));
      gl.uniform1f(land.uniform('has'), hasPhoto); gl.uniform1f(land.uniform('mode'), mode); gl.uniform1f(land.uniform('vs'), vs);
      gl.uniform3f(land.uniform('L'), ...SUN);
    };
    const list = visibleChunks(vs);
    if (!rootsReady) {
      const roots = [...chunks.values()].filter((chunk) => chunk.L === LEVEL_MIN && chunk.inside);
      roots.forEach(request);
      rootsReady = roots.length > 0 && roots.every((chunk) => chunk.state === 'ready' || chunk.state === 'failed');
    }
    pump();
    if (!rootsReady) {
      use(land, base.vertices, [['a', 3, 0], ['b', 2, 3]], 5); landUniforms();
      gl.uniform1f(land.uniform('tile'), 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, base.order); gl.drawElements(gl.TRIANGLES, base.count, gl.UNSIGNED_SHORT, 0);
    } else {
      let first = true;
      for (const chunk of list) {
        if (first) { use(land, chunk.vertices, [['a', 3, 0], ['b', 2, 3]], 5); landUniforms(); first = false; }
        else {
          gl.bindBuffer(gl.ARRAY_BUFFER, chunk.vertices);
          gl.vertexAttribPointer(land.attribute('a'), 3, gl.FLOAT, false, 20, 0);
          gl.vertexAttribPointer(land.attribute('b'), 2, gl.FLOAT, false, 20, 12);
        }
        gl.uniform1f(land.uniform('tile'), chunk.picture ? 1 : 0);
        gl.uniform3f(land.uniform('rc'), chunk.u0, chunk.v0, chunk.size);
        if (chunk.picture) { gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, chunk.picture); }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, chunk.order); gl.drawElements(gl.TRIANGLES, chunk.count, gl.UNSIGNED_SHORT, 0);
      }
    }
    // Forget tiles not seen for a while.
    if (frameNumber % 120 === 0 && chunks.size > 260) {
      for (const chunk of [...chunks.values()].sort((a, b) => a.used - b.used)) {
        if (chunks.size <= 200) break;
        if (chunk.L > LEVEL_MIN && frameNumber - chunk.used > 60 && chunk.state !== 'queued') forget(chunk);
      }
    }

    gl.depthMask(false);
    const lines = programs.line;
    if (LAYERS[state.layer].isobars && isobarLines.count) {
      use(lines, isobarLines.buffer, [['a', 4, 0]], 4);
      gl.uniform1f(lines.uniform('vs'), vs); gl.uniform1i(lines.uniform('mk'), 1); gl.uniform3f(lines.uniform('col'), 1, 1, 1);
      gl.drawArrays(gl.LINES, 0, isobarLines.count);
    }
    if (state.particles && !calm) {
      const count = stepParticles(vs);
      if (count) {
        use(lines, trailBuffer, [['a', 4, 0]], 4);
        gl.uniform1f(lines.uniform('vs'), vs); gl.uniform1i(lines.uniform('mk'), 1); gl.uniform3f(lines.uniform('col'), 1, 1, 1);
        gl.drawArrays(gl.LINES, 0, count);
      }
    }
    if (drops.count && (state.layer === 'rain' || state.layer === 'clouds')) {
      use(programs.fall, drops.buffer, [['a', 4, 0], ['b', 4, 4]], 8);
      gl.uniform1f(programs.fall.uniform('t'), time); gl.uniform1f(programs.fall.uniform('vs'), vs);
      gl.drawArrays(gl.LINES, 0, drops.count);
    }
    if (state.layer === 'clouds') {
      const cloud = programs.cloud;
      for (const name of DECK_ORDER) {
        const item = deckBuffers[name];
        if (!state.decks[name] || !item?.count) continue;
        use(cloud, item.buffer, [['a', 3, 0], ['b', 3, 3], ['o', 1, 6]], 7);
        gl.uniform1i(cloud.uniform('pf'), 4);
        gl.uniform3f(cloud.uniform('rt'), ...right); gl.uniform3f(cloud.uniform('up'), ...upward); gl.uniform3f(cloud.uniform('eye'), ...eye);
        gl.uniform1f(cloud.uniform('t'), time); gl.uniform1f(cloud.uniform('vs'), vs);
        gl.uniform1f(cloud.uniform('fl'), DECKS[name].flat); gl.uniform1f(cloud.uniform('sh'), DECKS[name].shade);
        gl.drawArrays(gl.TRIANGLES, 0, item.count);
      }
    }
    gl.depthMask(true);
    placeLabels(vs);
  }

  // ── Places and highs / lows ──────────────────────────────────────────────────
  const labels = byId('m3Labels');
  let pinNodes = [], markNodes = [];
  function renderPins() {
    pinNodes = state.places.map((place) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'm3-pin';
      button.innerHTML = '<span class="m3-pin-name"></span><strong></strong>';
      button.querySelector('.m3-pin-name').textContent = place.name;
      const [x, z] = toModel(place.lon, place.lat);
      button.addEventListener('click', (event) => { event.stopPropagation(); showPoint(place.lat, place.lon, place.name, x, z); });
      labels.append(button);
      return { button, place, x, z, rank: PRIORITY.includes(place.name) ? PRIORITY.indexOf(place.name) : 50 };
    }).sort((a, b) => a.rank - b.rank);
    updatePinValues();
  }
  function updatePinValues() {
    const data = state.data;
    if (!data) return;
    for (const pin of pinNodes) {
      const { lat, lon } = pin.place;
      let text = '';
      if (state.layer === 'wind') text = `${Math.round(Math.hypot(valueAt(data.u10, lat, lon), valueAt(data.v10, lat, lon)) * 3.6)} km/h`;
      else if (state.layer === 'rain') { const rate = valueAt(data.precip, lat, lon); text = rate >= 0.05 ? `${rate < 1 ? rate.toFixed(1) : Math.round(rate)} mm/h` : 'Dry'; }
      else if (state.layer === 'snow') { const depth = valueAt(data.snowdepth, lat, lon); text = depth >= 1 ? `${Math.round(depth)} cm` : 'No snow'; }
      else if (state.layer === 'pressure') text = `${Math.round(valueAt(data.pressure, lat, lon))}`;
      else if (state.layer === 'clouds') text = `${Math.round(valueAt(data.cloud, lat, lon))}%`;
      else { const temp = valueAt(data.temp, lat, lon); text = Number.isNaN(temp) ? '' : `${Math.round(temp)}°`; }
      pin.button.querySelector('strong').textContent = text;
    }
  }
  function renderMarks() {
    markNodes.forEach((node) => node.element.remove());
    markNodes = marks.map((mark) => {
      const element = document.createElement('div');
      element.className = `m3-hl ${mark.high ? 'is-high' : 'is-low'}`;
      element.innerHTML = `<b>${mark.high ? 'H' : 'L'}</b><span>${Math.round(mark.value)}</span>`;
      labels.append(element);
      return { element, ...mark };
    });
  }
  // Names for the cloud layers, at their heights beside the model, when it is seen from low down.
  const DECK_HEIGHT = { low: 2000, mid: 5500, high: 9800 };
  const deckNodes = DECK_ORDER.map((name) => {
    const element = document.createElement('div');
    element.className = 'm3-deck-label';
    element.innerHTML = `<b>${DECKS[name].label} cloud</b><span>${DECKS[name].about.replace('about ', '')}</span>`;
    labels.append(element);
    return { name, element };
  });
  function placeLabels(vs) {
    const width = canvas.clientWidth, height = canvas.clientHeight, taken = [];
    const side = state.layer === 'clouds' && view.pitch < 0.42 && view.dist > 0.9;
    const reach = Math.min(0.62, view.dist * 0.32), ax = view.x - right[0] * reach, az = view.z - right[2] * reach;
    for (const { name, element } of deckNodes) {
      const p = project(ax, DECK_HEIGHT[name] * METRE * vs, az);
      element.hidden = !side || !state.decks[name] || p.w <= 0;
      if (!element.hidden) element.style.transform = `translate(${((p.x * 0.5 + 0.5) * width).toFixed(1)}px,${((0.5 - p.y * 0.5) * height).toFixed(1)}px) translate(-100%,-50%)`;
    }
    const limit = view.dist > 1.6 ? 9 : view.dist > 0.9 ? 16 : 60;
    let shown = 0;
    for (const pin of pinNodes) {
      const p = project(pin.x, heightAt(pin.x, pin.z) * vs + 0.004, pin.z);
      const sx = (p.x * 0.5 + 0.5) * width, sy = (0.5 - p.y * 0.5) * height;
      const free = p.w > 0 && sx > 20 && sx < width - 20 && sy > 60 && sy < height - 40 && shown < limit && !taken.some(([x, y]) => Math.abs(x - sx) < 82 && Math.abs(y - sy) < 44);
      pin.button.hidden = !free;
      if (!free) continue;
      taken.push([sx, sy]); shown += 1;
      pin.button.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-100%)`;
    }
    const showMarks = Boolean(LAYERS[state.layer].isobars);
    for (const mark of markNodes) {
      const p = project(mark.x, heightAt(mark.x, mark.z) * vs + 0.006, mark.z);
      mark.element.hidden = !showMarks || p.w <= 0;
      if (!mark.element.hidden) mark.element.style.transform = `translate(${((p.x * 0.5 + 0.5) * width).toFixed(1)}px,${((0.5 - p.y * 0.5) * height).toFixed(1)}px) translate(-50%,-50%)`;
    }
  }

  // ── What the weather is at a tapped point ────────────────────────────────────
  const card = byId('m3Card');
  function tapped(clientX, clientY) {
    const spot = pick(clientX, clientY);
    if (!spot) { card.hidden = true; return; }
    const [lon, lat] = toLonLat(spot[0], spot[1]);
    showPoint(lat, lon, null, spot[0], spot[1]);
  }
  async function showPoint(lat, lon, name, x, z) {
    if (!state.meta) return;
    const title = name || `${lat.toFixed(2)}°N ${lon.toFixed(2)}°E`;
    const close = () => { card.hidden = true; };
    card.hidden = false;
    card.innerHTML = `<button class="m3-card-close" type="button" aria-label="Close">×</button><h2></h2><p class="m3-card-when">Loading…</p>`;
    card.querySelector('h2').textContent = title;
    card.querySelector('.m3-card-close').addEventListener('click', close);
    const fields = ['temp', 'u10', 'v10', 'gust', 'precip', 'ptype', 'cloud', 'lowcloud', 'midcloud', 'highcloud', 'pressure', 'snowdepth', 'freezing'];
    let data;
    try { data = await loadFields(fields); } catch { card.querySelector('.m3-card-when').textContent = 'The forecast for this point could not load.'; return; }
    const at = (field) => valueAt(data[field], lat, lon);
    const u = at('u10'), v = at('v10'), speed = Math.hypot(u, v) * 3.6;
    const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360) / 45) % 8];
    const rate = at('precip'), kind = nearestAt(data.ptype, lat, lon);
    const rows = [
      ['Temperature', `${Math.round(at('temp'))}°C`],
      ['Wind', `${Math.round(speed)} km/h from ${compass}`],
      ['Gusts', `${Math.round(at('gust') * 3.6)} km/h`],
      [kind === 3 ? 'Snow' : 'Rain', rate >= 0.05 ? `${rate < 1 ? rate.toFixed(1) : Math.round(rate)} mm/h` : 'None'],
      ['Low cloud', `${Math.round(at('lowcloud'))}%`],
      ['Medium cloud', `${Math.round(at('midcloud'))}%`],
      ['High cloud', `${Math.round(at('highcloud'))}%`],
      ['Pressure', `${Math.round(at('pressure'))} hPa`],
      ['Freezing level', `${(Math.round(at('freezing') / 100) * 100).toLocaleString('en')} m`],
    ];
    if (at('snowdepth') >= 1) rows.push(['Snow depth', `${Math.round(at('snowdepth'))} cm`]);
    card.innerHTML = `<button class="m3-card-close" type="button" aria-label="Close">×</button><h2></h2><p class="m3-card-when"></p><dl>${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl>`;
    card.querySelector('h2').textContent = title;
    card.querySelector('.m3-card-when').textContent = byId('m3When').textContent;
    card.querySelector('.m3-card-close').addEventListener('click', close);
    if (x !== undefined && view.to.dist > 0.5) { view.to.x = x; view.to.z = z; }
  }

  // ── Loading the weather for the chosen layer and hour ───────────────────────
  async function update() {
    if (!state.meta) return;
    const id = ++state.drawId, layer = LAYERS[state.layer];
    const fields = [...layer.fields, 'u10', 'v10', 'temp', 'precip', 'ptype', 'cloud'];
    if (state.layer === 'clouds') DECK_ORDER.forEach((name) => fields.push(DECKS[name].field));
    let data;
    try { data = await loadFields(fields); } catch (error) { status(`The forecast could not load (${error.message}).`); return; }
    if (id !== state.drawId) return;
    state.data = data;
    paint(data);
    if (state.layer === 'clouds') buildClouds(data);
    buildFall(data);
    buildIsobars(layer.isobars ? data.pressure : null);
    updatePinValues();
    renderLegend();
  }

  // ── Layers, settings and legend ──────────────────────────────────────────────
  const rail = byId('m3Layers');
  rail.replaceChildren(...Object.entries(LAYERS).map(([key, layer]) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'm3-layer'; button.dataset.layer = key;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[key]}</svg><span>${layer.label}</span>`;
    button.addEventListener('click', () => { state.layer = key; syncRail(); update(); });
    return button;
  }));
  function syncRail() {
    rail.querySelectorAll('[data-layer]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.layer === state.layer)));
    document.querySelector('.m3-decks').disabled = state.layer !== 'clouds';
  }
  syncRail();
  const placePanel = () => {
    const panel = byId('m3Panel');
    panel.style.top = window.innerWidth > 760 ? `${rail.getBoundingClientRect().bottom + 10}px` : '';
  };
  placePanel();
  window.addEventListener('resize', placePanel);
  byId('m3Particles').addEventListener('change', (event) => { state.particles = event.target.checked; particles.forEach((particle) => { particle.age = 999; }); });
  document.querySelectorAll('[data-deck]').forEach((box) => box.addEventListener('change', () => { state.decks[box.dataset.deck] = box.checked; }));
  byId('m3Relief').addEventListener('change', (event) => { state.relief = Number(event.target.value); });
  byId('m3Reset').addEventListener('click', () => { Object.assign(view.to, HOME); card.hidden = true; });
  byId('m3Side').addEventListener('click', () => {
    Object.assign(view.to, { pitch: 0.1, dist: Math.max(view.to.dist, 1.7) });
    if (state.layer !== 'clouds') { state.layer = 'clouds'; syncRail(); update(); }
  });
  byId('m3Settings').addEventListener('click', (event) => {
    const open = byId('m3Panel').classList.toggle('is-open');
    event.currentTarget.setAttribute('aria-expanded', String(open));
  });
  function renderLegend() {
    const legend = byId('m3Legend'), layer = LAYERS[state.layer];
    if (state.layer === 'none') { legend.replaceChildren(); return; }
    if (state.layer === 'clouds') {
      legend.innerHTML = `<div class="m3-legend-title">Clouds in 3D</div><ul class="m3-legend-decks">${['high', 'mid', 'low'].map((name) => `<li><b>${DECKS[name].label}</b><span>${DECKS[name].about}</span></li>`).join('')}</ul><p class="m3-legend-note">The land is darker under thick cloud; blue streaks are rain, white specks snow.</p>`;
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
  const hour24 = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: ZONE });
  const timeOf = (hour) => new Date((state.meta.times[0] + hour * 3600) * 1000);
  function setupTime() {
    const meta = state.meta;
    slider.max = String(meta.lastHour);
    state.hour = clamp(Math.round((Date.now() / 1000 - meta.times[0]) / 3600), 0, meta.lastHour);
    slider.value = String(state.hour);
    const marksList = [];
    for (let hour = 0; hour <= meta.lastHour; hour += 1) {
      if (Number(hour24.format(timeOf(hour))) === 0 && hour < meta.lastHour - 6) {
        const label = document.createElement('span');
        label.style.left = `${hour / meta.lastHour * 100}%`;
        label.textContent = dayFormat.format(timeOf(hour));
        marksList.push(label);
      }
    }
    byId('m3Days').replaceChildren(...marksList);
    renderWhen();
  }
  function renderWhen() {
    const at = timeOf(state.hour);
    byId('m3When').innerHTML = `${whenFormat.format(at)} <span>· ${hourFormat.format(at).toLowerCase()} PKT</span>`;
  }
  const playButton = byId('m3Play');
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
  function stopPlaying() {
    state.playing = false;
    playButton.innerHTML = PLAY; playButton.setAttribute('aria-label', 'Play the forecast');
  }
  let sliderTimer = 0;
  slider.addEventListener('input', () => {
    stopPlaying();
    state.hour = Number(slider.value);
    renderWhen();
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(update, 60);
  });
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
      await update();
      await new Promise((done) => setTimeout(done, Math.max(0, 260 - (performance.now() - started))));
    }
  });

  // ── Start ─────────────────────────────────────────────────────────────────────
  (async () => {
    status('Loading the 3D map…');
    try {
      const [model, outlook] = await Promise.all([getJSON('/terrain.json?v=1'), getJSON(OUTLOOK).catch(() => null), loadMeta()]);
      shape = model;
      buildModel();
      state.places = (outlook?.places || []).filter((place) => Number.isFinite(place.lat));
      renderPins();
      setupTime();
      requestAnimationFrame(draw);
      await update();
      status('');
    } catch (error) {
      status(`The 3D map could not load (${error instanceof Error ? error.message : 'unknown error'}). Refresh to try again.`);
    }
  })();
})();
