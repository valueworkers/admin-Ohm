import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FiEye, FiRefreshCw, FiTrash2 } from 'react-icons/fi'
import {
  fetchPlatformAnalytics,
  fetchTenantAnalytics,
} from '../../api/platformAnalytics'
import { activateTenant } from '../../api/tenants'
import Modal from '../../components/ui/Modal'
import PageHeader from '../../components/ui/PageHeader'
import StatusBanner from '../../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState, Panel } from '../../components/ui/PageState'
import {
  deleteTenant,
  getTenant,
  listCollection,
  listTenantsByStatus,
  resetPlatformStore,
  subscribePlatform,
  updateTenantStatus,
} from '../../store/platformStore'
import { apiErrorMessage } from '../../utils/errors'
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../../utils/ui'
import ConfirmDialog from '../../components/ui/ConfirmDialog'

const useLive = (loader) => {
  const ref = useRef(loader)
  ref.current = loader
  const [data, setData] = useState(loader)
  useEffect(() => subscribePlatform(() => setData(ref.current())), [])
  return data
}

const fmtDate = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-IN')
}

const bookingStatusChip = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'ACTIVE' || s === 'CONFIRMED') return 'bg-emerald-50 text-emerald-800'
  if (s === 'PENDING') return 'bg-amber-50 text-amber-900'
  if (s === 'EXPIRED' || s === 'CANCELLED') return 'bg-rose-50 text-rose-800'
  if (s === 'COMPLETED') return 'bg-brand-50 text-brand-800'
  return 'bg-slate-100 text-slate-700'
}

const patientDisplayName = (row) =>
  [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || row.name || '—'

const employeeFullName = (row) =>
  [row.first_name, row.middle_name, row.last_name].filter(Boolean).join(' ') || row.name || '—'

const ReadOnlyTable = ({ columns, rows, emptyTitle, emptyHint }) => (
  <div className={tableWrapClass}>
    {rows.length === 0 ? (
      <EmptyState bare title={emptyTitle} hint={emptyHint} />
    ) : (
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className={tableHeadClass}>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className="px-3 py-3 whitespace-nowrap">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-slate-50">
                {columns.map((c) => (
                  <td key={c.key} className={`px-3 py-3 text-slate-700 ${c.cellClass || ''}`}>
                    {c.render ? c.render(row) : row[c.key] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
)

const withTenantName = (rows) =>
  rows.map((r) => ({
    ...r,
    tenant_name: getTenant(r.tenantId)?.name || r.tenantId || '—',
  }))

const moneyInr = (v) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(v) || 0)

const PERIOD_OPTIONS = [
  { value: 'all', label: 'All time' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
]

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'provisioning', label: 'Provisioning' },
  { value: 'suspended', label: 'Suspended' },
]

export const PlatformAnalytics = () => {
  const [period, setPeriod] = useState('all')
  const [statusFilter, setStatusFilter] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [inspect, setInspect] = useState({
    open: false,
    tenantId: '',
    name: '',
    loading: false,
    error: '',
    detail: null,
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(
        await fetchPlatformAnalytics({
          period,
          status: statusFilter || undefined,
        }),
      )
    } catch (err) {
      setData(null)
      setError(apiErrorMessage(err, 'Could not load platform analytics.'))
    } finally {
      setLoading(false)
    }
  }, [period, statusFilter])

  useEffect(() => {
    load()
  }, [load])

  const openInspect = async (row) => {
    setInspect({
      open: true,
      tenantId: row.id,
      name: row.name,
      loading: true,
      error: '',
      detail: null,
    })
    try {
      const detail = await fetchTenantAnalytics(row.id, { period })
      setInspect({
        open: true,
        tenantId: row.id,
        name: row.name,
        loading: false,
        error: '',
        detail,
      })
    } catch (err) {
      setInspect({
        open: true,
        tenantId: row.id,
        name: row.name,
        loading: false,
        error: apiErrorMessage(err, 'Could not load tenant analytics.'),
        detail: null,
      })
    }
  }

  const closeInspect = () =>
    setInspect({
      open: false,
      tenantId: '',
      name: '',
      loading: false,
      error: '',
      detail: null,
    })

  const summary = data?.summary
  const kpiCards = summary
    ? [
        ['Tenants', summary.tenants],
        ['Lobby pending', summary.lobbyPending],
        ['Booking value', moneyInr(summary.bookingValue)],
        ['Total bookings', summary.totalBookings],
        ['Patients', summary.patients],
        ['Employees', summary.employees],
        ['Services', summary.services],
        ['Vendors', summary.vendors],
        ['Amount collected', moneyInr(summary.amountCollected)],
        ['Venues', summary.venues],
        ['Resources', summary.resources],
        ['Staff for hire', summary.staffForHire],
      ]
    : []

  const tenantDetail = inspect.detail?.tenant

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform"
        title="Platform analytics"
        description="Cross-tenant snapshot from the platform analytics API."
        actions={
          <button type="button" className={btnSecondary} onClick={load} disabled={loading}>
            <FiRefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </button>
        }
      />

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-white p-3">
        <label className="min-w-[10rem] text-xs font-medium text-stone-600">
          Period
          <select
            className={`${fieldClass} mt-1`}
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-[10rem] text-xs font-medium text-stone-600">
          Tenant status
          <select
            className={`${fieldClass} mt-1`}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {STATUS_FILTER_OPTIONS.map((o) => (
              <option key={o.value || 'all'} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? <StatusBanner type="error" message={error} /> : null}

      {loading && !data ? (
        <Panel>
          <LoadingState label="Loading platform analytics…" />
        </Panel>
      ) : error && !data ? (
        <Panel>
          <ErrorState bare message={error} onRetry={load} />
        </Panel>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {kpiCards.map(([label, value]) => (
              <Panel key={label} className="p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  {label}
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
              </Panel>
            ))}
          </div>

          {data ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <Panel>
                <p className="text-base font-semibold text-slate-900">Lobby</p>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  {[
                    ['Submitted', data.lobby.submitted],
                    ['Approved', data.lobby.approved],
                    ['Rejected', data.lobby.rejected],
                    ['Provisioning', data.lobby.provisioning],
                    ['Provisioned', data.lobby.provisioned],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-stone-100 px-3 py-2">
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-stone-400">
                        {label}
                      </dt>
                      <dd className="mt-0.5 text-lg font-semibold text-stone-900">{value}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>
              <Panel>
                <p className="text-base font-semibold text-slate-900">Platform billing</p>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  {[
                    ['Active subs', data.platformBilling.activeSubscriptions],
                    ['Trial subs', data.platformBilling.trialSubscriptions],
                    ['Platform revenue', moneyInr(data.platformBilling.platformRevenueCollected)],
                    ['Platform bookings', data.platformBilling.platformBookingsCount],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-stone-100 px-3 py-2">
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-stone-400">
                        {label}
                      </dt>
                      <dd className="mt-0.5 text-lg font-semibold text-stone-900">{value}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>
            </div>
          ) : null}

          <Panel>
            <p className="text-base font-semibold text-slate-900">Tenants</p>
            {!data?.tenants?.length ? (
              <EmptyState bare title="No tenants" hint="No tenants matched the current filters." />
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className={tableHeadClass}>
                    <tr>
                      <th className="px-3 py-2.5">Tenant</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Bookings</th>
                      <th className="px-3 py-2.5 text-right">Booking value</th>
                      <th className="px-3 py-2.5 text-right">Collected</th>
                      <th className="px-3 py-2.5 text-right">Patients</th>
                      <th className="px-3 py-2.5 text-right">Staff</th>
                      <th className="px-3 py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.tenants.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-slate-900">{t.name}</p>
                          <p className="text-xs text-stone-400">{t.schemaName || '—'}</p>
                        </td>
                        <td className="px-3 py-2.5 text-stone-600">{t.status || '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-stone-700">
                          {t.totalBookings}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-stone-700">
                          {moneyInr(t.bookingValue)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-stone-700">
                          {moneyInr(t.amountCollected)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-stone-700">
                          {t.patients}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-stone-700">
                          {t.employees}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              className={btnGhost}
                              onClick={() => openInspect(t)}
                            >
                              Inspect
                            </button>
                            <Link to={`/tenants/${t.id}`} className={btnGhost}>
                              Detail
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}

      <Modal
        open={inspect.open}
        title={inspect.name ? `Inspect · ${inspect.name}` : 'Inspect tenant'}
        onClose={closeInspect}
        wide
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {inspect.tenantId ? (
              <Link to={`/tenants/${inspect.tenantId}`} className={btnSecondary} onClick={closeInspect}>
                Open tenant
              </Link>
            ) : null}
            <button type="button" className={btnPrimary} onClick={closeInspect}>
              Close
            </button>
          </div>
        }
      >
        {inspect.loading ? (
          <LoadingState label="Loading tenant analytics…" />
        ) : inspect.error ? (
          <ErrorState bare message={inspect.error} onRetry={() => openInspect({ id: inspect.tenantId, name: inspect.name })} />
        ) : tenantDetail ? (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Bookings', tenantDetail.totalBookings],
                ['Booking value', moneyInr(tenantDetail.bookingValue)],
                ['Collected', moneyInr(tenantDetail.amountCollected)],
                ['Patients', tenantDetail.patients],
                ['Employees', tenantDetail.employees],
                ['Services', tenantDetail.services],
                ['Vendors', tenantDetail.vendors],
                ['Venues', tenantDetail.venues],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-stone-200 px-3 py-2">
                  <p className={labelClass}>{label}</p>
                  <p className="mt-0.5 text-base font-semibold text-stone-900">{value}</p>
                </div>
              ))}
            </div>

            {Object.keys(tenantDetail.bookingsByStatus || {}).length ? (
              <div>
                <p className="text-sm font-semibold text-stone-900">Bookings by status</p>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {Object.entries(tenantDetail.bookingsByStatus).map(([status, info]) => (
                    <li
                      key={status}
                      className="flex items-center justify-between rounded-lg border border-stone-100 px-3 py-2 text-sm"
                    >
                      <span className="font-medium text-stone-700">{status.replace(/_/g, ' ')}</span>
                      <span className="tabular-nums text-stone-600">
                        {info.count} · {moneyInr(info.value)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {tenantDetail.monthlyRevenue?.length ? (
              <div>
                <p className="text-sm font-semibold text-stone-900">Monthly revenue</p>
                <ul className="mt-2 divide-y divide-stone-100 text-sm">
                  {tenantDetail.monthlyRevenue.map((m) => (
                    <li key={m.month} className="flex justify-between py-2">
                      <span className="text-stone-600">{m.month}</span>
                      <span className="tabular-nums text-stone-900">
                        {moneyInr(m.amountCollected)}
                        <span className="ml-2 text-xs text-stone-400">
                          {m.paymentsCount} payment{m.paymentsCount === 1 ? '' : 's'}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {tenantDetail.activeSubscription ? (
              <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm">
                <p className="font-semibold text-stone-900">Active subscription</p>
                <p className="mt-1 text-stone-600">
                  {[
                    tenantDetail.activeSubscription.plan,
                    tenantDetail.activeSubscription.status,
                    tenantDetail.activeSubscription.startsAt
                      ? `from ${new Date(tenantDetail.activeSubscription.startsAt).toLocaleDateString('en-IN')}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            ) : null}

            {tenantDetail.domains?.length ? (
              <div>
                <p className="text-sm font-semibold text-stone-900">Domains</p>
                <ul className="mt-2 space-y-1 text-sm text-stone-600">
                  {tenantDetail.domains.map((d) => (
                    <li key={d.domain}>
                      {d.domain}
                      {d.isPrimary ? ' · Primary' : ''}
                      {d.verified ? ' · Verified' : ' · Unverified'}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <EmptyState bare title="No detail" hint="Tenant analytics were empty." />
        )}
      </Modal>
    </div>
  )
}

export const PlatformBookings = () => {
  const rows = useLive(() => withTenantName(listCollection('bookings')))
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform · Read only"
        title="All bookings"
        description="Orders across every tenant. Super Admin cannot edit bookings."
      />
      <ReadOnlyTable
        emptyTitle="No bookings"
        emptyHint="Bookings appear from tenant demo data."
        rows={rows}
        columns={[
          {
            key: 'tenant_name',
            label: 'Tenant',
            cellClass: 'whitespace-nowrap font-medium text-slate-900',
          },
          {
            key: 'order_id',
            label: 'Order ID',
            cellClass: 'whitespace-nowrap font-medium text-slate-900',
            render: (r) => r.order_id || r.id,
          },
          {
            key: 'patient_name',
            label: 'Patient name',
            cellClass: 'whitespace-nowrap font-medium text-slate-900',
            render: (r) => r.patient_name || '—',
          },
          {
            key: 'patient_id',
            label: 'Patient ID',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.patient_id || '—',
          },
          {
            key: 'phone',
            label: 'Phone',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.phone || '—',
          },
          { key: 'age', label: 'Age', render: (r) => r.age ?? '—' },
          {
            key: 'package_name',
            label: 'Package name',
            cellClass: 'max-w-[160px]',
            render: (r) => <span className="line-clamp-2">{r.package_name || '—'}</span>,
          },
          {
            key: 'service_name',
            label: 'Service name',
            cellClass: 'max-w-[140px]',
            render: (r) => <span className="line-clamp-2">{r.service_name || '—'}</span>,
          },
          {
            key: 'location_type',
            label: 'Location type',
            cellClass: 'whitespace-nowrap',
            render: (r) => (r.location_type || '—').toString().replace(/_/g, ' '),
          },
          {
            key: 'locality',
            label: 'Locality',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.locality || '—',
          },
          {
            key: 'location',
            label: 'Location',
            cellClass: 'max-w-[160px]',
            render: (r) => <span className="line-clamp-2">{r.location || '—'}</span>,
          },
          {
            key: 'starting_date',
            label: 'Starting date',
            cellClass: 'whitespace-nowrap',
            render: (r) => fmtDate(r.starting_date || r.scheduled_at),
          },
          {
            key: 'ending_date',
            label: 'Ending date',
            cellClass: 'whitespace-nowrap',
            render: (r) => fmtDate(r.ending_date),
          },
          {
            key: 'status',
            label: 'Status',
            cellClass: 'whitespace-nowrap',
            render: (r) => (
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${bookingStatusChip(r.status)}`}
              >
                {r.status || '—'}
              </span>
            ),
          },
          {
            key: 'auto_renew',
            label: 'Auto-renew',
            cellClass: 'whitespace-nowrap',
            render: (r) => (r.auto_renew ? 'Yes' : 'No'),
          },
          {
            key: 'emergency_contact',
            label: 'Emergency contact',
            cellClass: 'whitespace-nowrap',
            render: (r) =>
              r.emergency_contact_name || r.emergency_contact_phone ? (
                <div>
                  <div className="font-medium text-slate-900">
                    {r.emergency_contact_name || '—'}
                  </div>
                  <div className="text-xs text-slate-500">
                    {r.emergency_contact_phone || '—'}
                  </div>
                </div>
              ) : (
                '—'
              ),
          },
        ]}
      />
    </div>
  )
}

export const PlatformPatients = () => {
  const rows = useLive(() => withTenantName(listCollection('patients')))
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform · Read only"
        title="All patients"
        description="Patient directory across tenants (read-only)."
      />
      <ReadOnlyTable
        emptyTitle="No patients"
        emptyHint="Patients appear from tenant demo data."
        rows={rows}
        columns={[
          {
            key: 'tenant_name',
            label: 'Tenant',
            cellClass: 'whitespace-nowrap font-medium text-slate-900',
          },
          {
            key: 'patient_id',
            label: 'Patient ID',
            cellClass: 'whitespace-nowrap font-medium text-slate-900',
            render: (r) => r.patient_id || r.id,
          },
          {
            key: 'full_name',
            label: 'Full name',
            cellClass: 'whitespace-nowrap font-semibold text-slate-900',
            render: (r) => patientDisplayName(r),
          },
          {
            key: 'phone',
            label: 'Phone',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.phone || '—',
          },
          { key: 'age', label: 'Age', render: (r) => r.age ?? '—' },
          {
            key: 'gender',
            label: 'Gender',
            cellClass: 'capitalize',
            render: (r) => r.gender || '—',
          },
          {
            key: 'location_type',
            label: 'Location type',
            cellClass: 'whitespace-nowrap',
            render: (r) => (r.location_type || '—').toString().replace(/_/g, ' '),
          },
          {
            key: 'locality',
            label: 'Locality',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.booking_locality || r.city || '—',
          },
          {
            key: 'emergency_contact',
            label: 'Emergency contact',
            cellClass: 'whitespace-nowrap',
            render: (r) =>
              r.emergency_contact || r.emergency_phone ? (
                <div>
                  <div className="font-medium text-slate-900">{r.emergency_contact || '—'}</div>
                  <div className="text-xs text-slate-500">{r.emergency_phone || '—'}</div>
                </div>
              ) : (
                '—'
              ),
          },
          {
            key: 'onboarding',
            label: 'Onboarding',
            cellClass: 'whitespace-nowrap',
            render: (r) => fmtDate(r.onboading_date || r.onboarding_date),
          },
          {
            key: 'emr_count',
            label: 'Documents',
            render: (r) => r.emr_count ?? 0,
          },
          {
            key: 'flags',
            label: 'Flags',
            render: (r) => (
              <div className="flex flex-wrap gap-1">
                {r.is_probono ? (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                    Pro bono
                  </span>
                ) : null}
                {r.is_registration_fees_paid ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    Reg paid
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    Reg unpaid
                  </span>
                )}
              </div>
            ),
          },
          {
            key: 'is_active',
            label: 'Active',
            render: (r) => (
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  r.is_active !== false
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {r.is_active !== false ? 'Yes' : 'No'}
              </span>
            ),
          },
        ]}
      />
    </div>
  )
}

export const PlatformEmployees = () => {
  const rows = useLive(() => withTenantName(listCollection('employees')))
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform · Read only"
        title="All employees"
        description="Staff roster across tenants (read-only)."
      />
      <ReadOnlyTable
        emptyTitle="No employees"
        emptyHint="Employees appear from tenant demo data."
        rows={rows}
        columns={[
          {
            key: 'tenant_name',
            label: 'Tenant',
            cellClass: 'whitespace-nowrap font-medium text-slate-900',
          },
          {
            key: 'employee_id',
            label: 'Employee ID',
            cellClass: 'whitespace-nowrap font-medium text-slate-900',
            render: (r) => r.employee_profile?.employee_id || r.id,
          },
          {
            key: 'name',
            label: 'Name',
            render: (r) => (
              <div className="flex items-center gap-2">
                {r.profile_pic ? (
                  <img
                    src={r.profile_pic}
                    alt=""
                    className="h-8 w-8 rounded-full object-cover"
                  />
                ) : (
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-500">
                    {(r.first_name || 'E').slice(0, 1)}
                  </span>
                )}
                <span className="font-semibold whitespace-nowrap text-slate-900">
                  {employeeFullName(r)}
                </span>
              </div>
            ),
          },
          {
            key: 'mobile_number',
            label: 'Mobile',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.mobile_number || r.phone || '—',
          },
          {
            key: 'user_type',
            label: 'User type',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.user_type || '—',
          },
          {
            key: 'designation',
            label: 'Designation',
            render: (r) => r.employee_profile?.designation || r.role || '—',
          },
          { key: 'city', label: 'City', render: (r) => r.city || '—' },
          {
            key: 'venues',
            label: 'Venues',
            render: (r) =>
              (r.venues || []).length
                ? (r.venues || []).map((v) => v.name).join(', ')
                : '—',
          },
          {
            key: 'services',
            label: 'Services',
            cellClass: 'max-w-[180px]',
            render: (r) => (
              <span className="line-clamp-2">
                {(r.services || []).length
                  ? (r.services || []).map((s) => s.name).join(', ')
                  : '—'}
              </span>
            ),
          },
          {
            key: 'reports_to',
            label: 'Reports to',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.reports_to?.name || '—',
          },
          {
            key: 'date_joined',
            label: 'Joined',
            cellClass: 'whitespace-nowrap',
            render: (r) => r.date_joined || '—',
          },
          {
            key: 'is_active',
            label: 'Active',
            render: (r) => (
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  r.is_active !== false
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {r.is_active !== false ? 'Yes' : 'No'}
              </span>
            ),
          },
        ]}
      />
    </div>
  )
}

export const PlatformOwners = () => {
  const users = useLive(() =>
    listCollection('users')
      .filter((u) => u.user_type === 'TENANT_OWNER' || u.user_type === 'VSRE_OWNER')
      .map((u) => ({
        ...u,
        tenant_name: getTenant(u.tenant_id)?.name || '—',
        tenant_status: getTenant(u.tenant_id)?.status || '—',
      }))
  )

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform"
        title="Tenant owners"
        description="Owner accounts linked to organizations. Passwords are demo-only."
      />
      <ReadOnlyTable
        emptyTitle="No owners"
        emptyHint="Onboard a tenant to create an owner login."
        rows={users}
        columns={[
          {
            key: 'name',
            label: 'Owner',
            render: (r) => (
              <span className="font-medium text-slate-900">
                {[r.first_name, r.last_name].filter(Boolean).join(' ') || '—'}
              </span>
            ),
          },
          { key: 'email', label: 'Email' },
          { key: 'tenant_name', label: 'Organization' },
          { key: 'tenant_status', label: 'Tenant status' },
        ]}
      />
    </div>
  )
}

export const PlatformOffboarded = () => {
  const rows = useLive(() => listTenantsByStatus('offboarded'))
  const [reactivate, setReactivate] = useState(null)
  const [purgeTarget, setPurgeTarget] = useState(null)
  const [status, setStatus] = useState({ type: '', message: '' })
  const [saving, setSaving] = useState(false)

  const restore = async () => {
    if (!reactivate) return
    const name = reactivate.name || 'Tenant'
    setSaving(true)
    setStatus({ type: '', message: '' })
    try {
      await activateTenant(reactivate.id)
      updateTenantStatus(reactivate.id, 'active', { approved_at: new Date().toISOString() })
      setStatus({ type: 'success', message: `${name} activated.` })
      setReactivate(null)
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not activate tenant.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const purge = () => {
    if (!purgeTarget) return
    deleteTenant(purgeTarget.id)
    setStatus({ type: 'success', message: `${purgeTarget.name} permanently removed.` })
    setPurgeTarget(null)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Manage Tenants"
        title="Offboarded"
        description="Tenants deleted from the active list appear here. Restore them, or permanently remove demo data."
        actions={
          <Link to="/tenants" className={btnSecondary}>
            Back to Tenants
          </Link>
        }
      />
      <StatusBanner type={status.type} message={status.message} />
      <div className={tableWrapClass}>
        {rows.length === 0 ? (
          <EmptyState
            bare
            title="No offboarded tenants"
            hint="Deleted or rejected organizations show up here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-4 py-3">Tenant</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 font-medium text-stone-900">{row.name}</td>
                    <td className="px-4 py-3 text-stone-600">
                      <div>{row.owner_name}</div>
                      <div className="text-xs text-stone-400">{row.owner_email}</div>
                    </td>
                    <td className="px-4 py-3 text-stone-600">{row.city}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Link to={`/tenants/${row.id}`} className={btnGhost}>
                          <FiEye className="h-3.5 w-3.5" aria-hidden />
                          View
                        </Link>
                        <button
                          type="button"
                          className={btnPrimary}
                          onClick={() => setReactivate(row)}
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} text-rose-600 hover:bg-rose-50`}
                          onClick={() => setPurgeTarget(row)}
                        >
                          <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                          Remove forever
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(reactivate)}
        title="Activate tenant?"
        message="This activates the organization so it can be used again."
        confirmLabel="Activate"
        loading={saving}
        onConfirm={restore}
        onClose={() => {
          if (!saving) setReactivate(null)
        }}
      />
      <ConfirmDialog
        open={Boolean(purgeTarget)}
        title="Remove forever?"
        message="This permanently deletes the tenant and related demo records. This cannot be undone."
        confirmLabel="Remove forever"
        onConfirm={purge}
        onClose={() => setPurgeTarget(null)}
      />
    </div>
  )
}

export const PlatformSettings = () => {
  const navigate = useNavigate()
  const [confirmReset, setConfirmReset] = useState(false)
  const [status, setStatus] = useState({ type: '', message: '' })
  const seedInfo = useMemo(
    () => [
        ['Theme', 'Sky + slate (ops admin)'],
      ['Data mode', 'Dummy seed + localStorage (sc_platform_v10)'],
      ['Super Admin', 'super@seniorcare.com / admin123'],
    ],
    []
  )

  const doReset = () => {
    resetPlatformStore()
    setConfirmReset(false)
    setStatus({ type: 'success', message: 'Demo data reset to seed.' })
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform"
        title="Settings"
        description="Demo controls for this admin panel. No live API is configured."
      />
      <StatusBanner type={status.type} message={status.message} />
      <Panel>
        <p className="text-base font-semibold text-slate-900">Environment</p>
        <ul className="mt-3 space-y-2 text-sm text-slate-600">
          {seedInfo.map(([k, v]) => (
            <li key={k} className="flex justify-between gap-4 border-b border-slate-100 py-2 last:border-0">
              <span>{k}</span>
              <span className="text-right font-medium text-slate-900">{v}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel>
        <p className="text-base font-semibold text-slate-900">Tenant permissions</p>
        <p className="mt-1 text-sm text-slate-500">
          Enable or disable modules (Attendance, Staff payouts, catalog, etc.) per organization.
        </p>
        <div className="mt-4">
          <button
            type="button"
            className={btnPrimary}
            onClick={() => navigate('/platform/permissions')}
          >
            Open Permissions
          </button>
        </div>
      </Panel>
      <Panel>
        <p className="text-base font-semibold text-slate-900">Demo data</p>
        <p className="mt-1 text-sm text-slate-500">
          Reset clears tenants, lobby, permissions, and all ops collections back to the original seed.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => setConfirmReset(true)}>
            <FiRefreshCw className="h-4 w-4" aria-hidden />
            Reset demo data
          </button>
          <button type="button" className={btnSecondary} onClick={() => navigate('/lobby')}>
            Open Lobby
          </button>
        </div>
      </Panel>
      <ConfirmDialog
        open={confirmReset}
        title="Reset all demo data?"
        message="This cannot be undone. Your current onboarding changes will be lost."
        confirmLabel="Reset"
        onConfirm={doReset}
        onClose={() => setConfirmReset(false)}
      />
    </div>
  )
}
