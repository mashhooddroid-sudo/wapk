// Starts the forecast build (GitHub Actions workflow forecast-data.yml) as soon as a new ECMWF run is out.
//
// GitHub's own hourly schedule is "best effort": in December 2026 it started the build only 1-5 times a day, so new
// runs waited hours. Every 10 minutes this checks ECMWF's Google Cloud mirror for the newest run whose 0.1° files
// are complete (what the build waits for) and, if it is newer than the published forecast and no build is already
// running or was just started, asks GitHub to run the build. Free plan: one Cron Trigger, a few requests a check.
//
// Secret: GITHUB_TOKEN – a fine-grained GitHub token for mashhooddroid-sudo/wapk only, permission "Actions: Read and
// write". Set with: npx wrangler@4 secret put GITHUB_TOKEN -c forecast-timer/wrangler.jsonc
const REPO = 'mashhooddroid-sudo/wapk';
const WORKFLOW = 'forecast-data.yml';
const MIRROR = 'https://storage.googleapis.com/ecmwf-open-data';
const PUBLISHED = 'https://wapk-forecast.pages.dev/latest.json';
// The build uses the first 90 h of the newest run (06Z and 18Z runs end there), so a run counts once 90 h is out.
const FRESH_HOURS = 90;
const FULL_HOURS = 168;
// Do not start another build within this many minutes of the last one (a build takes 15-60 minutes).
const QUIET_MINUTES = 25;

const pad = (value) => String(value).padStart(2, '0');

async function exists(url) {
  const response = await fetch(url, { method: 'HEAD', cf: { cacheTtl: 0 } });
  return response.ok;
}

// The newest run with both the 0.25° and the 0.1° files complete on the mirror.
async function newestRun(now) {
  const start = new Date(now);
  start.setUTCMinutes(0, 0, 0);
  start.setUTCHours(start.getUTCHours() - (start.getUTCHours() % 6));
  for (let back = 0; back < 6; back += 1) {
    const run = new Date(start.getTime() - back * 6 * 3600 * 1000);
    const day = `${run.getUTCFullYear()}${pad(run.getUTCMonth() + 1)}${pad(run.getUTCDate())}`, hour = pad(run.getUTCHours());
    // 00Z and 12Z runs go on to the end of the week; wait for their last step so the whole week updates at once.
    const last = run.getUTCHours() % 12 === 0 ? FULL_HOURS : FRESH_HOURS;
    const stem = `${MIRROR}/${day}/${hour}z/ifs`, file = `${day}${hour}0000-${last}h-oper-fc`;
    const [coarse, fine] = await Promise.all([exists(`${stem}/0p25/oper/${file}.index`), exists(`${stem}/0p1/oper/${file}-sfc.index`)]);
    if (coarse && fine) return run;
  }
  return null;
}

// The token as entered, without the invisible byte-order mark Windows PowerShell put in front of it when it was
// piped to wrangler (GitHub then answered 401 to every request, so the timer never started a build).
const token = (env) => String(env.GITHUB_TOKEN || '').replace(/^\uFEFF/, '').trim();

async function github(env, path, init = {}) {
  return fetch(`https://api.github.com/repos/${REPO}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token(env)}`, Accept: 'application/vnd.github+json', 'User-Agent': 'wapk-forecast-timer', 'X-GitHub-Api-Version': '2022-11-28', ...init.headers },
  });
}

async function check(env, now = Date.now()) {
  const [run, published] = await Promise.all([
    newestRun(now),
    fetch(PUBLISHED, { cf: { cacheTtl: 0 } }).then((response) => (response.ok ? response.json() : null)).catch(() => null),
  ]);
  if (!run) return { action: 'none', reason: 'no complete run found on the mirror' };
  const live = published?.run ? new Date(published.run) : null;
  if (live && live >= run) return { action: 'none', reason: `published ${published.run} is current`, newest: run.toISOString() };
  // Is a build already running, queued, or just started (including GitHub's own scheduled one)?
  const response = await github(env, `/actions/workflows/${WORKFLOW}/runs?per_page=5`);
  if (!response.ok) return { action: 'error', reason: `GitHub runs list returned ${response.status}` };
  const runs = (await response.json()).workflow_runs || [];
  const busy = runs.find((item) => item.status !== 'completed' || now - Date.parse(item.created_at) < QUIET_MINUTES * 60000);
  if (busy) return { action: 'wait', reason: `build ${busy.id} is ${busy.status} (started ${busy.created_at})`, newest: run.toISOString() };
  const dispatch = await github(env, `/actions/workflows/${WORKFLOW}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
  if (dispatch.status !== 204) return { action: 'error', reason: `GitHub dispatch returned ${dispatch.status}: ${(await dispatch.text()).slice(0, 200)}` };
  return { action: 'started', newest: run.toISOString(), published: published?.run || null };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(check(env, event.scheduledTime).then((result) => console.log(JSON.stringify(result))));
  },
  // A plain status page (read-only: it never starts a build), to see what the timer would do now.
  async fetch(request, env) {
    const run = await newestRun(Date.now());
    const published = await fetch(PUBLISHED, { cf: { cacheTtl: 0 } }).then((response) => response.json()).catch(() => null);
    return Response.json({ newestOnMirror: run?.toISOString() || null, published: published?.run || null, upToDate: Boolean(run && published?.run && new Date(published.run) >= run) });
  },
};
