// Provider adapters for the status page. Each adapter returns a list of apps
// in one normalized shape so the UI never has to know which host an app is on.
//
// Normalized app:
// {
//   id, provider: 'sevalla' | 'vercel', name, url, dashboardUrl,
//   deploy: { status: 'success'|'building'|'failed'|'cancelled'|'other'|'unknown',
//             raw, at, branch, commitMessage },
//   suspended: boolean,
//   health: { state: 'up'|'degraded'|'down'|'unknown', httpStatus, latencyMs, error }
// }

const SEVALLA_API = 'https://api.sevalla.com/v3';
const VERCEL_API = 'https://api.vercel.com';
const HEALTH_TIMEOUT_MS = 8000;
const PROVIDER_TIMEOUT_MS = 10000;

export function providersConfigured() {
  return {
    sevalla: Boolean(process.env.SEVALLA_API_KEY),
    vercel: Boolean(process.env.VERCEL_TOKEN),
  };
}

async function fetchJson(url, init = {}, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      let detail = '';
      try {
        const body = await res.json();
        detail = body?.error?.message || body?.message || '';
      } catch {
        /* non-JSON error body */
      }
      throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Sevalla
// ---------------------------------------------------------------------------

export function normalizeSevallaStatus(status) {
  switch (status) {
    case 'deploymentSuccess':
      return 'success';
    case 'deploymentInProgress':
      return 'building';
    case 'deploymentFailed':
      return 'failed';
    case 'deploymentCancelled':
      return 'cancelled';
    case 'deleting':
    case 'appDeletionFailed':
      return 'other';
    default:
      return 'unknown';
  }
}

/** Picks the domain a person would actually open: primary, then a live custom one, then the system one. */
export function pickSevallaDomain(domains = []) {
  if (!domains.length) return null;
  const usable = domains.filter((d) => d.is_enabled !== false && !d.is_wildcard);
  const pool = usable.length ? usable : domains;
  const primary = pool.find((d) => d.is_primary);
  if (primary) return primary.name;
  const activeCustom = pool.find((d) => d.type === 'CUSTOM' && d.status === 'ACTIVE');
  if (activeCustom) return activeCustom.name;
  const system = pool.find((d) => d.type === 'SYSTEM');
  if (system) return system.name;
  return pool[0].name;
}

/** Console deep link. The dashboard routes by the app's system name, and wants the company on the query string. */
export function sevallaConsoleUrl(app, companyId) {
  const base = `https://app.sevalla.com/app/${encodeURIComponent(app.name)}/overview`;
  return companyId ? `${base}?idCompany=${encodeURIComponent(companyId)}` : base;
}

export function normalizeSevallaApp(app, domains, latestDeployment, companyId = null) {
  const domain = pickSevallaDomain(domains);
  return {
    id: `sevalla:${app.id}`,
    provider: 'sevalla',
    name: app.display_name || app.name,
    systemName: app.name,
    url: domain ? `https://${domain}` : null,
    dashboardUrl: sevallaConsoleUrl(app, companyId),
    suspended: Boolean(app.is_suspended),
    deploy: {
      status: normalizeSevallaStatus(app.status),
      raw: app.status,
      at:
        latestDeployment?.finished_at ||
        latestDeployment?.started_at ||
        latestDeployment?.created_at ||
        app.updated_at ||
        null,
      branch: latestDeployment?.branch || null,
      commitMessage: latestDeployment?.commit_message || null,
    },
  };
}

async function sevallaGet(path, apiKey) {
  return fetchJson(`${SEVALLA_API}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
  });
}

async function sevallaListAll(path, apiKey) {
  const items = [];
  let offset = 0;
  const limit = 100;
  // Hard stop so a bad `total` can never loop forever.
  for (let page = 0; page < 20; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const body = await sevallaGet(`${path}${sep}limit=${limit}&offset=${offset}`, apiKey);
    const data = Array.isArray(body?.data) ? body.data : [];
    items.push(...data);
    offset += data.length;
    if (data.length < limit || offset >= (body?.total ?? 0)) break;
  }
  return items;
}

let cachedSevallaCompanyId;

/** The list endpoint omits company_id; one get-application call reveals it, and it never changes for a key. */
async function sevallaCompanyId(apps, apiKey) {
  if (process.env.SEVALLA_COMPANY_ID) return process.env.SEVALLA_COMPANY_ID;
  if (cachedSevallaCompanyId !== undefined) return cachedSevallaCompanyId;
  if (!apps.length) return null;
  try {
    const detail = await sevallaGet(`/applications/${apps[0].id}`, apiKey);
    cachedSevallaCompanyId = detail?.company_id || null;
  } catch {
    cachedSevallaCompanyId = null;
  }
  return cachedSevallaCompanyId;
}

export async function fetchSevallaApps() {
  const apiKey = process.env.SEVALLA_API_KEY;
  if (!apiKey) return { configured: false, apps: [] };

  const apps = (await sevallaListAll('/applications', apiKey))
    // Preview apps are per-branch throwaways; the status page is about the real ones.
    .filter((a) => a.type !== 'previewApp');

  const [companyId, enriched] = await Promise.all([
    sevallaCompanyId(apps, apiKey),
    Promise.all(
      apps.map(async (app) => {
        const [domains, deployments] = await Promise.allSettled([
          sevallaGet(`/applications/${app.id}/domains?limit=100`, apiKey),
          sevallaGet(`/applications/${app.id}/deployments?limit=1`, apiKey),
        ]);
        const domainList = domains.status === 'fulfilled' ? domains.value?.data || [] : [];
        const latest = deployments.status === 'fulfilled' ? deployments.value?.data?.[0] || null : null;
        return { app, domainList, latest };
      })
    ),
  ]);

  return {
    configured: true,
    apps: enriched.map(({ app, domainList, latest }) => normalizeSevallaApp(app, domainList, latest, companyId)),
  };
}

// ---------------------------------------------------------------------------
// Vercel
// ---------------------------------------------------------------------------

export function normalizeVercelState(state) {
  switch (state) {
    case 'READY':
      return 'success';
    case 'BUILDING':
    case 'INITIALIZING':
    case 'QUEUED':
      return 'building';
    case 'ERROR':
      return 'failed';
    case 'CANCELED':
      return 'cancelled';
    case 'BLOCKED':
    case 'DELETED':
      return 'other';
    default:
      return 'unknown';
  }
}

/** The current production deployment: `targets.production` when present, else the newest production entry in latestDeployments. */
export function pickVercelProductionDeployment(project) {
  if (project?.targets?.production) return project.targets.production;
  const prod = (project?.latestDeployments || [])
    .filter((d) => d.target === 'production')
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return prod[0] || null;
}

const isVercelPreviewAlias = (a) =>
  a.environment === 'preview' || a.target === 'PREVIEW' || Boolean(a.gitBranch);

/** Production hostname: a custom domain first, then the shortest *.vercel.app alias, then the deployment URL. */
export function pickVercelDomain(project, prodDeployment) {
  const aliases = (project?.alias || [])
    .filter((a) => a.domain && !isVercelPreviewAlias(a) && !a.redirect)
    .map((a) => a.domain);
  const custom = aliases.filter((d) => !d.endsWith('.vercel.app'));
  const pool = custom.length ? custom : aliases;
  if (pool.length) {
    // Prefer the bare domain over www. when both are present, then the shortest name.
    return [...pool].sort((a, b) => {
      const aw = a.startsWith('www.') ? 1 : 0;
      const bw = b.startsWith('www.') ? 1 : 0;
      return aw - bw || a.length - b.length;
    })[0];
  }
  const depAlias = (prodDeployment?.alias || []).find(Boolean);
  if (depAlias) return depAlias.replace(/^https?:\/\//, '');
  if (prodDeployment?.url) return prodDeployment.url.replace(/^https?:\/\//, '');
  return null;
}

export function normalizeVercelProject(project, teamSlug) {
  const prod = pickVercelProductionDeployment(project);
  const domain = pickVercelDomain(project, prod);
  const meta = prod?.meta || {};
  return {
    id: `vercel:${project.id}`,
    provider: 'vercel',
    name: project.name,
    systemName: project.name,
    url: domain ? `https://${domain}` : null,
    dashboardUrl: teamSlug
      ? `https://vercel.com/${teamSlug}/${project.name}`
      : 'https://vercel.com/dashboard',
    suspended: false,
    deploy: {
      status: normalizeVercelState(prod?.readyState),
      raw: prod?.readyState || null,
      at: prod?.readyAt || prod?.createdAt || project.updatedAt || null,
      branch: meta.githubCommitRef || meta.gitlabCommitRef || meta.bitbucketCommitRef || null,
      commitMessage:
        meta.githubCommitMessage || meta.gitlabCommitMessage || meta.bitbucketCommitMessage || null,
    },
  };
}

function vercelUrl(path, params = {}) {
  const url = new URL(`${VERCEL_API}${path}`);
  if (process.env.VERCEL_TEAM_ID) url.searchParams.set('teamId', process.env.VERCEL_TEAM_ID);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  return url.toString();
}

let cachedTeamSlug;

async function vercelTeamSlug(headers) {
  if (process.env.VERCEL_TEAM_SLUG) return process.env.VERCEL_TEAM_SLUG;
  if (!process.env.VERCEL_TEAM_ID) return null;
  if (cachedTeamSlug !== undefined) return cachedTeamSlug;
  try {
    const team = await fetchJson(`${VERCEL_API}/v2/teams/${process.env.VERCEL_TEAM_ID}`, { headers });
    cachedTeamSlug = team?.slug || null;
  } catch {
    cachedTeamSlug = null;
  }
  return cachedTeamSlug;
}

export async function fetchVercelApps() {
  const token = process.env.VERCEL_TOKEN;
  if (!token) return { configured: false, apps: [] };
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };

  const projects = [];
  let from;
  for (let page = 0; page < 20; page++) {
    const body = await fetchJson(
      vercelUrl('/v10/projects', { limit: 100, ...(from ? { from } : {}) }),
      { headers }
    );
    const list = Array.isArray(body) ? body : body?.projects || [];
    projects.push(...list);
    const next = Array.isArray(body) ? null : body?.pagination?.next;
    if (!next || !list.length) break;
    from = next;
  }

  const teamSlug = await vercelTeamSlug(headers);
  return { configured: true, apps: projects.map((p) => normalizeVercelProject(p, teamSlug)) };
}

// ---------------------------------------------------------------------------
// Live HTTP health check
// ---------------------------------------------------------------------------

// Paths tried, in order, when "/" answers 404 or 405. API-only services such as the
// MCP servers and webhooks have no home page, but most expose one of these.
export const HEALTH_PATHS = ['/healthz', '/health', '/api/health'];

/**
 * Per-app health path overrides from STATUS_HEALTH_PATHS, e.g.
 *   "shipstation-mcp-labels=/mcp/ping, Waypost MCP=/healthz"
 * Keys match an app's display name, system name or hostname, case-insensitively.
 */
export function parseHealthOverrides(raw = process.env.STATUS_HEALTH_PATHS) {
  const map = new Map();
  if (!raw) return map;
  for (const entry of raw.split(',')) {
    const eq = entry.indexOf('=');
    if (eq < 1) continue;
    const key = entry.slice(0, eq).trim().toLowerCase();
    let path = entry.slice(eq + 1).trim();
    if (!key || !path) continue;
    if (!path.startsWith('/')) path = `/${path}`;
    map.set(key, path);
  }
  return map;
}

export function healthPathFor(app, overrides) {
  if (!overrides?.size) return null;
  const host = (() => {
    try {
      return app.url ? new URL(app.url).host : null;
    } catch {
      return null;
    }
  })();
  for (const key of [app.name, app.systemName, host]) {
    if (key && overrides.has(String(key).toLowerCase())) return overrides.get(String(key).toLowerCase());
  }
  return null;
}

export function classifyHealth(httpStatus) {
  if (httpStatus == null) return 'down';
  if (httpStatus >= 500) return 'degraded';
  // 2xx/3xx/4xx all mean the app answered. A 401/403 on "/" is an app that is up but private.
  return 'up';
}

/** One GET; returns { status, latencyMs } or throws (network error / timeout). */
async function probe(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'hemlock-oak-status/1.0', Accept: 'application/json,text/html,*/*' },
    });
    // Only the status line matters. Cancel the body to free the socket.
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    return { status: res.status, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function failure(err, timeoutMs, latencyMs, path) {
  const timedOut = err?.name === 'AbortError';
  return {
    state: 'down',
    httpStatus: null,
    latencyMs,
    path,
    error: timedOut
      ? `Timed out after ${Math.round(timeoutMs / 1000)}s`
      : err?.cause?.code || err?.message || 'Request failed',
  };
}

/**
 * Live check. With an explicit `path`, only that endpoint is consulted and it must return 2xx.
 * Otherwise "/" is checked first; a 404/405 there triggers the HEALTH_PATHS probe, and an app
 * that answers 404 everywhere is reported as `unknown` rather than `up`, since a platform edge
 * returns the same 404 for an app that is not running at all.
 */
export async function checkHealth(url, { path = null, timeoutMs = HEALTH_TIMEOUT_MS } = {}) {
  if (!url) return { state: 'unknown', httpStatus: null, latencyMs: null, path: null, error: 'No public URL' };
  const base = url.replace(/\/+$/, '');
  const started = Date.now();

  if (path) {
    try {
      const { status, latencyMs } = await probe(`${base}${path}`, timeoutMs);
      if (status >= 200 && status < 300) return { state: 'up', httpStatus: status, latencyMs, path, error: null };
      return {
        state: 'degraded',
        httpStatus: status,
        latencyMs,
        path,
        error: `Health endpoint ${path} returned ${status}`,
      };
    } catch (err) {
      return failure(err, timeoutMs, Date.now() - started, path);
    }
  }

  let root;
  try {
    root = await probe(base, timeoutMs);
  } catch (err) {
    return failure(err, timeoutMs, Date.now() - started, '/');
  }
  if (root.status !== 404 && root.status !== 405) {
    return { state: classifyHealth(root.status), httpStatus: root.status, latencyMs: root.latencyMs, path: '/', error: null };
  }

  // No home page. Look for a health endpoint before deciding anything.
  for (const candidate of HEALTH_PATHS) {
    try {
      const { status, latencyMs } = await probe(`${base}${candidate}`, timeoutMs);
      if (status >= 200 && status < 300) return { state: 'up', httpStatus: status, latencyMs, path: candidate, error: null };
      if (status >= 500) {
        return { state: 'degraded', httpStatus: status, latencyMs, path: candidate, error: `${candidate} returned ${status}` };
      }
    } catch (err) {
      return failure(err, timeoutMs, Date.now() - started, candidate);
    }
  }
  return {
    state: 'unknown',
    httpStatus: root.status,
    latencyMs: root.latencyMs,
    path: '/',
    error: `Responds ${root.status}, no health endpoint found`,
  };
}

/** Rolls deploy status, suspension and the live check into one headline state for a card. */
export function overallState(app) {
  if (app.suspended) return 'down';
  if (app.health?.state === 'down') return 'down';
  if (app.deploy?.status === 'failed') return 'degraded';
  if (app.health?.state === 'degraded') return 'degraded';
  if (app.deploy?.status === 'building') return 'degraded';
  if (app.health?.state === 'up') return 'up';
  return 'unknown';
}
