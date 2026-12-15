import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  FiArrowRight,
  FiCalendar,
  FiInbox,
  FiLayers,
  FiMapPin,
  FiRefreshCw,
  FiUsers,
} from 'react-icons/fi'
import { fetchHomeDashboard } from '../api/platformAnalytics'
import WelcomeHero from '../components/WelcomeHero'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState, Panel } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { usePlatformTenants } from '../hooks/usePlatformTenants'
import { apiErrorMessage } from '../utils/errors'
import { resolveCatalogTenantSlug } from '../utils/tenantHeader'
import { btnSecondary } from '../utils/ui'

const formatAmount = (n) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(n) || 0)

const homeCardClass =
  'group rounded-xl border border-stone-200/90 bg-white px-3.5 py-3 transition-colors duration-150 hover:border-brand-200 hover:bg-brand-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30'

const Stat = ({ label, value }) => (
  <Panel className="!p-3">
    <p className="text-[10px] font-bold uppercase tracking-wide text-stone-400">{label}</p>
    <p className="mt-0.5 text-xl font-bold tracking-tight text-stone-900">{value}</p>
  </Panel>
)

const QuickLink = ({ to, icon: Icon, title, hint }) => (
  <Link to={to} className={homeCardClass}>
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-stone-900">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-700 ring-1 ring-brand-100">
            <Icon className="h-3.5 w-3.5" aria-hidden />
          </span>
          {title}
        </p>
        <p className="mt-1 pl-9 text-xs text-stone-500">{hint}</p>
      </div>
      <FiArrowRight className="h-4 w-4 shrink-0 text-stone-300" aria-hidden />
    </div>
  </Link>
)

const formatWhen = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const Dashboard = () => {
  const access = useAccess()
  const { isSuperAdmin, tenant } = access
  const { selected } = usePlatformTenants()
  const orgName = tenant?.name || selected?.name
  const tenantSlug = isSuperAdmin ? '' : resolveCatalogTenantSlug(tenant)

  const [home, setHome] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const loadHome = useCallback(async () => {
    if (!isSuperAdmin && !tenantSlug) {
      setHome(null)
      setError('')
      return
    }
    setLoading(true)
    setError('')
    try {
      setHome(
        await fetchHomeDashboard({
          period: 'all',
          // Tenant Admin / Owner: always send X-Tenant. Super Admin: omit.
          tenantSlug: isSuperAdmin ? undefined : tenantSlug,
        }),
      )
    } catch (err) {
      setHome(null)
      setError(apiErrorMessage(err, 'Could not load home dashboard.'))
    } finally {
      setLoading(false)
    }
  }, [isSuperAdmin, tenantSlug])

  useEffect(() => {
    loadHome()
  }, [loadHome])

  if (!isSuperAdmin) {
    return (
      <div className="space-y-3">
        <WelcomeHero selectedName={orgName} />

        {!tenantSlug ? (
          <StatusBanner type="warning" message="Select a tenant to load the home dashboard." />
        ) : null}
        {error ? <StatusBanner type="error" message={error} /> : null}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            className={btnSecondary}
            onClick={loadHome}
            disabled={loading || !tenantSlug}
          >
            <FiRefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </button>
        </div>

        {!tenantSlug ? (
          <Panel>
            <EmptyState bare title="No organization selected" hint="Choose a tenant to view home metrics." />
          </Panel>
        ) : loading && !home ? (
          <Panel>
            <LoadingState label="Loading home dashboard…" />
          </Panel>
        ) : error && !home ? (
          <Panel>
            <ErrorState bare message={error} onRetry={loadHome} />
          </Panel>
        ) : (
          <>
            <div className="sc-stagger grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="No of Vendors" value={home ? home.noOfVendors : '…'} />
              <Stat label="No of Employees" value={home ? home.noOfEmployees : '…'} />
              <Stat label="No of Bookings" value={home ? home.noOfBookings : '…'} />
              <Stat
                label="Amount Collected"
                value={home ? formatAmount(home.amountCollected) : '…'}
              />
            </div>

            <div className="sc-stagger grid gap-2 md:grid-cols-3">
              <QuickLink to="/ops/venues" icon={FiMapPin} title="Venues" hint="Locations for this organization" />
              <QuickLink to="/ops/booking" icon={FiCalendar} title="Booking" hint="Orders and schedules" />
              <QuickLink to="/ops/customers" icon={FiUsers} title="Customers" hint="Patient / customer master" />
            </div>
          </>
        )}
      </div>
    )
  }

  const lobbyPending = home?.lobbyPending ?? null

  return (
    <div className="space-y-3">
      <WelcomeHero selectedName={selected?.name} />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          className={btnSecondary}
          onClick={loadHome}
          disabled={loading}
        >
          <FiRefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
          Refresh
        </button>
      </div>

      {error ? <StatusBanner type="error" message={error} /> : null}

      {loading && !home ? (
        <Panel>
          <LoadingState label="Loading home dashboard…" />
        </Panel>
      ) : error && !home ? (
        <Panel>
          <ErrorState bare message={error} onRetry={loadHome} />
        </Panel>
      ) : (
        <>
          <div className="sc-stagger grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="No of Tenants" value={home ? home.noOfTenants : '…'} />
            <Stat label="No of Vendors" value={home ? home.noOfVendors : '…'} />
            <Stat label="No of Employees" value={home ? home.noOfEmployees : '…'} />
            <Stat label="No of Bookings" value={home ? home.noOfBookings : '…'} />
            <Stat
              label="Amount Collected"
              value={home ? formatAmount(home.amountCollected) : '…'}
            />
          </div>

          {home ? (
            <div className="sc-stagger grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Active tenants" value={home.tenantsByStatus.active} />
              <Stat label="Provisioning" value={home.tenantsByStatus.provisioning} />
              <Stat label="Suspended" value={home.tenantsByStatus.suspended} />
              <Stat label="Active subscriptions" value={home.subscriptionsByStatus.active} />
            </div>
          ) : null}

          <div className="sc-stagger grid gap-2 md:grid-cols-2">
            <QuickLink
              to="/lobby"
              icon={FiInbox}
              title="Tenant Lobby"
              hint={
                lobbyPending == null
                  ? 'Approve onboarding requests'
                  : lobbyPending
                    ? `${lobbyPending} waiting for approval`
                    : 'Approve onboarding requests'
              }
            />
            <QuickLink
              to="/tenants"
              icon={FiLayers}
              title="Manage Tenants"
              hint="Add, edit, or delete organizations"
            />
          </div>

          {home?.recentOnboardingRequests?.length ? (
            <Panel>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-base font-semibold text-stone-900">Recent lobby requests</p>
                <Link to="/lobby" className="text-sm font-medium text-brand-700 hover:underline">
                  Open lobby
                </Link>
              </div>
              <ul className="mt-3 divide-y divide-stone-100 text-sm">
                {home.recentOnboardingRequests.map((r) => (
                  <li
                    key={r.id || `${r.slug}-${r.createdAt}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900">
                        {r.organizationName || r.slug || 'Request'}
                      </p>
                      <p className="text-xs text-stone-500">
                        {[r.applicantEmail, r.requestedPlan, r.status].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <p className="text-xs text-stone-400">{formatWhen(r.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : home && !loading ? (
            <Panel>
              <EmptyState bare title="No recent lobby requests" hint="New onboarding requests will show here." />
            </Panel>
          ) : null}
        </>
      )}
    </div>
  )
}

export default Dashboard
