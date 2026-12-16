import useSWR from 'swr'

const fetcher = async (url) => {
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) {
    const error = new Error('Failed to fetch')
    error.status = res.status
    throw error
  }
  return res.json()
}

export function useStatus() {
  return useSWR('/api/status/all', fetcher, {
    refreshInterval: 60000, // Each refresh pings every app, so keep it to once a minute
    revalidateOnFocus: true,
    dedupingInterval: 10000,
    errorRetryCount: 3,
  })
}
