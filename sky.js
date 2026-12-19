(() => {
  'use strict';

  // The living sky behind the site: one WebGL scene driven by the chosen city's weather and time of day.
  // app.js announces each scene with the `atmos:sky` event; the picture eases from one scene to the next.
  // It draws at about 30 frames a second, only while it can be seen, and lowers its own resolution on slow devices.
  // It starts once the page has loaded and gone quiet, so it never delays the forecast. Without WebGL, or where
  // WebGL is drawn by the processor instead of a graphics chip (far too slow for this), the CSS gradient on .sky
  // is shown instead.
  const canvas = document.getElementById('sky');
  const root = document.documentElement;
  if (!canvas || root.classList.contains('is-embed') || new URLSearchParams(location.search).get('embed') === '1') return;

  const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FRAGMENT = `precision highp float;
uniform vec2 res,sun;uniform vec3 moon;uniform float t,ct,cov,dk,rain,snow,wet,fog,fl,star,rid,ph,slant,mr;uniform vec3 s0,s1,s2,sc,cl;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float F(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s+.016;}
// Water on the glass: slow runners with beads left behind them, and small drops that come and go.
vec2 run(vec2 p,float sc,float o){vec2 u=p*vec2(sc,sc*.23);float cx=floor(u.x);u.y+=t*(.05+.05*h(vec2(cx,o)))+h(vec2(cx,o+3.))*9.;vec2 id=floor(u);vec2 f=fract(u)-.5;float q=h(id+o);float T=t*(.55+q*.4)+q*6.28;
float x=(q-.5)*.55+sin(u.y*9.+q*6.)*.05;float y=-sin(T+sin(T+sin(T)*.5))*.4;float on=step(1.-.55*wet,h(id+o+5.));
float s=.08+.06*h(id+2.);float d=length((f-vec2(x,y))*vec2(1.,4.35));float dr=smoothstep(s,s*.2,d);
float ab=smoothstep(-.02,.03,f.y-y);float by=fract(u.y*9.)-.5;float be=smoothstep(s*.5,s*.1,length(vec2(f.x-x,by*.48)))*ab*smoothstep(.5,y+.05,f.y);return vec2((dr+be*.7)*on,0.);}
float dots(vec2 p){vec2 u=p*30.;vec2 id=floor(u);vec2 f=fract(u)-.5;float q=h(id);vec2 o=(vec2(h(id+1.),h(id+2.))-.5)*.7;float a=fract(t*.03+q);float s=.26*h(id+4.)+.05;return smoothstep(s,s*.15,length(f-o))*step(1.-.4*wet,q)*smoothstep(0.,.05,a)*smoothstep(1.,.6,a);}
float glass(vec2 p){return run(p,6.,0.).x+run(p*1.5+3.7,6.,9.).x*.8+dots(p)*.7;}
void main(){vec2 u=gl_FragCoord.xy/res;float as=res.x/res.y;vec2 g0=vec2(u.x*as,u.y)*mix(1.,.8,ph);float w0=0.;vec2 nr=vec2(0.);
if(wet>.01){w0=glass(g0);vec2 e=vec2(.0026,0.);nr=vec2(glass(g0+e)-w0,glass(g0+e.yx)-w0);u=clamp(u-nr*vec2(.5/as,.5),0.,1.);}
vec2 q=vec2(u.x*as,u.y);
vec3 c=mix(s2,s1,smoothstep(.2,.56,u.y));c=mix(c,s0,smoothstep(.5,1.,u.y));
float d=distance(q,vec2(sun.x*as,sun.y));
c+=sc*(exp(-d*d*7.)*.34+exp(-d*13.)*.5)*(1.-dk);c+=vec3(1.,.93,.8)*smoothstep(.034,.02,d)*(1.-dk);
// stars, then the moon in its real phase
vec2 sg=q*150.;vec2 gi=floor(sg);vec2 gf=fract(sg)-.5-(vec2(h(gi+2.),h(gi+9.))-.5)*.7;float sz=h(gi+7.);
c+=vec3(.86,.91,1.)*step(.962,h(gi))*smoothstep(.2+.16*sz,.02,length(gf))*(.3+.7*sz)*star*(.75+.25*sin(t*1.6+h(gi+3.)*40.))*smoothstep(.3,.62,u.y);
if(moon.z>=0.){vec2 m=(q-vec2(moon.x*as,moon.y))/mr;float r=length(m);c+=vec3(.55,.66,.88)*exp(-r*.62)*.5*star*(.35+.65*sin(moon.z*3.1416));
if(r<1.06){float z=sqrt(max(0.,1.-r*r));float a=moon.z*6.2832;float li=smoothstep(-.06,.16,m.x*sin(a)-z*cos(a));float ma=smoothstep(.35,.7,n(m*1.9+4.)*.65+n(m*4.6)*.35);
vec3 mo=mix(vec3(.96,.94,.88),vec3(.62,.63,.64),ma*.7)*(.82+.18*n(m*13.))*(.62+.5*z)*1.12;c=mix(c,mo*li+c*(1.-li),smoothstep(1.03,.97,r)*star);}}
float y=u.y-.24;
if(y>0.){float z=.2/(y+.07);vec2 p=vec2((u.x-.5)*as*z*2.1,z*2.6)+vec2(ct,ct*.33);
vec2 w=vec2(F(p*.9+3.1),F(p*.9+8.7+t*.01));float f=F(p*1.25+w*1.15);
vec2 lp=mix(sun,moon.xy,step(.5,star)*step(0.,moon.z));vec2 sd=normalize(vec2((lp.x-u.x)*as,.35))*.16;float f2=F((p+sd)*1.25+w*1.15);
float a=smoothstep(1.-cov,1.-cov+.3,f);float li=clamp((f-f2)*3.2+.52,0.,1.);
vec3 sh=mix(s1*.62,cl*.42,.5);vec3 cc=mix(sh,cl,li);cc+=sc*pow(max(0.,1.-d*1.25),3.)*(1.-a)*.9*(1.-dk);
cc=mix(cc,s2,smoothstep(.3,.0,y)*.55);c=mix(c,cc,a*smoothstep(0.,.1,y)*.95);}
for(int i=0;i<4;i++){float k=float(i);float r=.315-k*.048+(F(vec2(q.x*(1.5+k*.9)+k*17.,k*3.))-.5)*(.2-k*.02)*rid;
vec3 rc=mix(s2*.78+sc*.04,vec3(.03,.05,.06)+cl*.035,.26+k*.22);rc=mix(rc,cl*.8,snow*.3*smoothstep(r-.07,r,u.y));
c=mix(c,rc,smoothstep(r+.0016,r-.0016,u.y));}
if(fog>.01){float m=F(vec2(q.x*1.3-t*.03,u.y*3.+t*.01));c=mix(c,s2*1.02,fog*clamp(smoothstep(.95,.1,u.y)*.8+m*.35,0.,.96));}
if(rain>.01){for(int i=0;i<3;i++){float k=float(i);vec2 e=vec2(q.x*(46.+k*26.)+u.y*(3.+k)*slant,u.y*(2.2+k*.9)+t*(3.4+k*.9));e.y+=h(vec2(floor(e.x),k))*9.;vec2 ii=floor(e);float o=step(1.-.4*rain,h(ii+k*5.));float l=smoothstep(.5,.0,abs(fract(e.x)-.5)*5.)*smoothstep(0.,.35,fract(e.y))*smoothstep(1.,.65,fract(e.y));c+=vec3(.75,.85,.95)*l*o*(.17-k*.04);}}
if(snow>.01){for(int i=0;i<5;i++){float k=float(i);float sz=7.+k*5.;vec2 e=q*sz+vec2(t*(.12+.05*k)*slant+sin(t*.5+k*2.)*.3,t*(.95-.04*k));vec2 ii=floor(e);vec2 ff=fract(e)-.5-(vec2(h(ii+k),h(ii+k+4.))-.5)*.6;float s=.04+.05*h(ii+k*3.);c+=vec3(.85,.9,.95)*smoothstep(s,s*.25,length(ff))*step(1.-.62*snow,h(ii+k*9.))*(.7-k*.1)*mix(mix(.25,1.,smoothstep(.2,.6,u.x)),.7,ph);}}
c+=fl*vec3(.5,.55,.7)*(.35+.65*smoothstep(.25,.9,u.y))*exp(-abs(u.x-.72)*1.4);
c+=vec3(.8,.88,1.)*pow(max(0.,nr.y*1.3+nr.x*.5),2.)*.5;c*=1.-clamp(w0,0.,1.)*smoothstep(0.,.5,-nr.y)*.3;
// keep the side where the text sits calm and dark enough to read
float sm=mix(mix(.56,1.,smoothstep(.05,.62,u.x)),mix(1.,.62,smoothstep(.3,.66,u.y)),ph);c*=sm;c*=mix(.5,1.,smoothstep(0.,.34,u.y));c*=mix(1.,.8,smoothstep(.86,1.,u.y));
c+=(h(gl_FragCoord.xy+fract(t))-.5)*.022;gl_FragColor=vec4(c,1.);}`;

  // hour (for a 7:05 sunrise and a 5:00 sunset), sky top, sky middle, horizon, sunlight, cloud light
  const DAY = [
    [0, '#081024', '#15244a', '#31456f', '#000000', '#4a5a82'], [5.4, '#0a1430', '#1c2c58', '#414a72', '#000000', '#525d84'],
    [6.7, '#1c2d52', '#4d5678', '#d08a6a', '#c9683a', '#c99a8e'], [7.6, '#2f5688', '#7590b0', '#eec39a', '#ffb070', '#ffe0c4'],
    [9.5, '#2a64a6', '#5b92c6', '#c3d8e6', '#fff0d0', '#ffffff'], [14, '#2a64a6', '#5b92c6', '#c3d8e6', '#fff0d0', '#ffffff'],
    [15.7, '#305c92', '#7690ac', '#efcfa2', '#ffc27a', '#ffe9cf'], [16.8, '#2b3f68', '#77637c', '#f09c62', '#ff8238', '#ffb68c'],
    [17.6, '#1a2648', '#4c4264', '#c06e58', '#8a3418', '#b9808a'], [19, '#0a1330', '#1b2a54', '#3b4670', '#000000', '#505c84'],
    [24, '#081024', '#15244a', '#31456f', '#000000', '#4a5a82']
  ];
  const GREY = { rain: ['#39444f', '#5d6a75', '#94a0a8', '#a9b3ba'], storm: ['#161b22', '#2c343d', '#5a656e', '#717c86'], fog: ['#5c6972', '#6d7981', '#98a3a9', '#a9b2b6'], snow: ['#56636f', '#7c8994', '#b7c1c8', '#d3dade'], haze: ['#57686f', '#8d8b7c', '#c0ab86', '#d8c7a4'] };
  const rgb = (value) => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255);
  const mix = (a, b, amount) => a.map((value, index) => value + (b[index] - value) * amount);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const NIGHT = rgb('#0a1226');
  const TABLE = DAY.map((row) => [row[0], ...row.slice(1).map(rgb)]);
  const GREYS = Object.fromEntries(Object.entries(GREY).map(([key, value]) => [key, value.map(rgb)]));

  // Shifts an hour so the colour table's sunrise and sunset fall on this city's own.
  function tableHour(hour, sunrise, sunset) {
    if (hour < sunrise) return hour / sunrise * 7.08;
    if (hour < sunset) return 7.08 + (hour - sunrise) / (sunset - sunrise) * 9.94;
    return 17.02 + (hour - sunset) / (24 - sunset) * 6.98;
  }
  function tableColour(column, hour) {
    for (let row = 1; row < TABLE.length; row += 1) {
      if (hour <= TABLE[row][0]) return mix(TABLE[row - 1][column], TABLE[row][column], (hour - TABLE[row - 1][0]) / (TABLE[row][0] - TABLE[row - 1][0]));
    }
    return TABLE[0][column];
  }
  // 0 new, 0.5 full, from a known new moon (6 January 2000, 18:14 UTC).
  const moonPhase = (date) => ((((date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 / 29.530588853) % 1) + 1) % 1;

  function build(weather) {
    const phone = canvas.clientWidth < 700;
    const { code = 1, cloud = 30, wind = 8, sunrise = 7, sunset = 17, elevation = 300 } = weather;
    const hour = ((weather.hour % 24) + 24) % 24;
    const at = tableHour(hour, sunrise, sunset);
    const progress = (hour - sunrise) / (sunset - sunrise);
    const storm = code >= 95, snow = [68, 69, 71, 73, 75, 77, 85, 86].includes(code), fog = code >= 44 && code <= 48;
    const wet = !snow && code >= 51 && !storm;
    const amount = { 51: .28, 53: .4, 55: .55, 56: .4, 57: .55, 61: .5, 63: .78, 65: 1, 66: .5, 67: .8, 68: .4, 69: .6, 80: .5, 81: .75, 82: 1, 95: .55, 96: .75, 97: .9, 99: 1 }[code] || 0;
    const night = clamp(hour < 12 ? (sunrise - .4 - hour) * 1.2 : (hour - sunset - .35) * 1.2, 0, 1);
    let colours = [1, 2, 3, 4, 5].map((column) => tableColour(column, at));
    let grey = null, share = 0;
    if (storm) { grey = GREYS.storm; share = code === 95 ? .82 : 1; }
    else if (fog) { grey = GREYS.fog; share = code === 44 ? .55 : 1; }
    else if (snow) { grey = GREYS.snow; share = .95; }
    else if (wet) { grey = GREYS.rain; share = .55 + amount * .45; }
    else if (weather.haze) { grey = GREYS.haze; share = .6 - night * .3; }
    else if (code === 3) { grey = GREYS.rain; share = .42; }
    if (grey) {
      const target = [grey[0], grey[1], grey[2], [0, 0, 0], grey[3]].map((value, index) => index === 3 ? value : mix(value, NIGHT, night * .74));
      colours = colours.map((value, index) => mix(value, target[index], share));
    }
    const phase = moonPhase(weather.date || new Date());
    const moonHour = ((hour - sunrise - phase * 24.4) % 24 + 24) % 24 / 12;
    const up = progress > -.05 && progress < 1.05;
    return {
      sun: [phone ? .42 + progress * .46 : .34 + progress * .52, .27 + Math.sin(Math.PI * clamp(progress, -.08, 1.08)) * (phone ? .3 : .5)],
      moon: night > 0 && moonHour < 1 ? [phone ? .3 + moonHour * .5 : .5 + moonHour * .38, .36 + Math.sin(Math.PI * moonHour) * (phone ? .36 : .44), phase] : [.7, .7, -1],
      cov: storm ? .8 : wet ? .72 + amount * .1 : snow ? .78 : fog ? .5 : code === 3 ? .74 : .45 + clamp(cloud, 0, 100) / 100 * .2,
      dk: up ? clamp(share * 1.25, 0, 1) : 1, rain: wet || storm ? amount : 0, wet: wet || storm ? .25 + amount * .75 : 0, snow: snow ? (amount || { 71: .4, 73: .65, 75: 1, 85: .6, 86: 1 }[code] || .5) : 0,
      fog: fog ? { 44: .5, 45: .8, 46: 1, 47: 1, 48: .9 }[code] : weather.haze ? .35 - night * .2 : 0, storm: storm ? 1 : 0, star: night * (1 - share * .95) * (1 - clamp(cloud, 0, 100) / 220),
      rid: clamp((elevation - 180) / 420, .08, 1.15), slant: clamp(wind / 12, .3, 3), drift: .008 + clamp(wind, 0, 60) * .0009,
      s0: colours[0], s1: colours[1], s2: colours[2], sc: colours[3], cl: colours[4]
    };
  }

  const gl = canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return;
  const chip = gl.getExtension('WEBGL_debug_renderer_info');
  if (chip && /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gl.getParameter(chip.UNMASKED_RENDERER_WEBGL))) { gl.getExtension('WEBGL_lose_context')?.loseContext(); return; }
  const shader = (type, source) => { const item = gl.createShader(type); gl.shaderSource(item, source); gl.compileShader(item); return item; };
  let uniforms = {};
  // Compiling the sky's shader can take seconds (notably on Windows). Where the browser can do it in the background,
  // wait for it without blocking the page; asking for the link status any earlier would block until it is done.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  function start(done) {
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT)); gl.linkProgram(program);
    const finish = () => { if (!gl.isContextLost() && use(program)) done(); };
    if (!parallel) { finish(); return; }
    const wait = () => (gl.isContextLost() ? null : gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) ? finish() : setTimeout(wait, 60));
    wait();
  }
  function use(program) {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    uniforms = {};
    ['res', 'sun', 'moon', 't', 'ct', 'cov', 'dk', 'rain', 'snow', 'wet', 'fog', 'fl', 'star', 'rid', 'ph', 'slant', 'mr', 's0', 's1', 's2', 'sc', 'cl'].forEach((name) => { uniforms[name] = gl.getUniformLocation(program, name); });
    return true;
  }
  let ready = false;

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let weather = { hour: new Date().getHours() + new Date().getMinutes() / 60, code: 1, cloud: 30 };
  let target = build(weather), current = null, snap = true;
  let frame = 0, last = 0, time = 40, cloudTime = 3, scale = .7, slow = 0, seen = 0, drawn = '';

  const visible = () => !document.hidden && !document.body.classList.contains('view-maps') && window.scrollY < window.innerHeight;
  function schedule() { if (ready && !frame && visible()) frame = requestAnimationFrame(draw); }

  function draw(now) {
    frame = 0;
    if (!visible()) { last = 0; return; }
    const gap = now - last;
    if (last && gap < 30) { schedule(); return; }
    const step = last ? Math.min(.1, gap / 1000) : .033;
    // Several slow frames in a row: draw fewer pixels.
    if (last && gap < 400) { seen += 1; if (gap > 55) slow += 1; if (seen >= 24) { if (slow > 12 && scale > .28) scale *= .75; seen = 0; slow = 0; } }
    last = now;
    if (!current || snap || still.matches) { current = JSON.parse(JSON.stringify(target)); snap = false; }
    else {
      const ease = 1 - Math.exp(-step * 4.2);
      Object.keys(target).forEach((name) => {
        if (name === 'moon' && (target.moon[2] < 0 || current.moon[2] < 0)) current.moon = target.moon.slice();
        else current[name] = Array.isArray(target[name]) ? mix(current[name], target[name], ease) : current[name] + (target[name] - current[name]) * ease;
      });
    }
    if (!still.matches) { time += step; cloudTime += step * current.drift; }
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const share = Math.min(scale * Math.min(window.devicePixelRatio || 1, 1.6), Math.sqrt(760000 / Math.max(1, width * height)));
    const pixelWidth = Math.max(2, Math.round(width * share)), pixelHeight = Math.max(2, Math.round(height * share));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; drawn = ''; }
    // With reduced motion the sky is one still picture, redrawn only when the weather or the size changes.
    if (still.matches) { const key = JSON.stringify(target) + pixelWidth; if (key === drawn) return; drawn = key; }
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    const beat = time % 7.3;
    const flash = still.matches || !target.storm ? 0 : Math.max(0, beat < .09 ? 1 - beat * 5 : beat > .18 && beat < .34 ? 1 - (beat - .18) * 5 : 0) * .8;
    gl.uniform2f(uniforms.res, pixelWidth, pixelHeight);
    gl.uniform2f(uniforms.sun, current.sun[0], current.sun[1]);
    gl.uniform3f(uniforms.moon, current.moon[0], current.moon[1], current.moon[2]);
    gl.uniform1f(uniforms.t, time); gl.uniform1f(uniforms.ct, cloudTime); gl.uniform1f(uniforms.fl, flash);
    gl.uniform1f(uniforms.ph, width < 700 ? 1 : 0); gl.uniform1f(uniforms.mr, width < 700 ? .03 : .042);
    ['cov', 'dk', 'rain', 'snow', 'wet', 'fog', 'star', 'rid', 'slant'].forEach((name) => gl.uniform1f(uniforms[name], current[name]));
    ['s0', 's1', 's2', 'sc', 'cl'].forEach((name) => gl.uniform3f(uniforms[name], ...current[name]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.classList.add('is-ready');
    if (!still.matches) schedule();
  }

  document.addEventListener('atmos:sky', (event) => { weather = event.detail; target = build(weather); schedule(); });
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); canvas.classList.remove('is-ready'); cancelAnimationFrame(frame); frame = 0; });
  canvas.addEventListener('webglcontextrestored', () => { drawn = ''; if (ready) start(schedule); });
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', () => { target = build(weather); schedule(); }, { passive: true });
  window.addEventListener('hashchange', () => setTimeout(schedule));
  still.addEventListener('change', schedule);
  const begin = () => start(() => { ready = true; schedule(); });
  const quiet = () => ('requestIdleCallback' in window ? requestIdleCallback(begin, { timeout: 2500 }) : setTimeout(begin, 400));
  if (document.readyState === 'complete') quiet(); else window.addEventListener('load', quiet, { once: true });
})();
