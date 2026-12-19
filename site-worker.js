// weatherpk.com is static files (deploy.ps1). This script runs only for /outlook and /ur/outlook
// (run_worker_first in weatherpk.wrangler.jsonc): it writes the latest written outlook into the page, so it can be read
// and indexed without running the app. outlook.js then draws the full outlook over it. Everything else is served
// directly from the files.
const OUTLOOK_URL = 'https://wapk-forecast.pages.dev/outlook.json';
const PAGES = { '/outlook': 'en', '/ur/outlook': 'ur' };
const LABELS = {
  en: { advisories: 'Advisories', days: 'Day by day', snow: 'Snowline', regions: 'Regions', updated: 'Updated' },
  ur: { advisories: 'انتباہ', days: 'روزانہ موسم', snow: 'برف باری کی حد', regions: 'علاقے', updated: 'تازہ کاری' },
};

const esc = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function outlookHtml(data, lang) {
  const text = data.text;
  if (!text) return '';
  const t = (pair) => esc(pair?.[lang] || pair?.en);
  const L = LABELS[lang];
  const day = new Intl.DateTimeFormat(lang === 'ur' ? 'ur-PK' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Karachi' });
  const card = (className, title, body) => `<section class="card outlook-card ${className}"><h2 class="outlook-card-title">${title}</h2>${body}</section>`;
  const parts = [`<section class="card outlook-lead"><p class="outlook-headline">${t(text.headline)}</p><p class="outlook-overview">${t(text.overview)}</p></section>`];
  if (text.advisories?.length) parts.push(card('outlook-advisories', L.advisories, `<ul class="outlook-advisory-list">${text.advisories.map((item) => `<li>${t(item)}</li>`).join('')}</ul>`));
  const grid = [];
  if (text.days?.length) grid.push(card('outlook-days', L.days, text.days.map((d) => `<article class="outlook-day"><h3>${esc(day.format(new Date(`${d.date}T12:00:00+05:00`)))} · ${t(d.title)}</h3><p>${t(d.text)}</p></article>`).join('')));
  if (text.snow) grid.push(card('outlook-snow', L.snow, `<p>${t(text.snow)}</p>`));
  parts.push(`<div class="outlook-grid">${grid.join('')}</div>`);
  if (text.regions?.length) {
    const names = Object.fromEntries((data.regions || []).map((region) => [region.id, region[lang] || region.en]));
    parts.push(card('outlook-regions', L.regions, text.regions.map((region) => `<section class="outlook-region"><h3>${esc(names[region.id] || region.id)}</h3><p>${t(region.text)}</p></section>`).join('')));
  }
  return parts.join('');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const lang = PAGES[url.pathname];
    const page = await env.ASSETS.fetch(request);
    if (!lang || !page.ok || !(page.headers.get('content-type') || '').includes('text/html')) return page;

    let data = null;
    try {
      const response = await fetch(OUTLOOK_URL, { cf: { cacheTtl: 300, cacheEverything: true }, signal: AbortSignal.timeout(4000) });
      if (response.ok) data = await response.json();
    } catch { /* the page still works: outlook.js loads the outlook in the browser */ }
    const body = data ? outlookHtml(data, lang) : '';
    if (!body) return page;

    const headline = data.text.headline?.[lang] || data.text.headline?.en;
    const rewriter = new HTMLRewriter()
      .on('#outlookBody', {
        element(element) {
          element.setAttribute('data-prerendered', '');
          element.setAttribute('lang', lang);
          element.setAttribute('dir', lang === 'ur' ? 'rtl' : 'ltr');
          if (lang === 'ur') element.setAttribute('class', 'outlook-body is-urdu');
          element.setInnerContent(body, { html: true });
        },
      })
      .on('#outlookUpdated', { element(element) { element.setInnerContent(new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' }).format(new Date(data.generatedAt))); } });
    if (headline) {
      // The week's headline becomes the description search engines show under the link.
      const description = { element(element) { element.setAttribute('content', headline); } };
      rewriter.on('meta[name="description"]', description).on('meta[property="og:description"]', description);
    }
    const response = rewriter.transform(page);
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'public, max-age=300');
    headers.delete('ETag');
    return new Response(response.body, { status: response.status, headers });
  },
};
