import { Fragment, useCallback, useEffect, useState } from 'react'
import { FiChevronDown, FiLoader, FiPlus, FiRefreshCw } from 'react-icons/fi'
import {
  LOBBY_ACTIONS,
  LOBBY_STATUS_FILTERS,
  PAGE_SIZE_OPTIONS,
  fetchLobbyBookings,
  fetchSecondaryBookings,
  lobbyBulkAction,
} from '../api/billingBookings'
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

const OpsLobbyPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)
  const canWrite = access.canWrite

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

  const [pendingAction, setPendingAction] = useState(null)
  const [reason, setReason] = useState('')
  const [acting, setActing] = useState(false)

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

  useEffect(() => {
    loadLobby()
  }, [loadLobby])

  useEffect(() => {
    setPage(1)
    setExpandedId(null)
    setSecondaryById({})
    setSelectedSecondary({})
  }, [tenantSlug, statusFilter, pageSize])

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
      return
    }
    setPendingAction({ primaryId: row.id, action, ids, orderId: row.orderId })
    setReason('')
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

  return (
    <div className="space-y-4 min-w-0">
      <PageHeader
        eyebrow="Operations"
        title="Lobby"
        description="Approve, hold, or reject secondary bookings awaiting lobby review."
        actions={
          <button
            type="button"
            className={btnSecondary}
            onClick={() => {
              setStatus({ type: '', message: '' })
              loadLobby()
            }}
            disabled={!tenantSlug || loading}
          >
            <FiRefreshCw className={loading ? 'animate-spin' : ''} aria-hidden />
            Refresh
          </button>
        }
      />

      {!tenantSlug ? (
        <StatusBanner type="warning" message="Select a tenant in the header to load lobby." />
      ) : null}
      {status.message ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-white p-3">
        <div>
          <p className={`${labelClass} mb-1.5`}>Status</p>
          <div className="flex flex-wrap gap-1">
            {LOBBY_STATUS_FILTERS.map((chip) => (
              <button
                key={chip.value}
                type="button"
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === chip.value
                    ? 'bg-ink text-white'
                    : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                }`}
                onClick={() => setStatusFilter(chip.value)}
                disabled={!tenantSlug}
              >
                {chip.label}
              </button>
            ))}
          </div>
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
        <span className="ml-auto self-center text-xs text-stone-500">
          {count ? `${rows.length} of ${count}` : '0'}
        </span>
      </div>

      {!tenantSlug ? null : loading && !rows.length ? (
        <LoadingState message="Loading lobby…" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={loadLobby} />
      ) : !rows.length ? (
        <EmptyState title="Lobby is empty" description="No bookings match this status filter." />
      ) : (
        <div className={`${tableWrapClass} min-w-0`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="w-10 px-2 py-2.5" scope="col">
                    <span className="sr-only">Expand</span>
                  </th>
                  <th className="px-3 py-2.5 text-left">Patient name</th>
                  <th className="px-3 py-2.5 text-left">Patient mobile</th>
                  <th className="px-3 py-2.5 text-left">Service</th>
                  <th className="px-3 py-2.5 text-left">Package</th>
                  <th className="px-3 py-2.5 text-left">Start</th>
                  <th className="px-3 py-2.5 text-left">End</th>
                  <th className="px-3 py-2.5 text-left">Status</th>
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
                        <td className="px-3 py-2.5 font-medium text-ink">
                          {row.patientName || '—'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{row.phone || '—'}</td>
                        <td className="px-3 py-2.5">{row.serviceName || '—'}</td>
                        <td className="px-3 py-2.5">{row.packageName || '—'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {fmtDate(row.startDatetime)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {fmtDate(row.endDatetime)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusChip(row.status)}`}
                          >
                            {row.status || '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {canWrite ? (
                            <div className="flex flex-wrap gap-1">
                              {LOBBY_ACTIONS.map((action) => (
                                <button
                                  key={action}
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
                                  onClick={() => openAction(row, action)}
                                >
                                  {action}
                                </button>
                              ))}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                      {open ? (
                        <tr className="bg-stone-50/80">
                          <td colSpan={9} className="px-4 py-3">
                            <div className="rounded-lg border border-stone-200 bg-white p-3">
                              {secLoading ? (
                                <p className="flex items-center gap-2 text-sm text-stone-600">
                                  <FiLoader className="animate-spin" aria-hidden />
                                  Loading secondary…
                                </p>
                              ) : !seconds?.length ? (
                                <p className="text-sm text-stone-500">No secondary bookings.</p>
                              ) : (
                                <div className="overflow-x-auto">
                                  <table className="min-w-[900px] w-full text-sm">
                                    <thead>
                                      <tr className="text-left text-xs uppercase tracking-wide text-stone-500">
                                        <th className="px-2 py-1.5 font-medium">Select</th>
                                        <th className="px-2 py-1.5 font-medium">Order ID</th>
                                        <th className="px-2 py-1.5 font-medium">Service</th>
                                        <th className="px-2 py-1.5 font-medium">Package</th>
                                        <th className="px-2 py-1.5 font-medium">Location</th>
                                        <th className="px-2 py-1.5 font-medium">Amount</th>
                                        <th className="px-2 py-1.5 font-medium">Status</th>
                                        <th className="px-2 py-1.5 font-medium">Created</th>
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
                                          <td className="px-2 py-1.5">{sec.packageName || '—'}</td>
                                          <td className="px-2 py-1.5">{sec.location || '—'}</td>
                                          <td className="px-2 py-1.5">{fmtMoney(sec.subtotal)}</td>
                                          <td className="px-2 py-1.5">
                                            <span
                                              className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusChip(sec.status)}`}
                                            >
                                              {sec.status || '—'}
                                            </span>
                                          </td>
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
        open={Boolean(pendingAction)}
        title={`${pendingAction?.action || ''} · ${pendingAction?.orderId || pendingAction?.primaryId || ''}`}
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
            <button
              type="submit"
              form="ops-lobby-action"
              className={btnPrimary}
              disabled={acting}
            >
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
                Reason (optional)
              </label>
              <textarea
                id="lobby-reason"
                className={fieldClass}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}

export default OpsLobbyPage
