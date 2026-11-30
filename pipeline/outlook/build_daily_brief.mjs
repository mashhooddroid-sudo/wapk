// WAPK daily brief: the next 24 hours for about 70 cities, as one short message per city in English and Urdu,
// with practical advice (hydrate in the heat, avoid early travel in dense fog, oranges in the winter sun...).
//
//   node build_daily_brief.mjs <out-dir> [--ai] [--send] [--only=lahore,mailsi]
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
    hourly: "temperature_2m,apparent_temperature,precipitation,weather_code,cloud_cover,cape,dew_point_2m,wind_speed_10m,wind_gusts_10m,is_day",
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

// ── The facts: 24 hours from the current hour ────────────────────────────────
const max = (values) => (values.length ? Math.max(...values) : null);
const min = (values) => (values.length ? Math.min(...values) : null);
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const finite = (values) => values.filter((value) => Number.isFinite(value));
const PARTS = [["night", 0, 6], ["morning", 6, 12], ["afternoon", 12, 18], ["evening", 18, 24]];

function localHourKey(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:00`;
}

function facts(payload, nowKey) {
  const { hourly } = payload;
  const wapk = logic.classifyForecast(payload, 0);
  const start = Math.max(0, hourly.time.findIndex((time) => time >= nowKey));
  const window = hourly.time.slice(start, start + 24).map((time, offset) => {
    const i = start + offset;
    return {
      time, hour: Number(time.slice(11, 13)), code: wapk.hours[i]?.code ?? hourly.weather_code[i], hail: Boolean(wapk.hours[i]?.hail),
      temp: hourly.temperature_2m[i], feels: hourly.apparent_temperature?.[i], mm: hourly.precipitation[i] || 0,
      cloud: hourly.cloud_cover[i], gust: hourly.wind_gusts_10m[i], uv: hourly.uv_index?.[i], pm: hourly.pm2_5?.[i],
    };
  });
  const day = window.filter((h) => h.hour >= 9 && h.hour < 18);
  const night = window.filter((h) => h.hour >= 18 || h.hour < 7);
  const temp = window[0]?.temp;
  const month = Number(nowKey.slice(5, 7));
  const elevation = payload.elevation ?? 0;

  let rain = 0, sleet = 0, snow = 0;
  const wetParts = new Set();
  for (const h of window) {
    if (h.mm < 0.1) continue;
    if (h.temp < 0.5) snow += h.mm; else if (h.temp <= 3) sleet += h.mm; else rain += h.mm;
    if (h.mm >= 0.3) wetParts.add(PARTS.find(([, from, to]) => h.hour >= from && h.hour < to)[0]);
  }
  // Fog: hours of fog (45-48) or dense fog (46+) in the night and morning; it lifts after the last such hour.
  const fogHours = window.filter((h) => h.hour <= 12 && h.code >= 45 && h.code <= 48);
  const denseHours = fogHours.filter((h) => h.code >= 46);
  const lastFog = fogHours.length ? Math.max(...fogHours.map((h) => h.hour)) : null;

  return {
    elevation, month, now: round(temp),
    high: round(max(finite(day.map((h) => h.temp))) ?? max(finite(window.map((h) => h.temp)))),
    low: round(min(finite(night.map((h) => h.temp))) ?? min(finite(window.map((h) => h.temp)))),
    feels: round(max(finite(day.map((h) => h.feels)))),
    dayCloud: round(mean(finite(day.map((h) => h.cloud)))),
    rainMm: round(rain, rain < 10 ? 1 : 0), sleetMm: round(sleet, 1), snowCm: round(snow, 0),
    wet: PARTS.map(([part]) => part).filter((part) => wetParts.has(part)),
    stormHours: window.filter((h) => h.code >= 95).length,
    hail: window.some((h) => h.hail && h.mm >= 0.1),
    fogHours: fogHours.length, denseFogHours: denseHours.length, fogUntil: lastFog === null ? null : Math.min(12, lastFog + 1),
    gust: round(max(finite(window.map((h) => h.gust)))),
    uv: round(max(finite(day.map((h) => h.uv)))),
    pm: round(max(finite(window.filter((h) => h.hour <= 11 || h.hour >= 18).map((h) => h.pm)))),
  };
}
function round(value, digits = 0) { return Number.isFinite(value) ? Number(value.toFixed(digits)) : null; }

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
  if (f.denseFogHours >= 2) hazards.push("denseFog");
  else if (f.fogHours >= 2) hazards.push("fog");
  if (f.gust >= 50) hazards.push("wind");
  if (f.feels >= 45) hazards.push("extremeHeat");
  else if (f.feels >= 40) hazards.push("heat");
  if (f.pm >= 150) hazards.push("smog");
  if (f.low <= 0 && f.elevation < 1500 && !hazards.includes("snow")) hazards.push("frost");

  const tips = [];
  const dry = f.rainMm < 0.5 && f.sleetMm < 0.5 && f.snowCm < 1 && f.stormHours === 0;
  const sunny = f.dayCloud !== null && f.dayCloud < 50;
  // Never invite people to sit outside in heavy smog, whatever the sky.
  const outdoorsOk = !(f.pm >= 150);
  if (outdoorsOk && dry && winter && sunny && f.high >= 12 && f.high <= 26) tips.push("winterSun");
  if (outdoorsOk && dry && !winter && f.high >= 20 && f.high <= 32 && f.gust < 40) tips.push("pleasant");
  if (dry && f.feels >= 35 && f.feels < 40) tips.push("warm");
  if (f.high !== null && f.high < 10) tips.push("coldDay");
  else if (f.low !== null && f.low <= 8 && f.low > 0) tips.push("coldNight");
  if (f.uv >= 9) tips.push("strongSun");
  return { hazards: hazards.slice(0, 2), tips: tips.slice(0, hazards.length ? 1 : 2) };
}

// ── The words ────────────────────────────────────────────────────────────────
const PART_EN = { night: "night", morning: "morning", afternoon: "afternoon", evening: "evening" };
const PART_UR = { night: "رات", morning: "صبح", afternoon: "دوپہر", evening: "شام" };
const joinEn = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const joinUr = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join("، ")} اور ${list.at(-1)}`);
const partsEn = (f) => (f.wet.length ? `in the ${joinEn(f.wet.map((p) => PART_EN[p]))}` : "at times");
const partsUr = (f) => (f.wet.length ? `${joinUr(f.wet.map((p) => PART_UR[p]))} کے وقت` : "وقفے وقفے سے");
const hourEn = (h) => (h === 12 ? "noon" : `${h} AM`);
const hourUr = (h) => (h === 12 ? "دوپہر 12 بجے" : `صبح ${h} بجے`);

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
    `Heavy rain expected, about ${f.rainMm} mm. Avoid low-lying roads and underpasses. 🌧️`,
    `موسلا دھار بارش متوقع ہے، تقریباً ${f.rainMm} ملی میٹر۔ نشیبی سڑکوں اور انڈر پاسز سے گریز کریں۔ 🌧️`],
  rain: (f) => [
    `Rain expected ${partsEn(f)}, about ${f.rainMm} mm. Keep an umbrella handy. ☔`,
    `${partsUr(f)} بارش متوقع ہے، تقریباً ${f.rainMm} ملی میٹر۔ چھتری ساتھ رکھیں۔ ☔`],
  snow: (f) => [
    `Snowfall expected, about ${f.snowCm} cm. Roads may be slippery: carry chains and warm clothes. ❄️`,
    `برف باری متوقع ہے، تقریباً ${f.snowCm} سینٹی میٹر۔ سڑکیں پھسلن والی ہو سکتی ہیں، چینز اور گرم کپڑے ساتھ رکھیں۔ ❄️`],
  sleet: () => [
    "Sleet (rain mixed with snow) expected. Drive carefully on hill roads. 🌨️",
    "برف آمیز بارش متوقع ہے۔ پہاڑی سڑکوں پر احتیاط سے گاڑی چلائیں۔ 🌨️"],
  denseFog: (f) => [
    `Dense fog until about ${hourEn(f.fogUntil)}. Avoid motorway travel early in the morning; if you must drive, use fog lights and keep your distance. 🌫️`,
    `تقریباً ${hourUr(f.fogUntil)} تک گہری دھند۔ صبح سویرے موٹروے پر سفر سے گریز کریں، ضروری ہو تو فوگ لائٹس استعمال کریں اور فاصلہ رکھیں۔ 🌫️`],
  fog: (f) => [
    `Fog until about ${hourEn(f.fogUntil)}. Drive slowly with headlights on. 🌫️`,
    `تقریباً ${hourUr(f.fogUntil)} تک دھند۔ ہیڈ لائٹس جلا کر آہستہ گاڑی چلائیں۔ 🌫️`],
  wind: (f) => [
    `Strong winds, gusts up to ${f.gust} km/h. Secure loose objects and stay away from weak walls and billboards. 💨`,
    `تیز ہوائیں، جھکڑ ${f.gust} کلومیٹر فی گھنٹہ تک۔ ڈھیلی اشیاء محفوظ کریں اور کمزور دیواروں اور بل بورڈز سے دور رہیں۔ 💨`],
  extremeHeat: (f) => [
    `Extreme heat: feels like ${f.feels}°C. Stay indoors from 12 to 4 PM, drink plenty of water and check on the elderly. 🥵`,
    `شدید گرمی: درجہ حرارت ${f.feels}°C محسوس ہوگا۔ دوپہر 12 سے 4 بجے تک گھر کے اندر رہیں، زیادہ پانی پئیں اور بزرگوں کا خیال رکھیں۔ 🥵`],
  heat: (f) => [
    `Hot day, feels like ${f.feels}°C. Keep yourself hydrated and avoid the midday sun. 💧`,
    `گرم دن، درجہ حرارت ${f.feels}°C محسوس ہوگا۔ پانی زیادہ پئیں اور دوپہر کی دھوپ سے بچیں۔ 💧`],
  smog: (f) => [
    `Heavy smog (PM2.5 about ${f.pm}). Wear a mask outdoors and keep windows closed in the morning and evening. 😷`,
    `شدید اسموگ (PM2.5 تقریباً ${f.pm})۔ باہر ماسک پہنیں اور صبح شام کھڑکیاں بند رکھیں۔ 😷`],
  frost: (f) => [
    `Frost likely tonight at ${f.low}°C. Protect plants and keep warm. 🥶`,
    `آج رات ${f.low}°C کے ساتھ کہرا پڑنے کا امکان ہے۔ پودوں کو بچائیں اور خود کو گرم رکھیں۔ 🥶`],
};

// Everyday tips; several wordings each, picked by date and city so the same city doesn't get the same line daily.
const TIP = {
  winterSun: [
    ["Enjoy the winter sunshine: a perfect afternoon for oranges in the sun. 🍊", "سردیوں کی دھوپ کا مزہ لیں، دوپہر میں دھوپ میں بیٹھ کر کینو کھانے کا بہترین وقت۔ 🍊"],
    ["Lovely sunny afternoon, have your chai out in the sun. ☕", "خوبصورت دھوپ والی دوپہر، چائے دھوپ میں بیٹھ کر پئیں۔ ☕"],
    ["Great weather for a walk in the afternoon sun. ☀️", "دوپہر کی دھوپ میں سیر کے لیے بہترین موسم۔ ☀️"],
  ],
  pleasant: [
    ["A pleasant day, good for outdoor plans. 🌤️", "خوشگوار دن، باہر کے پروگرام کے لیے موزوں۔ 🌤️"],
    ["Lovely weather today, enjoy it outdoors. 🌿", "آج موسم خوشگوار ہے، باہر نکل کر لطف اٹھائیں۔ 🌿"],
  ],
  warm: [["Warm day: drink water regularly. 💧", "گرم دن، باقاعدگی سے پانی پیتے رہیں۔ 💧"]],
  coldDay: [["Cold day: dress in warm layers. 🧥", "سرد دن، گرم کپڑوں کی تہیں پہنیں۔ 🧥"]],
  coldNight: [
    ["Keep a warm shawl or jacket for the evening. 🧣", "شام کے لیے گرم شال یا جیکٹ ساتھ رکھیں۔ 🧣"],
    ["Chilly evening ahead, a cup of hot soup or chai will help. 🍵", "شام ٹھنڈی ہوگی، گرم سوپ یا چائے کا کپ مزہ دے گا۔ 🍵"],
  ],
  strongSun: [["Strong sun at midday: use a cap or an umbrella. 🧢", "دوپہر میں تیز دھوپ، ٹوپی یا چھتری استعمال کریں۔ 🧢"]],
};

function templateMessage(city, f, s, seed) {
  const [skyEn, skyUr] = sky(f);
  const [nightEn, nightUr] = nightWord(f.low);
  const lead = s.hazards.includes("denseFog") || s.hazards.includes("fog") ? ["After the fog, ", "دھند کے بعد "] : ["", ""];
  const summaryEn = `${lead[0]}${lead[0] ? skyEn.toLowerCase() : skyEn} today, up to ${f.high}°C; ${nightEn} tonight, down to ${f.low}°C.`;
  const summaryUr = `آج ${lead[1]}${skyUr}، زیادہ سے زیادہ ${f.high}°C؛ رات ${nightUr}، کم سے کم ${f.low}°C۔`;
  const hazardLines = s.hazards.map((key) => HAZARD[key](f));
  const tipLines = s.tips.map((key, i) => TIP[key][(seed + i) % TIP[key].length]);
  const lines = [...hazardLines, [summaryEn, summaryUr], ...tipLines];
  const severe = s.hazards.some((key) => ["storm", "heavyRain", "snow", "denseFog", "wind", "extremeHeat", "smog"].includes(key));
  return {
    title: { en: `${city.name}: today's weather`, ur: `${city.ur}: آج کا موسم` },
    text: { en: lines.map((pair) => pair[0]).join(" "), ur: lines.map((pair) => pair[1]).join(" ") },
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
      alertId: `brief_${message.id}_${message.date}`,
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
  const nowKey = localHourKey();
  const payloads = await fetchForecasts(cities);
  const messages = cities.map((city, index) => {
    const f = facts(payloads[index], nowKey);
    const s = situations(f);
    const seed = Number(nowKey.slice(8, 10)) + index;
    return { id: city.id, name: city.name, ur: city.ur, date: nowKey.slice(0, 10), facts: f, ...s, ...templateMessage(city, f, s, seed), writer: "template" };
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
  fs.writeFileSync(path.join(outDir, "brief.json"), JSON.stringify({ generatedAt: new Date().toISOString(), from: nowKey, timezone: TIMEZONE, cities: messages }));

  if (send) {
    let sent = 0;
    for (const message of messages) {
      try { await sendToTopic(message); sent += 1; } catch (error) { console.error(`${message.id}: ${error instanceof Error ? error.message : error}`); }
    }
    console.log(`Sent ${sent} of ${messages.length} city briefs.`);
  } else {
    for (const m of messages) console.log(`\n[${m.id}] ${m.severity}\n${m.title.en}\n${m.text.en}\n${m.title.ur}\n${m.text.ur}`);
    console.log(`\nbrief.json: ${messages.length} cities. Nothing was sent (no --send).`);
  }
}
