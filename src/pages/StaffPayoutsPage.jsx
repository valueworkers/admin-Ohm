import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FiDownload, FiSearch, FiX } from 'react-icons/fi'
import { fetchSalaryTransactions } from '../api/payroll'
import ColumnChooser from '../components/ui/ColumnChooser'
import DraggableTh from '../components/ui/DraggableTh'
import HeaderFilter, { useHeaderFilterOutsideClose } from '../components/ui/HeaderFilter'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState, Panel } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { useColumnOrder } from '../hooks/useColumnOrder'
import { useColumnVisibility } from '../hooks/useColumnVisibility'
import { apiErrorMessage } from '../utils/errors'
import { downloadExcelTable } from '../utils/exportExcel'
import { resolveCatalogTenantSlug } from '../utils/tenantHeader'
import { btnSecondary, fieldClass, tableHeadClass } from '../utils/ui'

const PAGE_SIZE_PRESETS = [20, 40, 60]

const PAYMENT_METHOD_OPTIONS = [
  { value: '', label: 'All methods' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CHECK', label: 'Cheque' },
  { value: 'OTHER', label: 'Other' },
]

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

const EMPLOYEE_SORT_OPTIONS = [
  { value: 'user__first_name', label: 'A to Z' },
  { value: '-user__first_name', label: 'Z to A' },
]

const AMOUNT_SORT_OPTIONS = [
  { value: 'amount_paid', label: 'Low to high' },
  { value: '-amount_paid', label: 'High to low' },
]

const PAID_AT_SORT_OPTIONS = [
  { value: '-paid_at', label: 'Newest first' },
  { value: 'paid_at', label: 'Oldest first' },
]

const PAYOUT_COLUMNS = [
  { id: 'employee', label: 'Employee', filter: 'employeeSort' },
  { id: 'empId', label: 'Emp. ID' },
  { id: 'id', label: 'ID' },
  { id: 'transactionId', label: 'Transaction ID' },
  { id: 'startDate', label: 'Start Date', filter: 'startDate' },
  { id: 'endDate', label: 'End Date', filter: 'endDate' },
  { id: 'month', label: 'Month' },
  { id: 'amountPaid', label: 'Amount Paid', filter: 'amountSort', align: 'right' },
  { id: 'paymentMethod', label: 'Payment Method', filter: 'paymentMethod' },
  { id: 'paymentReference', label: 'Payment Reference' },
  { id: 'paidAt', label: 'Paid At', filter: 'paidAtSort' },
  { id: 'processedAt', label: 'Processed At' },
  { id: 'basic', label: 'Basic', align: 'right' },
  { id: 'pf', label: 'PF', align: 'right' },
  { id: 'esi', label: 'ESI', align: 'right' },
  { id: 'other', label: 'Other', align: 'right' },
  { id: 'note', label: 'Note' },
  { id: 'status', label: 'Status', filter: 'status' },
]

const PAYOUT_COLUMN_IDS = PAYOUT_COLUMNS.map((c) => c.id)

const DEFAULT_VISIBLE = [
  'employee',
  'empId',
  'transactionId',
  'startDate',
  'endDate',
  'month',
  'amountPaid',
  'paymentMethod',
  'paidAt',
  'basic',
  'status',
]

const money = (value) => {
  if (value == null || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const formatDate = (value) => {
  if (!value) return '—'
  const raw = String(value).trim()
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[3]}-${iso[2]}-${iso[1]}`
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

const formatDateTime = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatMonth = (monthKey, startDate, endDate) => {
  const key =
    monthKey ||
    (String(startDate || '').match(/^(\d{4}-\d{2})/) || [])[1] ||
    (String(endDate || '').match(/^(\d{4}-\d{2})/) || [])[1] ||
    ''
  if (!key) return '—'
  const [y, m] = key.split('-')
  const d = new Date(Number(y), Number(m) - 1, 1)
  if (Number.isNaN(d.getTime())) return key
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
}

const paymentMethodLabel = (value) => {
  const hit = PAYMENT_METHOD_OPTIONS.find((o) => o.value && o.value === value)
  if (hit) return hit.label
  if (!value) return '—'
  return String(value).replace(/_/g, ' ')
}

const statusLabel = (value) => {
  const hit = STATUS_OPTIONS.find((o) => o.value && o.value === value)
  if (hit) return hit.label
  if (!value) return '—'
  return String(value).replace(/_/g, ' ')
}

const statusChip = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'SUCCESS') return 'bg-emerald-50 text-emerald-800'
  if (s === 'PENDING') return 'bg-amber-50 text-amber-900'
  if (s === 'PROCESSING') return 'bg-sky-50 text-sky-800'
  if (s === 'FAILED') return 'bg-rose-50 text-rose-800'
  if (s === 'CANCELLED') return 'bg-stone-100 text-stone-600'
  return 'bg-stone-100 text-stone-600'
}

const payoutCellText = (colId, row) => {
  switch (colId) {
    case 'employee':
      return row.employeeName || ''
    case 'empId':
      return row.employeeId || ''
    case 'id':
      return row.id || ''
    case 'transactionId':
      return row.transactionId || ''
    case 'startDate':
      return formatDate(row.startDate)
    case 'endDate':
      return formatDate(row.endDate)
    case 'month':
      return formatMonth(row.monthKey, row.startDate, row.endDate)
    case 'amountPaid':
      return money(row.amountPaid)
    case 'paymentMethod':
      return paymentMethodLabel(row.paymentMethod)
    case 'paymentReference':
      return row.paymentReference || ''
    case 'paidAt':
      return formatDateTime(row.paidAt)
    case 'processedAt':
      return formatDateTime(row.processedAt)
    case 'basic':
      return money(row.basic)
    case 'pf':
      return money(row.pf)
    case 'esi':
      return money(row.esi)
    case 'other':
      return money(row.other)
    case 'note':
      return row.note || ''
    case 'status':
      return statusLabel(row.status)
    default:
      return ''
  }
}

const moneyTd = (colId, value) => (
  <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-stone-700">
    {money(value)}
  </td>
)

const renderPayoutCell = (colId, row) => {
  switch (colId) {
    case 'employee':
      return (
        <td key={colId} className="px-3 py-2.5 font-medium text-stone-900">
          {row.employeeName || '—'}
        </td>
      )
    case 'empId':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-600">
          {row.employeeId || '—'}
        </td>
      )
    case 'id':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-600">
          {row.id || '—'}
        </td>
      )
    case 'transactionId':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-stone-700">
          {row.transactionId || '—'}
        </td>
      )
    case 'startDate':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-600">
          {formatDate(row.startDate)}
        </td>
      )
    case 'endDate':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-600">
          {formatDate(row.endDate)}
        </td>
      )
    case 'month':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-700">
          {formatMonth(row.monthKey, row.startDate, row.endDate)}
        </td>
      )
    case 'amountPaid':
      return (
        <td
          key={colId}
          className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums text-stone-900"
        >
          {money(row.amountPaid)}
        </td>
      )
    case 'paymentMethod':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-600">
          {paymentMethodLabel(row.paymentMethod)}
        </td>
      )
    case 'paymentReference':
      return (
        <td key={colId} className="max-w-[10rem] truncate px-3 py-2.5 text-stone-600">
          {row.paymentReference || '—'}
        </td>
      )
    case 'paidAt':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-600">
          {formatDateTime(row.paidAt)}
        </td>
      )
    case 'processedAt':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-2.5 text-stone-600">
          {formatDateTime(row.processedAt)}
        </td>
      )
    case 'basic':
      return moneyTd(colId, row.basic)
    case 'pf':
      return moneyTd(colId, row.pf)
    case 'esi':
      return moneyTd(colId, row.esi)
    case 'other':
      return moneyTd(colId, row.other)
    case 'note':
      return (
        <td key={colId} className="max-w-[12rem] truncate px-3 py-2.5 text-stone-500" title={row.note}>
          {row.note || '—'}
        </td>
      )
    case 'status':
      return (
        <td key={colId} className="px-3 py-2.5">
          {row.status ? (
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusChip(row.status)}`}
            >
              {statusLabel(row.status)}
            </span>
          ) : (
            '—'
          )}
        </td>
      )
    default:
      return null
  }
}

const StaffPayoutsPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)
  const canAccess =
    access.isSuperAdmin ||
    access.isTenantOwner ||
    access.isTenantAdmin ||
    access.canWrite

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')
  const [searchApplied, setSearchApplied] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [ordering, setOrdering] = useState('-paid_at')
  const [pageSizeMode, setPageSizeMode] = useState('20') // '20' | '40' | '60' | 'all'
  const [page, setPage] = useState(1)
  const [count, setCount] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const [hasPrevious, setHasPrevious] = useState(false)
  const [exportStatus, setExportStatus] = useState({ type: '', message: '' })
  const [openHeaderFilter, setOpenHeaderFilter] = useState(null)
  const headerFilterRef = useRef(null)

  useHeaderFilterOutsideClose(openHeaderFilter, setOpenHeaderFilter, headerFilterRef)

  const { columnOrder, moveColumn } = useColumnOrder(
    'sc_ops_staff_payouts_col_order_v4',
    PAYOUT_COLUMN_IDS,
  )
  const { visibleIds, toggleColumn, showAll, showDefault } = useColumnVisibility(
    'sc_ops_staff_payouts_col_visible_v4',
    PAYOUT_COLUMN_IDS,
    DEFAULT_VISIBLE,
  )
  const visibleColumns = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id))
        .map((id) => PAYOUT_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds],
  )

  const resolvedPageSize = useMemo(() => {
    if (pageSizeMode === 'all') return Math.max(count || 20, 1)
    return Number(pageSizeMode) || 20
  }, [pageSizeMode, count])

  const exportExcel = () => {
    try {
      downloadExcelTable(
        'staff-payouts',
        visibleColumns.map((c) => c.label),
        rows.map((row) => visibleColumns.map((c) => payoutCellText(c.id, row))),
      )
      setExportStatus({
        type: 'success',
        message: `Exported ${rows.length} payout${rows.length === 1 ? '' : 's'} to Excel.`,
      })
    } catch (err) {
      setExportStatus({
        type: 'error',
        message: err?.message || 'Could not export staff payouts.',
      })
    }
  }

  const load = useCallback(async () => {
    if (!tenantSlug || !canAccess) {
      setRows([])
      setCount(0)
      setCurrentPage(1)
      setTotalPages(1)
      setHasNext(false)
      setHasPrevious(false)
      setLoadError('')
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      const pageSize =
        pageSizeMode === 'all' ? undefined : Number(pageSizeMode) || 20
      // First request when All: use a large size after we know count, else 20 then re-fetch.
      let data = await fetchSalaryTransactions(tenantSlug, {
        page: pageSizeMode === 'all' ? 1 : page,
        pageSize: pageSize ?? 20,
        search: searchApplied || undefined,
        paymentMethod: paymentMethod || undefined,
        status: statusFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        ordering: ordering || undefined,
      })

      if (pageSizeMode === 'all' && data.count > (data.results?.length || 0)) {
        data = await fetchSalaryTransactions(tenantSlug, {
          page: 1,
          pageSize: Math.max(data.count, 1),
          search: searchApplied || undefined,
          paymentMethod: paymentMethod || undefined,
          status: statusFilter || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          ordering: ordering || undefined,
        })
      }

      setRows(data.results || [])
      setCount(data.count ?? 0)
      setCurrentPage(data.page || page)
      setTotalPages(data.totalPages || 1)
      setHasNext(Boolean(data.next))
      setHasPrevious(Boolean(data.previous))
    } catch (err) {
      setRows([])
      setCount(0)
      setCurrentPage(1)
      setTotalPages(1)
      setHasNext(false)
      setHasPrevious(false)
      setLoadError(apiErrorMessage(err, 'Could not load salary transactions.'))
    } finally {
      setLoading(false)
    }
  }, [
    tenantSlug,
    canAccess,
    page,
    pageSizeMode,
    searchApplied,
    paymentMethod,
    statusFilter,
    startDate,
    endDate,
    ordering,
  ])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!exportStatus.message) return undefined
    const t = window.setTimeout(() => setExportStatus({ type: '', message: '' }), 4000)
    return () => window.clearTimeout(t)
  }, [exportStatus])

  const applySearch = (e) => {
    e?.preventDefault?.()
    setPage(1)
    setSearchApplied(search.trim())
  }

  const clearFilters = () => {
    setSearch('')
    setSearchApplied('')
    setPaymentMethod('')
    setStatusFilter('')
    setStartDate('')
    setEndDate('')
    setOrdering('-paid_at')
    setOpenHeaderFilter(null)
    setPage(1)
  }

  const setFilterAndClose = (setter) => (value) => {
    setter(value)
    setPage(1)
    setOpenHeaderFilter(null)
  }

  const setOrderingAndClose = (value) => {
    setOrdering(value)
    setPage(1)
    setOpenHeaderFilter(null)
  }

  const renderHeaderCell = (col) => {
    if (col.filter === 'employeeSort') {
      return (
        <HeaderFilter
          label={col.label}
          active={ordering === 'user__first_name' || ordering === '-user__first_name'}
          open={openHeaderFilter === 'employeeSort'}
          onToggle={() =>
            setOpenHeaderFilter((v) => (v === 'employeeSort' ? null : 'employeeSort'))
          }
          options={EMPLOYEE_SORT_OPTIONS}
          value={
            ordering === 'user__first_name' || ordering === '-user__first_name' ? ordering : ''
          }
          onChange={setOrderingAndClose}
          menuRef={headerFilterRef}
        />
      )
    }
    if (col.filter === 'amountSort') {
      return (
        <HeaderFilter
          label={col.label}
          active={ordering === 'amount_paid' || ordering === '-amount_paid'}
          open={openHeaderFilter === 'amountSort'}
          onToggle={() =>
            setOpenHeaderFilter((v) => (v === 'amountSort' ? null : 'amountSort'))
          }
          options={AMOUNT_SORT_OPTIONS}
          value={ordering === 'amount_paid' || ordering === '-amount_paid' ? ordering : ''}
          onChange={setOrderingAndClose}
          menuRef={headerFilterRef}
        />
      )
    }
    if (col.filter === 'paidAtSort') {
      return (
        <HeaderFilter
          label={col.label}
          active={ordering === 'paid_at' || ordering === '-paid_at'}
          open={openHeaderFilter === 'paidAtSort'}
          onToggle={() =>
            setOpenHeaderFilter((v) => (v === 'paidAtSort' ? null : 'paidAtSort'))
          }
          options={PAID_AT_SORT_OPTIONS}
          value={ordering === 'paid_at' || ordering === '-paid_at' ? ordering : ''}
          onChange={setOrderingAndClose}
          menuRef={headerFilterRef}
        />
      )
    }
    if (col.filter === 'paymentMethod') {
      return (
        <HeaderFilter
          label={col.label}
          active={Boolean(paymentMethod)}
          open={openHeaderFilter === 'paymentMethod'}
          onToggle={() =>
            setOpenHeaderFilter((v) => (v === 'paymentMethod' ? null : 'paymentMethod'))
          }
          options={PAYMENT_METHOD_OPTIONS}
          value={paymentMethod}
          onChange={setFilterAndClose(setPaymentMethod)}
          menuRef={headerFilterRef}
        />
      )
    }
    if (col.filter === 'status') {
      return (
        <HeaderFilter
          label={col.label}
          active={Boolean(statusFilter)}
          open={openHeaderFilter === 'status'}
          onToggle={() => setOpenHeaderFilter((v) => (v === 'status' ? null : 'status'))}
          options={STATUS_OPTIONS}
          value={statusFilter}
          onChange={setFilterAndClose(setStatusFilter)}
          menuRef={headerFilterRef}
        />
      )
    }
    if (col.filter === 'startDate' || col.filter === 'endDate') {
      const isStart = col.filter === 'startDate'
      const value = isStart ? startDate : endDate
      const setValue = isStart ? setStartDate : setEndDate
      return (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            {col.label}
          </span>
          <input
            type="date"
            className="w-[8.5rem] rounded border border-stone-200 bg-white px-1.5 py-0.5 text-[11px] text-stone-700 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/30"
            value={value}
            aria-label={col.label}
            onChange={(e) => {
              setValue(e.target.value)
              setPage(1)
            }}
          />
        </div>
      )
    }
    return col.label
  }

  if (!canAccess) {
    return (
      <div className="space-y-4">
        <PageHeader
          eyebrow={access.tenant?.name || 'Manage Staff'}
          title="Staff Payouts"
          description="Salary payout transactions for this organization."
        />
        <Panel>
          <EmptyState
            bare
            title="Only organization owners can access this section"
            hint="Ask a tenant owner or admin if you need payout visibility."
          />
        </Panel>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={access.tenant?.name || 'Manage Staff'}
        title="Staff Payouts"
        description={
          count
            ? `${count.toLocaleString('en-IN')} payout transaction${count === 1 ? '' : 's'}`
            : 'Salary payout transactions for staff in this tenant.'
        }
      />

      {!tenantSlug ? (
        <StatusBanner type="warning" message="Select a tenant to load staff payouts." />
      ) : null}
      {exportStatus.message ? (
        <StatusBanner type={exportStatus.type} message={exportStatus.message} />
      ) : null}

      {!tenantSlug ? (
        <Panel>
          <EmptyState bare title="No tenant selected" hint="Choose a tenant to view payouts." />
        </Panel>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={applySearch} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <div className="relative min-w-[12rem] flex-1 sm:max-w-sm">
                <FiSearch
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
                  aria-hidden
                />
                <input
                  className={`${fieldClass} pl-9`}
                  placeholder="Search payouts…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Search payouts"
                />
              </div>
              <button type="submit" className={btnSecondary}>
                Search
              </button>
              <button type="button" className={btnSecondary} onClick={clearFilters}>
                <FiX className="h-4 w-4" aria-hidden />
                Clear
              </button>
            </form>
            <ColumnChooser
              columns={PAYOUT_COLUMNS}
              visibleIds={visibleIds}
              onToggle={(id) => toggleColumn(id, { minVisible: 1 })}
              onShowAll={showAll}
              onShowDefault={showDefault}
            />
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              disabled={!rows.length || loading}
              onClick={exportExcel}
            >
              <FiDownload className="h-4 w-4" aria-hidden />
              Export Excel
            </button>
            <label className="flex items-center gap-2 text-sm text-stone-600">
              <span className="sr-only">Rows per page</span>
              <select
                className={`${fieldClass} w-auto`}
                value={pageSizeMode}
                onChange={(e) => {
                  setPageSizeMode(e.target.value)
                  setPage(1)
                }}
              >
                {PAGE_SIZE_PRESETS.map((n) => (
                  <option key={n} value={String(n)}>
                    {n} / page
                  </option>
                ))}
                <option value="all">All{count ? ` (${count})` : ''}</option>
              </select>
            </label>
          </div>

          {loading ? (
            <Panel>
              <LoadingState label="Loading payouts…" />
            </Panel>
          ) : loadError ? (
            <Panel>
              <ErrorState bare message={loadError} onRetry={load} />
            </Panel>
          ) : rows.length === 0 ? (
            <Panel>
              <EmptyState
                bare
                title="No payouts found for the current filters."
                hint="Try clearing search or date filters."
              />
            </Panel>
          ) : (
            <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className={tableHeadClass}>
                    <tr>
                      {visibleColumns.map((col) => (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          align={col.align === 'right' ? 'right' : 'left'}
                        >
                          {renderHeaderCell(col)}
                        </DraggableTh>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {rows.map((row) => (
                      <tr key={row.id} className="hover:bg-stone-50">
                        {visibleColumns.map((col) => renderPayoutCell(col.id, row))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-3 py-2.5 text-sm text-stone-600">
                <span>
                  Showing {rows.length} on this page · total {count.toLocaleString('en-IN')}
                  {pageSizeMode !== 'all'
                    ? ` · Page ${currentPage} of ${totalPages}`
                    : null}
                  {resolvedPageSize && pageSizeMode !== 'all'
                    ? ` · ${resolvedPageSize} / page`
                    : null}
                </span>
                {pageSizeMode !== 'all' ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={!hasPrevious || loading}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={!hasNext || loading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default StaffPayoutsPage
