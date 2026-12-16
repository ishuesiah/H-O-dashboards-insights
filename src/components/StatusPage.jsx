import { useStatus } from '../hooks/useStatus'

const STATE_META = {
  up: { label: 'Operational', dot: 'bg-emerald-500', text: 'text-emerald-700', ring: 'border-emerald-500' },
  degraded: { label: 'Degraded', dot: 'bg-amber-500', text: 'text-amber-700', ring: 'border-amber-500' },
  down: { label: 'Down', dot: 'bg-ho-burgundy', text: 'text-ho-burgundy', ring: 'border-ho-burgundy' },
  unknown: { label: 'Unknown', dot: 'bg-gray-400', text: 'text-gray-600', ring: 'border-gray-400' },
}

const DEPLOY_LABEL = {
  success: 'Deployed',
  building: 'Deploying',
  failed: 'Deploy failed',
  cancelled: 'Deploy cancelled',
  other: 'Deploy state',
  unknown: 'No deploy info',
}

const PROVIDER_META = {
  sevalla: { label: 'Sevalla', badge: 'bg-ho-forest text-white', dashboard: 'https://app.sevalla.com' },
  vercel: { label: 'Vercel', badge: 'bg-ho-charcoal text-white', dashboard: 'https://vercel.com/dashboard' },
}

function relativeTime(iso) {
  if (!iso) return null
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null
  const diff = Date.now() - then
  const minutes = Math.round(diff / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} hr ago`
  const days = Math.round(hours / 24)
  if (days < 60) return `${days} days ago`
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function StatusDot({ state, pulse = false }) {
  const meta = STATE_META[state] || STATE_META.unknown
  return (
    <span className="relative inline-flex h-3 w-3" aria-hidden="true">
      {pulse && <span className={`absolute inline-flex h-full w-full rounded-full ${meta.dot} opacity-50 animate-ping`} />}
      <span className={`relative inline-flex h-3 w-3 rounded-full ${meta.dot}`} />
    </span>
  )
}

function Banner({ summary, timestamp, isValidating, onRefresh }) {
  let state = 'up'
  let headline = 'All systems operational'
  if (summary.down > 0) {
    state = 'down'
    headline = `${summary.down} ${summary.down === 1 ? 'app is' : 'apps are'} down`
  } else if (summary.degraded > 0) {
    state = 'degraded'
    headline = `${summary.degraded} ${summary.degraded === 1 ? 'app needs' : 'apps need'} attention`
  } else if (summary.total === 0) {
    state = 'unknown'
    headline = 'No apps found'
  }
  const meta = STATE_META[state]

  return (
    <div className={`bg-white shadow-sm border-l-4 ${meta.ring} px-6 py-5 flex flex-wrap items-center justify-between gap-4`}>
      <div className="flex items-center gap-3">
        <StatusDot state={state} pulse={state !== 'up'} />
        <div>
          <div className={`text-xl font-light ${meta.text}`}>{headline}</div>
          <div className="text-xs text-ho-bronze mt-0.5">
            {summary.total} {summary.total === 1 ? 'app' : 'apps'} monitored
            {summary.up > 0 && ` · ${summary.up} operational`}
            {summary.unknown > 0 && ` · ${summary.unknown} unknown`}
          </div>
        </div>
      </div>
      <div className="text-xs text-ho-charcoal/70 flex items-center gap-3">
        <span>
          Checked {relativeTime(timestamp) || '—'}
          {isValidating && <span className="ml-2 text-ho-bronze">refreshing…</span>}
        </span>
        <button
          onClick={onRefresh}
          className="text-ho-forest hover:text-ho-bronze underline"
        >
          Check now
        </button>
      </div>
    </div>
  )
}

function AppCard({ app }) {
  const meta = STATE_META[app.state] || STATE_META.unknown
  const provider = PROVIDER_META[app.provider] || { label: app.provider, badge: 'bg-gray-500 text-white' }
  const health = app.health || {}
  const deploy = app.deploy || {}
  // For states we don't map (e.g. Vercel BLOCKED), the raw provider value says more than a placeholder.
  const deployLabel =
    deploy.status === 'other' && deploy.raw ? `Deploy ${String(deploy.raw).toLowerCase()}` : DEPLOY_LABEL[deploy.status] || DEPLOY_LABEL.unknown
  const deployTone =
    deploy.status === 'failed' ? 'text-ho-burgundy' : deploy.status === 'building' ? 'text-amber-700' : 'text-ho-charcoal/70'

  let healthLine
  if (app.suspended) healthLine = 'Suspended on ' + provider.label
  else if (health.state === 'unknown') healthLine = health.error || 'No public URL to check'
  else if (health.state === 'down') healthLine = health.error || 'Not responding'
  else if (health.state === 'degraded' && health.error) healthLine = health.error
  else {
    healthLine = `HTTP ${health.httpStatus} · ${health.latencyMs} ms`
    // Say which endpoint answered when it was not the home page, so a /healthz check is visible as such.
    if (health.path && health.path !== '/') healthLine += ` · ${health.path}`
  }

  return (
    <div className={`bg-white shadow-sm border-l-4 ${meta.ring} p-5 flex flex-col gap-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusDot state={app.state} pulse={app.state === 'down'} />
            <h3 className="text-base font-medium text-ho-charcoal truncate" title={app.name}>{app.name}</h3>
          </div>
          {app.url ? (
            <a
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-ho-forest hover:text-ho-bronze truncate block mt-1"
              title={app.url}
            >
              {hostOf(app.url)}
            </a>
          ) : (
            <div className="text-xs text-ho-charcoal/50 mt-1">No public domain</div>
          )}
        </div>
        <span className={`shrink-0 text-[10px] uppercase tracking-wider px-2 py-1 ${provider.badge}`}>
          {provider.label}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <dt className="text-ho-charcoal/60">Status</dt>
        <dd className={`${meta.text} font-medium text-right`}>{meta.label}</dd>
        <dt className="text-ho-charcoal/60">Response</dt>
        <dd className="text-ho-charcoal text-right truncate" title={healthLine}>{healthLine}</dd>
        <dt className="text-ho-charcoal/60">Deploy</dt>
        <dd className={`${deployTone} text-right`}>
          {deployLabel}
          {deploy.at && <span className="text-ho-charcoal/50"> · {relativeTime(deploy.at)}</span>}
        </dd>
      </dl>

      {(deploy.commitMessage || deploy.branch) && (
        <div className="text-xs text-ho-charcoal/60 truncate border-t border-ho-cream pt-2" title={deploy.commitMessage || ''}>
          {deploy.branch && <span className="font-mono text-ho-bronze mr-2">{deploy.branch}</span>}
          {deploy.commitMessage && <span>{deploy.commitMessage.split('\n')[0]}</span>}
        </div>
      )}

      <div className="flex gap-4 text-xs mt-auto pt-1">
        {app.url && (
          <a href={app.url} target="_blank" rel="noopener noreferrer" className="text-ho-forest hover:text-ho-bronze">
            Open app →
          </a>
        )}
        <a href={app.dashboardUrl} target="_blank" rel="noopener noreferrer" className="text-ho-forest hover:text-ho-bronze">
          {provider.label} console →
        </a>
      </div>
    </div>
  )
}

function ProviderNotice({ providerKey, info }) {
  const provider = PROVIDER_META[providerKey]
  if (info.configured && !info.error) return null
  const envHint = providerKey === 'sevalla' ? 'SEVALLA_API_KEY' : 'VERCEL_TOKEN (and VERCEL_TEAM_ID for team projects)'
  return (
    <div className={`p-4 border ${info.error ? 'bg-ho-burgundy/10 border-ho-burgundy text-ho-burgundy' : 'bg-white border-ho-tan text-ho-charcoal'}`}>
      <div className="text-sm font-medium">{provider.label} {info.error ? 'could not be reached' : 'is not connected'}</div>
      <div className="text-xs mt-1">
        {info.error
          ? info.error
          : `Set ${envHint} in this project's environment variables to list your ${provider.label} apps here.`}
      </div>
    </div>
  )
}

function ProviderSection({ providerKey, apps, info }) {
  const provider = PROVIDER_META[providerKey]
  return (
    <section className="mb-10">
      <h2 className="text-lg font-medium text-ho-charcoal mb-4 flex items-center">
        {provider.label}
        <span className="ml-2 text-sm font-normal text-ho-charcoal/50">
          {apps.length} {apps.length === 1 ? 'app' : 'apps'}
        </span>
        <a
          href={provider.dashboard}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-3 text-sm font-normal text-ho-forest hover:text-ho-bronze transition-colors"
        >
          Open console →
        </a>
      </h2>
      <ProviderNotice providerKey={providerKey} info={info} />
      {apps.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-4">
          {apps.map((app) => (
            <AppCard key={app.id} app={app} />
          ))}
        </div>
      )}
      {apps.length === 0 && info.configured && !info.error && (
        <div className="text-sm text-ho-charcoal/60">No apps returned for this account.</div>
      )}
    </section>
  )
}

export default function StatusPage() {
  const { data, error, isLoading, isValidating, mutate } = useStatus()

  if (isLoading && !data) {
    return (
      <div className="text-center py-12">
        <div className="text-ho-charcoal">Checking your apps…</div>
        <div className="text-xs text-ho-charcoal/50 mt-2">Pinging every Sevalla and Vercel app, this takes a few seconds.</div>
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="bg-ho-burgundy/10 border border-ho-burgundy p-4">
        <p className="text-ho-burgundy">Failed to load status. Please try again.</p>
        <button onClick={() => mutate()} className="text-sm text-ho-forest hover:text-ho-bronze underline mt-2">
          Retry
        </button>
      </div>
    )
  }

  const apps = data?.apps || []
  const providers = data?.providers || {}
  const summary = data?.summary || { total: 0, up: 0, degraded: 0, down: 0, unknown: 0 }

  // Problems first, so the thing you need to act on is above the fold.
  const attention = apps.filter((a) => a.state === 'down' || a.state === 'degraded')

  return (
    <>
      <div className="mb-8">
        <Banner summary={summary} timestamp={data?.timestamp} isValidating={isValidating} onRefresh={() => mutate()} />
        {error && (
          <div className="mt-2 text-xs text-ho-burgundy">Last refresh failed, showing the previous result.</div>
        )}
      </div>

      {attention.length > 0 && (
        <section className="mb-10">
          <h2 className="text-lg font-medium text-ho-charcoal mb-4">Needs attention</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {attention.map((app) => (
              <AppCard key={`attention-${app.id}`} app={app} />
            ))}
          </div>
        </section>
      )}

      {['sevalla', 'vercel'].map((key) => (
        <ProviderSection
          key={key}
          providerKey={key}
          apps={apps.filter((a) => a.provider === key)}
          info={providers[key] || { configured: false, error: null }}
        />
      ))}
    </>
  )
}
