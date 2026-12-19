(() => {
  'use strict';

  // "Across Pakistan": a 3D model of the country with the week's temperatures, rain and snow on it.
  // Weather comes from the same file as the Outlook page. Nothing is downloaded until the section is about to be
  // seen, and it draws only while it is on screen. The place buttons and days work without WebGL too.
  const byId = (id) => document.getElementById(id);
  const section = byId('pakistanSection');
  const canvas = byId('terrain');
  if (!section || !canvas) return;
  const DATA_URL = 'https://wapk-forecast.pages.dev/outlook.json';
  const PINS = ['Islamabad', 'Lahore', 'Karachi', 'Quetta', 'Multan', 'Gilgit', 'Gwadar', 'Chitral', 'Sukkur'];
  const PHONE_PINS = ['Islamabad', 'Multan', 'Karachi', 'Quetta', 'Skardu', 'Gwadar'];
  const TEMPERATURES = [[-12, '#e6e9f5'], [-5, '#9fb4dd'], [2, '#4f86c6'], [8, '#2f9aa8'], [14, '#5fa867'], [19, '#d9c04f'], [24, '#e08a3c'], [30, '#c4442f'], [38, '#8f2238'], [46, '#54163f']];
  const state = { day: 0, layer: 'temperature', place: null, places: [], playing: 0 };
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const lerp = (a, b, amount) => a + (b - a) * amount;
  const node = (tag, className, content) => { const item = document.createElement(tag); if (className) item.className = className; if (content !== undefined) item.textContent = content; return item; };
  const degrees = (value) => `${Math.round(window.Atmos?.unit === 'F' ? value * 9 / 5 + 32 : value)}°`;
  const dayName = (date, index, weekday = 'short') => index === 0 ? 'Today' : new Intl.DateTimeFormat('en', { weekday, timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
  const wetness = (day) => {
    const amount = (day.rainMm || 0) + (day.sleetMm || 0) + (day.snowCm || 0);
    return clamp(amount > 0 ? .3 + amount / 14 : day.code >= 51 ? .35 : 0, 0, 1);
  };
  const fallText = (day) => day.snowCm >= .5 ? `${Math.round(day.snowCm)} cm snow` : (day.rainMm || 0) + (day.sleetMm || 0) >= .5 ? `${Math.round(day.rainMm + day.sleetMm)} mm` : 'Dry';

  // ── Text, buttons and the timeline ────────────────────────────────────────────
  const pins = () => {
    const names = canvas.clientWidth < 620 ? PHONE_PINS : PINS;
    return names.map((name) => state.places.find((place) => place.name === name)).filter(Boolean);
  };
  let pinNodes = [];
  // The buttons stay the same ones from day to day, so a tap or keyboard focus never lands on a moving target.
  function renderPins() {
    const day = Math.round(state.day), places = pins();
    if (pinNodes.length !== places.length || pinNodes.some((pin, index) => pin.place !== places[index])) {
      pinNodes = places.map((place) => {
        const button = node('button', 'terrain-pin'), value = node('strong');
        button.type = 'button';
        button.append(node('span', 'terrain-pin-name', place.name), value);
        button.addEventListener('click', () => { state.place = place; render(); });
        return { button, value, place };
      });
      byId('terrainPins').replaceChildren(...pinNodes.map((pin) => pin.button));
    }
    pinNodes.forEach(({ button, value, place }) => {
      button.setAttribute('aria-pressed', String(place === state.place));
      value.textContent = state.layer === 'rain' ? fallText(place.days[day]) : degrees(place.days[day].max);
    });
    canvas.dispatchEvent(new Event('terrain:draw'));
  }
  function story(day) {
    const names = PINS.map((name) => state.places.find((place) => place.name === name)).filter(Boolean);
    const when = day === 0 ? 'today' : `on ${dayName(names[0].days[day].date, day, 'long')}`;
    if (state.layer !== 'rain') {
      const sorted = [...names].sort((a, b) => a.days[day].max - b.days[day].max);
      const low = sorted[0], high = sorted[sorted.length - 1];
      return `${degrees(low.days[day].max)} in ${low.name} and ${degrees(high.days[day].max)} in ${high.name} ${when}`;
    }
    const wet = state.places.map((place) => ({ place, amount: wetness(place.days[day]) })).filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount);
    if (!wet.length) return `Dry across Pakistan ${when}`;
    const snow = wet.filter((item) => item.place.days[day].snowCm >= .5);
    if (snow.length > wet.length / 2) return `Snow in the mountains ${when}, heaviest around ${snow.sort((a, b) => b.place.days[day].snowCm - a.place.days[day].snowCm)[0].place.name}`;
    if (wet.length > state.places.length * .55) return `Rain across most of the country ${when}`;
    return `Rain ${when} around ${wet.slice(0, 2).map((item) => item.place.name).join(' and ')}`;
  }
  function render() {
    if (!state.places.length) return;
    const day = Math.round(state.day), place = state.place, info = place.days[day];
    byId('terrainStory').textContent = story(day);
    byId('terrainPlace').textContent = place.name;
    byId('terrainTemperature').textContent = degrees(info.max);
    byId('terrainDetail').textContent = `${info.weather}. Low ${degrees(info.min)}, ${fallText(info) === 'Dry' ? 'no rain' : fallText(info).replace(' mm', ' mm of rain')}, gusts ${info.gustKmh} km/h.`;
    byId('terrainOpen').textContent = `Open ${place.name}`;
    const days = byId('terrainDays');
    if (!days.children.length) {
      days.replaceChildren(...place.days.slice(0, 7).map((item, index) => {
        const button = node('button', '', dayName(item.date, index));
        button.type = 'button'; button.setAttribute('aria-label', dayName(item.date, index, 'long'));
        button.addEventListener('click', () => { stop(); state.day = index; render(); });
        return button;
      }));
    }
    [...days.children].forEach((button, index) => button.setAttribute('aria-pressed', String(index === day)));
    byId('terrainLayers').querySelectorAll('[data-layer]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.layer === state.layer)));
    renderPins();
  }
  function showPlaying() {
    const button = byId('terrainPlay');
    button.innerHTML = window.AtmosIcons?.ui(state.playing ? 'pause' : 'play') || '';
    button.setAttribute('aria-label', state.playing ? 'Pause' : 'Play the week');
  }
  function stop() { if (!state.playing) return; clearInterval(state.playing); state.playing = 0; state.day = Math.round(state.day); showPlaying(); }
  function play() {
    if (state.playing) { stop(); render(); return; }
    let shown = Math.round(state.day);
    state.playing = setInterval(() => {
      if (document.hidden) return;
      state.day = state.day >= 5.98 ? 0 : state.day + .02;
      if (Math.round(state.day) !== shown) { shown = Math.round(state.day); render(); }
    }, 40);
    showPlaying();
  }
  byId('terrainLayers').addEventListener('click', (event) => {
    const button = event.target.closest('[data-layer]');
    if (button) { state.layer = button.dataset.layer; render(); }
  });
  byId('terrainPlay').addEventListener('click', play);
  byId('terrainOpen').addEventListener('click', () => {
    if (!state.place) return;
    window.Atmos?.open({ name: state.place.name, latitude: state.place.lat, longitude: state.place.lon, admin1: '', country: 'Pakistan' });
    window.scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' });
  });
  document.addEventListener('atmos:unit', render);

  // ── The model ─────────────────────────────────────────────────────────────────
  const SHADERS = {
    land: ['attribute vec3 a;attribute vec3 b;uniform mat4 m;varying vec3 n;varying vec2 u;varying float y;void main(){n=b;y=a.y;u=vec2(a.x/1.2+.5,a.z+.5);gl_Position=m*vec4(a,1.);}',
      'precision highp float;varying vec3 n;varying vec2 u;varying float y;uniform sampler2D im,mk,fd;uniform float has,tm,wt;uniform vec3 L;void main(){if(texture2D(mk,u).r<.5)discard;vec3 q=mix(mix(vec3(.5,.52,.34),vec3(.62,.52,.38),smoothstep(0.,.03,y)),vec3(.95),smoothstep(.07,.1,y)),c=mix(q,pow(texture2D(im,u).rgb,vec3(.9))*1.18,has);vec4 f=texture2D(fd,u);float g=dot(c,vec3(.3,.5,.2));c=mix(c,f.rgb*(.62+g*.75),tm*.82);c*=1.-wt*f.a*.45;vec3 N=normalize(n);float d=max(0.,dot(N,L));c*=.42+d*.98;c+=vec3(.03,.04,.06)*(1.-N.y);gl_FragColor=vec4(c,1.);}'],
    edge: [null, 'precision highp float;varying vec3 n;varying float y;uniform vec3 L;void main(){float d=max(0.,dot(normalize(n),L));float s=sin(y*420.)*.025;vec3 c=mix(vec3(.3,.21,.15),vec3(.6,.47,.34),smoothstep(-.06,.02,y)+s);gl_FragColor=vec4(c*(.5+d*.7),1.);}'],
    shade: [null, 'precision highp float;varying vec2 u;uniform sampler2D sh;void main(){gl_FragColor=vec4(.04,.07,.1,texture2D(sh,(u-.5)/1.5+.5).a*.42);}'],
    cloud: ['attribute vec3 a;attribute vec3 b;attribute float o;uniform mat4 m;uniform vec3 rt,up;uniform float t;varying vec2 q;varying float al,sd;void main(){q=b.xy;sd=b.y;al=o;vec3 c=a;c.x+=sin(t*.11+a.z*9.)*.014;c.z+=cos(t*.09+a.x*7.)*.008;gl_Position=m*vec4(c+(rt*b.x+up*b.y*.62)*b.z,1.);}',
      'precision highp float;varying vec2 q;varying float al,sd;uniform sampler2D pf;void main(){float a=texture2D(pf,q*.5+.5).a*al;if(a<.004)discard;gl_FragColor=vec4(mix(vec3(.6,.65,.71),vec3(1.),smoothstep(-.75,.35,sd)),a*.5);}'],
    fall: ['attribute vec4 a;attribute vec2 b;uniform mat4 m;uniform float t;varying float al;void main(){float f=fract(a.w+t*1.1);float y=mix(a.y,0.,f)+b.x*.016;al=b.y*smoothstep(0.,.1,f);gl_Position=m*vec4(a.x,y,a.z,1.);}',
      'precision highp float;varying float al;void main(){gl_FragColor=vec4(.16,.42,.7,al*.9);}']
  };
  const random = (value) => { const x = Math.sin(value * 127.1 + 11.7) * 43758.5; return x - Math.floor(x); };
  const hex = (value) => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
  const COLOURS = Array.from({ length: 256 }, (_, index) => {
    const value = -12 + 58 * index / 255;
    const upper = Math.max(1, TEMPERATURES.findIndex((stop) => stop[0] >= value));
    const [from, to] = [TEMPERATURES[upper - 1], TEMPERATURES[upper]];
    const share = clamp((value - from[0]) / (to[0] - from[0]), 0, 1), a = hex(from[1]), b = hex(to[1]);
    return a.map((part, channel) => lerp(part, b[channel], share));
  });

  function model(shape) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) return null;
    const { gx: GX, gy: GY, width: MAP_W, height: MAP_H, outline } = shape;
    const programs = {};
    for (const name of Object.keys(SHADERS)) {
      const program = gl.createProgram();
      [[gl.VERTEX_SHADER, SHADERS[name][0] || SHADERS.land[0]], [gl.FRAGMENT_SHADER, SHADERS[name][1]]].forEach(([type, source]) => {
        const item = gl.createShader(type); gl.shaderSource(item, source); gl.compileShader(item); gl.attachShader(program, item);
      });
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
      const found = {};
      programs[name] = { program, uniform: (key) => (key in found ? found[key] : (found[key] = gl.getUniformLocation(program, key))), attribute: (key) => gl.getAttribLocation(program, key) };
    }
    const buffer = (data, target = gl.ARRAY_BUFFER) => { const item = gl.createBuffer(); gl.bindBuffer(target, item); gl.bufferData(target, data, gl.STATIC_DRAW); return item; };
    const texture = (unit, source) => {
      const item = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, item);
      [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([key, value]) => gl.texParameteri(gl.TEXTURE_2D, key, value));
      if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      return item;
    };
    const picture = (width, height, paint) => { const item = document.createElement('canvas'); item.width = width; item.height = height; paint(item.getContext('2d', { willReadFrequently: true })); return item; };
    const spot = (place) => [(place.lon - 60.5) * .866 * 60 / MAP_W * 1.2 - .6, (37.3 - place.lat) * 60 / MAP_H - .5];

    // Heights, smoothed a little, as a mesh 1.2 wide and 1 deep.
    const raw = atob(shape.heights), first = new Float32Array(GX * GY), heights = new Float32Array(GX * GY);
    for (let i = 0; i < first.length; i += 1) first[i] = (raw.charCodeAt(i) / 255) ** 2 * .2;
    for (let j = 0; j < GY; j += 1) for (let i = 0; i < GX; i += 1) {
      let sum = 0, weight = 0;
      for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
        const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= GX || y >= GY) continue;
        const share = a || b ? 1 : 5; sum += first[y * GX + x] * share; weight += share;
      }
      heights[j * GX + i] = sum / weight;
    }
    const heightAt = (x, z) => {
      const i = clamp((x / 1.2 + .5) * (GX - 1), 0, GX - 1.001), j = clamp((z + .5) * (GY - 1), 0, GY - 1.001), a = Math.floor(i), b = Math.floor(j), k = b * GX + a;
      return lerp(lerp(heights[k], heights[k + 1], i - a), lerp(heights[k + GX], heights[k + GX + 1], i - a), j - b);
    };
    const vertices = new Float32Array(GX * GY * 6), order = new Uint16Array((GX - 1) * (GY - 1) * 6);
    let count = 0;
    for (let j = 0; j < GY; j += 1) for (let i = 0; i < GX; i += 1) {
      const at = j * GX + i, nx = (heights[j * GX + Math.max(0, i - 1)] - heights[j * GX + Math.min(GX - 1, i + 1)]) * GX / 2.4, nz = (heights[Math.max(0, j - 1) * GX + i] - heights[Math.min(GY - 1, j + 1) * GX + i]) * GY / 2, size = Math.hypot(nx, 1, nz);
      vertices.set([(i / (GX - 1) - .5) * 1.2, heights[at], j / (GY - 1) - .5, nx / size, 1 / size, nz / size], at * 6);
      if (i < GX - 1 && j < GY - 1) { order.set([at, at + GX, at + 1, at + 1, at + GX, at + GX + 1], count); count += 6; }
    }
    const landVertices = buffer(vertices), landOrder = buffer(order, gl.ELEMENT_ARRAY_BUFFER);

    // The cut edge around the country.
    const ring = outline.slice(1, -1).split('L').map((pair) => { const [x, y] = pair.split(' ').map(Number); return [x / MAP_W * 1.2 - .6, y / MAP_H - .5]; });
    ring.push(ring[0]);
    let area = 0;
    for (let i = 0; i < ring.length - 1; i += 1) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    const side = area > 0 ? -1 : 1, wall = [];
    for (let i = 0; i < ring.length - 1; i += 1) {
      const [a, b] = [ring[i], ring[i + 1]], dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz) || 1, parts = Math.max(1, Math.ceil(length / .008)), normal = [-dz / length * side, 0, dx / length * side];
      for (let part = 0; part < parts; part += 1) {
        const x0 = a[0] + dx * part / parts, z0 = a[1] + dz * part / parts, x1 = a[0] + dx * (part + 1) / parts, z1 = a[1] + dz * (part + 1) / parts, y0 = heightAt(x0, z0) + .0012, y1 = heightAt(x1, z1) + .0012, base = -.055;
        [[x0, y0, z0], [x0, base, z0], [x1, y1, z1], [x1, y1, z1], [x0, base, z0], [x1, base, z1]].forEach((point) => wall.push(...point, ...normal));
      }
    }
    const wallVertices = buffer(new Float32Array(wall)), floor = buffer(new Float32Array([-.9, -.057, -.75, 0, 1, 0, .9, -.057, -.75, 0, 1, 0, -.9, -.057, .75, 0, 1, 0, .9, -.057, .75, 0, 1, 0]));

    // Pictures: satellite view, country mask, weather colours, shadow, cloud puff.
    const path = new Path2D(outline);
    let pictured = 0;
    const land = texture(0), photo = new Image();
    photo.onload = () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, land); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo); pictured = 1; request(); };
    photo.src = '/terrain.webp?v=1';
    const mask = picture(1536, 1281, (pen) => { pen.fillStyle = '#000'; pen.fillRect(0, 0, 1536, 1281); pen.scale(1536 / MAP_W, 1281 / MAP_H); pen.fillStyle = '#fff'; pen.fill(path); });
    texture(1, mask);
    const FX = 84, FY = 70, field = texture(2);
    texture(3, picture(512, 512, (pen) => { pen.shadowColor = '#000'; pen.shadowBlur = 34; pen.shadowOffsetX = 2000; pen.translate(-2000 + 512 / 6 + 14, 512 / 6 + 16); pen.scale(512 / 1.5 / MAP_W, 512 / 1.5 / MAP_H); pen.fill(path); }));
    texture(4, picture(128, 128, (pen) => {
      for (let i = 0; i < 46; i += 1) {
        const angle = random(i) * 6.28, away = Math.sqrt(random(i + 50)) * 34, x = 64 + Math.cos(angle) * away, y = 64 + Math.sin(angle) * away, size = 12 + random(i + 90) * 17, shade = pen.createRadialGradient(x, y, 0, x, y, size);
        shade.addColorStop(0, 'rgba(255,255,255,.2)'); shade.addColorStop(1, 'rgba(255,255,255,0)'); pen.fillStyle = shade; pen.fillRect(0, 0, 128, 128);
      }
    }));

    // Weather between places, weighted by distance.
    const spots = state.places.map(spot);
    const weights = (x, z) => { const list = Float32Array.from(spots, ([px, pz]) => 1 / ((px - x) ** 2 + (pz - z) ** 2 + .0016) ** 1.6); const total = list.reduce((sum, value) => sum + value, 0); return list.map((value) => value / total); };
    const maskPixels = mask.getContext('2d').getImageData(0, 0, 1536, 1281).data;
    const inside = (x, z) => { const a = Math.floor((x / 1.2 + .5) * 1535), b = Math.floor((z + .5) * 1280); return a >= 0 && b >= 0 && a < 1536 && b < 1281 && maskPixels[(b * 1536 + a) * 4] > 128; };
    const highs = state.places.map((place) => place.days.map((day) => day.max)), wets = state.places.map((place) => place.days.map(wetness));
    const value = (list, table) => { const a = Math.floor(state.day), b = Math.min(6, a + 1), share = state.day - a; let sum = 0; for (let i = 0; i < list.length; i += 1) sum += list[i] * lerp(table[i][a], table[i][b], share); return sum; };
    const cells = []; for (let j = 0; j < FY; j += 1) for (let i = 0; i < FX; i += 1) cells.push(weights(((i + .5) / FX - .5) * 1.2, (j + .5) / FY - .5));
    const puffs = [], puffWeights = [], drops = [], dropWeights = [];
    for (let i = 0; puffWeights.length < 300 && i < 6000; i += 1) {
      const x = (random(i) - .5) * 1.2, z = random(i + 9000) - .5; if (!inside(x, z)) continue;
      const y = .135 + random(i + 500) * .03;
      for (let part = 0; part < 3; part += 1) puffs.push([x + (random(i + part * 31) - .5) * .05, y + (random(i + part * 57) - .5) * .018, z + (random(i + part * 77) - .5) * .05, .034 + random(i + part * 13) * .034, puffWeights.length]);
      puffWeights.push(weights(x, z));
    }
    for (let i = 0; drops.length < 1100 && i < 9000; i += 1) {
      const x = (random(i + 20000) - .5) * 1.2, z = random(i + 31000) - .5; if (!inside(x, z)) continue;
      drops.push([x, .14, z, random(i + 42000)]); dropWeights.push(weights(x, z));
    }
    const CORNERS = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];
    const puffData = new Float32Array(puffs.length * 42), dropData = new Float32Array(drops.length * 12), puffBuffer = gl.createBuffer(), dropBuffer = gl.createBuffer(), pixels = new Uint8Array(FX * FY * 4);
    function fill() {
      cells.forEach((list, index) => {
        const colour = COLOURS[clamp(Math.round((value(list, highs) + 12) / 58 * 255), 0, 255)];
        pixels.set([colour[0], colour[1], colour[2], clamp(value(list, wets) * 300, 0, 255)], index * 4);
      });
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, field); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FX, FY, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const cover = puffWeights.map((list) => clamp((value(list, wets) - .06) / .4, 0, 1));
      let at = 0;
      puffs.forEach((puff) => CORNERS.forEach((corner) => { puffData.set([puff[0], puff[1], puff[2], corner[0], corner[1], puff[3] * (.6 + .4 * cover[puff[4]]), cover[puff[4]]], at); at += 7; }));
      gl.bindBuffer(gl.ARRAY_BUFFER, puffBuffer); gl.bufferData(gl.ARRAY_BUFFER, puffData, gl.DYNAMIC_DRAW);
      at = 0;
      drops.forEach((drop, index) => { const amount = clamp((value(dropWeights[index], wets) - .18) / .35, 0, 1); [0, 1].forEach((end) => { dropData.set([...drop, end, amount], at); at += 6; }); });
      gl.bindBuffer(gl.ARRAY_BUFFER, dropBuffer); gl.bufferData(gl.ARRAY_BUFFER, dropData, gl.DYNAMIC_DRAW);
    }

    // Camera: drag to turn; it sways gently on its own.
    const view = { yaw: -.75, pitch: .5, toYaw: -.2, toPitch: .84, drag: null };
    canvas.addEventListener('pointerdown', (event) => { view.drag = { x: event.clientX, y: event.clientY, yaw: view.toYaw, pitch: view.toPitch }; canvas.setPointerCapture(event.pointerId); request(); });
    canvas.addEventListener('pointermove', (event) => {
      if (!view.drag) return;
      view.toYaw = view.drag.yaw - (event.clientX - view.drag.x) * .006;
      if (event.pointerType === 'mouse') view.toPitch = clamp(view.drag.pitch + (event.clientY - view.drag.y) * .005, .3, 1.45);
      request();
    });
    ['pointerup', 'pointercancel'].forEach((name) => canvas.addEventListener(name, () => { view.drag = null; }));

    let matrix = null, frame = 0, last = 0, filled = '', heat = 1, water = 0, onScreen = false;
    function use(item, source, list, stride) {
      gl.useProgram(item.program);
      for (let i = 0; i < 4; i += 1) gl.disableVertexAttribArray(i);
      gl.bindBuffer(gl.ARRAY_BUFFER, source);
      list.forEach(([name, size, offset]) => { const at = item.attribute(name); if (at < 0) return; gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4); });
      gl.uniformMatrix4fv(item.uniform('m'), false, matrix);
    }
    const POINTS = [['a', 3, 0], ['b', 3, 3]];
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    function draw(now) {
      frame = 0;
      if (!onScreen || document.hidden) { last = 0; return; }
      if (last && now - last < 30) { request(); return; }
      const step = last ? Math.min(.1, (now - last) / 1000) : .033, time = now / 1000, calm = still.matches, ease = calm ? 1 : 1 - Math.exp(-step * 2.6);
      last = now;
      const key = state.day.toFixed(2); if (key !== filled) { filled = key; fill(); }
      view.yaw = lerp(view.yaw, view.toYaw + (calm || view.drag ? 0 : Math.sin(time * .22) * .16), view.drag ? 1 : ease);
      view.pitch = lerp(view.pitch, view.toPitch, view.drag ? 1 : ease);
      heat = lerp(heat, state.layer === 'temperature' ? 1 : 0, calm ? 1 : .1); water = lerp(water, state.layer === 'rain' ? 1 : 0, calm ? 1 : .1);
      const ratio = Math.min(1.5, window.devicePixelRatio || 1), width = Math.max(2, Math.round(canvas.clientWidth * ratio)), height = Math.max(2, Math.round(canvas.clientHeight * ratio));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      const aspect = width / height, focus = 1 / Math.tan(.27), away = Math.max(2.16, 2.42 / aspect), cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
      const right = [cy, 0, -sy], ahead = [-sy * cp, -sp, -cy * cp], up = [-sy * sp, cp, -cy * sp], eye = [sy * cp * away, sp * away, cy * cp * away], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const look = [right[0], up[0], -ahead[0], 0, right[1], up[1], -ahead[1], 0, right[2], up[2], -ahead[2], 0, -dot(right, eye), -dot(up, eye), dot(ahead, eye), 1];
      const lens = [focus / aspect, 0, 0, 0, 0, focus, 0, 0, 0, .03, 8.5 / -7.5, -1, 0, 0, 8 / -7.5, 0];
      matrix = new Float32Array(16);
      for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) { let sum = 0; for (let k = 0; k < 4; k += 1) sum += lens[k * 4 + r] * look[c * 4 + k]; matrix[c * 4 + r] = sum; }
      gl.viewport(0, 0, width, height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); use(programs.shade, floor, POINTS, 6); gl.uniform1i(programs.shade.uniform('sh'), 3); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.DEPTH_TEST);
      use(programs.edge, wallVertices, POINTS, 6); gl.uniform3f(programs.edge.uniform('L'), .35, .5, .79); gl.drawArrays(gl.TRIANGLES, 0, wall.length / 6);
      const ground = programs.land; use(ground, landVertices, POINTS, 6);
      [['im', 0], ['mk', 1], ['fd', 2]].forEach(([name, unit]) => gl.uniform1i(ground.uniform(name), unit));
      [['has', pictured], ['tm', heat], ['wt', water]].forEach(([name, amount]) => gl.uniform1f(ground.uniform(name), amount));
      gl.uniform3f(ground.uniform('L'), -.52, .6, -.6); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, landOrder); gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      if (water > .4) {
        gl.depthMask(false);
        use(programs.fall, dropBuffer, [['a', 4, 0], ['b', 2, 4]], 6); gl.uniform1f(programs.fall.uniform('t'), calm ? 0 : time % 1000); gl.drawArrays(gl.LINES, 0, drops.length * 2);
        use(programs.cloud, puffBuffer, [['a', 3, 0], ['b', 3, 3], ['o', 1, 6]], 7); gl.uniform1i(programs.cloud.uniform('pf'), 4); gl.uniform3f(programs.cloud.uniform('rt'), ...right); gl.uniform3f(programs.cloud.uniform('up'), ...up); gl.uniform1f(programs.cloud.uniform('t'), calm ? 0 : time % 1000); gl.drawArrays(gl.TRIANGLES, 0, puffs.length * 6);
        gl.depthMask(true);
      }
      pinNodes.forEach(({ button, place }) => {
        const [x, z] = spot(place), y = heightAt(x, z) + .004, at = (row) => matrix[row] * x + matrix[row + 4] * y + matrix[row + 8] * z + matrix[row + 12], depth = at(3);
        button.style.transform = `translate(${((at(0) / depth * .5 + .5) * canvas.clientWidth).toFixed(1)}px,${((.5 - at(1) / depth * .5) * canvas.clientHeight).toFixed(1)}px) translate(-50%,-100%)`;
      });
      if (!calm) request();
    }
    function request() { if (!frame && onScreen) frame = requestAnimationFrame(draw); }
    new IntersectionObserver((entries) => { onScreen = entries[0].isIntersecting; if (onScreen) request(); else stop(); }).observe(canvas);
    document.addEventListener('visibilitychange', request);
    window.addEventListener('resize', request, { passive: true });
    canvas.addEventListener('terrain:draw', request);
    canvas.addEventListener('webglcontextlost', () => section.classList.add('is-flat'));
    return true;
  }

  let phone = null;
  window.addEventListener('resize', () => { const now = canvas.clientWidth < 620; if (now !== phone) { phone = now; if (state.places.length) renderPins(); } }, { passive: true });

  async function load() {
    // One retry: on some networks Chrome's first (HTTP/3) attempt fails and the next one goes through.
    const get = async (url, retry = true) => {
      try { const response = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (!response.ok) throw new Error(`${url} returned ${response.status}`); return await response.json(); }
      catch (error) { if (!retry) throw error; await new Promise((done) => setTimeout(done, 800)); return get(url, false); }
    };
    try {
      const [weather, shape] = await Promise.all([get(DATA_URL), get('/terrain.json?v=1')]);
      state.places = (weather.places || []).filter((place) => place.days?.length >= 7);
      state.place = state.places.find((place) => place.name === 'Islamabad') || state.places[0];
      if (!state.place) throw new Error('No places in the outlook');
      // Open on rain when a good part of the country has some today.
      if (state.places.filter((place) => wetness(place.days[0]) > .3).length > 14) state.layer = 'rain';
      section.classList.remove('is-loading');
      render();
      let drawn = null;
      try { drawn = model(shape); } catch (error) { console.error(error); }
      section.classList.toggle('is-flat', !drawn);
    } catch {
      section.hidden = true;
    }
  }
  const watcher = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    watcher.disconnect(); load();
  }, { rootMargin: '700px 0px' });
  watcher.observe(section);
})();
