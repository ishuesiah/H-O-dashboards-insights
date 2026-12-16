import { verifySession } from '../auth/check.js';
import {
  providersConfigured,
  fetchSevallaApps,
  fetchVercelApps,
  checkHealth,
  overallState,
  parseHealthOverrides,
  healthPathFor,
} from './_providers.js';

// Fan-out to two provider APIs plus one live check per app; give it more than the default budget.
export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (!verifySession(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const configured = providersConfigured();

  const [sevalla, vercel] = await Promise.allSettled([fetchSevallaApps(), fetchVercelApps()]);

  const providerResult = (key, settled) => ({
    configured: configured[key],
    error: settled.status === 'fulfilled' ? null : settled.reason?.message || 'Failed to fetch',
  });

  const providers = {
    sevalla: providerResult('sevalla', sevalla),
    vercel: providerResult('vercel', vercel),
  };

  const apps = [
    ...(sevalla.status === 'fulfilled' ? sevalla.value.apps : []),
    ...(vercel.status === 'fulfilled' ? vercel.value.apps : []),
  ];

  // Live checks run in parallel; each has its own timeout so one slow app can't stall the page.
  const overrides = parseHealthOverrides();
  const healths = await Promise.all(
    apps.map((app) =>
      app.suspended
        ? Promise.resolve({ state: 'down', httpStatus: null, latencyMs: null, path: null, error: 'Suspended' })
        : checkHealth(app.url, { path: healthPathFor(app, overrides) })
    )
  );

  const withHealth = apps
    .map((app, i) => {
      const next = { ...app, health: healths[i] };
      return { ...next, state: overallState(next) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

  const summary = withHealth.reduce(
    (acc, app) => {
      acc[app.state] = (acc[app.state] || 0) + 1;
      acc.total += 1;
      return acc;
    },
    { total: 0, up: 0, degraded: 0, down: 0, unknown: 0 }
  );

  return res.status(200).json({
    timestamp: new Date().toISOString(),
    providers,
    summary,
    apps: withHealth,
  });
}
