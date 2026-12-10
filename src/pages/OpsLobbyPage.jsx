import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FiChevronDown, FiDownload, FiLoader, FiPlus, FiRefreshCw } from 'react-icons/fi'
import {
  LOBBY_ACTIONS,
  LOBBY_STATUS_FILTERS,
  PAGE_SIZE_OPTIONS,
  createPrimaryBooking,
  fetchLobbyBookings,
  fetchSecondaryBookings,
  lobbyBulkAction,
} from '../api/billingBookings'
import { createPackage, fetchPackages } from '../api/billingCatalog'
import {
  createContactBooking,
  deleteContactBooking,
  fetchContactBookings,
} from '../api/contactBookings'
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

const LOBBY_COLUMNS = [
  { id: 'patientName', label: 'Patient name', defaultOn: true },
  { id: 'phone', label: 'Patient mobile', defaultOn: true },
  { id: 'serviceName', label: 'Service selected', defaultOn: true },
  { id: 'packageName', label: 'Package selected', defaultOn: true },
  { id: 'start', label: 'Start date', defaultOn: true },
  { id: 'end', label: 'End date', defaultOn: true },
]

const statusChip = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'APPROVED' || s === 'FULFILLED') return 'bg-emerald-50 text-emerald-800'
  if (s === 'HOLD' || s === 'LOBBY') return 'bg-amber-50 text-amber-900'
  if (s === 'CANCELLED' || s === 'REJECTED') return 'bg-rose-50 text-rose-800'
  return 'bg-slate-100 text-slate-700'
}

const fmtDate = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

const fmtMoney = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n)
}

const emptyEnquireForm = () => ({
  patientId: '',
  patientLabel: '',
  serviceId: '',
  address: '',
  startDate: '',
  endDate: '',
  description: '',
})

const emptyCreateBooking = () => ({
  enquireId: '',
  patientId: '',
  patientLabel: '',
  serviceId: '',
  packageId: '',
  venueId: '',
  location: '',
  startDate: '',
  endDate: '',
  discountAmount: '0.00',
  premiumAmount: '0.00',
  description: '',
  newPackageName: '',
  newPackagePrice: '',
  newPackagePeriod: 'MONTHLY',
  newPackageDescription: '',
  showNewPackage: false,
})

const OpsLobbyPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)
  const canWrite = access.canWrite

  const [mode, setMode] = useState('lobby')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [statusFilter, setStatusFilter] = useState('ALL')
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
  const [selectedSecondary, setSelectedSecondary] = useState({})
  const [actionsOpenId, setActionsOpenId] = useState(null)
  const actionsMenuRef = useRef(null)

  const [pendingAction, setPendingAction] = useState(null)
  const [reason, setReason] = useState('')
  const [acting, setActing] = useState(false)

  const [enquireRows, setEnquireRows] = useState([])
  const [enquireLoading, setEnquireLoading] = useState(false)
  const [enquireError, setEnquireError] = useState('')
  const [enquireFormOpen, setEnquireFormOpen] = useState(false)
  const [enquireForm, setEnquireForm] = useState(emptyEnquireForm)
  const [enquireSaving, setEnquireSaving] = useState(false)
  const [enquireDelete, setEnquireDelete] = useState(null)
  const [enquireDeleting, setEnquireDeleting] = useState(false)
  const [createBookingOpen, setCreateBookingOpen] = useState(false)
  const [createBookingForm, setCreateBookingForm] = useState(emptyCreateBooking)
  const [createBookingSaving, setCreateBookingSaving] = useState(false)

  const [patientOptions, setPatientOptions] = useState([])
  const [patientQuery, setPatientQuery] = useState('')
  const [services, setServices] = useState([])
  const [packages, setPackages] = useState([])
  const [venues, setVenues] = useState([])

  const lobbyColIds = LOBBY_COLUMNS.map((c) => c.id)
  const { columnOrder, moveColumn } = useColumnOrder('sc_ops_lobby_order_v1', lobbyColIds)
  const { visibleIds, toggleColumn, showAll, showDefault } = useColumnVisibility(
    'sc_ops_lobby_cols_v1',
    lobbyColIds,
    LOBBY_COLUMNS.filter((c) => c.defaultOn).map((c) => c.id),
  )
  const visibleLobbyCols = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id))
        .map((id) => LOBBY_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds],
  )

  const exportLobbyExcel = () => {
    downloadExcelTable(
      'lobby-bookings',
      visibleLobbyCols.map((c) => c.label),
      rows.map((row) =>
        visibleLobbyCols.map((c) => {
          switch (c.id) {
            case 'patientName':
              return row.patientName
            case 'phone':
              return row.phone
            case 'serviceName':
              return row.serviceName
            case 'packageName':
              return row.packageName
            case 'start':
              return fmtDate(row.startDatetime)
            case 'end':
              return fmtDate(row.endDatetime)
            default:
              return row[c.id] ?? ''
          }
        }),
      ),
    )
  }

  const loadLobby = useCallback(async () => {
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
      const data = await fetchLobbyBookings(tenantSlug, {
        page,
        pageSize,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
      })
      setRows(data.results)
      setCount(data.count)
      setTotalPages(data.totalPages || 1)
    } catch (err) {
      setRows([])
      setCount(0)
      setTotalPages(1)
      setLoadError(apiErrorMessage(err, 'Could not load lobby bookings.'))
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, page, pageSize, statusFilter])

  const loadEnquire = useCallback(async () => {
    if (!tenantSlug) {
      setEnquireRows([])
      setEnquireError('')
      return
    }
    setEnquireLoading(true)
    setEnquireError('')
    try {
      const data = await fetchContactBookings(tenantSlug, { pageSize: 100 })
      setEnquireRows(data.results)
    } catch (err) {
      setEnquireRows([])
      setEnquireError(apiErrorMessage(err, 'Could not load package enquiries.'))
    } finally {
      setEnquireLoading(false)
    }
  }, [tenantSlug])

  useEffect(() => {
    if (mode === 'lobby') loadLobby()
    else loadEnquire()
  }, [mode, loadLobby, loadEnquire])

  useEffect(() => {
    setPage(1)
    setExpandedId(null)
    setSecondaryById({})
    setSelectedSecondary({})
    setActionsOpenId(null)
  }, [tenantSlug, statusFilter, pageSize])

  useEffect(() => {
    if (!actionsOpenId) return undefined
    const onDoc = (e) => {
      if (actionsMenuRef.current?.contains(e.target)) return
      setActionsOpenId(null)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [actionsOpenId])

  const loadLookups = useCallback(async () => {
    if (!tenantSlug) return
    try {
      const [svc, pkgs, venueList] = await Promise.all([
        fetchServicesDropdown(tenantSlug),
        fetchPackages(tenantSlug, { pageSize: 200 }),
        fetchVenues(tenantSlug, { pageSize: 100 }),
      ])
      setServices(svc || [])
      setPackages(pkgs || [])
      setVenues(venueList || [])
    } catch {
      setServices([])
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

  const loadSecondary = async (primaryId, embedded = []) => {
    if (!tenantSlug || !primaryId) return
    if (embedded.length) {
      setSecondaryById((prev) => ({ ...prev, [primaryId]: embedded }))
      return
    }
    setSecondaryLoading((prev) => ({ ...prev, [primaryId]: true }))
    try {
      const data = await fetchSecondaryBookings(tenantSlug, primaryId)
      setSecondaryById((prev) => ({ ...prev, [primaryId]: data.results }))
    } catch {
      setSecondaryById((prev) => ({ ...prev, [primaryId]: [] }))
    } finally {
      setSecondaryLoading((prev) => ({ ...prev, [primaryId]: false }))
    }
  }

  const toggleExpand = async (row) => {
    if (expandedId === row.id) {
      setExpandedId(null)
      return
    }
    setExpandedId(row.id)
    if (secondaryById[row.id] === undefined) {
      await loadSecondary(row.id, row.secondaryOrders)
    }
  }

  const toggleSelect = (secondaryId) => {
    setSelectedSecondary((prev) => ({
      ...prev,
      [secondaryId]: !prev[secondaryId],
    }))
  }

  const selectedIdsFor = (primaryId) => {
    const list = secondaryById[primaryId] || []
    return list.map((s) => s.id).filter((id) => selectedSecondary[id])
  }

  const openAction = (row, action) => {
    const ids = selectedIdsFor(row.id)
    if (!ids.length) {
      setStatus({
        type: 'error',
        message: 'Select at least one secondary booking before taking action.',
      })
      setActionsOpenId(null)
      return
    }
    setPendingAction({ primaryId: row.id, action, ids, orderId: row.orderId })
    setReason('')
    setActionsOpenId(null)
  }

  const submitAction = async (e) => {
    e.preventDefault()
    if (!pendingAction || !tenantSlug) return
    setActing(true)
    try {
      await lobbyBulkAction(tenantSlug, pendingAction.primaryId, {
        ids: pendingAction.ids,
        action: pendingAction.action,
        reason,
        notifyCustomer: false,
      })
      setStatus({
        type: 'success',
        message: `${pendingAction.action} applied to ${pendingAction.ids.length} secondary booking(s).`,
      })
      setPendingAction(null)
      setSelectedSecondary({})
      await loadLobby()
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Lobby action failed.'),
      })
    } finally {
      setActing(false)
    }
  }

  const openEnquireCreate = () => {
    setEnquireForm(emptyEnquireForm())
    setPatientQuery('')
    setEnquireFormOpen(true)
    loadLookups()
    searchPatients('')
  }

  const submitEnquire = async (e) => {
    e.preventDefault()
    if (!tenantSlug) return
    if (!enquireForm.patientId || !enquireForm.serviceId) {
      setStatus({ type: 'error', message: 'Patient and service are required.' })
      return
    }
    setEnquireSaving(true)
    try {
      await createContactBooking(tenantSlug, enquireForm)
      setStatus({ type: 'success', message: 'Package enquiry added.' })
      setEnquireFormOpen(false)
      await loadEnquire()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not save enquiry.') })
    } finally {
      setEnquireSaving(false)
    }
  }

  const handleEnquireDelete = async () => {
    if (!tenantSlug || !enquireDelete) return
    setEnquireDeleting(true)
    try {
      await deleteContactBooking(tenantSlug, enquireDelete.id)
      setStatus({ type: 'success', message: 'Enquiry deleted.' })
      setEnquireDelete(null)
      await loadEnquire()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete enquiry.') })
    } finally {
      setEnquireDeleting(false)
    }
  }

  const openCreateFromEnquire = (row) => {
    setCreateBookingForm({
      ...emptyCreateBooking(),
      enquireId: row.id,
      patientId: row.patientId,
      patientLabel: row.patientName,
      serviceId: row.serviceId,
      location: row.location,
      startDate: row.startDate,
      endDate: row.endDate,
      description: row.description,
    })
    setCreateBookingOpen(true)
    loadLookups()
  }

  const submitCreateFromEnquire = async (e) => {
    e.preventDefault()
    if (!tenantSlug || !canWrite) return
    let packageId = createBookingForm.packageId
    setCreateBookingSaving(true)
    try {
      if (createBookingForm.showNewPackage) {
        if (!createBookingForm.newPackageName || !createBookingForm.newPackagePrice) {
          setStatus({ type: 'error', message: 'New package name and price are required.' })
          setCreateBookingSaving(false)
          return
        }
        const created = await createPackage(tenantSlug, {
          object_id: createBookingForm.serviceId,
          name: createBookingForm.newPackageName,
          description: createBookingForm.newPackageDescription || createBookingForm.description,
          price: createBookingForm.newPackagePrice,
          registration_fees: 0,
          period: createBookingForm.newPackagePeriod,
          belongs_to_type: 'service',
        })
        packageId = created.id
      }
      if (!packageId) {
        setStatus({ type: 'error', message: 'Select or create a package.' })
        setCreateBookingSaving(false)
        return
      }
      await createPrimaryBooking(tenantSlug, {
        patientId: createBookingForm.patientId,
        packageId,
        venueId: createBookingForm.venueId,
        clientAddress: createBookingForm.venueId ? '' : createBookingForm.location,
        bookingType: createBookingForm.venueId ? 'IN_HOUSE' : 'CLIENT_SIDE',
        startDate: createBookingForm.startDate,
        endDate: createBookingForm.endDate,
        discountAmount: createBookingForm.discountAmount,
        premiumAmount: createBookingForm.premiumAmount,
        notes: createBookingForm.description,
        autoContinue: false,
      })
      setStatus({ type: 'success', message: 'Booking created from enquiry.' })
      setCreateBookingOpen(false)
      await loadEnquire()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not create booking.') })
    } finally {
      setCreateBookingSaving(false)
    }
  }

  const renderLobbyCell = (colId, row) => {
    switch (colId) {
      case 'patientName':
        return (
          <td key={colId} className="px-3 py-2.5 font-medium text-ink">
            {row.patientName || '—'}
          </td>
        )
      case 'phone':
        return (
          <td key={colId} className="px-3 py-2.5 whitespace-nowrap">
            {row.phone || '—'}
          </td>
        )
      case 'serviceName':
        return <td key={colId} className="px-3 py-2.5">{row.serviceName || '—'}</td>
      case 'packageName':
        return <td key={colId} className="px-3 py-2.5">{row.packageName || '—'}</td>
      case 'start':
        return (
          <td key={colId} className="px-3 py-2.5 whitespace-nowrap">
            {fmtDate(row.startDatetime)}
          </td>
        )
      case 'end':
        return (
          <td key={colId} className="px-3 py-2.5 whitespace-nowrap">
            {fmtDate(row.endDatetime)}
          </td>
        )
      default:
        return <td key={colId} className="px-3 py-2.5">—</td>
    }
  }

  return (
    <div className="space-y-4 min-w-0">
      <PageHeader
        eyebrow="Operations"
        title="Lobby"
        description="Approve lobby bookings or convert package enquiries into bookings."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'lobby' ? (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                disabled={!rows.length}
                onClick={() => {
                  try {
                    exportLobbyExcel()
                    setStatus({ type: 'success', message: 'Exported lobby to Excel.' })
                  } catch (err) {
                    setStatus({
                      type: 'error',
                      message: err?.message || 'Could not export lobby.',
                    })
                  }
                }}
              >
                <FiDownload className="h-4 w-4" aria-hidden />
                Export Excel
              </button>
            ) : null}
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setStatus({ type: '', message: '' })
                if (mode === 'lobby') loadLobby()
                else loadEnquire()
              }}
              disabled={!tenantSlug || loading || enquireLoading}
            >
              <FiRefreshCw
                className={loading || enquireLoading ? 'animate-spin' : ''}
                aria-hidden
              />
              Refresh
            </button>
          </div>
        }
      />

      {!tenantSlug ? (
        <StatusBanner type="warning" message="Select a tenant in the header to load lobby." />
      ) : null}
      {status.message ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3">
        <div className="inline-flex rounded-lg border border-stone-200 p-0.5">
          {[
            { id: 'lobby', label: 'Lobby' },
            { id: 'enquire', label: 'Package Enquire' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                mode === tab.id ? 'bg-ink text-white' : 'text-stone-600 hover:bg-stone-50'
              }`}
              onClick={() => setMode(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {mode === 'lobby' ? (
          <>
            <div className="flex flex-wrap items-center gap-1">
              {LOBBY_STATUS_FILTERS.map((chip) => (
                <button
                  key={chip.value}
                  type="button"
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    statusFilter === chip.value
                      ? 'bg-brand-500 text-white'
                      : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                  onClick={() => setStatusFilter(chip.value)}
                  disabled={!tenantSlug}
                >
                  {chip.label}
                </button>
              ))}
              {statusFilter !== 'ALL' ? (
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => setStatusFilter('ALL')}
                >
                  Clear status
                </button>
              ) : null}
            </div>
            <div className="w-[100px]">
              <label className={labelClass} htmlFor="ops-lobby-rows">
                Rows
              </label>
              <select
                id="ops-lobby-rows"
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
            <div className="ml-auto">
              <ColumnChooser
                columns={LOBBY_COLUMNS}
                visibleIds={visibleIds}
                onToggle={(id) => toggleColumn(id, { minVisible: 2 })}
                onShowAll={showAll}
                onShowDefault={showDefault}
              />
            </div>
          </>
        ) : (
          <div className="ml-auto">
            {canWrite ? (
              <button type="button" className={btnPrimary} onClick={openEnquireCreate} disabled={!tenantSlug}>
                <FiPlus className="h-4 w-4" aria-hidden />
                Add enquiry
              </button>
            ) : null}
          </div>
        )}
      </div>

      {mode === 'lobby' ? (
        !tenantSlug ? null : loading && !rows.length ? (
          <LoadingState message="Loading lobby…" />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={loadLobby} />
        ) : !rows.length ? (
          <EmptyState title="Lobby is empty" description="No pending approvals found." />
        ) : (
          <div className={`${tableWrapClass} min-w-0`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className={tableHeadClass}>
                  <tr>
                    <th className="w-10 px-2 py-2.5" scope="col">
                      <span className="sr-only">Expand</span>
                    </th>
                    {visibleLobbyCols.map((col) => (
                      <DraggableTh
                        key={col.id}
                        id={col.id}
                        onReorder={moveColumn}
                        className="px-3 py-2.5 text-left"
                      >
                        {col.label}
                      </DraggableTh>
                    ))}
                    <th className="px-3 py-2.5 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const open = expandedId === row.id
                    const seconds = secondaryById[row.id]
                    const secLoading = Boolean(secondaryLoading[row.id])
                    const selectedCount = selectedIdsFor(row.id).length
                    return (
                      <Fragment key={row.id}>
                        <tr className="border-t border-stone-100 hover:bg-slate-50">
                          <td className="px-2 py-2.5">
                            <button
                              type="button"
                              className={`${btnGhost} !p-1.5`}
                              aria-expanded={open}
                              aria-label={open ? 'Collapse' : 'Expand secondary'}
                              onClick={() => toggleExpand(row)}
                            >
                              {open ? (
                                <FiChevronDown className="h-4 w-4" aria-hidden />
                              ) : (
                                <FiPlus className="h-4 w-4" aria-hidden />
                              )}
                            </button>
                          </td>
                          {visibleLobbyCols.map((col) => renderLobbyCell(col.id, row))}
                          <td className="relative px-3 py-2.5">
                            {canWrite ? (
                              <div className="relative inline-block" ref={actionsOpenId === row.id ? actionsMenuRef : null}>
                                <button
                                  type="button"
                                  className={btnGhost}
                                  disabled={!open || selectedCount === 0}
                                  title={
                                    !open
                                      ? 'Expand and select secondary rows first'
                                      : selectedCount === 0
                                        ? 'Select secondary rows'
                                        : undefined
                                  }
                                  onClick={() =>
                                    setActionsOpenId((v) => (v === row.id ? null : row.id))
                                  }
                                >
                                  Actions
                                  <FiChevronDown className="h-3.5 w-3.5" aria-hidden />
                                </button>
                                {actionsOpenId === row.id ? (
                                  <div className="absolute right-0 z-20 mt-1 min-w-[140px] rounded-lg border border-stone-200 bg-white py-1 shadow-lg">
                                    {LOBBY_ACTIONS.map((action) => (
                                      <button
                                        key={action}
                                        type="button"
                                        className="flex w-full px-3 py-1.5 text-left text-xs font-medium text-stone-700 hover:bg-stone-50"
                                        onClick={() => openAction(row, action)}
                                      >
                                        {action.charAt(0) + action.slice(1).toLowerCase()}
                                      </button>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                        {open ? (
                          <tr className="bg-stone-50/80">
                            <td colSpan={visibleLobbyCols.length + 2} className="px-4 py-3">
                              <div className="rounded-lg border border-stone-200 bg-white p-3">
                                {secLoading ? (
                                  <p className="flex items-center gap-2 text-sm text-stone-600">
                                    <FiLoader className="animate-spin" aria-hidden />
                                    Loading secondary…
                                  </p>
                                ) : !seconds?.length ? (
                                  <p className="text-sm text-stone-500">No secondary orders</p>
                                ) : (
                                  <div className="overflow-x-auto">
                                    <table className="min-w-[980px] w-full text-sm">
                                      <thead>
                                        <tr className="text-left text-xs uppercase tracking-wide text-stone-500">
                                          <th className="px-2 py-1.5 font-medium">Select</th>
                                          <th className="px-2 py-1.5 font-medium">Order ID</th>
                                          <th className="px-2 py-1.5 font-medium">Service</th>
                                          <th className="px-2 py-1.5 font-medium">Service Date</th>
                                          <th className="px-2 py-1.5 font-medium">Status</th>
                                          <th className="px-2 py-1.5 font-medium">Package</th>
                                          <th className="px-2 py-1.5 font-medium">Location</th>
                                          <th className="px-2 py-1.5 font-medium">Amount</th>
                                          <th className="px-2 py-1.5 font-medium">Created Date</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {seconds.map((sec) => (
                                          <tr
                                            key={sec.id}
                                            className="border-t border-stone-100 text-stone-700"
                                          >
                                            <td className="px-2 py-1.5">
                                              <input
                                                type="checkbox"
                                                checked={Boolean(selectedSecondary[sec.id])}
                                                onChange={() => toggleSelect(sec.id)}
                                                aria-label={`Select ${sec.orderId || sec.id}`}
                                              />
                                            </td>
                                            <td className="px-2 py-1.5 whitespace-nowrap">
                                              {sec.orderId || '—'}
                                            </td>
                                            <td className="px-2 py-1.5">{sec.serviceName || '—'}</td>
                                            <td className="px-2 py-1.5 whitespace-nowrap">
                                              {fmtDate(sec.startDatetime)}
                                            </td>
                                            <td className="px-2 py-1.5">
                                              <span
                                                className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusChip(sec.status)}`}
                                              >
                                                {sec.status || '—'}
                                              </span>
                                            </td>
                                            <td className="px-2 py-1.5">{sec.packageName || '—'}</td>
                                            <td className="px-2 py-1.5">{sec.location || '—'}</td>
                                            <td className="px-2 py-1.5">{fmtMoney(sec.subtotal)}</td>
                                            <td className="px-2 py-1.5 whitespace-nowrap">
                                              {fmtDate(sec.createdAt)}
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
        )
      ) : !tenantSlug ? null : enquireLoading && !enquireRows.length ? (
        <LoadingState message="Loading package enquiries…" />
      ) : enquireError ? (
        <ErrorState message={enquireError} onRetry={loadEnquire} />
      ) : !enquireRows.length ? (
        <EmptyState
          title="No package enquiries"
          description="Add an enquiry to create a booking from it."
          actionLabel={canWrite ? 'Add enquiry' : undefined}
          onAction={canWrite ? openEnquireCreate : undefined}
        />
      ) : (
        <div className={`${tableWrapClass} min-w-0`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-3 py-2.5 text-left">Patient Name</th>
                  <th className="px-3 py-2.5 text-left">Service Name</th>
                  <th className="px-3 py-2.5 text-left">Mobile</th>
                  <th className="px-3 py-2.5 text-left">Location</th>
                  <th className="px-3 py-2.5 text-left">Start Date</th>
                  <th className="px-3 py-2.5 text-left">End Date</th>
                  <th className="px-3 py-2.5 text-left">Description</th>
                  <th className="px-3 py-2.5 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {enquireRows.map((row) => (
                  <tr key={row.id} className="border-t border-stone-100 hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-medium text-ink">{row.patientName || '—'}</td>
                    <td className="px-3 py-2.5">{row.serviceName || '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{row.patientPhone || '—'}</td>
                    <td className="max-w-[160px] truncate px-3 py-2.5" title={row.location}>
                      {row.location || '—'}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(row.startDate)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(row.endDate)}</td>
                    <td className="max-w-[180px] truncate px-3 py-2.5" title={row.description}>
                      {row.description || '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      {canWrite ? (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            className={`${btnGhost} !text-[10px] text-sky-700`}
                            onClick={() => openCreateFromEnquire(row)}
                          >
                            Create
                          </button>
                          <button
                            type="button"
                            className={`${btnGhost} !text-[10px] text-rose-600`}
                            onClick={() => setEnquireDelete(row)}
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {mode === 'lobby' && tenantSlug && count > 0 ? (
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
        open={Boolean(pendingAction)}
        title={`Add reason for ${(pendingAction?.action || '').toLowerCase()}`}
        onClose={() => !acting && setPendingAction(null)}
        footer={
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setPendingAction(null)}
              disabled={acting}
            >
              Cancel
            </button>
            <button type="submit" form="ops-lobby-action" className={btnPrimary} disabled={acting}>
              {acting ? 'Submitting…' : 'Confirm'}
            </button>
          </>
        }
      >
        {pendingAction ? (
          <form id="ops-lobby-action" className="space-y-3" onSubmit={submitAction}>
            <p className="text-sm text-stone-600">
              {pendingAction.action} for {pendingAction.ids.length} selected secondary booking(s).
            </p>
            <div>
              <label className={labelClass} htmlFor="lobby-reason">
                Reason
              </label>
              <textarea
                id="lobby-reason"
                className={fieldClass}
                rows={3}
                placeholder="Enter reason..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={enquireFormOpen}
        title="Add package enquiry"
        onClose={() => !enquireSaving && setEnquireFormOpen(false)}
        footer={
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setEnquireFormOpen(false)}
              disabled={enquireSaving}
            >
              Cancel
            </button>
            <button type="submit" form="ops-enquire-form" className={btnPrimary} disabled={enquireSaving}>
              {enquireSaving ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <form id="ops-enquire-form" className="space-y-3" onSubmit={submitEnquire}>
          <div>
            <label className={labelClass} htmlFor="enquire-patient">
              Patient *
            </label>
            <input
              id="enquire-patient"
              className={fieldClass}
              placeholder="Search patient…"
              value={patientQuery}
              onChange={(e) => {
                setPatientQuery(e.target.value)
                searchPatients(e.target.value)
              }}
            />
            <div className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-stone-200">
              {patientOptions.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`flex w-full px-3 py-1.5 text-left text-sm ${
                    String(enquireForm.patientId) === String(p.id)
                      ? 'bg-brand-50 text-brand-800'
                      : 'hover:bg-stone-50'
                  }`}
                  onClick={() => {
                    setEnquireForm((f) => ({
                      ...f,
                      patientId: String(p.id),
                      patientLabel: patientFullName(p),
                    }))
                    setPatientQuery(patientFullName(p))
                  }}
                >
                  {patientFullName(p)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="enquire-service">
              Service *
            </label>
            <select
              id="enquire-service"
              className={fieldClass}
              value={enquireForm.serviceId}
              onChange={(e) => setEnquireForm((f) => ({ ...f, serviceId: e.target.value }))}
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
          <div>
            <label className={labelClass} htmlFor="enquire-address">
              Location *
            </label>
            <input
              id="enquire-address"
              className={fieldClass}
              value={enquireForm.address}
              onChange={(e) => setEnquireForm((f) => ({ ...f, address: e.target.value }))}
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="enquire-start">
                Start date *
              </label>
              <input
                id="enquire-start"
                type="date"
                className={fieldClass}
                value={enquireForm.startDate}
                onChange={(e) => setEnquireForm((f) => ({ ...f, startDate: e.target.value }))}
                required
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="enquire-end">
                End date *
              </label>
              <input
                id="enquire-end"
                type="date"
                className={fieldClass}
                value={enquireForm.endDate}
                onChange={(e) => setEnquireForm((f) => ({ ...f, endDate: e.target.value }))}
                required
              />
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="enquire-desc">
              Description *
            </label>
            <textarea
              id="enquire-desc"
              className={fieldClass}
              rows={2}
              value={enquireForm.description}
              onChange={(e) => setEnquireForm((f) => ({ ...f, description: e.target.value }))}
              required
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={createBookingOpen}
        title="Create Booking"
        onClose={() => !createBookingSaving && setCreateBookingOpen(false)}
        wide
        footer={
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setCreateBookingOpen(false)}
              disabled={createBookingSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="ops-enquire-create-booking"
              className={`${btnPrimary} !bg-teal-600 hover:!bg-teal-700`}
              disabled={createBookingSaving}
            >
              {createBookingSaving ? 'Creating…' : 'Create booking'}
            </button>
          </>
        }
      >
        <form id="ops-enquire-create-booking" className="grid gap-3 sm:grid-cols-2" onSubmit={submitCreateFromEnquire}>
          <div>
            <p className={labelClass}>Patient Name</p>
            <p className="text-sm font-medium text-ink">{createBookingForm.patientLabel || '—'}</p>
          </div>
          <div>
            <p className={labelClass}>Description</p>
            <p className="text-sm text-stone-600">{createBookingForm.description || '—'}</p>
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="cb-package">
              Package
            </label>
            <select
              id="cb-package"
              className={fieldClass}
              value={createBookingForm.packageId}
              onChange={(e) =>
                setCreateBookingForm((f) => ({ ...f, packageId: e.target.value, showNewPackage: false }))
              }
              disabled={createBookingForm.showNewPackage}
            >
              <option value="">Select package…</option>
              {packages
                .filter((p) => !createBookingForm.serviceId || String(p.object_id) === String(createBookingForm.serviceId))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · ₹{p.price}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className={`${btnGhost} mt-1`}
              onClick={() =>
                setCreateBookingForm((f) => ({ ...f, showNewPackage: !f.showNewPackage }))
              }
            >
              {createBookingForm.showNewPackage ? 'Use existing package' : 'Add New Package'}
            </button>
          </div>
          {createBookingForm.showNewPackage ? (
            <>
              <div>
                <label className={labelClass} htmlFor="cb-new-pkg-name">
                  Package name *
                </label>
                <input
                  id="cb-new-pkg-name"
                  className={fieldClass}
                  value={createBookingForm.newPackageName}
                  onChange={(e) =>
                    setCreateBookingForm((f) => ({ ...f, newPackageName: e.target.value }))
                  }
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="cb-new-pkg-price">
                  Price *
                </label>
                <input
                  id="cb-new-pkg-price"
                  className={fieldClass}
                  value={createBookingForm.newPackagePrice}
                  onChange={(e) =>
                    setCreateBookingForm((f) => ({ ...f, newPackagePrice: e.target.value }))
                  }
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="cb-new-pkg-period">
                  Period
                </label>
                <select
                  id="cb-new-pkg-period"
                  className={fieldClass}
                  value={createBookingForm.newPackagePeriod}
                  onChange={(e) =>
                    setCreateBookingForm((f) => ({ ...f, newPackagePeriod: e.target.value }))
                  }
                >
                  {['DAILY', 'WEEKLY', 'MONTHLY', 'HOURLY'].map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="cb-new-pkg-desc">
                  Package description
                </label>
                <input
                  id="cb-new-pkg-desc"
                  className={fieldClass}
                  value={createBookingForm.newPackageDescription}
                  onChange={(e) =>
                    setCreateBookingForm((f) => ({ ...f, newPackageDescription: e.target.value }))
                  }
                />
              </div>
            </>
          ) : null}
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="cb-venue">
              Venue (if not client-side)
            </label>
            <select
              id="cb-venue"
              className={fieldClass}
              value={createBookingForm.venueId}
              onChange={(e) => setCreateBookingForm((f) => ({ ...f, venueId: e.target.value }))}
            >
              <option value="">Client-side / no venue</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="cb-start">
              Start date *
            </label>
            <input
              id="cb-start"
              type="date"
              className={fieldClass}
              value={createBookingForm.startDate}
              onChange={(e) => setCreateBookingForm((f) => ({ ...f, startDate: e.target.value }))}
              required
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="cb-end">
              End date *
            </label>
            <input
              id="cb-end"
              type="date"
              className={fieldClass}
              value={createBookingForm.endDate}
              onChange={(e) => setCreateBookingForm((f) => ({ ...f, endDate: e.target.value }))}
              required
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="cb-discount">
              Discount
            </label>
            <input
              id="cb-discount"
              className={fieldClass}
              value={createBookingForm.discountAmount}
              onChange={(e) =>
                setCreateBookingForm((f) => ({ ...f, discountAmount: e.target.value }))
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="cb-premium">
              Premium
            </label>
            <input
              id="cb-premium"
              className={fieldClass}
              value={createBookingForm.premiumAmount}
              onChange={(e) =>
                setCreateBookingForm((f) => ({ ...f, premiumAmount: e.target.value }))
              }
            />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(enquireDelete)}
        title="Delete enquiry?"
        message={`${enquireDelete?.patientName || 'This enquiry'} will be removed.`}
        confirmLabel="Delete"
        loading={enquireDeleting}
        onConfirm={handleEnquireDelete}
        onClose={() => setEnquireDelete(null)}
      />
    </div>
  )
}

export default OpsLobbyPage
