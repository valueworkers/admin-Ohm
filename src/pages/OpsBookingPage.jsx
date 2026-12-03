import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  FiChevronDown,
  FiChevronRight,
  FiEdit2,
  FiLoader,
  FiPlus,
  FiRefreshCw,
} from 'react-icons/fi'
import {
  BOOKING_ORDERING_OPTIONS,
  BOOKING_STATUS_FILTERS,
  BOOKING_TYPE_OPTIONS,
  PAGE_SIZE_OPTIONS,
  STATUS_TRANSITIONS,
  buildBookingEditBody,
  changePrimaryBookingStatus,
  fetchPrimaryBookings,
  fetchSecondaryBookings,
  patchPrimaryAutoContinue,
  patchPrimaryBooking,
  patchSecondaryBooking,
  splitDatetime,
} from '../api/billingBookings'
import { fetchServicesDropdown } from '../api/catalog'
import Modal from '../components/ui/Modal'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { apiErrorMessage } from '../utils/errors'
import { resolveCatalogTenantSlug } from '../utils/tenantHeader'
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../utils/ui'

/** Customers column order (expand is always first). */
const CUSTOMER_COLS = [
  { id: 'orderId', label: 'Order ID' },
  { id: 'patientName', label: 'Patient Name' },
  { id: 'patientId', label: 'Patient ID' },
  { id: 'phone', label: 'Phone' },
  { id: 'age', label: 'Age' },
  { id: 'packageName', label: 'Package Name' },
  { id: 'serviceName', label: 'Service Name', filter: 'service' },
  { id: 'locationType', label: 'Location type', filter: 'locationType' },
  { id: 'locality', label: 'Locality' },
  { id: 'location', label: 'Location' },
  { id: 'start', label: 'Starting Date' },
  { id: 'end', label: 'Ending Date' },
  { id: 'status', label: 'Status', filter: 'status' },
  { id: 'autoRenew', label: 'Auto-renew' },
  { id: 'emergency', label: 'Emergency Contact' },
  { id: 'actions', label: 'Actions' },
]

/** Orders column order — different layout, same fields. */
const ORDERS_COLS = [
  { id: 'orderId', label: 'Order ID' },
  { id: 'patientId', label: 'Patient ID' },
  { id: 'packageName', label: 'Package Name' },
  { id: 'serviceName', label: 'Service Name', filter: 'service' },
  { id: 'status', label: 'Status', filter: 'status' },
  { id: 'patientName', label: 'Patient Name' },
  { id: 'age', label: 'Age' },
  { id: 'phone', label: 'Phone' },
  { id: 'start', label: 'Starting Date' },
  { id: 'end', label: 'Ending Date' },
  { id: 'locationType', label: 'Location type', filter: 'locationType' },
  { id: 'locality', label: 'Locality' },
  { id: 'location', label: 'Location' },
  { id: 'emergency', label: 'Emergency Contact' },
  { id: 'autoRenew', label: 'Auto-renew' },
  { id: 'actions', label: 'Actions' },
]

const HeaderFilter = ({
  label,
  active,
  open,
  onToggle,
  options,
  value,
  onChange,
  menuRef,
}) => {
  const btnRef = useRef(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return
    const rect = btnRef.current.getBoundingClientRect()
    setPos({ top: rect.bottom + 4, left: rect.left })
  }, [open])

  return (
    <div className="inline-flex items-center">
      <button
        ref={btnRef}
        type="button"
        data-header-filter=""
        className={`inline-flex items-center gap-0.5 rounded px-0.5 py-0.5 text-left text-xs font-semibold uppercase tracking-wide transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 ${
          active ? 'text-brand-700' : 'text-stone-500'
        }`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
      >
        <span>{label}</span>
        <FiChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''} ${
            active ? 'text-brand-600' : 'text-stone-400'
          }`}
          aria-hidden
        />
      </button>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              className="fixed z-[120] max-h-56 min-w-[160px] overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 shadow-lg"
              style={{ top: pos.top, left: pos.left }}
              role="listbox"
            >
              {options.map((opt) => {
                const selected = String(value) === String(opt.value)
                return (
                  <button
                    key={opt.value === '' ? '__all__' : String(opt.value)}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`flex w-full px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-brand-50 text-brand-800'
                        : 'text-stone-700 hover:bg-stone-50'
                    }`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onChange(opt.value)
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}

const ORDER_TABS = [
  { id: 'past', label: 'Past', flag: 'pastOrder' },
  { id: 'present', label: 'Present', flag: 'ongoing' },
  { id: 'upcoming', label: 'Upcoming', flag: 'upcoming' },
]

const statusChip = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'ACTIVE' || s === 'CONFIRMED' || s === 'FULFILLED' || s === 'BOOKED')
    return 'bg-emerald-50 text-emerald-800'
  if (s === 'LOBBY' || s === 'PENDING' || s === 'YET_TO_START' || s === 'HOLD')
    return 'bg-amber-50 text-amber-900'
  if (s === 'IN_PROGRESS' || s === 'PARTIALLY_FULFILLED') return 'bg-sky-50 text-sky-800'
  if (s === 'EXPIRED' || s === 'CANCELLED' || s === 'UNFULFILLED')
    return 'bg-rose-50 text-rose-800'
  if (s === 'COMPLETED') return 'bg-brand-50 text-brand-800'
  return 'bg-slate-100 text-slate-700'
}

const locationLabel = (type) => {
  const t = String(type || '').toUpperCase()
  if (t === 'IN_HOUSE') return 'In House'
  if (t === 'CLIENT_SIDE' || t === 'AT_HOME') return 'Client Side'
  if (t === 'OPD') return 'OPD'
  return t || '—'
}

const fmtDate = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

const cell = 'px-3 py-2.5'
const th = 'px-3 py-2.5 text-left whitespace-nowrap'
const trunc = (extra = '') => `${cell} max-w-[160px] truncate ${extra}`

const emptyEdit = () => ({
  kind: 'primary',
  id: '',
  primaryId: '',
  label: '',
  startDate: '',
  startTime: '09:00',
  endDate: '',
  endTime: '18:00',
  packageId: '',
  discountAmount: '',
  premiumAmount: '',
})

const OpsBookingPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)
  const canWrite = access.canWrite

  const [status, setStatus] = useState({ type: '', message: '' })
  const [viewMode, setViewMode] = useState('customers')
  const [ordersTab, setOrdersTab] = useState('present')
  const [orderTabCounts, setOrderTabCounts] = useState({
    past: 0,
    present: 0,
    upcoming: 0,
  })
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [bookingType, setBookingType] = useState('ALL')
  const [serviceId, setServiceId] = useState('')
  const [services, setServices] = useState([])
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [ordering, setOrdering] = useState('-end_datetime')
  const [search, setSearch] = useState('')
  const [searchDraft, setSearchDraft] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [expandedId, setExpandedId] = useState(null)
  const [secondaryById, setSecondaryById] = useState({})
  const [secondaryLoading, setSecondaryLoading] = useState({})
  const [secondaryError, setSecondaryError] = useState({})

  const [editForm, setEditForm] = useState(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [statusTarget, setStatusTarget] = useState(null)
  const [statusValue, setStatusValue] = useState('')
  const [savingStatus, setSavingStatus] = useState(false)
  const [togglingRenew, setTogglingRenew] = useState('')
  const [openHeaderFilter, setOpenHeaderFilter] = useState(null)
  const headerFilterRef = useRef(null)

  const columns = viewMode === 'orders' ? ORDERS_COLS : CUSTOMER_COLS
  const colSpan = columns.length + 1

  const serviceFilterOptions = useMemo(
    () => [
      { value: '', label: 'All services' },
      ...services.map((s) => ({ value: String(s.id), label: s.name || String(s.id) })),
    ],
    [services],
  )

  const locationFilterOptions = useMemo(
    () => BOOKING_TYPE_OPTIONS.map((o) => ({
      value: o.value === 'ALL' ? 'ALL' : o.value,
      label: o.label,
    })),
    [],
  )

  const statusFilterOptions = useMemo(
    () => BOOKING_STATUS_FILTERS.map((o) => ({ value: o.value, label: o.label })),
    [],
  )

  useEffect(() => {
    if (!openHeaderFilter) return undefined
    const onDoc = (e) => {
      const t = e.target
      if (headerFilterRef.current?.contains(t)) return
      if (t?.closest?.('[data-header-filter]')) return
      setOpenHeaderFilter(null)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [openHeaderFilter])

  const sharedFilters = useMemo(
    () => ({
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      search: search.trim() || undefined,
      bookingType: bookingType === 'ALL' ? undefined : bookingType,
      serviceId: serviceId || undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    }),
    [statusFilter, search, bookingType, serviceId, startDate, endDate],
  )

  useEffect(() => {
    if (!tenantSlug) {
      setServices([])
      return
    }
    let cancelled = false
    fetchServicesDropdown(tenantSlug)
      .then((list) => {
        if (!cancelled) setServices(list)
      })
      .catch(() => {
        if (!cancelled) setServices([])
      })
    return () => {
      cancelled = true
    }
  }, [tenantSlug])

  const loadPrimary = useCallback(async () => {
    if (!tenantSlug) {
      setRows([])
      setCount(0)
      setTotalPages(1)
      setLoadError('')
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      const data = await fetchPrimaryBookings(tenantSlug, {
        page,
        pageSize,
        ...sharedFilters,
        // Customers: no time-window flags. Orders: Past / Present / Upcoming only.
        pastOrder: viewMode === 'orders' && ordersTab === 'past',
        ongoing: viewMode === 'orders' && ordersTab === 'present',
        upcoming: viewMode === 'orders' && ordersTab === 'upcoming',
        ordering,
      })
      setRows(data.results)
      setCount(data.count)
      setTotalPages(data.totalPages || 1)
    } catch (err) {
      setRows([])
      setCount(0)
      setTotalPages(1)
      setLoadError(apiErrorMessage(err, 'Could not load primary bookings.'))
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, page, pageSize, sharedFilters, viewMode, ordersTab, ordering])

  useEffect(() => {
    loadPrimary()
  }, [loadPrimary])

  // Parallel count badges for Orders tabs (same filters, no ordering/page noise).
  useEffect(() => {
    if (!tenantSlug || viewMode !== 'orders') return undefined
    let cancelled = false
    const run = async () => {
      try {
        const [past, present, upcoming] = await Promise.all([
          fetchPrimaryBookings(tenantSlug, {
            ...sharedFilters,
            page: 1,
            pageSize: 1,
            pastOrder: true,
          }),
          fetchPrimaryBookings(tenantSlug, {
            ...sharedFilters,
            page: 1,
            pageSize: 1,
            ongoing: true,
          }),
          fetchPrimaryBookings(tenantSlug, {
            ...sharedFilters,
            page: 1,
            pageSize: 1,
            upcoming: true,
          }),
        ])
        if (!cancelled) {
          setOrderTabCounts({
            past: past.count || 0,
            present: present.count || 0,
            upcoming: upcoming.count || 0,
          })
        }
      } catch {
        if (!cancelled) setOrderTabCounts({ past: 0, present: 0, upcoming: 0 })
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [tenantSlug, viewMode, sharedFilters])

  useEffect(() => {
    setPage(1)
    setExpandedId(null)
    setSecondaryById({})
  }, [
    tenantSlug,
    statusFilter,
    search,
    bookingType,
    serviceId,
    startDate,
    endDate,
    viewMode,
    ordersTab,
    ordering,
    pageSize,
  ])

  const switchView = (next) => {
    setViewMode(next)
    setOpenHeaderFilter(null)
    if (next === 'orders') setOrdersTab('present')
  }

  const loadSecondary = async (primaryId) => {
    if (!tenantSlug || !primaryId) return
    setSecondaryLoading((prev) => ({ ...prev, [primaryId]: true }))
    setSecondaryError((prev) => ({ ...prev, [primaryId]: '' }))
    try {
      const data = await fetchSecondaryBookings(tenantSlug, primaryId)
      setSecondaryById((prev) => ({ ...prev, [primaryId]: data.results }))
    } catch (err) {
      setSecondaryById((prev) => ({ ...prev, [primaryId]: [] }))
      setSecondaryError((prev) => ({
        ...prev,
        [primaryId]: apiErrorMessage(err, 'Could not load secondary periods.'),
      }))
    } finally {
      setSecondaryLoading((prev) => ({ ...prev, [primaryId]: false }))
    }
  }

  const toggleExpand = async (primaryId) => {
    if (expandedId === primaryId) {
      setExpandedId(null)
      return
    }
    setExpandedId(primaryId)
    if (secondaryById[primaryId] === undefined) await loadSecondary(primaryId)
  }

  const localityFor = (row) => {
    if (row.locality) return row.locality
    const secs = secondaryById[row.id]
    if (!Array.isArray(secs)) return ''
    return secs.find((s) => s.location)?.location || ''
  }

  const openEditPrimary = (row) => {
    const start = splitDatetime(row.startDatetime)
    const end = splitDatetime(row.endDatetime)
    setEditForm({
      ...emptyEdit(),
      kind: 'primary',
      id: row.id,
      primaryId: row.id,
      label: row.orderId || row.id,
      startDate: start.date,
      startTime: start.time,
      endDate: end.date,
      endTime: end.time,
      packageId: row.packageId ?? '',
      discountAmount: row.discountAmount ?? '',
      premiumAmount: row.premiumAmount ?? '',
    })
  }

  const openEditSecondary = (sec, primaryId) => {
    const start = splitDatetime(sec.startDatetime)
    const end = splitDatetime(sec.endDatetime)
    setEditForm({
      ...emptyEdit(),
      kind: 'secondary',
      id: sec.id,
      primaryId,
      label: sec.orderId || sec.id,
      startDate: start.date,
      startTime: start.time,
      endDate: end.date,
      endTime: end.time,
      packageId: sec.packageId ?? '',
      discountAmount: sec.discountAmount ?? '',
      premiumAmount: sec.premiumAmount ?? '',
    })
  }

  const setEdit = (key, value) => setEditForm((f) => ({ ...f, [key]: value }))

  const submitEdit = async (e) => {
    e.preventDefault()
    if (!editForm || !tenantSlug) return
    if (!editForm.startDate || !editForm.endDate) {
      setStatus({ type: 'error', message: 'Start and end dates are required.' })
      return
    }
    if (editForm.endDate < editForm.startDate) {
      setStatus({ type: 'error', message: 'End date cannot be before start date.' })
      return
    }
    setSavingEdit(true)
    try {
      const body = buildBookingEditBody(editForm)
      if (editForm.kind === 'primary') {
        await patchPrimaryBooking(tenantSlug, editForm.id, body)
      } else {
        await patchSecondaryBooking(tenantSlug, editForm.id, body)
      }
      setStatus({ type: 'success', message: 'Booking updated.' })
      setEditForm(null)
      await loadPrimary()
      if (editForm.primaryId) await loadSecondary(editForm.primaryId)
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not update booking.') })
    } finally {
      setSavingEdit(false)
    }
  }

  const openStatus = (row) => {
    const next = STATUS_TRANSITIONS[String(row.status || '').toUpperCase()] || []
    setStatusTarget(row)
    setStatusValue(next[0] || '')
  }

  const submitStatus = async (e) => {
    e.preventDefault()
    if (!statusTarget || !statusValue || !tenantSlug) return
    setSavingStatus(true)
    try {
      await changePrimaryBookingStatus(tenantSlug, statusTarget.id, statusValue)
      setStatus({ type: 'success', message: `Status set to ${statusValue}.` })
      setStatusTarget(null)
      await loadPrimary()
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not change status.'),
      })
    } finally {
      setSavingStatus(false)
    }
  }

  const toggleAutoRenew = async (row) => {
    if (!tenantSlug || !canWrite) return
    setTogglingRenew(row.id)
    try {
      await patchPrimaryAutoContinue(tenantSlug, row.id, !row.autoContinue)
      setRows((prev) =>
        prev.map((r) =>
          r.id === row.id ? { ...r, autoContinue: !row.autoContinue } : r,
        ),
      )
      setStatus({
        type: 'success',
        message: `Auto-renew ${!row.autoContinue ? 'enabled' : 'disabled'}.`,
      })
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not update auto-renew.'),
      })
    } finally {
      setTogglingRenew('')
    }
  }

  const clearFilters = () => {
    setSearchDraft('')
    setSearch('')
    setStatusFilter('ALL')
    setBookingType('ALL')
    setServiceId('')
    setStartDate('')
    setEndDate('')
    setOrdering('-end_datetime')
    if (viewMode === 'orders') setOrdersTab('present')
  }

  const statusChoices = statusTarget
    ? STATUS_TRANSITIONS[String(statusTarget.status || '').toUpperCase()] || []
    : []

  const renderPrimaryCell = (colId, row, locality, nextStatuses) => {
    switch (colId) {
      case 'orderId':
        return (
          <td key={colId} className={`${cell} font-medium text-ink whitespace-nowrap`}>
            {row.orderId || '—'}
          </td>
        )
      case 'patientName':
        return (
          <td key={colId} className={cell}>
            {row.patientName || '—'}
          </td>
        )
      case 'patientId':
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {row.patientId || '—'}
          </td>
        )
      case 'phone':
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {row.phone || '—'}
          </td>
        )
      case 'age':
        return (
          <td key={colId} className={cell}>
            {row.age ?? '—'}
          </td>
        )
      case 'packageName':
        return (
          <td key={colId} className={trunc()} title={row.packageName}>
            {row.packageName || '—'}
          </td>
        )
      case 'serviceName':
        return (
          <td key={colId} className={trunc()} title={row.serviceName}>
            {row.serviceName || '—'}
          </td>
        )
      case 'locationType':
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {locationLabel(row.locationType)}
          </td>
        )
      case 'locality':
        return (
          <td key={colId} className={trunc()} title={locality}>
            {locality || '—'}
          </td>
        )
      case 'location':
        return (
          <td key={colId} className={trunc()} title={row.location}>
            {row.location || '—'}
          </td>
        )
      case 'start':
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {fmtDate(row.startDatetime)}
          </td>
        )
      case 'end':
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {fmtDate(row.endDatetime)}
          </td>
        )
      case 'status':
        return (
          <td key={colId} className={cell}>
            <span
              className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusChip(row.status)}`}
            >
              {row.status || '—'}
            </span>
          </td>
        )
      case 'autoRenew':
        return (
          <td key={colId} className={cell}>
            {canWrite ? (
              <button
                type="button"
                className={`${btnGhost} whitespace-nowrap`}
                disabled={togglingRenew === row.id}
                onClick={() => toggleAutoRenew(row)}
              >
                {togglingRenew === row.id ? (
                  <FiLoader className="animate-spin" aria-hidden />
                ) : null}
                {row.autoContinue ? 'Yes' : 'No'}
              </button>
            ) : row.autoContinue ? (
              'Yes'
            ) : (
              'No'
            )}
          </td>
        )
      case 'emergency':
        return (
          <td key={colId} className={trunc('max-w-[200px]')} title={row.emergencyDisplay}>
            {row.emergencyDisplay || '—'}
          </td>
        )
      case 'actions':
        return (
          <td key={colId} className={cell}>
            <div className="flex flex-wrap gap-1">
              {canWrite ? (
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => openEditPrimary(row)}
                >
                  <FiEdit2 aria-hidden />
                  Edit
                </button>
              ) : null}
              {canWrite && nextStatuses.length ? (
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => openStatus(row)}
                >
                  Status
                </button>
              ) : null}
            </div>
          </td>
        )
      default:
        return null
    }
  }

  return (
    <div className="space-y-4 min-w-0">
      <PageHeader
        eyebrow="Operations"
        title="Booking"
        description="Primary bookings with filters, sort, and secondary periods on expand."
        actions={
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              setStatus({ type: '', message: '' })
              loadPrimary()
              if (expandedId) loadSecondary(expandedId)
            }}
            disabled={!tenantSlug || loading}
          >
            <FiRefreshCw className={loading ? 'animate-spin' : ''} aria-hidden />
            Refresh
          </button>
        }
      />

      {!tenantSlug ? (
        <StatusBanner type="warning" message="Select a tenant in the header to load bookings." />
      ) : null}
      {status.message ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 p-0.5">
            {[
              { id: 'customers', label: 'Customers' },
              { id: 'orders', label: 'Orders' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  viewMode === tab.id
                    ? 'bg-ink text-white'
                    : 'text-stone-600 hover:bg-stone-50'
                }`}
                onClick={() => switchView(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {viewMode === 'orders' ? (
            <div className="inline-flex rounded-lg border border-stone-200 p-0.5">
              {ORDER_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    ordersTab === tab.id
                      ? 'bg-brand-500 text-white'
                      : 'text-stone-600 hover:bg-stone-50'
                  }`}
                  onClick={() => setOrdersTab(tab.id)}
                >
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                      ordersTab === tab.id
                        ? 'bg-white/25 text-white'
                        : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    {orderTabCounts[tab.id] ?? 0}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          <span className="ml-auto text-xs text-stone-500">
            {count ? `${rows.length} of ${count}` : '0'}
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[180px] flex-1">
            <label className={labelClass} htmlFor="ops-booking-search">
              Search
            </label>
            <input
              id="ops-booking-search"
              className={fieldClass}
              placeholder="Name, phone, id…"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setSearch(searchDraft.trim())
              }}
              disabled={!tenantSlug}
            />
          </div>
          <div className="w-[140px]">
            <label className={labelClass} htmlFor="ops-booking-start">
              Start date
            </label>
            <input
              id="ops-booking-start"
              type="date"
              className={fieldClass}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              disabled={!tenantSlug}
            />
          </div>
          <div className="w-[140px]">
            <label className={labelClass} htmlFor="ops-booking-end">
              End date
            </label>
            <input
              id="ops-booking-end"
              type="date"
              className={fieldClass}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              disabled={!tenantSlug}
            />
          </div>
          <div className="w-[170px]">
            <label className={labelClass} htmlFor="ops-booking-sort">
              Sort
            </label>
            <select
              id="ops-booking-sort"
              className={fieldClass}
              value={ordering}
              onChange={(e) => setOrdering(e.target.value)}
              disabled={!tenantSlug}
            >
              {BOOKING_ORDERING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="w-[100px]">
            <label className={labelClass} htmlFor="ops-booking-rows">
              Rows
            </label>
            <select
              id="ops-booking-rows"
              className={fieldClass}
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value) || 20)}
              disabled={!tenantSlug}
            >
              {PAGE_SIZE_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => setSearch(searchDraft.trim())}
            disabled={!tenantSlug}
          >
            Search
          </button>
          <button
            type="button"
            className={btnGhost}
            onClick={clearFilters}
            disabled={!tenantSlug}
          >
            Clear
          </button>
        </div>
      </div>

      {!tenantSlug ? null : loading && !rows.length ? (
        <LoadingState message="Loading primary bookings…" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={loadPrimary} />
      ) : !rows.length ? (
        <EmptyState
          title="No primary bookings"
          description={
            viewMode === 'orders'
              ? 'No bookings in this Past / Present / Upcoming window for the current filters.'
              : 'Try another filter or clear search.'
          }
        />
      ) : (
        <div className={`${tableWrapClass} min-w-0`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1700px] text-sm">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="w-10 px-2 py-2.5" scope="col">
                    <span className="sr-only">Expand</span>
                  </th>
                  {columns.map((col) => {
                    if (col.filter === 'service') {
                      return (
                        <th key={col.id} className={th}>
                          <HeaderFilter
                            label={col.label}
                            active={Boolean(serviceId)}
                            open={openHeaderFilter === 'service'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'service' ? null : 'service'))
                            }
                            options={serviceFilterOptions}
                            value={serviceId}
                            onChange={(next) => {
                              setServiceId(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </th>
                      )
                    }
                    if (col.filter === 'locationType') {
                      return (
                        <th key={col.id} className={th}>
                          <HeaderFilter
                            label={col.label}
                            active={bookingType !== 'ALL'}
                            open={openHeaderFilter === 'locationType'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) =>
                                v === 'locationType' ? null : 'locationType',
                              )
                            }
                            options={locationFilterOptions}
                            value={bookingType}
                            onChange={(next) => {
                              setBookingType(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </th>
                      )
                    }
                    if (col.filter === 'status') {
                      return (
                        <th key={col.id} className={th}>
                          <HeaderFilter
                            label={col.label}
                            active={statusFilter !== 'ALL'}
                            open={openHeaderFilter === 'status'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'status' ? null : 'status'))
                            }
                            options={statusFilterOptions}
                            value={statusFilter}
                            onChange={(next) => {
                              setStatusFilter(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </th>
                      )
                    }
                    return (
                      <th key={col.id} className={th}>
                        {col.label}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const open = expandedId === row.id
                  const seconds = secondaryById[row.id]
                  const secLoading = Boolean(secondaryLoading[row.id])
                  const secErr = secondaryError[row.id]
                  const locality = localityFor(row)
                  const nextStatuses =
                    STATUS_TRANSITIONS[String(row.status || '').toUpperCase()] || []
                  return (
                    <Fragment key={row.id}>
                      <tr className="border-t border-stone-100 hover:bg-slate-50">
                        <td className="px-2 py-2.5">
                          <button
                            type="button"
                            className={`${btnGhost} !p-1.5`}
                            aria-label={
                              open
                                ? `Collapse secondary for ${row.orderId || row.id}`
                                : `Expand secondary for ${row.orderId || row.id}`
                            }
                            aria-expanded={open}
                            onClick={() => toggleExpand(row.id)}
                          >
                            {open ? (
                              <FiChevronDown className="h-4 w-4" aria-hidden />
                            ) : (
                              <FiPlus className="h-4 w-4" aria-hidden />
                            )}
                          </button>
                        </td>
                        {columns.map((col) =>
                          renderPrimaryCell(col.id, row, locality, nextStatuses),
                        )}
                      </tr>
                      {open ? (
                        <tr className="bg-stone-50/80">
                          <td colSpan={colSpan} className="px-4 py-3">
                            <div className="rounded-lg border border-stone-200 bg-white p-3">
                              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
                                <FiChevronRight className="h-3.5 w-3.5" aria-hidden />
                                Secondary periods
                                <span className="font-normal normal-case tracking-normal text-stone-400">
                                  · primary_order={row.id}
                                </span>
                              </div>
                              {secLoading ? (
                                <p className="flex items-center gap-2 text-sm text-stone-600">
                                  <FiLoader className="animate-spin" aria-hidden />
                                  Loading secondary periods…
                                </p>
                              ) : secErr ? (
                                <div className="space-y-2">
                                  <p className="text-sm text-rose-700">{secErr}</p>
                                  <button
                                    type="button"
                                    className={btnSecondary}
                                    onClick={() => loadSecondary(row.id)}
                                  >
                                    Retry
                                  </button>
                                </div>
                              ) : !seconds?.length ? (
                                <p className="text-sm text-stone-500">
                                  No secondary periods for this booking.
                                </p>
                              ) : (
                                <div className="overflow-x-auto">
                                  <table className="min-w-[1100px] w-full text-sm">
                                    <thead>
                                      <tr className="text-left text-xs uppercase tracking-wide text-stone-500">
                                        <th className="px-2 py-1.5 font-medium">Order ID</th>
                                        <th className="px-2 py-1.5 font-medium">Service</th>
                                        <th className="px-2 py-1.5 font-medium">Package</th>
                                        <th className="px-2 py-1.5 font-medium">Location</th>
                                        <th className="px-2 py-1.5 font-medium">Start</th>
                                        <th className="px-2 py-1.5 font-medium">End</th>
                                        <th className="px-2 py-1.5 font-medium">Created</th>
                                        <th className="px-2 py-1.5 font-medium">Modified</th>
                                        <th className="px-2 py-1.5 font-medium">Status</th>
                                        <th className="px-2 py-1.5 font-medium">Actions</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {seconds.map((sec) => (
                                        <tr
                                          key={sec.id}
                                          className="border-t border-stone-100 text-stone-700"
                                        >
                                          <td className="px-2 py-1.5 whitespace-nowrap">
                                            {sec.orderId || '—'}
                                          </td>
                                          <td className="px-2 py-1.5">{sec.serviceName || '—'}</td>
                                          <td className="px-2 py-1.5">{sec.packageName || '—'}</td>
                                          <td className="px-2 py-1.5">{sec.location || '—'}</td>
                                          <td className="px-2 py-1.5 whitespace-nowrap">
                                            {fmtDate(sec.startDatetime)}
                                          </td>
                                          <td className="px-2 py-1.5 whitespace-nowrap">
                                            {fmtDate(sec.endDatetime)}
                                          </td>
                                          <td className="px-2 py-1.5 whitespace-nowrap">
                                            {fmtDate(sec.createdAt)}
                                          </td>
                                          <td className="px-2 py-1.5 whitespace-nowrap">
                                            {fmtDate(sec.modifiedAt)}
                                          </td>
                                          <td className="px-2 py-1.5">
                                            <span
                                              className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusChip(sec.status)}`}
                                            >
                                              {sec.status || '—'}
                                            </span>
                                          </td>
                                          <td className="px-2 py-1.5">
                                            {canWrite ? (
                                              <button
                                                type="button"
                                                className={btnGhost}
                                                onClick={() => openEditSecondary(sec, row.id)}
                                              >
                                                <FiEdit2 aria-hidden />
                                                Edit
                                              </button>
                                            ) : (
                                              '—'
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tenantSlug && count > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-stone-500">
            Page {page} of {totalPages}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={btnSecondary}
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}

      <Modal
        open={Boolean(editForm)}
        title={`Edit ${editForm?.kind === 'secondary' ? 'secondary' : 'primary'} · ${editForm?.label || ''}`}
        onClose={() => !savingEdit && setEditForm(null)}
        wide
        footer={
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setEditForm(null)}
              disabled={savingEdit}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="ops-booking-edit"
              className={btnPrimary}
              disabled={savingEdit}
            >
              {savingEdit ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        {editForm ? (
          <form id="ops-booking-edit" className="grid gap-3 sm:grid-cols-2" onSubmit={submitEdit}>
            <div>
              <label className={labelClass} htmlFor="edit-start-date">
                Start date
              </label>
              <input
                id="edit-start-date"
                type="date"
                className={fieldClass}
                value={editForm.startDate}
                onChange={(e) => setEdit('startDate', e.target.value)}
                required
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="edit-start-time">
                Start time
              </label>
              <input
                id="edit-start-time"
                type="time"
                className={fieldClass}
                value={editForm.startTime}
                onChange={(e) => setEdit('startTime', e.target.value)}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="edit-end-date">
                End date
              </label>
              <input
                id="edit-end-date"
                type="date"
                className={fieldClass}
                value={editForm.endDate}
                onChange={(e) => setEdit('endDate', e.target.value)}
                required
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="edit-end-time">
                End time
              </label>
              <input
                id="edit-end-time"
                type="time"
                className={fieldClass}
                value={editForm.endTime}
                onChange={(e) => setEdit('endTime', e.target.value)}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="edit-package">
                Package id (optional)
              </label>
              <input
                id="edit-package"
                className={fieldClass}
                value={editForm.packageId}
                onChange={(e) => setEdit('packageId', e.target.value)}
                inputMode="numeric"
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="edit-discount">
                Discount amount
              </label>
              <input
                id="edit-discount"
                className={fieldClass}
                value={editForm.discountAmount}
                onChange={(e) => setEdit('discountAmount', e.target.value)}
                inputMode="decimal"
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="edit-premium">
                Premium amount
              </label>
              <input
                id="edit-premium"
                className={fieldClass}
                value={editForm.premiumAmount}
                onChange={(e) => setEdit('premiumAmount', e.target.value)}
                inputMode="decimal"
              />
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(statusTarget)}
        title={`Change status · ${statusTarget?.orderId || statusTarget?.id || ''}`}
        onClose={() => !savingStatus && setStatusTarget(null)}
        footer={
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setStatusTarget(null)}
              disabled={savingStatus}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="ops-booking-status"
              className={btnPrimary}
              disabled={savingStatus || !statusValue}
            >
              {savingStatus ? 'Updating…' : 'Update status'}
            </button>
          </>
        }
      >
        {statusTarget ? (
          <form id="ops-booking-status" className="space-y-3" onSubmit={submitStatus}>
            <p className="text-sm text-stone-600">
              Current:{' '}
              <span
                className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusChip(statusTarget.status)}`}
              >
                {statusTarget.status || '—'}
              </span>
            </p>
            <div>
              <label className={labelClass} htmlFor="ops-new-status">
                New status
              </label>
              <select
                id="ops-new-status"
                className={fieldClass}
                value={statusValue}
                onChange={(e) => setStatusValue(e.target.value)}
                required
              >
                {!statusChoices.length ? (
                  <option value="">No transitions available</option>
                ) : (
                  statusChoices.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))
                )}
              </select>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}

export default OpsBookingPage
