import { useState } from 'react'
import { useAllStats } from '../hooks/useStats'
import ReferralStats from './ReferralStats'
import WebhookStats from './WebhookStats'
import RecentOrdersTable from './RecentOrdersTable'

export default function Dashboard() {
  const [days, setDays] = useState(7)
  const { data, error, isLoading, mutate } = useAllStats(days)

  const formatTimestamp = (ts) => {
    if (!ts) return 'N/A'
    return new Date(ts).toLocaleString('en-US', {
      timeZone: 'America/Los_Angeles',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  }

  return (
    <>
      <div className="flex justify-end mb-6">
        <p className="text-xs text-ho-charcoal/70">
          Last updated: {data?.timestamp ? formatTimestamp(data.timestamp) : 'Loading...'} PST
          {' '}&middot;{' '}
          <button
            onClick={() => mutate()}
            className="text-ho-forest hover:text-ho-bronze underline"
          >
            Refresh
          </button>
        </p>
      </div>

      {isLoading && !data && (
        <div className="text-center py-12">
          <div className="text-ho-charcoal">Loading dashboard data...</div>
        </div>
      )}

      {error && (
        <div className="bg-ho-burgundy/10 border border-ho-burgundy p-4 mb-6">
          <p className="text-ho-burgundy">Failed to load data. Please try again.</p>
        </div>
      )}

      {data && (
        <>
          {/* Referral Program Section */}
          <section className="mb-10">
            <h2 className="text-lg font-medium text-ho-charcoal mb-4 flex items-center">
              Referral Program
              <a
                href="https://referral-web-app-k02k2.kinsta.app/"
                target="_blank"
                rel="noopener noreferrer"
                className="ml-3 text-sm font-normal text-ho-forest hover:text-ho-bronze transition-colors"
              >
                Open Dashboard →
              </a>
            </h2>
            <ReferralStats data={data.referral} days={days} onDaysChange={setDays} />
          </section>

          {/* Webhook Stats Section */}
          <section className="mb-10">
            <h2 className="text-lg font-medium text-ho-charcoal mb-4">Order Processing</h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <WebhookStats
                title="Address Issues"
                data={data.addressWebhook}
                colorScheme="amber"
                dashboardUrl="https://address-issue-webhook-bufx1.kinsta.app/"
              />
              <WebhookStats
                title="Customizations"
                data={data.customizationWebhook}
                colorScheme="purple"
                dashboardUrl="https://customization-webhook-b6ou1.kinsta.app/"
              />
            </div>
          </section>

          {/* Recent Orders Section */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <RecentOrdersTable
              title="Recent Address Issues"
              orders={data.addressWebhook?.recentOrders || []}
              showTagType={true}
            />
            <RecentOrdersTable
              title="Recent Customizations"
              orders={data.customizationWebhook?.recentOrders || []}
              showTagType={true}
            />
          </section>
        </>
      )}
    </>
  )
}
