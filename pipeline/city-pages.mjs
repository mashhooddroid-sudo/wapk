// Writes the city pages into a built copy of the site (deploy.ps1 runs it on its dist folder):
//   weather/<slug>.html   the full app, opened on that city, with its own title, description and climate section
//   weather.html          every city, by province
//   sitemap.xml           every page
// and fills index.html's <!--city-head--> with the site's structured data. City data: pipeline/cities.json
// (from build_cities.py).   node pipeline/city-pages.mjs <dist folder>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://weatherpk.com';
const dist = process.argv[2];
if (!dist) throw new Error('usage: node city-pages.mjs <dist folder>');
const cities = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'cities.json'), 'utf8'));
// Where PMD has a station for the city (build_pmd_normals.mjs), its official averages replace the modelled ones.
const official = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pmd-normals.json'), 'utf8'));
for (const city of cities) if (official[city.slug]) Object.assign(city, { months: official[city.slug].months, official: official[city.slug] });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PROVINCES = ['Islamabad Capital Territory', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan', 'Gilgit-Baltistan', 'Azad Kashmir'];

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const place = (city) => (city.province === 'Islamabad Capital Territory' ? 'the Islamabad Capital Territory' : city.province);
const km = (a, b) => {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  return 12742 * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2));
};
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

// The months a test holds for, as "May to August" (a run that wraps past December counts as one run).
function span(months, test) {
  const on = months.map(test);
  if (!on.some(Boolean)) return null;
  if (on.every(Boolean)) return 'all year';
  let start = on.findIndex((value, index) => value && !on[(index + 11) % 12]);
  let end = start;
  while (on[(end + 1) % 12]) end = (end + 1) % 12;
  return start === end ? MONTHS[start] : `${MONTHS[start]} to ${MONTHS[end]}`;
}

function story(city) {
  const { months, name } = city;
  const hottest = months.reduce((best, m, i) => (m.high > months[best].high ? i : best), 0);
  const coolest = months.reduce((best, m, i) => (m.low < months[best].low ? i : best), 0);
  const total = months.reduce((sum, m) => sum + m.rain, 0);
  const share = (list) => list.reduce((sum, i) => sum + months[i].rain, 0) / Math.max(total, 1);
  const wettest = months.reduce((best, m, i) => (m.rain > months[best].rain ? i : best), 0);
  const rounded = (total >= 300 ? Math.round(total / 50) * 50 : Math.round(total / 10) * 10).toLocaleString('en');
  const lines = [
    `${name} is in ${place(city)}, about ${city.elevation.toLocaleString('en')} m above sea level.`,
    `${MONTHS[hottest]} is usually the hottest month, with average highs of ${months[hottest].high}°C, and ${MONTHS[coolest]} the coldest, with average lows of ${months[coolest].low}°C.`,
  ];
  if (total < 150) lines.push(`It is a dry place: only about ${rounded} mm of rain falls in a typical year.`);
  else if (share([6, 7, 8]) >= 0.5) lines.push(`About ${rounded} mm of rain falls in a typical year, most of it in the monsoon from July to September.`);
  else if (share([11, 0, 1, 2, 3]) >= 0.5) lines.push(`About ${rounded} mm of rain falls in a typical year, mostly from December to April, when western weather systems bring rain${months[coolest].low <= 0 ? ' and snow' : ''}.`);
  else lines.push(`About ${rounded} mm of rain falls in a typical year, spread through the seasons, with the most in ${MONTHS[wettest]}.`);
  const hot = span(months, (m) => m.high >= 40);
  if (hot) lines.push(hot === 'all year' ? 'Average highs stay at 40°C or more all year.' : `Average highs reach 40°C or more ${/ to /.test(hot) ? `from ${hot}` : `in ${hot}`}.`);
  const frost = span(months, (m) => m.low <= 0);
  if (frost) lines.push(`Nights are usually below freezing ${/ to /.test(frost) ? `from ${frost}` : `in ${frost}`}${city.elevation >= 2000 ? ', and snow is common in winter' : city.elevation >= 1400 ? ', and snow is possible' : ''}.`);
  return lines.join(' ');
}

function climateNote(city) {
  if (!city.official) return "Approximate averages for 2001 to 2025, adjusted for the city's height.";
  const { station, period } = city.official;
  const when = period ? `for ${period.replace('–', ' to ')}` : 'over many years';
  const where = station === city.name ? `at its ${station} weather station` : `at the ${station} weather station`;
  return `Official averages from the Pakistan Meteorological Department ${when}, measured ${where}.`;
}

function climateSection(city) {
  const rows = city.months.map((m, i) => `<tr><th scope="row">${MONTHS[i]}</th><td>${m.high}°</td><td>${m.low}°</td><td>${m.rain} mm</td></tr>`).join('');
  const nearby = cities.filter((other) => other !== city).sort((a, b) => km(city, a) - km(city, b)).slice(0, 8);
  return `<section id="climateSection" class="climate" aria-labelledby="climateHeading">
          <div class="section-head"><div><h2 id="climateHeading">${esc(city.name)} climate</h2><p>What the weather is usually like, month by month.</p></div></div>
          <p class="climate-story">${esc(story(city))}</p>
          <div class="climate-table-wrap"><table class="climate-table"><caption>Average weather in ${esc(city.name)} by month</caption><thead><tr><th scope="col">Month</th><th scope="col">High</th><th scope="col">Low</th><th scope="col">Rain</th></tr></thead><tbody>${rows}</tbody></table></div>
          <p class="climate-note">${esc(climateNote(city))} High and low are the average daytime high and night-time low; rain is the month's total.</p>
          <nav class="climate-nearby" aria-labelledby="nearbyHeading"><h3 id="nearbyHeading">Weather in nearby cities</h3><div>${nearby.map((other) => `<a href="/weather/${other.slug}">${esc(other.name)}</a>`).join('')}<a href="/weather">All cities</a></div></nav>
        </section>`;
}

const index = readFileSync(join(dist, 'index.html'), 'utf8');
const organization = { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'WeatherPK', url: `${SITE}/`, logo: `${SITE}/icon-512.png`, email: 'info@weatherpk.com' };
const website = { '@type': 'WebSite', '@id': `${SITE}/#website`, name: 'WeatherPK', url: `${SITE}/`, inLanguage: 'en', publisher: { '@id': `${SITE}/#organization` } };
writeFileSync(join(dist, 'index.html'), replaceOnce(index, '<!--city-head-->', `<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': [organization, website] })}</script>`));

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
  const breadcrumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'WeatherPK', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name: 'Cities', item: `${SITE}/weather` },
    { '@type': 'ListItem', position: 3, name: `${city.name} weather`, item: url },
  ] };
  html = replaceOnce(html, '<!--city-head-->', `<script>window.WEATHERPK_CITY=${json(appCity)};</script>\n  <script type="application/ld+json">${json(breadcrumbs)}</script>`);
  html = replaceOnce(html, '<h1 id="placeName">Islamabad</h1>', `<h1 id="placeName">${esc(city.name)}</h1>`);
  html = replaceOnce(html, '<span id="placeRegion">Pakistan</span>', `<span id="placeRegion">${esc(region)}</span>`);
  html = replaceOnce(html, '<!--city-climate-->', climateSection(city));
  writeFileSync(join(dist, 'weather', `${city.slug}.html`), html);
}

// The list of cities, in the about page's layout.
const about = readFileSync(join(dist, 'about.html'), 'utf8');
const groups = PROVINCES.map((province) => {
  const list = cities.filter((city) => city.province === province).sort((a, b) => a.name.localeCompare(b.name));
  return list.length ? `<h2>${esc(province)}</h2>\n    <ul class="city-index">${list.map((city) => `<li><a href="/weather/${city.slug}">${esc(city.name)}</a></li>`).join('')}</ul>` : '';
}).join('\n    ');
let hub = setMeta(about, { title: 'Weather in Pakistan\'s cities | WeatherPK', description: `Forecasts, current weather and climate for ${cities.length} cities and towns across Pakistan, from Karachi to Skardu.`, url: `${SITE}/weather` });
hub = hub.replace(/<main id="content" class="info-content">[\s\S]*<\/main>/, `<main id="content" class="info-content">
    <h1>Weather in Pakistan's cities</h1>
    <p class="info-lead">Choose a city for its current weather, the next 24 hours, the week ahead and its climate through the year. You can also <a href="/">search any place</a>.</p>
    ${groups}
  </main>`);
writeFileSync(join(dist, 'weather.html'), hub);

const pages = ['/', '/weather', ...cities.map((city) => `/weather/${city.slug}`), '/about', '/privacy', '/terms'];
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((path) => `  <url><loc>${SITE}${path === '/' ? '/' : path}</loc></url>`).join('\n')}\n</urlset>\n`);
console.log(`${cities.length} city pages, the city list and a sitemap of ${pages.length} pages`);
