// Official long-term averages for the city pages, preferred by city-pages.mjs over the modelled ones in cities.json.
//
// 1. PMD's 1991–2020 climate normals as reported to the World Meteorological Organization: one file per station,
//    published by NOAA (https://www.nodc.noaa.gov/archive/arc0216/0253808/, "Region-2-WMO-Normals-9120/Pakistan").
// 2. For a few cities with no such station, PMD figures quoted in the climate tables on their English Wikipedia pages.
//
// Each station serves its own city and a neighbour only when it is close and at about the same height.
// Writes pipeline/pmd-normals.json.   node pipeline/build_pmd_normals.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WMO = 'https://www.nodc.noaa.gov/archive/arc0216/0253808/2.2/data/0-data/Region-2-WMO-Normals-9120/Pakistan/CSV/';
// Station file → the WeatherPK cities it stands for.
const STATIONS = {
  'Islamabad_41571.csv': ['islamabad', 'rawalpindi'], 'Lahore_41640.csv': ['lahore'], 'Karachi_41780.csv': ['karachi'],
  'Peshawar_41529.csv': ['peshawar', 'charsadda'], 'Multan_41675.csv': ['multan', 'muzaffargarh'], 'Hyderabad_41764.csv': ['hyderabad'],
  'Quetta_41660.csv': ['quetta'], 'Sarghoda_41594.csv': ['sargodha'], 'Sialkot_41600.csv': ['sialkot'], 'Jhelum_41598.csv': ['jhelum'],
  'DIKhan_41624.csv': ['dera-ismail-khan'], 'Jacobabad_41715.csv': ['jacobabad'], 'Nawabshah_41749.csv': ['nawabshah'],
  'Khuzdar_41744.csv': ['khuzdar'], 'Zhob_41620.csv': ['zhob'], 'Panjgur_41739.csv': ['panjgur'], 'Pasni_41759.csv': ['pasni'],
  'Dalbandin_41712.csv': ['dalbandin'], 'Parachinar_41560.csv': ['parachinar'], 'Chhor_41768.csv': ['umerkot'], 'Darosh_41515.csv': ['chitral'],
};
// City → its Wikipedia page, whose climate table quotes PMD.
const WIKIPEDIA = { sukkur: 'Sukkur', larkana: 'Larkana', khairpur: 'Khairpur', gilgit: 'Gilgit', skardu: 'Skardu', muzaffarabad: 'Muzaffarabad' };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const title = (name) => name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

function parseWmo(text) {
  const lines = text.split(/\r?\n/).map((line) => line.split(','));
  const name = lines.find((line) => line[0] === 'Station_Name')?.[1];
  const at = lines.findIndex((line) => line[0] === 'WMO_Number' && line[1] === 'Latitude');
  const id = lines[at + 1][0];
  const values = {};
  for (const line of lines) {
    if (line[0] === id && ['1', '3', '4'].includes(line[1]) && line[3] !== '98' && !values[line[1]]) values[line[1]] = line.slice(4, 16).map((v) => (v === '' || +v <= -99 ? null : +v));
  }
  if (!values[1] || !values[3] || !values[4] || [...values[1], ...values[3], ...values[4]].includes(null)) throw new Error(`${name}: incomplete`);
  return { name, months: MONTHS.map((_, i) => ({ high: Math.round(values[3][i]), low: Math.round(values[4][i]), rain: Math.round(values[1][i]) })) };
}

// The text of one {{…}} template starting at index i, with nested templates kept whole.
function template(text, i) {
  let depth = 0;
  for (let j = i; j < text.length - 1; j++) {
    if (text[j] === '{' && text[j + 1] === '{') { depth++; j++; } else if (text[j] === '}' && text[j + 1] === '}') { depth--; j++; if (!depth) return text.slice(i, j + 1); }
  }
  return text.slice(i);
}
function wikipediaTable(text) {
  for (const match of text.matchAll(/\{\{\s*Weather box/gi)) {
    const box = template(text, match.index);
    const field = (name) => (box.match(new RegExp(`\\|\\s*${name}\\s*=([\\s\\S]*?)(?=\\n\\s*\\|\\s*[a-z0-9 ]+\\s*=|\\}\\}\\s*$)`, 'i')) || [])[1] || '';
    if (!/Pakistan Meteorolog|\bPMD\b/i.test(`${field('source 1')} ${field('source 2')}`)) continue;
    const value = (key) => { const m = box.match(new RegExp(`\\|\\s*${key}\\s*=\\s*([-−]?[\\d.]+)`, 'i')); return m ? parseFloat(m[1].replace('−', '-')) : null; };
    const months = MONTHS.map((m) => ({ high: value(`${m} high C`), low: value(`${m} low C`), rain: value(`${m} precipitation mm`) ?? value(`${m} rain mm`) }));
    if (months.some((m) => m.high === null || m.low === null || m.rain === null)) continue;
    const period = (`${field('location')} ${field('source 1')} ${field('source 2')}`.match(/(?:19|20)\d\d\s*[–-]\s*(?:19|20)\d\d/) || [''])[0].replace(/\s*[–-]\s*/, '–');
    return { period, months: months.map((m) => ({ high: Math.round(m.high), low: Math.round(m.low), rain: Math.round(m.rain) })) };
  }
  return null;
}

const result = {};
for (const [file, slugs] of Object.entries(STATIONS)) {
  const station = parseWmo(await (await fetch(WMO + file)).text());
  for (const slug of slugs) result[slug] = { station: title(station.name), period: '1991–2020', months: station.months };
  await sleep(300);
}
const url = `https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(Object.values(WIKIPEDIA).join('|'))}`;
const pages = (await (await fetch(url, { headers: { 'user-agent': 'weatherpk-build/1.0' } })).json()).query.pages;
for (const [slug, page] of Object.entries(WIKIPEDIA)) {
  const found = wikipediaTable(pages.find((p) => p.title === page)?.revisions?.[0].slots.main.content || '');
  if (!found) throw new Error(`${page}: no PMD table`);
  result[slug] = { station: page, period: found.period, months: found.months };
}
writeFileSync(join(HERE, 'pmd-normals.json'), JSON.stringify(result, null, 1));
for (const [slug, data] of Object.entries(result)) {
  console.log(slug.padEnd(18), data.station.padEnd(18), (data.period || '-').padEnd(10), 'Jan', `${data.months[0].high}/${data.months[0].low}`, 'Jun', `${data.months[5].high}/${data.months[5].low}`, 'rain', data.months.reduce((t, m) => t + m.rain, 0));
}
console.log(Object.keys(result).length, 'cities with PMD averages');
