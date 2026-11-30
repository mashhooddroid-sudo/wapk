// WAPK daily brief: two short messages a day for 67 cities, in English and Urdu, with practical advice
// (hydrate in the heat, avoid early travel in dense fog, oranges in the winter sun...).
//   9 AM   --slot=morning  today and tonight
//   6:30 PM --slot=evening  tonight and tomorrow (with tomorrow morning's fog, for planning a trip)
//
//   node build_daily_brief.mjs <out-dir> --slot=morning|evening [--send-at=HH:MM] [--ai] [--send] [--only=lahore,mailsi]
//
// --send-at waits until that Pakistan time before sending (GitHub's schedule often starts a few minutes early
// or late); if it is already past, it sends straight away.
//
// The rules below decide every fact and every piece of advice, from the same ECMWF data and the same weather
// rules as the site and the app (weather-logic.js). The messages are written from templates, so they always
// exist and their numbers always match the data. With --ai, Cloudflare Workers AI (free tier; needs
// CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID) rewords them; a reworded message is used only if every
// number in it is one of the data's numbers, otherwise that city keeps its template.
//
// Writes <out-dir>/brief.json. With --send, posts each city's message to the FCM worker for the topic
// brief_<city id> (needs FCM_WORKER_URL and FCM_SEND_SECRET). Without --send nothing reaches any phone.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outDir = args.find((arg) => !arg.startsWith("--")) || ".";
const useAi = args.includes("--ai");
const send = args.includes("--send");
const only = (args.find((arg) => arg.startsWith("--only="))?.slice(7) || "").split(",").filter(Boolean);
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) || null;
const slotArg = option("slot");
const sendAt = option("send-at");
const TIMEZONE = "Asia/Karachi";
const CF_MODEL = process.env.BRIEF_AI_MODEL || "@cf/openai/gpt-oss-120b";

// [name, Urdu name, latitude, longitude]. The topic id is the name in lower case with _ for anything else.
const CITIES = [
  // Punjab
  ["Lahore", "لاہور", 31.55, 74.34], ["Faisalabad", "فیصل آباد", 31.42, 73.08], ["Rawalpindi", "راولپنڈی", 33.6, 73.07],
  ["Gujranwala", "گوجرانوالہ", 32.16, 74.19], ["Multan", "ملتان", 30.2, 71.47], ["Sialkot", "سیالکوٹ", 32.49, 74.53],
  ["Sargodha", "سرگودھا", 32.08, 72.67], ["Bahawalpur", "بہاولپور", 29.4, 71.68], ["Sheikhupura", "شیخوپورہ", 31.71, 73.98],
  ["Gujrat", "گجرات", 32.57, 74.08], ["Rahim Yar Khan", "رحیم یار خان", 28.42, 70.3], ["Jhang", "جھنگ", 31.27, 72.32],
  ["Sahiwal", "ساہیوال", 30.66, 73.11], ["Okara", "اوکاڑہ", 30.81, 73.46], ["Kasur", "قصور", 31.12, 74.45],
  ["DG Khan", "ڈی جی خان", 30.05, 70.63], ["Chiniot", "چنیوٹ", 31.72, 72.98], ["Khanewal", "خانیوال", 30.3, 71.93],
  ["Vehari", "وہاڑی", 30.04, 72.35], ["Mailsi", "میلسی", 29.8, 72.18], ["Muzaffargarh", "مظفرگڑھ", 30.07, 71.19],
  ["Bahawalnagar", "بہاولنگر", 29.99, 73.25], ["Mianwali", "میانوالی", 32.58, 71.54], ["Jhelum", "جہلم", 32.94, 73.73],
  ["Chakwal", "چکوال", 32.93, 72.86], ["Attock", "اٹک", 33.77, 72.36], ["Mandi Bahauddin", "منڈی بہاؤالدین", 32.59, 73.49],
  ["Narowal", "نارووال", 32.1, 74.87], ["Murree", "مری", 33.91, 73.39],
  // Islamabad
  ["Islamabad", "اسلام آباد", 33.68, 73.05],
  // Khyber Pakhtunkhwa
  ["Peshawar", "پشاور", 34.01, 71.58], ["Mardan", "مردان", 34.2, 72.04], ["Nowshera", "نوشہرہ", 34.02, 71.98],
  ["Swabi", "صوابی", 34.12, 72.47], ["Abbottabad", "ایبٹ آباد", 34.15, 73.21], ["Mansehra", "مانسہرہ", 34.33, 73.2],
  ["Kohat", "کوہاٹ", 33.58, 71.44], ["Bannu", "بنوں", 32.99, 70.6], ["DI Khan", "ڈی آئی خان", 31.83, 70.9],
  ["Saidu Sharif", "سیدو شریف", 34.75, 72.36], ["Chitral", "چترال", 35.85, 71.79], ["Dir", "دیر", 35.2, 71.88],
  ["Nathia Gali", "نتھیا گلی", 34.07, 73.38], ["Kalam", "کالام", 35.49, 72.58], ["Naran", "ناران", 34.91, 73.65],
  // Sindh
  ["Karachi", "کراچی", 24.86, 67.01], ["Hyderabad", "حیدرآباد", 25.4, 68.37], ["Sukkur", "سکھر", 27.7, 68.86],
  ["Larkana", "لاڑکانہ", 27.56, 68.21], ["Nawabshah", "نوابشاہ", 26.24, 68.41], ["Mirpur Khas", "میرپور خاص", 25.53, 69.01],
  ["Jacobabad", "جیکب آباد", 28.28, 68.44], ["Thatta", "ٹھٹھہ", 24.75, 67.92],
  // Balochistan
  ["Quetta", "کوئٹہ", 30.18, 66.98], ["Turbat", "تربت", 26.0, 63.04], ["Gwadar", "گوادر", 25.12, 62.32],
  ["Khuzdar", "خضدار", 27.8, 66.61], ["Sibi", "سبی", 29.54, 67.88], ["Zhob", "ژوب", 31.34, 69.45],
  ["Ziarat", "زیارت", 30.38, 67.73], ["Kalat", "قلات", 29.03, 66.59],
  // Azad Kashmir
  ["Muzaffarabad", "مظفرآباد", 34.37, 73.47], ["Mirpur", "میرپور", 33.15, 73.75], ["Rawalakot", "راولاکوٹ", 33.86, 73.76],
  // Gilgit-Baltistan
  ["Gilgit", "گلگت", 35.92, 74.31], ["Skardu", "سکردو", 35.3, 75.63], ["Hunza", "ہنزہ", 36.32, 74.66],
].map(([name, ur, lat, lon]) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""), name, ur, lat, lon }));

// The site's weather rules, loaded as the browser loads them.
const sandbox = { window: {}, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(here, "../../weather-logic.js"), "utf8"), sandbox);
const logic = sandbox.window.WapkWeatherLogic;

async function getJson(url) {
  for (let attempt = 1; ; attempt += 1) {
    let waitMs = 5000 * attempt;
    try {
      const response = await fetch(url, { headers: { "User-Agent": "WAPK-Weather-Alert-PK/1.0 (+https://wapk.pages.dev)" }, signal: AbortSignal.timeout(60_000) });
      if (response.ok) return await response.json();
      if (response.status === 429) waitMs = Math.max(Number(response.headers.get("retry-after")) * 1000 || 0, 65_000);
      throw new Error(`HTTP ${response.status} ${(await response.text().catch(() => "")).slice(0, 200)}`.trim());
    } catch (error) {
      console.error(`${new URL(url).host} attempt ${attempt} failed: ${error instanceof Error ? error.message : error}`);
      if (attempt >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

// The same Open-Meteo requests as the site and the outlook, plus feels-like temperature, for every city at once.
async function fetchForecasts(cities) {
  const place = { latitude: cities.map((c) => c.lat).join(","), longitude: cities.map((c) => c.lon).join(","), timezone: TIMEZONE, forecast_days: "3" };
  const main = new URLSearchParams({
    ...place, models: "ecmwf_ifs",
    hourly: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,cape,dew_point_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day",
    daily: "sunrise,sunset",
  });
  const aux = new URLSearchParams({ ...place, hourly: "precipitation_probability,visibility,uv_index,freezing_level_height,temperature_500hPa,lifted_index,wind_speed_500hPa" });
  const air = new URLSearchParams({ latitude: place.latitude, longitude: place.longitude, timezone: TIMEZONE, forecast_days: "3", hourly: "pm2_5" });
  const asList = (value) => (Array.isArray(value) ? value : [value]);
  const [payloads, extras, airs] = await Promise.all([
    getJson(`https://api.open-meteo.com/v1/forecast?${main}`).then(asList),
    getJson(`https://api.open-meteo.com/v1/forecast?${aux}`).then(asList),
    getJson(`https://air-quality-api.open-meteo.com/v1/air-quality?${air}`).then(asList).catch(() => []),
  ]);
  return payloads.map((payload, index) => {
    for (const source of [extras, airs]) {
      const extra = source[index]?.hourly;
      if (!extra) continue;
      const position = new Map(extra.time.map((time, i) => [time, i]));
      for (const [field, values] of Object.entries(extra)) {
        if (field !== "time") payload.hourly[field] = payload.hourly.time.map((time) => (position.has(time) ? values[position.get(time)] : null));
      }
    }
    return payload;
  });
}

// ── The facts: 24 hours from the slot's start ────────────────────────────────
// Two briefs a day. "morning" (sent 9 AM) covers today 09:00 to tomorrow 09:00: today's weather and tonight.
// "evening" (sent 6:30 PM) covers today 18:00 to tomorrow 18:00: tonight and tomorrow, including tomorrow
// morning's fog, so people can plan an early trip.
const max = (values) => (values.length ? Math.max(...values) : null);
const min = (values) => (values.length ? Math.min(...values) : null);
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const finite = (values) => values.filter((value) => Number.isFinite(value));
const isFog = (code) => code >= 45 && code <= 48;
const SLOT_START = { morning: "09:00", evening: "18:00" };

function localNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(date).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
const nextDate = (date) => new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

// When an hour falls, in the words a person would use at that slot's send time.
function whenLabel(h, today) {
  if (h.date === today) return h.hour < 12 ? "thisMorning" : h.hour < 18 ? "thisAfternoon" : "thisEvening";
  return h.hour < 6 ? "lateNight" : h.hour < 12 ? "tomorrowMorning" : h.hour < 18 ? "tomorrowAfternoon" : "tomorrowEvening";
}

function facts(payload, slot, today) {
  const { hourly } = payload;
  const wapk = logic.classifyForecast(payload, 0);
  const tomorrow = nextDate(today);
  const startKey = `${today}T${SLOT_START[slot]}`;
  const start = Math.max(0, hourly.time.findIndex((time) => time >= startKey));
  const window = hourly.time.slice(start, start + 24).map((time, offset) => {
    const i = start + offset;
    return {
      date: time.slice(0, 10), hour: Number(time.slice(11, 13)), code: wapk.hours[i]?.code ?? hourly.weather_code[i], hail: Boolean(wapk.hours[i]?.hail),
      temp: hourly.temperature_2m[i], feels: hourly.apparent_temperature?.[i], mm: hourly.precipitation[i] || 0,
      cloud: hourly.cloud_cover[i], gust: hourly.wind_gusts_10m[i], uv: hourly.uv_index?.[i], pm: hourly.pm2_5?.[i],
      rh: hourly.relative_humidity_2m?.[i], wind: hourly.wind_speed_10m?.[i], wdir: hourly.wind_direction_10m?.[i],
      pp: hourly.precipitation_probability?.[i],
    };
  });
  const dayDate = slot === "morning" ? today : tomorrow;
  const day = window.filter((h) => h.date === dayDate && h.hour >= 9 && h.hour < 18);
  const night = window.filter((h) => (h.date === today && h.hour >= 18) || (h.date === tomorrow && h.hour < 7));
  const elevation = payload.elevation ?? 0;

  let rain = 0, sleet = 0, snow = 0;
  const wet = [];
  for (const h of window) {
    if (h.mm < 0.1) continue;
    if (h.temp < 0.5) snow += h.mm; else if (h.temp <= 3) sleet += h.mm; else rain += h.mm;
    const label = whenLabel(h, today);
    if (h.mm >= 0.3 && !wet.includes(label)) wet.push(label);
  }

  // Fog. At 9 AM: fog still about now, else fog coming late tonight / tomorrow morning. At 6:30 PM: tomorrow
  // morning's fog. It lifts after the last fog hour (noon at the latest).
  const fogNow = slot === "morning" ? window.filter((h) => h.date === today && h.hour <= 12 && isFog(h.code)) : [];
  const fogLater = window.filter((h) => h.date === tomorrow && h.hour <= 12 && isFog(h.code));
  const lifts = (hours) => Math.min(12, Math.max(...hours.map((h) => h.hour)) + 1);
  let fog = null;
  if (fogNow.length >= 1) fog = { when: "now", dense: fogNow.some((h) => h.code >= 46), until: lifts(fogNow) };
  else if (fogLater.length >= 2) fog = { when: "later", dense: fogLater.filter((h) => h.code >= 46).length >= 2, until: lifts(fogLater) };

  // The parts of the period the message describes, each with its own sky. At 9 AM: this morning, this
  // afternoon, tonight. At 6:30 PM: tonight, tomorrow morning, tomorrow afternoon.
  const partDate = slot === "morning" ? today : tomorrow;
  const parts = {
    morning: window.filter((h) => h.date === partDate && h.hour >= 6 && h.hour < 12),
    afternoon: window.filter((h) => h.date === partDate && h.hour >= 12 && h.hour < 18),
    night: window.filter((h) => (h.date === today && h.hour >= 18) || (h.date === tomorrow && h.hour < 6)),
  };
  // Wind over the day: speed range and the direction it mostly blows from (vector mean).
  const windHours = day.length ? day : window;
  let wx = 0, wy = 0;
  for (const h of windHours) {
    if (!Number.isFinite(h.wdir) || !Number.isFinite(h.wind)) continue;
    wx += h.wind * Math.sin((h.wdir * Math.PI) / 180);
    wy += h.wind * Math.cos((h.wdir * Math.PI) / 180);
  }
  const windFrom = wx || wy ? Math.round((((Math.atan2(wx, wy) * 180) / Math.PI) + 360) % 360) : null;
  const daily = payload.daily || {};
  const sunAt = (field, date) => { const i = (daily.time || []).indexOf(date); return i >= 0 ? daily[field]?.[i] ?? null : null; };
  const pmMean = mean(finite(window.map((h) => h.pm)));

  return {
    slot, elevation, month: Number(today.slice(5, 7)),
    sky: {
      morning: partSky(parts.morning, true), afternoon: partSky(parts.afternoon, true), night: partSky(parts.night, false),
    },
    humidity: [round(min(finite(window.map((h) => h.rh)))), round(max(finite(window.map((h) => h.rh))))],
    wind: [round(min(finite(windHours.map((h) => h.wind)))), round(max(finite(windHours.map((h) => h.wind))))],
    windFrom,
    rainChance: round(max(finite(window.map((h) => h.pp)))),
    aqi: pm25ToAqi(pmMean),
    sunrise: slot === "evening" ? sunAt("sunrise", tomorrow) : null,
    sunset: sunAt("sunset", slot === "evening" ? tomorrow : today),
    high: round(max(finite(day.map((h) => h.temp))) ?? max(finite(window.map((h) => h.temp)))),
    low: round(min(finite(night.map((h) => h.temp))) ?? min(finite(window.map((h) => h.temp)))),
    feels: round(max(finite(day.map((h) => h.feels)))),
    dayCloud: round(mean(finite(day.map((h) => h.cloud)))),
    rainMm: round(rain, rain < 10 ? 1 : 0), sleetMm: round(sleet, 1), snowCm: round(snow, 0),
    wet,
    stormHours: window.filter((h) => h.code >= 95).length,
    hail: window.some((h) => h.hail && h.mm >= 0.1),
    fog,
    gust: round(max(finite(window.map((h) => h.gust)))),
    uv: round(max(finite(day.map((h) => h.uv)))),
    pm: round(max(finite(window.filter((h) => h.hour <= 11 || h.hour >= 18).map((h) => h.pm)))),
  };
}
function round(value, digits = 0) { return Number.isFinite(value) ? Number(value.toFixed(digits)) : null; }

// What a part of the day looks like, from the hours' WAPK codes: storm, snow, sleet, rain, fog, mist, or the
// sky. "clear" reads as "sunny" by day and "clear" at night.
function partSky(hours, isDay) {
  if (!hours.length) return null;
  const count = (test) => hours.filter(test).length;
  const sum = (test) => hours.filter(test).reduce((a, h) => a + h.mm, 0);
  if (count((h) => h.code >= 95)) return "storm";
  if (sum((h) => h.temp < 0.5) >= 0.5) return "snow";
  if (sum((h) => h.temp >= 0.5 && h.temp <= 3) >= 0.5) return "sleet";
  const rain = sum((h) => h.temp > 3);
  if (rain >= 2) return "rain";
  if (rain >= 0.3) return "lightRain";
  if (count((h) => h.code >= 46 && h.code <= 47) >= 2) return "denseFog";
  if (count((h) => h.code >= 45 && h.code <= 48) >= 2) return "fog";
  if (count((h) => h.code === 44) >= 2) return "mist";
  const cloud = mean(finite(hours.map((h) => h.cloud)));
  if (cloud === null || cloud < 25) return isDay ? "sunny" : "clear";
  return cloud < 60 ? "partly" : "cloudy";
}

// US AQI from a PM2.5 average (EPA breakpoints, 2024).
function pm25ToAqi(pm) {
  if (!Number.isFinite(pm)) return null;
  const table = [[0, 9, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]];
  const c = Math.min(Math.floor(pm * 10) / 10, 325.4);
  const row = table.find(([lo, hi]) => c >= lo && c <= hi) || table.at(-1);
  return Math.round(((row[3] - row[2]) / (row[1] - row[0])) * (c - row[0]) + row[2]);
}

// ── The rules: what kind of day, and which advice ────────────────────────────
// Hazards first (most serious first); at most two hazards, then one everyday tip if there is room.
function situations(f) {
  const winter = f.month >= 11 || f.month <= 2;
  const hazards = [];
  if (f.stormHours > 0) hazards.push("storm");
  if (f.rainMm >= 15) hazards.push("heavyRain");
  else if (f.rainMm >= 2 && !hazards.includes("storm")) hazards.push("rain");
  if (f.snowCm >= 1) hazards.push("snow");
  else if (f.sleetMm >= 1) hazards.push("sleet");
  if (f.fog) hazards.push(f.fog.dense ? "denseFog" : "fog");
  if (f.gust >= 50) hazards.push("wind");
  if (f.feels >= 45) hazards.push("extremeHeat");
  else if (f.feels >= 40) hazards.push("heat");
  if (f.pm >= 150) hazards.push("smog");
  if (f.low <= 0 && f.elevation < 1500 && !hazards.includes("snow")) hazards.push("frost");

  const tips = [];
  const dry = f.rainMm < 0.5 && f.sleetMm < 0.5 && f.snowCm < 1 && f.stormHours === 0;
  const sunny = f.dayCloud !== null && f.dayCloud < 50;
  // Never invite people to sit outside in heavy smog, whatever the sky.
  const outdoorsOk = !(f.pm >= 150) && !(f.aqi > 150);
  if (outdoorsOk && dry && winter && sunny && f.high >= 12 && f.high <= 26) tips.push("winterSun");
  if (outdoorsOk && dry && !winter && f.high >= 20 && f.high <= 32 && f.gust < 40) tips.push("pleasant");
  if (dry && f.feels >= 35 && f.feels < 40) tips.push("warm");
  if (f.high !== null && f.high < 10) tips.push("coldDay");
  else if (f.low !== null && f.low <= 8 && f.low > 0) tips.push("coldNight");
  // Unhealthy air without a smog warning: a health tip instead of an outdoor one.
  if (f.aqi > 150 && !hazards.includes("smog")) tips.push("airCare");
  if (f.uv >= 9) tips.push("strongSun");
  // Nothing else to say: what to wear.
  if (!tips.length && !hazards.some((h) => ["storm", "heavyRain", "snow", "extremeHeat", "heat"].includes(h)) && f.high !== null) {
    if (f.high >= 10 && f.high < 18) tips.push("layer");
    else if (f.high >= 18 && f.high <= 26 && f.low > 8) tips.push("sweater");
    else if (f.high > 26 && f.feels < 35) tips.push("cotton");
  }
  return { hazards: hazards.slice(0, 2), tips: tips.slice(0, hazards.length ? 1 : 2) };
}

// ── The words ────────────────────────────────────────────────────────────────
const WHEN_EN = {
  thisMorning: "this morning", thisAfternoon: "this afternoon", thisEvening: "this evening", lateNight: "late tonight",
  tomorrowMorning: "tomorrow morning", tomorrowAfternoon: "tomorrow afternoon", tomorrowEvening: "tomorrow evening",
};
const WHEN_UR = {
  thisMorning: "آج صبح", thisAfternoon: "آج دوپہر", thisEvening: "آج شام", lateNight: "رات گئے",
  tomorrowMorning: "کل صبح", tomorrowAfternoon: "کل دوپہر", tomorrowEvening: "کل شام",
};
const joinEn = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const joinUr = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join("، ")} اور ${list.at(-1)}`);
const partsEn = (f) => (f.wet.length ? joinEn(f.wet.map((w) => WHEN_EN[w])) : "at times");
const partsUr = (f) => (f.wet.length ? joinUr(f.wet.map((w) => WHEN_UR[w])) : "وقفے وقفے سے");
const evening = (f) => f.slot === "evening";
const hourEn = (h) => (h === 12 ? "noon" : `${h} AM`);
const hourUr = (h) => (h === 12 ? "دوپہر 12 بجے" : `صبح ${h} بجے`);
// After "کل صبح" (tomorrow morning) the hour goes without a second "صبح".
const hourUrBare = (h) => `${h} بجے`;

function sky(f) {
  if (f.dayCloud === null) return ["", ""];
  if (f.dayCloud < 25) return ["Sunny", "دھوپ"];
  if (f.dayCloud < 60) return ["Partly cloudy", "جزوی ابر آلود"];
  return ["Cloudy", "ابر آلود"];
}
function nightWord(low) {
  if (low <= 2) return ["very cold", "بہت سرد"];
  if (low <= 8) return ["cold", "سرد"];
  if (low <= 15) return ["cool", "خنک"];
  if (low <= 25) return ["mild", "معتدل"];
  return ["warm", "گرم"];
}

const HAZARD = {
  storm: (f) => [
    `Thunderstorms likely ${partsEn(f)}${f.hail ? ", with a chance of hail" : ""}. Stay indoors during lightning and keep away from trees and poles. ⛈️`,
    `${partsUr(f)} گرج چمک کے ساتھ بارش کا امکان${f.hail ? "، ژالہ باری بھی ہو سکتی ہے" : ""}۔ آسمانی بجلی کے دوران گھر کے اندر رہیں اور درختوں اور کھمبوں سے دور رہیں۔ ⛈️`],
  heavyRain: (f) => [
    `Heavy rain expected ${partsEn(f)}, about ${f.rainMm} mm. Avoid low-lying roads and underpasses. 🌧️`,
    `${partsUr(f)} موسلا دھار بارش متوقع ہے، تقریباً ${f.rainMm} ملی میٹر۔ نشیبی سڑکوں اور انڈر پاسز سے گریز کریں۔ 🌧️`],
  rain: (f) => [
    `Rain expected ${partsEn(f)}, about ${f.rainMm} mm. Keep an umbrella handy. ☔`,
    `${partsUr(f)} بارش متوقع ہے، تقریباً ${f.rainMm} ملی میٹر۔ چھتری ساتھ رکھیں۔ ☔`],
  snow: (f) => [
    `Snowfall expected, about ${f.snowCm} cm. Roads may be slippery: carry chains and warm clothes. ❄️`,
    `برف باری متوقع ہے، تقریباً ${f.snowCm} سینٹی میٹر۔ سڑکیں پھسلن والی ہو سکتی ہیں، چینز اور گرم کپڑے ساتھ رکھیں۔ ❄️`],
  sleet: () => [
    "Sleet (rain mixed with snow) expected. Drive carefully on hill roads. 🌨️",
    "برف آمیز بارش متوقع ہے۔ پہاڑی سڑکوں پر احتیاط سے گاڑی چلائیں۔ 🌨️"],
  // Fog "now" (9 AM brief, fog still about), or "later": late tonight and tomorrow morning.
  denseFog: (f) => {
    const until = f.fog.until;
    if (f.fog.when === "now") return [
      `Dense fog until about ${hourEn(until)}. Drive slowly with fog lights on and keep your distance; delay motorway travel if you can. 🌫️`,
      `تقریباً ${hourUr(until)} تک گہری دھند۔ فوگ لائٹس جلا کر آہستہ چلیں اور فاصلہ رکھیں، ہو سکے تو موٹروے کا سفر مؤخر کریں۔ 🌫️`];
    if (evening(f)) return [
      `Dense fog tomorrow morning until about ${hourEn(until)}. Plan motorway travel for after the fog lifts; if you must leave early, use fog lights and keep your distance. 🌫️`,
      `کل صبح تقریباً ${hourUrBare(until)} تک گہری دھند۔ موٹروے کا سفر دھند چھٹنے کے بعد رکھیں، صبح جلدی نکلنا ضروری ہو تو فوگ لائٹس استعمال کریں اور فاصلہ رکھیں۔ 🌫️`];
    return [
      `Dense fog likely late tonight and tomorrow morning, until about ${hourEn(until)}. Avoid early motorway travel. 🌫️`,
      `رات گئے اور کل صبح تقریباً ${hourUrBare(until)} تک گہری دھند کا امکان۔ صبح سویرے موٹروے پر سفر سے گریز کریں۔ 🌫️`];
  },
  fog: (f) => {
    const until = f.fog.until;
    if (f.fog.when === "now") return [
      `Fog until about ${hourEn(until)}. Drive slowly with headlights on. 🌫️`,
      `تقریباً ${hourUr(until)} تک دھند۔ ہیڈ لائٹس جلا کر آہستہ گاڑی چلائیں۔ 🌫️`];
    if (evening(f)) return [
      `Fog tomorrow morning until about ${hourEn(until)}. Leave a little later, or drive slowly with headlights on. 🌫️`,
      `کل صبح تقریباً ${hourUrBare(until)} تک دھند۔ ذرا دیر سے نکلیں، یا ہیڈ لائٹس جلا کر آہستہ گاڑی چلائیں۔ 🌫️`];
    return [
      `Fog likely late tonight and tomorrow morning, until about ${hourEn(until)}. Drive slowly with headlights on. 🌫️`,
      `رات گئے اور کل صبح تقریباً ${hourUrBare(until)} تک دھند کا امکان۔ ہیڈ لائٹس جلا کر آہستہ گاڑی چلائیں۔ 🌫️`];
  },
  wind: (f) => [
    `Strong winds, gusts up to ${f.gust} km/h. Secure loose objects and stay away from weak walls and billboards. 💨`,
    `تیز ہوائیں، جھکڑ ${f.gust} کلومیٹر فی گھنٹہ تک۔ ڈھیلی اشیاء محفوظ کریں اور کمزور دیواروں اور بل بورڈز سے دور رہیں۔ 💨`],
  extremeHeat: (f) => [
    `Extreme heat${evening(f) ? " tomorrow" : ""}: feels like ${f.feels}°C. Stay indoors from 12 to 4 PM, drink plenty of water and check on the elderly. 🥵`,
    `${evening(f) ? "کل " : ""}شدید گرمی: درجہ حرارت ${f.feels}°C محسوس ہوگا۔ دوپہر 12 سے 4 بجے تک گھر کے اندر رہیں، زیادہ پانی پئیں اور بزرگوں کا خیال رکھیں۔ 🥵`],
  heat: (f) => [
    `Hot day${evening(f) ? " tomorrow" : ""}, feels like ${f.feels}°C. Keep yourself hydrated and avoid the midday sun. 💧`,
    `${evening(f) ? "کل " : ""}گرم دن، درجہ حرارت ${f.feels}°C محسوس ہوگا۔ پانی زیادہ پئیں اور دوپہر کی دھوپ سے بچیں۔ 💧`],
  smog: (f) => [
    `Heavy smog. Wear a mask outdoors and keep windows closed in the morning and evening. 😷`,
    `شدید اسموگ۔ باہر ماسک پہنیں اور صبح شام کھڑکیاں بند رکھیں۔ 😷`],
  frost: (f) => [
    `Frost likely tonight at ${f.low}°C. Protect plants and keep warm. 🥶`,
    `آج رات ${f.low}°C کے ساتھ کہرا پڑنے کا امکان ہے۔ پودوں کو بچائیں اور خود کو گرم رکھیں۔ 🥶`],
};

// Everyday tips, worded for the slot they are sent in; several wordings each, picked by date and city so the
// same city doesn't get the same line every day.
const TIP = {
  winterSun: {
    morning: [
      ["Enjoy the winter sunshine: a perfect afternoon for oranges in the sun. 🍊", "سردیوں کی دھوپ کا مزہ لیں، دوپہر میں دھوپ میں بیٹھ کر کینو کھانے کا بہترین وقت۔ 🍊"],
      ["Lovely sunny afternoon, have your chai out in the sun. ☕", "خوبصورت دھوپ والی دوپہر، چائے دھوپ میں بیٹھ کر پئیں۔ ☕"],
      ["Great weather for a walk in the afternoon sun. ☀️", "دوپہر کی دھوپ میں سیر کے لیے بہترین موسم۔ ☀️"],
    ],
    evening: [
      ["Sunny tomorrow afternoon: perfect for oranges in the sun. 🍊", "کل دوپہر دھوپ ہوگی، دھوپ میں بیٹھ کر کینو کھانے کا بہترین وقت۔ 🍊"],
      ["Tomorrow's sunshine will be lovely for chai outdoors. ☕", "کل کی دھوپ میں باہر بیٹھ کر چائے کا مزہ لیں۔ ☕"],
    ],
  },
  pleasant: {
    morning: [
      ["A pleasant day, good for outdoor plans. 🌤️", "خوشگوار دن، باہر کے پروگرام کے لیے موزوں۔ 🌤️"],
      ["Lovely weather today, enjoy it outdoors. 🌿", "آج موسم خوشگوار ہے، باہر نکل کر لطف اٹھائیں۔ 🌿"],
    ],
    evening: [["Tomorrow looks pleasant, good for outdoor plans. 🌤️", "کل موسم خوشگوار رہے گا، باہر کے پروگرام کے لیے موزوں۔ 🌤️"]],
  },
  warm: {
    morning: [["Warm day: drink water regularly. 💧", "گرم دن، باقاعدگی سے پانی پیتے رہیں۔ 💧"]],
    evening: [["Warm day tomorrow: drink water regularly. 💧", "کل گرم دن ہوگا، باقاعدگی سے پانی پیتے رہیں۔ 💧"]],
  },
  coldDay: {
    morning: [["Cold day: dress in warm layers. 🧥", "سرد دن، گرم کپڑوں کی تہیں پہنیں۔ 🧥"]],
    evening: [["Cold day tomorrow: dress in warm layers. 🧥", "کل سرد دن ہوگا، گرم کپڑوں کی تہیں پہنیں۔ 🧥"]],
  },
  coldNight: {
    morning: [
      ["Keep a warm shawl or jacket for the evening. 🧣", "شام کے لیے گرم شال یا جیکٹ ساتھ رکھیں۔ 🧣"],
      ["Chilly evening ahead, a cup of hot soup or chai will help. 🍵", "شام ٹھنڈی ہوگی، گرم سوپ یا چائے کا کپ مزہ دے گا۔ 🍵"],
    ],
    evening: [
      // Gas heaters left on in closed rooms kill people every winter: the evening brief says so.
      ["Cold night: if you use a gas heater, keep a window slightly open and switch it off before sleeping. 🧣", "سرد رات: گیس ہیٹر استعمال کریں تو کھڑکی تھوڑی کھلی رکھیں اور سونے سے پہلے بند کر دیں۔ 🧣"],
      ["Chilly night: a cup of hot soup or chai will help. 🍵", "ٹھنڈی رات، گرم سوپ یا چائے کا کپ مزہ دے گا۔ 🍵"],
    ],
  },
  airCare: {
    morning: [["Air is unhealthy: limit long outdoor exercise, especially for children and the elderly. 😷", "ہوا غیر صحت بخش ہے، خاص طور پر بچے اور بزرگ باہر لمبی ورزش سے گریز کریں۔ 😷"]],
    evening: [["Air will be unhealthy: limit long outdoor exercise tomorrow, especially for children and the elderly. 😷", "ہوا غیر صحت بخش رہے گی، کل خاص طور پر بچے اور بزرگ باہر لمبی ورزش سے گریز کریں۔ 😷"]],
  },
  layer: {
    morning: [["Wear a warm layer today. 🧥", "آج گرم کپڑوں کی ایک تہہ پہنیں۔ 🧥"]],
    evening: [["Wear a warm layer tomorrow. 🧥", "کل گرم کپڑوں کی ایک تہہ پہنیں۔ 🧥"]],
  },
  sweater: {
    morning: [["A light sweater for the morning and evening is enough. 🧶", "صبح اور شام کے لیے ہلکا سویٹر کافی ہے۔ 🧶"]],
    evening: [["A light sweater for tomorrow morning and evening is enough. 🧶", "کل صبح اور شام کے لیے ہلکا سویٹر کافی ہے۔ 🧶"]],
  },
  cotton: {
    morning: [["Light cotton clothes are best today. 👕", "آج ہلکے سوتی کپڑے بہترین ہیں۔ 👕"]],
    evening: [["Light cotton clothes will be best tomorrow. 👕", "کل ہلکے سوتی کپڑے بہترین رہیں گے۔ 👕"]],
  },
  strongSun: {
    morning: [["Strong sun at midday: use a cap or an umbrella. 🧢", "دوپہر میں تیز دھوپ، ٹوپی یا چھتری استعمال کریں۔ 🧢"]],
    evening: [["Strong sun tomorrow at midday: use a cap or an umbrella. 🧢", "کل دوپہر تیز دھوپ ہوگی، ٹوپی یا چھتری استعمال کریں۔ 🧢"]],
  },
};

const SKY = {
  sunny: ["sunny", "دھوپ"], clear: ["clear", "صاف آسمان"], partly: ["partly cloudy", "جزوی ابر آلود"], cloudy: ["cloudy", "ابر آلود"],
  mist: ["misty", "کہر"], fog: ["foggy", "دھند"], denseFog: ["dense fog", "گہری دھند"], lightRain: ["light rain", "ہلکی بارش"],
  rain: ["rain", "بارش"], storm: ["thunderstorms", "گرج چمک کے ساتھ بارش"], snow: ["snow", "برف باری"], sleet: ["sleet", "برف آمیز بارش"],
};
const DIR_EN = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const DIR_UR = ["شمال", "شمال مشرق", "مشرق", "جنوب مشرق", "جنوب", "جنوب مغرب", "مغرب", "شمال مغرب"];
const AQI_BANDS = [
  [50, "🟢", "Good", "اچھا"], [100, "🟡", "Moderate", "درمیانہ"], [150, "🟠", "Unhealthy for sensitive groups", "حساس افراد کے لیے غیر صحت بخش"],
  [200, "🔴", "Unhealthy", "غیر صحت بخش"], [300, "🟣", "Very unhealthy", "انتہائی غیر صحت بخش"], [Infinity, "🟤", "Hazardous", "خطرناک"],
];
const skyEn = (key) => SKY[key]?.[0] ?? "";
const skyUr = (key) => SKY[key]?.[1] ?? "";
// "2026-12-01T06:52" -> "6:52 AM" / "صبح 6:52".
function clockEn(iso) {
  if (!iso) return null;
  const [h, m] = iso.slice(11, 16).split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function clockUr(iso) {
  if (!iso) return null;
  const [h, m] = iso.slice(11, 16).split(":").map(Number);
  return `${h < 12 ? "صبح" : h < 16 ? "دوپہر" : "شام"} ${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}`;
}

// The message, one fact per line: warnings first, then the forecast for each part of the period, wind /
// humidity / rain chance, air quality, sunrise and sunset, and a tip.
function templateMessage(city, f, s, seed) {
  const [nightEn, nightUr] = nightWord(f.low);
  const showFeels = f.feels !== null && f.high !== null && Math.abs(f.feels - f.high) >= 2;
  const feelsEn = showFeels ? ` (feels like ${f.feels}°C)` : "";
  const feelsUr = showFeels ? ` (محسوس ${f.feels}°C)` : "";
  const { morning, afternoon, night } = f.sky;
  const sameDay = !morning || !afternoon || morning === afternoon;
  const dayKey = afternoon || morning;

  const tonightEn = `🌙 Tonight: ${skyEn(night)}, ${nightEn}, down to ${f.low}°C.`;
  let tonightUr = `🌙 آج رات: ${skyUr(night)}، ${nightUr}، کم سے کم ${f.low}°C۔`;
  let dayEn, dayUr;
  if (evening(f)) {
    dayEn = `☀️ Tomorrow: ${sameDay ? skyEn(dayKey) : `${skyEn(morning)} in the morning, ${skyEn(afternoon)} in the afternoon`}; up to ${f.high}°C${feelsEn}.`;
    dayUr = `☀️ کل: ${sameDay ? skyUr(dayKey) : `صبح ${skyUr(morning)}، دوپہر ${skyUr(afternoon)}`}؛ زیادہ سے زیادہ ${f.high}°C${feelsUr}۔`;
  } else {
    dayEn = `☀️ Today: ${sameDay ? skyEn(dayKey) : `${skyEn(morning)} this morning, ${skyEn(afternoon)} this afternoon`}; up to ${f.high}°C${feelsEn}.`;
    dayUr = `☀️ آج: ${sameDay ? skyUr(dayKey) : `صبح ${skyUr(morning)}، دوپہر ${skyUr(afternoon)}`}؛ زیادہ سے زیادہ ${f.high}°C${feelsUr}۔`;
    tonightUr = `🌙 رات: ${skyUr(night)}، ${nightUr}، کم سے کم ${f.low}°C۔`;
  }
  const forecast = evening(f) ? [[tonightEn, tonightUr], [dayEn, dayUr]] : [[dayEn, dayUr], [tonightEn, tonightUr]];

  // Wind, humidity, rain chance (and UV when it matters) on one line.
  const detailsEn = [];
  const detailsUr = [];
  if (f.wind[1] !== null) {
    if (f.wind[1] < 6 || f.windFrom === null) {
      detailsEn.push("💨 Calm winds");
      detailsUr.push("💨 ہوا تقریباً بند");
    } else {
      const d = Math.round(f.windFrom / 45) % 8;
      const same = f.wind[0] === f.wind[1];
      detailsEn.push(`💨 Wind from the ${DIR_EN[d]}, ${same ? f.wind[1] : `${f.wind[0]}–${f.wind[1]}`} km/h`);
      detailsUr.push(`💨 ہوا ${DIR_UR[d]} سے، ${same ? f.wind[1] : `${f.wind[0]} تا ${f.wind[1]}`} کلومیٹر فی گھنٹہ`);
    }
  }
  if (f.humidity[0] !== null) {
    detailsEn.push(`💧 Humidity ${f.humidity[0]}–${f.humidity[1]}%`);
    detailsUr.push(`💧 نمی ${f.humidity[0]} تا ${f.humidity[1]}%`);
  }
  if (f.rainChance !== null) {
    detailsEn.push(`☔ Rain chance ${f.rainChance}%`);
    detailsUr.push(`☔ بارش کا امکان ${f.rainChance}%`);
  }
  if (f.uv >= 6) {
    detailsEn.push(`🔆 UV ${f.uv}`);
    detailsUr.push(`🔆 یو وی ${f.uv}`);
  }

  const lines = [...s.hazards.map((key) => HAZARD[key](f)), ...forecast];
  if (detailsEn.length) lines.push([detailsEn.join(" · "), detailsUr.join(" · ")]);
  if (f.aqi !== null) {
    const [, icon, en, ur] = AQI_BANDS.find(([top]) => f.aqi <= top);
    lines.push([`${icon} Air quality: ${en} (AQI ${f.aqi})`, `${icon} ہوا کا معیار: ${ur} (AQI ${f.aqi})`]);
  }
  if (evening(f) && f.sunrise && f.sunset) {
    lines.push([`🌅 Tomorrow: sunrise ${clockEn(f.sunrise)} · sunset ${clockEn(f.sunset)}`, `🌅 کل: طلوع آفتاب ${clockUr(f.sunrise)} · غروب آفتاب ${clockUr(f.sunset)}`]);
  } else if (f.sunset) {
    lines.push([`🌇 Sunset ${clockEn(f.sunset)}`, `🌇 غروب آفتاب ${clockUr(f.sunset)}`]);
  }
  lines.push(...s.tips.map((key, i) => { const list = TIP[key][f.slot]; return list[(seed + i) % list.length]; }));

  const severe = s.hazards.some((key) => ["storm", "heavyRain", "snow", "denseFog", "wind", "extremeHeat", "smog"].includes(key));
  return {
    title: evening(f)
      ? { en: `${city.name}: tonight and tomorrow`, ur: `${city.ur}: آج رات اور کل کا موسم` }
      : { en: `${city.name}: today's weather`, ur: `${city.ur}: آج کا موسم` },
    text: { en: lines.map((pair) => pair[0]).join("\n"), ur: lines.map((pair) => pair[1]).join("\n") },
    severity: severe ? "moderate" : "low",
  };
}

// ── Optional: Workers AI rewording, checked number by number ─────────────────
const URDU_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const numbersIn = (text) => (String(text).replace(/[۰-۹]/g, (d) => URDU_DIGITS.indexOf(d)).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);

function sameNumbers(original, candidate) {
  const allowed = new Set(numbersIn(original));
  // "2.5" and "PM2.5" are allowed wherever the template had them; any other number must come from the data.
  return numbersIn(candidate).every((n) => allowed.has(n) || n === 2.5);
}

async function rewordWithAi(messages) {
  const url = process.env.CLOUDFLARE_ACCOUNT_ID ? `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${CF_MODEL}` : null;
  if (!url || !process.env.CLOUDFLARE_API_TOKEN) throw new Error("CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID not set");
  const input = Object.fromEntries(messages.map((m) => [m.id, { en: m.text.en, ur: m.text.ur }]));
  const system = "You polish short daily weather messages for people in Pakistan. For every city id, rewrite the \"en\" and \"ur\" text so it reads warm, natural and friendly, like a caring local weather presenter. Keep every fact, every number and every piece of advice exactly; add no new facts, numbers or places; keep the emojis; keep each message about the same length. \"ur\" must be natural Urdu in Urdu script (never Roman Urdu) with the numbers written exactly as given. Answer with JSON only: the same ids, each { \"en\": string, \"ur\": string }.";
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
    body: JSON.stringify({ messages: [{ role: "system", content: system }, { role: "user", content: JSON.stringify(input) }], max_tokens: 16000, temperature: 0.4 }),
    signal: AbortSignal.timeout(300_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) throw new Error(`Workers AI ${response.status}: ${payload?.errors?.map((e) => e.message).join("; ") || "no answer"}`);
  const result = payload.result;
  const text = typeof result?.response === "string" ? result.response
    : result?.response ? JSON.stringify(result.response)
    : result?.choices?.[0]?.message?.content
    ?? (result?.output || []).flatMap((item) => item.content || []).filter((part) => part.type === "output_text").map((part) => part.text).join("");
  const json = String(text);
  return JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1));
}

// ── Sending (only with --send) ───────────────────────────────────────────────
async function sendToTopic(message) {
  const url = process.env.FCM_WORKER_URL;
  const secret = process.env.FCM_SEND_SECRET;
  if (!url || !secret) throw new Error("FCM_WORKER_URL / FCM_SEND_SECRET not set");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Internal-Secret": secret },
    body: JSON.stringify({
      topic: `brief_${message.id}`,
      title: message.title.en,
      message: message.text.en,
      title_ur: message.title.ur,
      message_ur: message.text.ur,
      severity: message.severity,
      type: "daily_brief",
      alertId: `brief_${message.id}_${message.date}_${message.slot}`,
      slot: message.slot,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`FCM worker ${response.status}: ${(await response.text().catch(() => "")).slice(0, 200)}`);
}

// For tests: the rules and the words, without fetching or sending anything.
export { CITIES, situations, templateMessage, sameNumbers };

// ── Main ─────────────────────────────────────────────────────────────────────
// Runs only when started directly (node build_daily_brief.mjs ...), not when imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const cities = only.length ? CITIES.filter((city) => only.includes(city.id)) : CITIES;
  const now = localNow();
  const slot = slotArg || (now.minutes < 14 * 60 ? "morning" : "evening");
  if (!SLOT_START[slot]) throw new Error(`--slot must be morning or evening, not ${slot}`);
  const today = now.date;
  const payloads = await fetchForecasts(cities);
  const messages = cities.map((city, index) => {
    const f = facts(payloads[index], slot, today);
    const s = situations(f);
    const seed = Number(today.slice(8, 10)) + index;
    return { id: city.id, name: city.name, ur: city.ur, date: today, slot, facts: f, ...s, ...templateMessage(city, f, s, seed), writer: "template" };
  });

  if (useAi) {
    try {
      const reworded = await rewordWithAi(messages);
      let used = 0;
      for (const message of messages) {
        const candidate = reworded[message.id];
        if (!candidate?.en || !candidate?.ur) continue;
        if (!sameNumbers(message.text.en, candidate.en) || !sameNumbers(message.text.ur, candidate.ur)) {
          console.error(`${message.id}: the AI changed a number; keeping the template`);
          continue;
        }
        message.text = { en: String(candidate.en), ur: String(candidate.ur) };
        message.writer = CF_MODEL;
        used += 1;
      }
      console.log(`AI wording used for ${used} of ${messages.length} cities.`);
    } catch (error) {
      console.error(`AI wording failed, using templates: ${error instanceof Error ? error.message : error}`);
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "brief.json"), JSON.stringify({ generatedAt: new Date().toISOString(), date: today, slot, timezone: TIMEZONE, cities: messages }));

  if (send) {
    if (sendAt) {
      const [hh, mm] = sendAt.split(":").map(Number);
      const waitMs = (hh * 60 + mm - localNow().minutes) * 60_000;
      // Never wait more than 20 minutes: a run that starts that early is a mistake, so send rather than hang.
      if (waitMs > 0) {
        console.log(`Waiting ${Math.round(waitMs / 60_000)} min until ${sendAt} PKT...`);
        await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, 20 * 60_000)));
      }
    }
    let sent = 0;
    for (const message of messages) {
      try { await sendToTopic(message); sent += 1; } catch (error) { console.error(`${message.id}: ${error instanceof Error ? error.message : error}`); }
    }
    console.log(`Sent ${sent} of ${messages.length} city briefs.`);
    // A failed send turns the GitHub run red (and GitHub emails about it), instead of passing silently.
    if (sent < messages.length) {
      console.error(`::error title=Daily brief::only ${sent} of ${messages.length} city briefs were sent`);
      process.exitCode = 1;
    }
  } else {
    for (const m of messages) console.log(`\n[${m.id}] ${m.severity}\n${m.title.en}\n${m.text.en}\n${m.title.ur}\n${m.text.ur}`);
    console.log(`\nbrief.json: ${messages.length} cities. Nothing was sent (no --send).`);
  }
}
