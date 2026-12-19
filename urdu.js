(() => {
  'use strict';

  // Urdu city pages (/ur/weather/<city>): the weather now and the next 7 days, in Urdu, for window.WEATHERPK_CITY.
  // The same forecast model as the English pages (ECMWF IFS).
  const city = window.WEATHERPK_CITY;
  const now = document.getElementById('urNow');
  const week = document.getElementById('urWeek');
  if (!city || !now || !week) return;

  const CONDITIONS = {
    0: 'مطلع صاف', 1: 'مطلع زیادہ تر صاف', 2: 'جزوی طور پر ابر آلود', 3: 'ابر آلود',
    45: 'دھند', 48: 'دھند اور کہر',
    51: 'ہلکی بوندا باندی', 53: 'بوندا باندی', 55: 'تیز بوندا باندی', 56: 'جمنے والی بوندا باندی', 57: 'جمنے والی بوندا باندی',
    61: 'ہلکی بارش', 63: 'بارش', 65: 'تیز بارش', 66: 'جمنے والی بارش', 67: 'جمنے والی بارش',
    71: 'ہلکی برف باری', 73: 'برف باری', 75: 'شدید برف باری', 77: 'برف کے دانے',
    80: 'ہلکی بارش کی بوچھاڑ', 81: 'بارش کی بوچھاڑ', 82: 'موسلا دھار بارش', 85: 'برف باری', 86: 'شدید برف باری',
    95: 'گرج چمک کے ساتھ بارش', 96: 'گرج چمک کے ساتھ بارش اور ژالہ باری', 99: 'گرج چمک کے ساتھ بارش اور ژالہ باری',
  };
  const condition = (code) => CONDITIONS[code] ?? 'ابر آلود';
  const hail = (code) => code === 96 || code === 99;
  const icon = (code, isDay) => window.AtmosIcons?.weather(code, isDay, hail(code)) || '';
  const round = (value) => (Number.isFinite(value) ? Math.round(value) : '–');
  // Left-to-right isolates keep "19°" and "8:24 PM" the right way round inside right-to-left Urdu text.
  const ltr = (text) => `\u2066${text}\u2069`;
  const zone = 'Asia/Karachi';
  const weekday = new Intl.DateTimeFormat('ur-PK', { weekday: 'long', timeZone: zone });
  const date = new Intl.DateTimeFormat('ur-PK', { day: 'numeric', month: 'long', timeZone: zone, numberingSystem: 'latn' });
  const clock = new Intl.DateTimeFormat('ur-PK', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zone, numberingSystem: 'latn' });

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function iconNode(code, isDay) {
    const span = el('span', 'ur-icon');
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = icon(code, isDay);
    return span;
  }

  function render(data) {
    const c = data.current;
    const temp = el('p', 'ur-temp');
    temp.dir = 'ltr';
    temp.textContent = `${round(c.temperature_2m)}°`;
    const main = el('div', 'ur-now-main');
    main.append(iconNode(c.weather_code, c.is_day), temp);
    const details = el('div', 'ur-now-text');
    const today = data.daily;
    details.append(
      el('p', 'ur-condition', condition(c.weather_code)),
      el('p', null, `آج: زیادہ سے زیادہ ${ltr(`${round(today.temperature_2m_max[0])}°`)}، کم سے کم ${ltr(`${round(today.temperature_2m_min[0])}°`)}`),
    );
    const facts = el('dl', 'ur-facts');
    [
      ['محسوس ہوتا ہے', ltr(`${round(c.apparent_temperature)}°`)],
      ['نمی', ltr(`${round(c.relative_humidity_2m)}%`)],
      ['ہوا', `${round(c.wind_speed_10m)} کلومیٹر فی گھنٹہ`],
    ].forEach(([label, value]) => {
      const item = el('div');
      item.append(el('dt', null, label), el('dd', null, value));
      facts.append(item);
    });
    const updated = el('p', 'ur-updated', `تازہ ترین: ${ltr(clock.format(new Date()))}`);
    now.replaceChildren(main, details, facts, updated);

    const days = today.time.map((day, i) => {
      const at = new Date(`${day}T12:00:00+05:00`);
      const item = el('li', 'ur-day');
      const name = el('p', 'ur-day-name');
      name.append(el('b', null, i === 0 ? 'آج' : i === 1 ? 'کل' : weekday.format(at)), el('span', null, date.format(at)));
      const text = el('p', 'ur-day-text', condition(today.weather_code[i]));
      const rain = today.precipitation_sum[i];
      const snow = today.snowfall_sum?.[i];
      if (snow >= 0.5) text.append(el('span', 'ur-day-rain', ` · ${round(snow)} سینٹی میٹر برف`));
      else if (rain >= 0.5) text.append(el('span', 'ur-day-rain', ` · ${round(rain)} ملی میٹر بارش`));
      const temps = el('p', 'ur-day-temps');
      temps.dir = 'ltr';
      temps.append(el('b', null, `${round(today.temperature_2m_max[i])}°`), el('span', null, `${round(today.temperature_2m_min[i])}°`));
      item.append(name, iconNode(today.weather_code[i], true), text, temps);
      return item;
    });
    week.replaceChildren(...days);
  }

  async function load() {
    const parameters = new URLSearchParams({
      latitude: String(city.latitude), longitude: String(city.longitude), timezone: zone, forecast_days: '7', models: 'ecmwf_ifs',
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum',
    });
    const request = () => fetch(`https://api.open-meteo.com/v1/forecast?${parameters}`, { signal: AbortSignal.timeout(15_000) })
      .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.json(); });
    try {
      // One retry: on some networks the first attempt fails and the next one goes through.
      render(await request().catch(() => new Promise((done) => setTimeout(done, 800)).then(request)));
    } catch {
      now.replaceChildren(el('p', 'ur-loading', 'موسم لوڈ نہیں ہو سکا۔ انٹرنیٹ کنکشن چیک کر کے صفحہ دوبارہ کھولیں۔'));
      week.replaceChildren();
    }
  }

  load();
  // Fresh weather when the page comes back after a while in the background.
  let shownAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - shownAt > 15 * 60 * 1000) { shownAt = Date.now(); load(); }
  });
})();
