import { useState, useEffect } from 'react'
import { useAuthCheck } from './hooks/useStats'
import LoginForm from './components/LoginForm'
import Dashboard from './components/Dashboard'
import StatusPage from './components/StatusPage'

const TABS = [
  { key: 'status', label: 'Status', path: '/' },
  { key: 'insights', label: 'Insights', path: '/insights' },
]

function tabFromPath(pathname) {
  return pathname.replace(/\/+$/, '') === '/insights' ? 'insights' : 'status'
}

function App() {
  const { data: authData, isLoading, mutate } = useAuthCheck()
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [tab, setTab] = useState(() => tabFromPath(window.location.pathname))

  useEffect(() => {
    if (authData?.authenticated) {
      setIsAuthenticated(true)
    }
  }, [authData])

  useEffect(() => {
    const onPop = () => setTab(tabFromPath(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const selectTab = (next) => {
    const target = TABS.find((t) => t.key === next)
    if (target && window.location.pathname !== target.path) {
      window.history.pushState({}, '', target.path)
    }
    setTab(next)
  }

  const handleLogout = async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include'
    })
    setIsAuthenticated(false)
    mutate()
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-gray-500">Loading...</div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <LoginForm />
  }

  return (
    <div className="min-h-screen bg-ho-cream flex flex-col">
      <header className="bg-ho-forest">
        <div className="max-w-7xl mx-auto px-4 pt-5 sm:px-6 lg:px-8 flex justify-between items-start">
          <div>
            <h1 className="text-2xl font-light tracking-wide text-white">Hemlock & Oak Insights</h1>
            <p className="text-sm text-ho-tan mt-1">
              {tab === 'status' ? 'Live status of every app on Sevalla and Vercel' : 'Referral program and order processing metrics'}
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="text-sm text-ho-tan hover:text-white px-4 py-2 border border-ho-tan hover:border-white transition-colors"
          >
            Sign Out
          </button>
        </div>
        <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-4 flex gap-6" aria-label="Sections">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => selectTab(t.key)}
              aria-current={tab === t.key ? 'page' : undefined}
              className={`pb-3 text-sm tracking-wide border-b-2 transition-colors ${
                tab === t.key
                  ? 'text-white border-ho-tan'
                  : 'text-ho-tan/80 border-transparent hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-8 sm:px-6 lg:px-8">
        {tab === 'status' ? <StatusPage /> : <Dashboard />}
      </main>

      <footer className="bg-ho-forest">
        <div className="max-w-7xl mx-auto px-4 py-4 sm:px-6 lg:px-8 text-center text-sm text-ho-tan">
          {tab === 'status' ? 'Re-checks every app every 60 seconds' : 'Auto-refreshes every 30 seconds'}
        </div>
      </footer>
    </div>
  )
}

export default App
