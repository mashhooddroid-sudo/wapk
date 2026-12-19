// Writes the generated pages into a built copy of the site (deploy.ps1 runs it on its dist folder):
//   weather/<slug>.html      the full app, opened on that city, with its own title, description and climate section
//   weather.html             every city, by province
//   ur/weather/<slug>.html   the same city in Urdu: today, the next 7 days (urdu.js) and its climate
//   ur/weather.html          every city, in Urdu
//   outlook.html             the app opened on the 7-day outlook (site-worker.js writes the latest outlook into it)
//   ur/outlook.html          the same, in Urdu
//   sitemap.xml              every page
// and fills index.html's <!--city-head--> with the site's structured data. City data: pipeline/cities.json
// (from build_cities.py), Urdu names: pipeline/urdu-names.json.   node pipeline/city-pages.mjs <dist folder>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://weatherpk.com';
const dist = process.argv[2];
if (!dist) throw new Error('usage: node city-pages.mjs <dist folder>');
const here = dirname(fileURLToPath(import.meta.url));
const load = (name) => JSON.parse(readFileSync(join(here, name), 'utf8'));
const cities = load('cities.json');
// Where PMD has a station for the city (build_pmd_normals.mjs), its official averages replace the modelled ones.
const official = load('pmd-normals.json');
for (const city of cities) if (official[city.slug]) Object.assign(city, { months: official[city.slug].months, official: official[city.slug] });
const URDU = load('urdu-names.json');
for (const city of cities) {
  city.ur = URDU.cities[city.name];
  if (!city.ur) throw new Error(`no Urdu name for ${city.name} in urdu-names.json`);
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_UR = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
const PROVINCES = ['Islamabad Capital Territory', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan', 'Gilgit-Baltistan', 'Azad Kashmir'];

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const place = (city) => (city.province === 'Islamabad Capital Territory' ? 'the Islamabad Capital Territory' : city.province);
const km = (a, b) => {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  return 12742 * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2));
};
const nearest = (city, count) => cities.filter((other) => other !== city).sort((a, b) => km(city, a) - km(city, b)).slice(0, count);
function replaceOnce(html, from, to) {
  const at = html.indexOf(from);
  if (at < 0 || html.indexOf(from, at + 1) >= 0) throw new Error(`expected exactly one of: ${from.slice(0, 80)}`);
  return html.slice(0, at) + to + html.slice(at + from.length);
}
function setMeta(html, { title, description, url }) {
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = html.replace(/(<meta name="description" content=")[^"]*/, `$1${esc(description)}`);
  html = html.replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`);
  html = html.replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(description)}`);
  html = html.replace(/(<meta property="og:url" content=")[^"]*/, `$1${url}`);
  return html.replace(/(<link rel="canonical" href=")[^"]*/, `$1${url}`);
}
// The English and Urdu versions of a page point at each other, so search engines show each reader the right one.
const alternates = (enPath, urPath) => [
  `<link rel="alternate" hreflang="en" href="${SITE}${enPath}">`,
  `<link rel="alternate" hreflang="ur" href="${SITE}${urPath}">`,
  `<link rel="alternate" hreflang="x-default" href="${SITE}${enPath}">`,
].join('\n  ');
const breadcrumbs = (items) => `<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })) })}</script>`;

// The months a test holds for: null, 'all', or [first, last] (a run that wraps past December counts as one run).
function span(months, test) {
  const on = months.map(test);
  if (!on.some(Boolean)) return null;
  if (on.every(Boolean)) return 'all';
  const start = on.findIndex((value, index) => value && !on[(index + 11) % 12]);
  let end = start;
  while (on[(end + 1) % 12]) end = (end + 1) % 12;
  return [start, end];
}
const during = (run, names, from, single) => (run[0] === run[1] ? single(names[run[0]]) : from(names[run[0]], names[run[1]]));

function facts(city) {
  const { months } = city;
  const hottest = months.reduce((best, m, i) => (m.high > months[best].high ? i : best), 0);
  const coolest = months.reduce((best, m, i) => (m.low < months[best].low ? i : best), 0);
  const wettest = months.reduce((best, m, i) => (m.rain > months[best].rain ? i : best), 0);
  const total = months.reduce((sum, m) => sum + m.rain, 0);
  const share = (list) => list.reduce((sum, i) => sum + months[i].rain, 0) / Math.max(total, 1);
  const rain = total < 150 ? 'dry' : share([6, 7, 8]) >= 0.5 ? 'monsoon' : share([11, 0, 1, 2, 3]) >= 0.5 ? 'winter' : 'spread';
  const rounded = (total >= 300 ? Math.round(total / 50) * 50 : Math.round(total / 10) * 10).toLocaleString('en');
  const snow = city.elevation >= 2000 ? 'common' : city.elevation >= 1400 ? 'possible' : null;
  return { hottest, coolest, wettest, rain, rounded, snow, hot: span(months, (m) => m.high >= 40), frost: span(months, (m) => m.low <= 0) };
}

function story(city) {
  const { months, name } = city;
  const f = facts(city);
  const lines = [
    `${name} is in ${place(city)}, about ${city.elevation.toLocaleString('en')} m above sea level.`,
    `${MONTHS[f.hottest]} is usually the hottest month, with average highs of ${months[f.hottest].high}°C, and ${MONTHS[f.coolest]} the coldest, with average lows of ${months[f.coolest].low}°C.`,
    {
      dry: `It is a dry place: only about ${f.rounded} mm of rain falls in a typical year.`,
      monsoon: `About ${f.rounded} mm of rain falls in a typical year, most of it in the monsoon from July to September.`,
      winter: `About ${f.rounded} mm of rain falls in a typical year, mostly from December to April, when western weather systems bring rain${months[f.coolest].low <= 0 ? ' and snow' : ''}.`,
      spread: `About ${f.rounded} mm of rain falls in a typical year, spread through the seasons, with the most in ${MONTHS[f.wettest]}.`,
    }[f.rain],
  ];
  if (f.hot) lines.push(f.hot === 'all' ? 'Average highs stay at 40°C or more all year.'
    : `Average highs reach 40°C or more ${during(f.hot, MONTHS, (a, b) => `from ${a} to ${b}`, (a) => `in ${a}`)}.`);
  if (f.frost) lines.push(`Nights are usually below freezing ${f.frost === 'all' ? 'all year' : during(f.frost, MONTHS, (a, b) => `from ${a} to ${b}`, (a) => `in ${a}`)}${f.snow === 'common' ? ', and snow is common in winter' : f.snow === 'possible' ? ', and snow is possible' : ''}.`);
  return lines.join(' ');
}

function storyUrdu(city) {
  const { months } = city;
  const f = facts(city);
  const province = URDU.provinces[city.province];
  const lines = [
    `${city.ur} ${province} میں واقع ہے اور سطح سمندر سے تقریباً ${city.elevation.toLocaleString('en')} میٹر بلند ہے۔`,
    `عام طور پر ${MONTHS_UR[f.hottest]} سب سے گرم مہینہ ہوتا ہے، جب دن کا اوسط زیادہ سے زیادہ درجہ حرارت \u2066${months[f.hottest].high}°C\u2069 رہتا ہے، اور ${MONTHS_UR[f.coolest]} سب سے سرد، جب رات کا اوسط کم سے کم درجہ حرارت \u2066${months[f.coolest].low}°C\u2069 رہتا ہے۔`,
    {
      dry: `یہ ایک خشک علاقہ ہے: ایک عام سال میں صرف تقریباً ${f.rounded} ملی میٹر بارش ہوتی ہے۔`,
      monsoon: `ایک عام سال میں تقریباً ${f.rounded} ملی میٹر بارش ہوتی ہے، جس کا بڑا حصہ جولائی سے ستمبر تک مون سون میں برستا ہے۔`,
      winter: `ایک عام سال میں تقریباً ${f.rounded} ملی میٹر بارش ہوتی ہے، زیادہ تر دسمبر سے اپریل تک، جب مغربی ہواؤں کے سلسلے بارش${months[f.coolest].low <= 0 ? ' اور برف باری' : ''} لاتے ہیں۔`,
      spread: `ایک عام سال میں تقریباً ${f.rounded} ملی میٹر بارش ہوتی ہے جو مختلف موسموں میں بٹی ہوتی ہے، اور سب سے زیادہ بارش ${MONTHS_UR[f.wettest]} میں ہوتی ہے۔`,
    }[f.rain],
  ];
  if (f.hot) lines.push(f.hot === 'all' ? 'یہاں سارا سال دن کا اوسط درجہ حرارت \u206640°C\u2069 یا اس سے زیادہ رہتا ہے۔'
    : `${during(f.hot, MONTHS_UR, (a, b) => `${a} سے ${b} تک`, (a) => `${a} میں`)} دن کا اوسط درجہ حرارت \u206640°C\u2069 یا اس سے زیادہ ہو جاتا ہے۔`);
  if (f.frost) lines.push(`${f.frost === 'all' ? 'سارا سال' : during(f.frost, MONTHS_UR, (a, b) => `${a} سے ${b} تک`, (a) => `${a} میں`)} راتوں کا درجہ حرارت عموماً نقطۂ انجماد سے نیچے رہتا ہے${f.snow === 'common' ? '، اور سردیوں میں برف باری عام ہے' : f.snow === 'possible' ? '، اور برف باری بھی ہو سکتی ہے' : ''}۔`);
  return lines.join(' ');
}

function climateNote(city) {
  if (!city.official) return "Approximate averages for 2001 to 2025, adjusted for the city's height.";
  const { station, period } = city.official;
  const when = period ? `for ${period.replace('–', ' to ')}` : 'over many years';
  const where = station === city.name ? `at its ${station} weather station` : `at the ${station} weather station`;
  return `Official averages from the Pakistan Meteorological Department ${when}, measured ${where}.`;
}
function climateNoteUrdu(city) {
  if (!city.official) return '2001 سے 2025 تک کے تخمینی اوسط، شہر کی بلندی کے مطابق۔';
  const period = city.official.period ? ` (${city.official.period.replace('–', ' تا ')})` : '';
  return `پاکستان محکمہ موسمیات کے سرکاری اوسط${period}، قریبی موسمی اسٹیشن کی پیمائش۔`;
}

function climateSection(city) {
  const rows = city.months.map((m, i) => `<tr><th scope="row">${MONTHS[i]}</th><td>${m.high}°</td><td>${m.low}°</td><td>${m.rain} mm</td></tr>`).join('');
  return `<section id="climateSection" class="climate" aria-labelledby="climateHeading">
          <div class="section-head"><div><h2 id="climateHeading">${esc(city.name)} climate</h2><p>What the weather is usually like, month by month.</p></div></div>
          <p class="climate-story">${esc(story(city))}</p>
          <div class="climate-table-wrap"><table class="climate-table"><caption>Average weather in ${esc(city.name)} by month</caption><thead><tr><th scope="col">Month</th><th scope="col">High</th><th scope="col">Low</th><th scope="col">Rain</th></tr></thead><tbody>${rows}</tbody></table></div>
          <p class="climate-note">${esc(climateNote(city))} High and low are the average daytime high and night-time low; rain is the month's total.</p>
          <p class="climate-urdu"><a href="/ur/weather/${city.slug}" lang="ur" dir="rtl" hreflang="ur">${esc(city.ur)} کا موسم اردو میں</a></p>
          <nav class="climate-nearby" aria-labelledby="nearbyHeading"><h3 id="nearbyHeading">Weather in nearby cities</h3><div>${nearest(city, 8).map((other) => `<a href="/weather/${other.slug}">${esc(other.name)}</a>`).join('')}<a href="/weather">All cities</a></div></nav>
        </section>`;
}

const index = readFileSync(join(dist, 'index.html'), 'utf8');
const about = readFileSync(join(dist, 'about.html'), 'utf8');
const organization = { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'WeatherPK', url: `${SITE}/`, logo: `${SITE}/icon-512.png`, email: 'info@weatherpk.com' };
const website = { '@type': 'WebSite', '@id': `${SITE}/#website`, name: 'WeatherPK', url: `${SITE}/`, inLanguage: 'en', publisher: { '@id': `${SITE}/#organization` } };
writeFileSync(join(dist, 'index.html'), replaceOnce(index, '<!--city-head-->', `<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': [organization, website] })}</script>`));

// English city pages.
mkdirSync(join(dist, 'weather'), { recursive: true });
for (const city of cities) {
  const url = `${SITE}/weather/${city.slug}`;
  const region = `${city.province}, Pakistan`;
  let html = setMeta(index, {
    title: `${city.name} Weather Today: Hourly and 7-Day Forecast | WeatherPK`,
    description: `${city.name} weather now: current temperature, hourly and 7-day forecast, rain radar, lightning, air quality and climate for ${city.name}, ${city.province}.`,
    url,
  });
  const appCity = { name: city.name, latitude: city.lat, longitude: city.lon, admin1: city.province, country: 'Pakistan' };
  html = replaceOnce(html, '<!--city-head-->', [
    `<script>window.WEATHERPK_CITY=${json(appCity)};</script>`,
    alternates(`/weather/${city.slug}`, `/ur/weather/${city.slug}`),
    breadcrumbs([['WeatherPK', '/'], ['Cities', '/weather'], [`${city.name} weather`, `/weather/${city.slug}`]]),
  ].join('\n  '));
  html = replaceOnce(html, '<h1 id="placeName">Islamabad</h1>', `<h1 id="placeName">${esc(city.name)}</h1>`);
  html = replaceOnce(html, '<span id="placeRegion">Pakistan</span>', `<span id="placeRegion">${esc(region)}</span>`);
  html = replaceOnce(html, '<!--city-climate-->', climateSection(city));
  writeFileSync(join(dist, 'weather', `${city.slug}.html`), html);
}

// The list of cities, in the about page's layout.
const groups = PROVINCES.map((province) => {
  const list = cities.filter((city) => city.province === province).sort((a, b) => a.name.localeCompare(b.name));
  return list.length ? `<h2>${esc(province)}</h2>\n    <ul class="city-index">${list.map((city) => `<li><a href="/weather/${city.slug}">${esc(city.name)}</a></li>`).join('')}</ul>` : '';
}).join('\n    ');
let hub = setMeta(about, { title: 'Weather in Pakistan\'s cities | WeatherPK', description: `Forecasts, current weather and climate for ${cities.length} cities and towns across Pakistan, from Karachi to Skardu.`, url: `${SITE}/weather` });
hub = replaceOnce(hub, '<link rel="stylesheet" href="/styles.css', `${alternates('/weather', '/ur/weather')}\n  <link rel="stylesheet" href="/styles.css`);
hub = hub.replace(/<main id="content" class="info-content">[\s\S]*<\/main>/, `<main id="content" class="info-content">
    <h1>Weather in Pakistan's cities</h1>
    <p class="info-lead">Choose a city for its current weather, the next 24 hours, the week ahead and its climate through the year. You can also <a href="/">search any place</a>, or read this list <a href="/ur/weather" lang="ur" hreflang="ur">اردو میں</a>.</p>
    ${groups}
  </main>`);
writeFileSync(join(dist, 'weather.html'), hub);

// Urdu pages: the about page's frame, right to left, with an Urdu header, footer and font.
const URDU_FONT = 'https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu:wght@400;600;700&display=swap';
const urduFooter = `<footer class="site-footer ur-footer">
    <nav aria-label="روابط"><a href="/ur/weather">پاکستان کے شہر</a><a href="/ur/outlook">7 روزہ موسمی جائزہ</a><a href="/">مکمل موسم اور نقشہ (انگریزی)</a><a href="/about">ہمارے بارے میں</a><a href="/privacy">پرائیویسی پالیسی</a></nav>
    <p class="site-footer-notice">WeatherPK ایک آزاد ادارہ ہے، سرکاری انتباہی سروس نہیں۔ سرکاری انتباہات کے لیے <a href="https://weather.gov.pk/" target="_blank" rel="noopener noreferrer">پاکستان محکمہ موسمیات</a> اور اپنی مقامی ڈیزاسٹر مینجمنٹ اتھارٹی سے رجوع کریں۔</p>
    <p class="site-footer-legal" dir="ltr">© 2026 WeatherPK. All rights reserved.</p>
  </footer>`;
function urduPage({ title, description, path, enPath, head = '', main, scripts = '' }) {
  let html = setMeta(about, { title, description, url: `${SITE}${path}` });
  html = replaceOnce(html, '<html lang="en"', '<html lang="ur" dir="rtl"');
  html = replaceOnce(html, '<link rel="stylesheet" href="/styles.css', [
    alternates(enPath, path),
    `<link href="${URDU_FONT}" rel="stylesheet">`,
    head,
    '<link rel="stylesheet" href="/styles.css',
  ].filter(Boolean).join('\n  '));
  html = replaceOnce(html, '<body class="info-page">', '<body class="info-page ur-page">');
  html = replaceOnce(html, '<a class="skip-link" href="#content">Skip to content</a>', '<a class="skip-link" href="#content">مواد پر جائیں</a>');
  html = replaceOnce(html, 'aria-label="WeatherPK, home">', 'aria-label="WeatherPK، ہوم" dir="ltr">');
  html = replaceOnce(html, '<a class="info-back" href="/">Open the forecast</a>', `<a class="info-back" href="${enPath}" lang="en" hreflang="en">English</a>`);
  html = html.replace(/<main id="content" class="info-content">[\s\S]*<\/main>/, `<main id="content" class="info-content ur-content">\n${main}\n  </main>`);
  html = html.replace(/<footer class="site-footer">[\s\S]*<\/footer>/, urduFooter);
  return html.replace('</body>', `${scripts}</body>`);
}

mkdirSync(join(dist, 'ur', 'weather'), { recursive: true });
for (const city of cities) {
  const province = URDU.provinces[city.province];
  const rows = city.months.map((m, i) => `<tr><th scope="row">${MONTHS_UR[i]}</th><td>${m.high}°</td><td>${m.low}°</td><td>${m.rain} <span>ملی میٹر</span></td></tr>`).join('');
  const nearby = nearest(city, 8).map((other) => `<a href="/ur/weather/${other.slug}">${esc(other.ur)}</a>`).join('');
  const appCity = { name: city.ur, latitude: city.lat, longitude: city.lon };
  const main = `    <p class="ur-crumbs"><a href="/ur/weather">پاکستان کے شہر</a> <span aria-hidden="true">‹</span> ${esc(province)}</p>
    <h1>${esc(city.ur)} کا موسم</h1>
    <section id="urNow" class="card ur-now" aria-live="polite" aria-label="اس وقت کا موسم"><p class="ur-loading">موسم لوڈ ہو رہا ہے…</p></section>
    <section class="ur-week" aria-labelledby="urWeekHeading">
      <h2 id="urWeekHeading">اگلے 7 دن کا موسم</h2>
      <ol id="urWeek" class="card ur-days"></ol>
      <p class="ur-more"><a href="/weather/${city.slug}" hreflang="en">گھنٹہ وار پیش گوئی، ریڈار، آسمانی بجلی اور فضائی معیار (انگریزی میں)</a></p>
    </section>
    <aside class="ad-slot" data-slot="home-bottom" aria-label="اشتہار" hidden></aside>
    <section aria-labelledby="urClimateHeading">
      <h2 id="urClimateHeading">${esc(city.ur)} کی آب و ہوا</h2>
      <p>${esc(storyUrdu(city))}</p>
      <div class="ur-table-wrap"><table class="ur-table"><caption>${esc(city.ur)} کا ماہانہ اوسط موسم</caption><thead><tr><th scope="col">مہینہ</th><th scope="col">دن</th><th scope="col">رات</th><th scope="col">بارش</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="ur-note">${esc(climateNoteUrdu(city))} دن اور رات کے کالم دن کا اوسط زیادہ سے زیادہ اور رات کا اوسط کم سے کم درجہ حرارت ہیں، اور بارش پورے مہینے کا مجموعہ۔</p>
    </section>
    <p class="ur-outlook-link"><a href="/ur/outlook">پاکستان بھر کا 7 روزہ موسمی جائزہ: بارش، برف باری اور درجہ حرارت</a></p>
    <nav class="ur-nearby" aria-labelledby="urNearbyHeading"><h2 id="urNearbyHeading">قریبی شہروں کا موسم</h2><div>${nearby}<a href="/ur/weather">تمام شہر</a></div></nav>`;
  writeFileSync(join(dist, 'ur', 'weather', `${city.slug}.html`), urduPage({
    title: `${city.ur} کا موسم: آج اور اگلے 7 دن کی پیش گوئی | WeatherPK`,
    description: `${city.ur} کا آج کا موسم، درجہ حرارت، بارش اور اگلے 7 دن کی موسمی پیش گوئی، اور ${city.ur} کی ماہانہ آب و ہوا۔`,
    path: `/ur/weather/${city.slug}`,
    enPath: `/weather/${city.slug}`,
    head: [`<script>window.WEATHERPK_CITY=${json(appCity)};</script>`,
      breadcrumbs([['WeatherPK', '/'], ['شہر', '/ur/weather'], [`${city.ur} کا موسم`, `/ur/weather/${city.slug}`]])].join('\n  '),
    main,
    scripts: '<script src="/icons.js?v=20261218-1"></script>\n<script src="/urdu.js?v=20261219-2"></script>\n<script src="/ads.js?v=20261219-2"></script>\n',
  }));
}
const groupsUrdu = PROVINCES.map((province) => {
  const list = cities.filter((city) => city.province === province).sort((a, b) => a.ur.localeCompare(b.ur, 'ur'));
  return `<h2>${esc(URDU.provinces[province])}</h2>\n    <ul class="city-index">${list.map((city) => `<li><a href="/ur/weather/${city.slug}">${esc(city.ur)}</a></li>`).join('')}</ul>`;
}).join('\n    ');
writeFileSync(join(dist, 'ur', 'weather.html'), urduPage({
  title: 'پاکستان کے شہروں کا موسم | WeatherPK',
  description: `پاکستان کے ${cities.length} شہروں اور قصبوں کا آج کا موسم، اگلے 7 دن کی پیش گوئی اور آب و ہوا، کراچی سے سکردو تک۔`,
  path: '/ur/weather',
  enPath: '/weather',
  main: `    <h1>پاکستان کے شہروں کا موسم</h1>
    <p class="info-lead">اپنے شہر کا انتخاب کریں: آج کا موسم، اگلے 7 دن کی پیش گوئی اور سال بھر کی آب و ہوا۔ <a href="/ur/outlook">پاکستان بھر کا 7 روزہ موسمی جائزہ</a> بھی دیکھیں۔</p>
    ${groupsUrdu}`,
}));

// The outlook pages: the app, opened on its Outlook view. site-worker.js writes the latest outlook into #outlookBody.
function outlookPage({ lang, title, description, path, heading, intro }) {
  let html = setMeta(index, { title, description, url: `${SITE}${path}` });
  html = replaceOnce(html, '<!--city-head-->', [
    `<script>window.WEATHERPK_VIEW='outlookView';window.WEATHERPK_OUTLOOK_LANG='${lang}';</script>`,
    alternates('/outlook', '/ur/outlook'),
    lang === 'ur' ? `<link href="${URDU_FONT}" rel="stylesheet">` : '',
    breadcrumbs([['WeatherPK', '/'], [heading, path]]),
  ].filter(Boolean).join('\n  '));
  // Shown from the start, so the outlook is what loads and what a search engine reads.
  html = replaceOnce(html, '<main id="overview" class="home">', '<main id="overview" class="home" hidden>');
  html = replaceOnce(html, 'aria-labelledby="outlookHeading" hidden>', 'aria-labelledby="outlookHeading">');
  const headingPattern = /(<h1 id="outlookHeading" tabindex="-1")>[^<]*<\/h1><p class="radar-intro">[^<]*<\/p>/;
  if (!headingPattern.test(html)) throw new Error('outlook heading not found in index.html');
  html = html.replace(headingPattern, () => `<h1 id="outlookHeading" tabindex="-1"${lang === 'ur' ? ' lang="ur" dir="rtl"' : ''}>${esc(heading)}</h1><p class="radar-intro"${lang === 'ur' ? ' lang="ur" dir="rtl"' : ''}>${esc(intro)}</p>`);
  return replaceOnce(html, '<div id="outlookBody" class="outlook-body" aria-live="polite">', `<div id="outlookBody" class="outlook-body" aria-live="polite" data-lang="${lang}">`);
}
writeFileSync(join(dist, 'outlook.html'), outlookPage({
  lang: 'en',
  title: 'Pakistan Weather Outlook: 7-Day Forecast by Region | WeatherPK',
  description: 'The week ahead across Pakistan, region by region: rain, thunderstorms, snow and the snowline, fog and temperatures.',
  path: '/outlook',
  heading: 'Pakistan weather outlook',
  intro: "The week ahead, region by region: rain, storms, snowline and temperatures from WeatherPK's forecast.",
}));
writeFileSync(join(dist, 'ur', 'outlook.html'), outlookPage({
  lang: 'ur',
  title: 'پاکستان کا 7 روزہ موسمی جائزہ: بارش، برف باری اور درجہ حرارت | WeatherPK',
  description: 'اگلے ہفتے پاکستان بھر کا موسم، علاقہ وار: بارش، گرج چمک، برف باری اور برف کی حد، دھند اور درجہ حرارت۔',
  path: '/ur/outlook',
  heading: 'پاکستان کا ہفتہ وار موسمی جائزہ',
  intro: 'اگلے 7 دن، علاقہ وار: بارش، گرج چمک، برف کی حد اور درجہ حرارت۔',
}));

const pages = ['/', '/outlook', '/ur/outlook', '/weather', '/ur/weather', ...cities.flatMap((city) => [`/weather/${city.slug}`, `/ur/weather/${city.slug}`]), '/about', '/privacy', '/terms'];
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((path) => `  <url><loc>${SITE}${path}</loc></url>`).join('\n')}\n</urlset>\n`);
console.log(`${cities.length} city pages in English and Urdu, the city lists, the outlook pages and a sitemap of ${pages.length} pages`);
