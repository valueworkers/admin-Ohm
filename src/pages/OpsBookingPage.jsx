import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FiChevronDown,
  FiChevronRight,
  FiDownload,
  FiEdit2,
  FiLoader,
  FiPlus,
  FiRefreshCw,
  FiTrash2,
  FiX,
} from 'react-icons/fi'
import HeaderFilter, { useHeaderFilterOutsideClose } from '../components/ui/HeaderFilter'
import {
  BOOKING_ORDERING_OPTIONS,
  BOOKING_STATUS_FILTERS,
  BOOKING_TYPE_OPTIONS,
  PAGE_SIZE_OPTIONS,
  STATUS_TRANSITIONS,
  buildBookingEditBody,
  changePrimaryBookingStatus,
  createPrimaryBooking,
  createTernaryService,
  deletePrimaryBooking,
  fetchPrimaryBookings,
  fetchSecondaryBookings,
  patchPrimaryAutoContinue,
  patchPrimaryBooking,
  patchSecondaryBooking,
  splitDatetime,
} from '../api/billingBookings'
import { fetchPackages } from '../api/billingCatalog'
import { fetchServicesDropdown, fetchVenues } from '../api/catalog'
import { fetchPatientsDropdown, patientFullName } from '../api/patients'
import ColumnChooser from '../components/ui/ColumnChooser'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import DraggableTh from '../components/ui/DraggableTh'
import Modal from '../components/ui/Modal'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { useColumnOrder } from '../hooks/useColumnOrder'
import { useColumnVisibility } from '../hooks/useColumnVisibility'
import { apiErrorMessage } from '../utils/errors'
import { downloadExcelTable } from '../utils/exportExcel'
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

/** Orders summary table columns. */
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
  { id: 'actions', label: 'Actions' },
]

/** Secondary periods subtable columns. */
const SECONDARY_COLS = [
  { id: 'orderId', label: 'Order ID' },
  { id: 'serviceName', label: 'Service' },
  { id: 'packageName', label: 'Package' },
  { id: 'location', label: 'Location' },
  { id: 'start', label: 'Start Date' },
  { id: 'end', label: 'End Date' },
  { id: 'createdAt', label: 'Created Date' },
  { id: 'modifiedAt', label: 'Modified Date' },
  { id: 'status', label: 'Status' },
  { id: 'actions', label: 'Actions' },
]

const emptyCreate = () => ({
  step: 1,
  patientId: '',
  patientLabel: '',
  bookingType: 'IN_HOUSE',
  packageId: '',
  venueId: '',
  clientAddress: '',
  startDate: '',
  startTime: '09:00',
  endDate: '',
  endTime: '18:00',
  discountAmount: '0.00',
  premiumAmount: '0.00',
  autoContinue: false,
  notes: '',
})

const emptyServiceForm = () => ({
  bookingId: '',
  label: '',
  serviceId: '',
  packageId: '',
  venueId: '',
  startDate: '',
  startTime: '09:00',
  endDate: '',
  endTime: '18:00',
  discountAmount: '0.00',
  premiumAmount: '0.00',
})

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

const cell = 'px-2 py-1.5 text-xs'
const th = 'px-2 py-1.5 text-left text-xs whitespace-nowrap'
const denseField =
  'h-8 w-full rounded-md border border-stone-300 bg-white px-2 text-xs text-stone-800 placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:bg-stone-100'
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
  const [openStatusId, setOpenStatusId] = useState(null)
  const [savingStatusId, setSavingStatusId] = useState('')
  const [togglingRenew, setTogglingRenew] = useState('')
  const [openHeaderFilter, setOpenHeaderFilter] = useState(null)
  const headerFilterRef = useRef(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState(emptyCreate)
  const [creating, setCreating] = useState(false)
  const [patientOptions, setPatientOptions] = useState([])
  const [patientQuery, setPatientQuery] = useState('')
  const [packages, setPackages] = useState([])
  const [venues, setVenues] = useState([])
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [serviceForm, setServiceForm] = useState(null)
  const [savingService, setSavingService] = useState(false)

  const allColumnDefs = viewMode === 'orders' ? ORDERS_COLS : CUSTOMER_COLS
  const customerColIds = useMemo(() => CUSTOMER_COLS.map((c) => c.id), [])
  const ordersColIds = useMemo(() => ORDERS_COLS.map((c) => c.id), [])
  const columnIds = viewMode === 'orders' ? ordersColIds : customerColIds
  const defaultVisible = columnIds
  const customerVisibility = useColumnVisibility(
    'sc_ops_booking_customers_cols_v1',
    customerColIds,
    customerColIds,
  )
  const ordersVisibility = useColumnVisibility(
    'sc_ops_booking_orders_cols_v1',
    ordersColIds,
    ordersColIds,
  )
  const { visibleIds, toggleColumn, showAll, showDefault } =
    viewMode === 'orders' ? ordersVisibility : customerVisibility
  const customerOrder = useColumnOrder('sc_ops_booking_customers_order_v1', customerColIds)
  const ordersOrder = useColumnOrder('sc_ops_booking_orders_order_v1', ordersColIds)
  const secondaryColIds = SECONDARY_COLS.map((c) => c.id)
  const secondaryOrder = useColumnOrder('sc_ops_booking_secondary_order_v1', secondaryColIds)
  const { columnOrder, moveColumn } = viewMode === 'orders' ? ordersOrder : customerOrder
  const secondaryColumns = useMemo(
    () =>
      secondaryOrder.columnOrder
        .map((id) => SECONDARY_COLS.find((c) => c.id === id))
        .filter(Boolean),
    [secondaryOrder.columnOrder],
  )
  const columns = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id) || id === 'actions')
        .map((id) => allColumnDefs.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds, allColumnDefs],
  )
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

  useHeaderFilterOutsideClose(openHeaderFilter, setOpenHeaderFilter, headerFilterRef)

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

  const changeStatusInline = async (row, nextStatus) => {
    if (!tenantSlug || !canWrite || !nextStatus) {
      setOpenStatusId(null)
      return
    }
    if (String(nextStatus).toUpperCase() === String(row.status || '').toUpperCase()) {
      setOpenStatusId(null)
      return
    }
    setSavingStatusId(row.id)
    try {
      await changePrimaryBookingStatus(tenantSlug, row.id, nextStatus)
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, status: nextStatus } : r)),
      )
      setStatus({ type: 'success', message: `Status set to ${nextStatus}.` })
      setOpenStatusId(null)
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not change status.'),
      })
    } finally {
      setSavingStatusId('')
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

  const loadCreateLookups = useCallback(async () => {
    if (!tenantSlug) return
    try {
      const [pkgs, venueData] = await Promise.all([
        fetchPackages(tenantSlug, { pageSize: 200 }),
        fetchVenues(tenantSlug, { pageSize: 100 }),
      ])
      setPackages(pkgs || [])
      setVenues(Array.isArray(venueData) ? venueData : [])
    } catch {
      setPackages([])
      setVenues([])
    }
  }, [tenantSlug])

  const searchPatients = useCallback(
    async (q) => {
      if (!tenantSlug) return
      try {
        const list = await fetchPatientsDropdown(tenantSlug, { search: q || undefined })
        setPatientOptions(list.slice(0, 40))
      } catch {
        setPatientOptions([])
      }
    },
    [tenantSlug],
  )

  const openCreate = () => {
    setCreateForm(emptyCreate())
    setPatientQuery('')
    setCreateOpen(true)
    loadCreateLookups()
    searchPatients('')
  }

  const submitCreate = async (e) => {
    e.preventDefault()
    if (!tenantSlug || !canWrite) return
    if (createForm.step === 1) {
      if (!createForm.patientId) {
        setStatus({ type: 'error', message: 'Select a patient.' })
        return
      }
      if (!createForm.bookingType) {
        setStatus({ type: 'error', message: 'Select a booking type.' })
        return
      }
      setCreateForm((f) => ({ ...f, step: 2 }))
      return
    }
    if (!createForm.packageId) {
      setStatus({ type: 'error', message: 'Package is required.' })
      return
    }
    if (!createForm.startDate || !createForm.endDate) {
      setStatus({ type: 'error', message: 'Start and end dates are required.' })
      return
    }
    const isClient =
      createForm.bookingType === 'CLIENT_SIDE' || createForm.bookingType === 'AT_HOME'
    if (!isClient && !createForm.venueId) {
      setStatus({ type: 'error', message: 'Venue is required for this booking type.' })
      return
    }
    if (isClient && !createForm.clientAddress.trim()) {
      setStatus({ type: 'error', message: 'Client address is required.' })
      return
    }
    setCreating(true)
    try {
      await createPrimaryBooking(tenantSlug, createForm)
      setStatus({ type: 'success', message: 'Booking created.' })
      setCreateOpen(false)
      setCreateForm(emptyCreate())
      await loadPrimary()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not create booking.') })
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async () => {
    if (!tenantSlug || !deleteTarget) return
    setDeleting(true)
    try {
      await deletePrimaryBooking(tenantSlug, deleteTarget.id)
      setStatus({ type: 'success', message: 'Booking deleted.' })
      setDeleteTarget(null)
      await loadPrimary()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete booking.') })
    } finally {
      setDeleting(false)
    }
  }

  const openAddService = (row) => {
    const start = splitDatetime(row.startDatetime)
    const end = splitDatetime(row.endDatetime)
    setServiceForm({
      ...emptyServiceForm(),
      bookingId: row.id,
      label: row.orderId || row.patientName || row.id,
      venueId: row.venue != null ? String(row.venue) : '',
      startDate: start.date,
      startTime: start.time || '09:00',
      endDate: end.date,
      endTime: end.time || '18:00',
      packageId: row.packageId != null ? String(row.packageId) : '',
      serviceId: row.serviceId != null ? String(row.serviceId) : '',
    })
    loadCreateLookups()
  }

  const submitAddService = async (e) => {
    e.preventDefault()
    if (!tenantSlug || !serviceForm) return
    if (!serviceForm.serviceId || !serviceForm.packageId) {
      setStatus({ type: 'error', message: 'Service and package are required.' })
      return
    }
    setSavingService(true)
    try {
      await createTernaryService(tenantSlug, serviceForm.bookingId, serviceForm)
      setStatus({ type: 'success', message: 'Service line added.' })
      setServiceForm(null)
      await loadPrimary()
      if (expandedId === serviceForm.bookingId) await loadSecondary(serviceForm.bookingId)
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not add service.') })
    } finally {
      setSavingService(false)
    }
  }

  const downloadExcel = () => {
    const cols = columns.filter((c) => c.id !== 'actions')
    const header = cols.map((c) => c.label)
    const valueOf = (colId, row) => {
      switch (colId) {
        case 'orderId':
          return row.orderId
        case 'patientName':
          return row.patientName
        case 'patientId':
          return row.patientId
        case 'phone':
          return row.phone
        case 'age':
          return row.age
        case 'packageName':
          return row.packageName
        case 'serviceName':
          return row.serviceName
        case 'locationType':
          return locationLabel(row.locationType)
        case 'locality':
          return row.locality
        case 'location':
          return row.location
        case 'start':
          return fmtDate(row.startDatetime)
        case 'end':
          return fmtDate(row.endDatetime)
        case 'createdAt':
          return fmtDate(row.createdAt)
        case 'modifiedAt':
          return fmtDate(row.modifiedAt)
        case 'status':
          return row.status
        case 'autoRenew':
          return row.autoContinue ? 'Yes' : 'No'
        case 'emergency':
          return row.emergencyDisplay
        default:
          return row[colId] ?? ''
      }
    }
    downloadExcelTable(
      `bookings-${tenantSlug || 'export'}`,
      header,
      rows.map((row) => cols.map((c) => valueOf(c.id, row))),
    )
  }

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
          <td
            key={colId}
            className={`${cell} max-w-[220px] whitespace-normal break-words`}
            title={row.location}
          >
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
      case 'createdAt':
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {fmtDate(row.createdAt)}
          </td>
        )
      case 'modifiedAt':
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {fmtDate(row.modifiedAt)}
          </td>
        )
      case 'status': {
        const label = row.status ? String(row.status).replace(/_/g, ' ') : '—'
        const chip = statusChip(row.status)
        const busy = savingStatusId === row.id
        const canEditStatus = canWrite && nextStatuses.length > 0
        const open = openStatusId === row.id
        return (
          <td key={colId} className={`${cell} whitespace-nowrap`}>
            {open && canEditStatus ? (
              <select
                autoFocus
                disabled={busy}
                aria-label="Change status"
                className={`min-w-[120px] rounded border border-stone-300 px-1.5 py-0.5 text-xs font-medium ${chip} ${busy ? 'opacity-50' : ''}`}
                defaultValue=""
                onBlur={() => {
                  if (!busy) setOpenStatusId(null)
                }}
                onChange={(e) => changeStatusInline(row, e.target.value)}
              >
                <option value="">Select status…</option>
                {nextStatuses.map((s) => (
                  <option key={s} value={s}>
                    {String(s).replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            ) : canEditStatus ? (
              <button
                type="button"
                disabled={busy}
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium underline decoration-dotted hover:opacity-80 disabled:opacity-50 ${chip}`}
                onClick={() => setOpenStatusId(row.id)}
                title="Change status"
              >
                {busy ? <FiLoader className="h-3 w-3 animate-spin" aria-hidden /> : null}
                {label}
                <FiChevronDown className="h-3 w-3 opacity-70" aria-hidden />
              </button>
            ) : (
              <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${chip}`}>
                {label}
              </span>
            )}
          </td>
        )
      }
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
              {canWrite ? (
                <button type="button" className={btnGhost} onClick={() => openAddService(row)}>
                  <FiPlus aria-hidden />
                  Add service
                </button>
              ) : null}
              {canWrite ? (
                <button
                  type="button"
                  className={`${btnGhost} text-rose-600 hover:bg-rose-50`}
                  onClick={() => setDeleteTarget(row)}
                  aria-label={`Delete booking ${row.orderId || row.id}`}
                >
                  <FiTrash2 aria-hidden />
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
    <div className="space-y-3 min-w-0">
      <PageHeader
        eyebrow="Operations"
        title="Booking"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {canWrite ? (
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1 rounded-md bg-teal-600 px-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                onClick={openCreate}
                disabled={!tenantSlug}
              >
                <FiPlus className="h-3.5 w-3.5" aria-hidden />
                Create
              </button>
            ) : null}
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              onClick={() => {
                try {
                  downloadExcel()
                  setStatus({ type: 'success', message: 'Exported bookings to Excel.' })
                } catch (err) {
                  setStatus({
                    type: 'error',
                    message: err?.message || 'Could not export bookings.',
                  })
                }
              }}
              disabled={!rows.length}
            >
              <FiDownload className="h-3.5 w-3.5" aria-hidden />
              Export Excel
            </button>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              onClick={() => {
                setStatus({ type: '', message: '' })
                loadPrimary()
                if (expandedId) loadSecondary(expandedId)
              }}
              disabled={!tenantSlug || loading}
            >
              <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden />
              Refresh
            </button>
          </div>
        }
      />

      {!tenantSlug ? (
        <StatusBanner type="warning" message="Select a tenant in the header to load bookings." />
      ) : null}
      {status.message ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="space-y-2 rounded-xl border border-stone-200 bg-white p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-md border border-stone-200 p-0.5">
            {[
              { id: 'customers', label: 'Customers' },
              { id: 'orders', label: 'Orders' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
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
            <div className="inline-flex rounded-md border border-stone-200 p-0.5">
              {ORDER_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    ordersTab === tab.id
                      ? 'bg-brand-500 text-white'
                      : 'text-stone-600 hover:bg-stone-50'
                  }`}
                  onClick={() => setOrdersTab(tab.id)}
                >
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 py-0 text-[10px] font-semibold tabular-nums ${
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
          <span className="ml-auto text-[11px] text-stone-500">
            {count ? `${rows.length} of ${count}` : '0'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative min-w-[200px] flex-1">
            <input
              id="ops-booking-search"
              className={`${denseField} pr-7`}
              placeholder="Search name, phone, id..."
              aria-label="Search bookings"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setSearch(searchDraft.trim())
              }}
              disabled={!tenantSlug}
            />
            {searchDraft || search ? (
              <button
                type="button"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-stone-400 hover:text-stone-700"
                aria-label="Clear search"
                onClick={() => {
                  setSearchDraft('')
                  setSearch('')
                }}
              >
                <FiX className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
          <input
            id="ops-booking-start"
            type="date"
            className={`${denseField} !w-[132px]`}
            aria-label="Starting date"
            title="Starting date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            disabled={!tenantSlug}
          />
          <input
            id="ops-booking-end"
            type="date"
            className={`${denseField} !w-[132px]`}
            aria-label="Ending date"
            title="Ending date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            disabled={!tenantSlug}
          />
          <select
            id="ops-booking-sort"
            className={`${denseField} !w-[170px]`}
            aria-label="Sort"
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
          <select
            id="ops-booking-rows"
            className={`${denseField} !w-[72px]`}
            aria-label="Rows"
            title="Rows"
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
          <button
            type="button"
            className="inline-flex h-8 items-center rounded-md border border-stone-200 bg-white px-2 text-xs font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-50"
            onClick={clearFilters}
            disabled={!tenantSlug}
          >
            Clear
          </button>
          <div className="ml-auto [&_button]:!h-8 [&_button]:!min-h-0 [&_button]:!px-2 [&_button]:!py-0 [&_button]:!text-xs">
            <ColumnChooser
              columns={allColumnDefs.filter((c) => c.id !== 'actions')}
              visibleIds={visibleIds}
              onToggle={(id) => toggleColumn(id, { minVisible: 2 })}
              onShowAll={showAll}
              onShowDefault={showDefault}
              buttonLabel="Columns"
            />
          </div>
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
            <table className="w-full min-w-[1700px] text-xs">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="w-8 px-1.5 py-1.5" scope="col">
                    <span className="sr-only">Expand</span>
                  </th>
                  {columns.map((col) => {
                    let headerInner = col.label
                    if (col.filter === 'service') {
                      headerInner = (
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
                      )
                    } else if (col.filter === 'locationType') {
                      headerInner = (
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
                      )
                    } else if (col.filter === 'status') {
                      headerInner = (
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
                      )
                    }
                    return (
                      <DraggableTh
                        key={col.id}
                        id={col.id}
                        onReorder={moveColumn}
                        className={th}
                      >
                        {headerInner}
                      </DraggableTh>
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
                        <td className="px-1.5 py-1.5">
                          <button
                            type="button"
                            className={`${btnGhost} !p-1`}
                            aria-label={
                              open
                                ? `Collapse secondary for ${row.orderId || row.id}`
                                : `Expand secondary for ${row.orderId || row.id}`
                            }
                            aria-expanded={open}
                            onClick={() => toggleExpand(row.id)}
                          >
                            {open ? (
                              <FiChevronDown className="h-3.5 w-3.5" aria-hidden />
                            ) : (
                              <FiPlus className="h-3.5 w-3.5" aria-hidden />
                            )}
                          </button>
                        </td>
                        {columns.map((col) =>
                          renderPrimaryCell(col.id, row, locality, nextStatuses),
                        )}
                      </tr>
                      {open ? (
                        <tr className="bg-stone-50/80">
                          <td colSpan={colSpan} className="px-3 py-2">
                            <div className="rounded-lg border border-stone-200 bg-white p-2">
                              <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                                <FiChevronRight className="h-3 w-3" aria-hidden />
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
                                        {secondaryColumns.map((col) => (
                                          <DraggableTh
                                            key={col.id}
                                            id={col.id}
                                            onReorder={secondaryOrder.moveColumn}
                                            className="!px-2 !py-1.5 text-xs font-medium uppercase tracking-wide text-stone-500"
                                          >
                                            {col.label}
                                          </DraggableTh>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {seconds.map((sec) => (
                                        <tr
                                          key={sec.id}
                                          className="border-t border-stone-100 text-stone-700"
                                        >
                                          {secondaryColumns.map((col) => {
                                            switch (col.id) {
                                              case 'orderId':
                                                return (
                                                  <td
                                                    key={col.id}
                                                    className="px-2 py-1.5 whitespace-nowrap"
                                                  >
                                                    {sec.orderId || '—'}
                                                  </td>
                                                )
                                              case 'serviceName':
                                                return (
                                                  <td key={col.id} className="px-2 py-1.5">
                                                    {sec.serviceName || '—'}
                                                  </td>
                                                )
                                              case 'packageName':
                                                return (
                                                  <td key={col.id} className="px-2 py-1.5">
                                                    {sec.packageName || '—'}
                                                  </td>
                                                )
                                              case 'location':
                                                return (
                                                  <td
                                                    key={col.id}
                                                    className="max-w-[220px] px-2 py-1.5 whitespace-normal break-words"
                                                    title={sec.location || ''}
                                                  >
                                                    {sec.location || '—'}
                                                  </td>
                                                )
                                              case 'start':
                                                return (
                                                  <td
                                                    key={col.id}
                                                    className="px-2 py-1.5 whitespace-nowrap"
                                                  >
                                                    {fmtDate(sec.startDatetime)}
                                                  </td>
                                                )
                                              case 'end':
                                                return (
                                                  <td
                                                    key={col.id}
                                                    className="px-2 py-1.5 whitespace-nowrap"
                                                  >
                                                    {fmtDate(sec.endDatetime)}
                                                  </td>
                                                )
                                              case 'createdAt':
                                                return (
                                                  <td
                                                    key={col.id}
                                                    className="px-2 py-1.5 whitespace-nowrap"
                                                  >
                                                    {fmtDate(sec.createdAt)}
                                                  </td>
                                                )
                                              case 'modifiedAt':
                                                return (
                                                  <td
                                                    key={col.id}
                                                    className="px-2 py-1.5 whitespace-nowrap"
                                                  >
                                                    {fmtDate(sec.modifiedAt)}
                                                  </td>
                                                )
                                              case 'status':
                                                return (
                                                  <td key={col.id} className="px-2 py-1.5">
                                                    <span
                                                      className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusChip(sec.status)}`}
                                                    >
                                                      {sec.status || '—'}
                                                    </span>
                                                  </td>
                                                )
                                              case 'actions':
                                                return (
                                                  <td key={col.id} className="px-2 py-1.5">
                                                    {canWrite ? (
                                                      <button
                                                        type="button"
                                                        className={btnGhost}
                                                        onClick={() =>
                                                          openEditSecondary(sec, row.id)
                                                        }
                                                      >
                                                        <FiEdit2 aria-hidden />
                                                        Edit
                                                      </button>
                                                    ) : (
                                                      '—'
                                                    )}
                                                  </td>
                                                )
                                              default:
                                                return (
                                                  <td key={col.id} className="px-2 py-1.5">
                                                    —
                                                  </td>
                                                )
                                            }
                                          })}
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
        open={createOpen}
        title="Create new booking"
        onClose={() => !creating && setCreateOpen(false)}
        wide
        footer={
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                if (createForm.step === 2) setCreateForm((f) => ({ ...f, step: 1 }))
                else setCreateOpen(false)
              }}
              disabled={creating}
            >
              {createForm.step === 2 ? 'Back' : 'Cancel'}
            </button>
            <button
              type="submit"
              form="ops-booking-create"
              className={`${btnPrimary} !bg-teal-600 hover:!bg-teal-700`}
              disabled={creating}
            >
              {creating ? 'Creating…' : createForm.step === 1 ? 'Continue' : 'Create booking'}
            </button>
          </>
        }
      >
        <form id="ops-booking-create" className="space-y-4" onSubmit={submitCreate}>
          {createForm.step === 1 ? (
            <>
              <div>
                <label className={labelClass} htmlFor="create-patient-search">
                  Patient *
                </label>
                <input
                  id="create-patient-search"
                  className={fieldClass}
                  placeholder="Search and select patient…"
                  value={patientQuery}
                  onChange={(e) => {
                    setPatientQuery(e.target.value)
                    searchPatients(e.target.value)
                  }}
                />
                <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-stone-200">
                  {patientOptions.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-stone-500">No patients found.</p>
                  ) : (
                    patientOptions.map((p) => {
                      const selected = String(createForm.patientId) === String(p.id)
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`flex w-full px-3 py-2 text-left text-sm ${
                            selected ? 'bg-brand-50 text-brand-800' : 'hover:bg-stone-50'
                          }`}
                          onClick={() => {
                            setCreateForm((f) => ({
                              ...f,
                              patientId: String(p.id),
                              patientLabel: patientFullName(p),
                            }))
                            setPatientQuery(patientFullName(p))
                          }}
                        >
                          {patientFullName(p)}
                          {p.phone ? (
                            <span className="ml-2 text-xs text-stone-500">{p.phone}</span>
                          ) : null}
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
              <div>
                <label className={labelClass} htmlFor="create-booking-type">
                  Booking type *
                </label>
                <select
                  id="create-booking-type"
                  className={fieldClass}
                  value={createForm.bookingType}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, bookingType: e.target.value }))
                  }
                >
                  <option value="IN_HOUSE">In House</option>
                  <option value="OPD">OPD</option>
                  <option value="CLIENT_SIDE">Client Location</option>
                </select>
              </div>
            </>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2 text-sm text-stone-600">
                {createForm.patientLabel} · {locationLabel(createForm.bookingType)}
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="create-package">
                  Package *
                </label>
                <select
                  id="create-package"
                  className={fieldClass}
                  value={createForm.packageId}
                  onChange={(e) => setCreateForm((f) => ({ ...f, packageId: e.target.value }))}
                  required
                >
                  <option value="">Select package…</option>
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · ₹{p.price}
                    </option>
                  ))}
                </select>
              </div>
              {createForm.bookingType === 'CLIENT_SIDE' ? (
                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor="create-client-address">
                    Client address *
                  </label>
                  <input
                    id="create-client-address"
                    className={fieldClass}
                    value={createForm.clientAddress}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, clientAddress: e.target.value }))
                    }
                    required
                  />
                </div>
              ) : (
                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor="create-venue">
                    Venue *
                  </label>
                  <select
                    id="create-venue"
                    className={fieldClass}
                    value={createForm.venueId}
                    onChange={(e) => setCreateForm((f) => ({ ...f, venueId: e.target.value }))}
                    required
                  >
                    <option value="">Select venue…</option>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className={labelClass} htmlFor="create-start-date">
                  Start date *
                </label>
                <input
                  id="create-start-date"
                  type="date"
                  className={fieldClass}
                  value={createForm.startDate}
                  onChange={(e) => setCreateForm((f) => ({ ...f, startDate: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="create-end-date">
                  End date *
                </label>
                <input
                  id="create-end-date"
                  type="date"
                  className={fieldClass}
                  value={createForm.endDate}
                  onChange={(e) => setCreateForm((f) => ({ ...f, endDate: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="create-discount">
                  Discount
                </label>
                <input
                  id="create-discount"
                  className={fieldClass}
                  value={createForm.discountAmount}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, discountAmount: e.target.value }))
                  }
                  inputMode="decimal"
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="create-premium">
                  Premium
                </label>
                <input
                  id="create-premium"
                  className={fieldClass}
                  value={createForm.premiumAmount}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, premiumAmount: e.target.value }))
                  }
                  inputMode="decimal"
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="create-notes">
                  Notes
                </label>
                <textarea
                  id="create-notes"
                  className={fieldClass}
                  rows={2}
                  value={createForm.notes}
                  onChange={(e) => setCreateForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-stone-700 sm:col-span-2">
                <input
                  type="checkbox"
                  className="rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                  checked={createForm.autoContinue}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, autoContinue: e.target.checked }))
                  }
                />
                Auto-renew
              </label>
            </div>
          )}
        </form>
      </Modal>

      <Modal
        open={Boolean(serviceForm)}
        title={`Add service · ${serviceForm?.label || ''}`}
        onClose={() => !savingService && setServiceForm(null)}
        footer={
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setServiceForm(null)}
              disabled={savingService}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="ops-booking-add-service"
              className={btnPrimary}
              disabled={savingService}
            >
              {savingService ? 'Saving…' : 'Add service'}
            </button>
          </>
        }
      >
        {serviceForm ? (
          <form id="ops-booking-add-service" className="grid gap-3 sm:grid-cols-2" onSubmit={submitAddService}>
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="add-svc-service">
                Service *
              </label>
              <select
                id="add-svc-service"
                className={fieldClass}
                value={serviceForm.serviceId}
                onChange={(e) => setServiceForm((f) => ({ ...f, serviceId: e.target.value }))}
                required
              >
                <option value="">Select service…</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="add-svc-package">
                Package *
              </label>
              <select
                id="add-svc-package"
                className={fieldClass}
                value={serviceForm.packageId}
                onChange={(e) => setServiceForm((f) => ({ ...f, packageId: e.target.value }))}
                required
              >
                <option value="">Select package…</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · ₹{p.price}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="add-svc-venue">
                Venue
              </label>
              <select
                id="add-svc-venue"
                className={fieldClass}
                value={serviceForm.venueId}
                onChange={(e) => setServiceForm((f) => ({ ...f, venueId: e.target.value }))}
              >
                <option value="">Select venue…</option>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="add-svc-start">
                Start date *
              </label>
              <input
                id="add-svc-start"
                type="date"
                className={fieldClass}
                value={serviceForm.startDate}
                onChange={(e) => setServiceForm((f) => ({ ...f, startDate: e.target.value }))}
                required
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="add-svc-end">
                End date *
              </label>
              <input
                id="add-svc-end"
                type="date"
                className={fieldClass}
                value={serviceForm.endDate}
                onChange={(e) => setServiceForm((f) => ({ ...f, endDate: e.target.value }))}
                required
              />
            </div>
          </form>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete booking?"
        message={`${deleteTarget?.orderId || deleteTarget?.patientName || 'This booking'} will be permanently deleted.`}
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}

export default OpsBookingPage
