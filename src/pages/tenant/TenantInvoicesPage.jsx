import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FaWhatsapp } from 'react-icons/fa'
import { FiDownload, FiFileText, FiRefreshCw, FiSearch } from 'react-icons/fi'
import {
  fetchBillingInvoice,
  fetchBillingInvoices,
  paymentStatusOfInvoice,
  sendBillingInvoiceWhatsApp,
} from '../../api/tenantBilling'
import SendWhatsAppInvoiceModal from '../../components/SendWhatsAppInvoiceModal'
import { readDocumentSeller } from '../../features/billing/documentSeller'
import { billingInvoicePdfDoc, buildInvoicePdf, isVoidInvoiceStatus, pickPhone } from '../../utils/invoicePdfLib'
import ColumnChooser from '../../components/ui/ColumnChooser'
import DraggableTh from '../../components/ui/DraggableTh'
import HeaderFilter, { useHeaderFilterOutsideClose } from '../../components/ui/HeaderFilter'
import PageHeader from '../../components/ui/PageHeader'
import StatusBanner from '../../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/PageState'
import { useColumnOrder } from '../../hooks/useColumnOrder'
import { useColumnVisibility } from '../../hooks/useColumnVisibility'
import { XTenantBanner, money, shortDate } from '../../features/billing/TenantBillingShared'
import { useAccess } from '../../hooks/useAccess'
import { apiErrorMessage } from '../../utils/errors'
import { downloadExcelTable } from '../../utils/exportExcel'
import { resolveCatalogTenantSlug } from '../../utils/tenantHeader'
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  tableHeadClass,
  tableWrapClass,
} from '../../utils/ui'

const PAYMENT_STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'fully', label: 'Fully paid' },
  { value: 'partly', label: 'Partly paid' },
  { value: 'unpaid', label: 'Unpaid' },
]

const LOCATION_CYCLE = ['all', 'CLIENT_SIDE', 'IN_HOUSE', 'OPD']
const LOCATION_LABELS = {
  all: 'All',
  CLIENT_SIDE: 'Client Side',
  IN_HOUSE: 'In House',
  OPD: 'OPD',
}

const MONTHS = [
  { value: '', label: 'All months' },
  ...Array.from({ length: 12 }, (_, i) => ({
    value: String(i + 1),
    label: new Date(2000, i, 1).toLocaleString('en-IN', { month: 'long' }),
  })),
]

const INVOICE_COLUMNS = [
  { id: 'number', label: 'Invoice Number', defaultOn: true },
  { id: 'patient_id', label: 'Patient Id', defaultOn: true },
  { id: 'patient_name', label: 'Patient Name', defaultOn: true },
  { id: 'phone', label: 'Patient Phone', defaultOn: true },
  { id: 'booking_order', label: 'Booking Order', defaultOn: true },
  { id: 'venue_name', label: 'Venue', defaultOn: true },
  { id: 'locality', label: 'Locality', defaultOn: true },
  { id: 'location_type', label: 'Location type', defaultOn: true },
  { id: 'service_name', label: 'Service', defaultOn: true },
  { id: 'package_name', label: 'Package', defaultOn: true },
  { id: 'period_start', label: 'Period Start', defaultOn: true },
  { id: 'period_end', label: 'Period End', defaultOn: true },
  { id: 'subtotal', label: 'Subtotal', defaultOn: true },
  { id: 'discount', label: 'Discount', defaultOn: true },
  { id: 'premium', label: 'Premium', defaultOn: true },
  { id: 'tax', label: 'Tax', defaultOn: true },
  { id: 'total', label: 'Total', defaultOn: true },
  { id: 'amount_paid', label: 'Paid', defaultOn: true },
  { id: 'paid_date', label: 'Paid Date', defaultOn: true },
  { id: 'balance_due', label: 'Remaining', defaultOn: true },
  { id: 'status', label: 'Status', defaultOn: true },
  { id: 'issue_date', label: 'Issued', defaultOn: true },
  { id: 'due_date', label: 'Due', defaultOn: true },
  { id: 'created_at', label: 'Created', defaultOn: true },
  { id: 'updated_at', label: 'Updated', defaultOn: true },
  { id: 'id', label: 'Id', defaultOn: false },
]

const paymentStatusLabel = (status) => {
  const kind = paymentStatusOfInvoice(status)
  if (kind === 'fully') return 'Fully paid'
  if (kind === 'partly') return 'Partly paid'
  if (kind === 'unpaid') return 'Unpaid'
  return String(status || '—').replace(/_/g, ' ')
}

const statusChipClass = (status) => {
  const kind = paymentStatusOfInvoice(status)
  if (kind === 'fully') return 'bg-emerald-50 text-emerald-800 ring-emerald-200'
  if (kind === 'partly') return 'bg-amber-50 text-amber-900 ring-amber-200'
  if (kind === 'unpaid') return 'bg-rose-50 text-rose-800 ring-rose-200'
  return 'bg-stone-100 text-stone-600 ring-stone-200'
}

const paidDatesJoined = (row) => {
  const pays = Array.isArray(row.payments) ? row.payments : []
  const dates = pays
    .map((p) => shortDate(p.paid_date || p.paid_at))
    .filter((d) => d && d !== '—')
  if (dates.length) return [...new Set(dates)].join(', ')
  return shortDate(row.paid_date)
}

const TenantInvoicesPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all')
  const [locationTypeFilter, setLocationTypeFilter] = useState('all')
  const [monthFilter, setMonthFilter] = useState(String(new Date().getMonth() + 1))
  const [yearFilter, setYearFilter] = useState(String(new Date().getFullYear()))
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [count, setCount] = useState(0)
  const [sortBy, setSortBy] = useState('-total')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [pdfBusyId, setPdfBusyId] = useState('')
  const [whatsappTarget, setWhatsappTarget] = useState(null)

  const colIds = INVOICE_COLUMNS.map((c) => c.id)
  const defaultVisible = INVOICE_COLUMNS.filter((c) => c.defaultOn).map((c) => c.id)
  const { columnOrder, moveColumn } = useColumnOrder('sc_ops_invoices_order_v4', colIds)
  const { visibleIds, toggleColumn, showAll, showDefault } = useColumnVisibility(
    'sc_ops_invoices_cols_v4',
    colIds,
    defaultVisible,
  )
  const [openHeaderFilter, setOpenHeaderFilter] = useState(null)
  const headerFilterRef = useRef(null)
  useHeaderFilterOutsideClose(openHeaderFilter, setOpenHeaderFilter, headerFilterRef)

  const visibleColumns = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id))
        .map((id) => INVOICE_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds],
  )

  const yearOptions = useMemo(() => {
    const y = new Date().getFullYear()
    return Array.from({ length: 6 }, (_, i) => String(y - i))
  }, [])

  const totalPages = Math.max(1, Math.ceil(count / (pageSize || Math.max(count, 1))) || 1)

  const periodLabel = useMemo(() => {
    const monthName = monthFilter
      ? MONTHS.find((m) => m.value === monthFilter)?.label
      : 'All months'
    return `${monthName} ${yearFilter || ''}`.trim()
  }, [monthFilter, yearFilter])

  const load = useCallback(async () => {
    if (!tenantSlug) {
      setRows([])
      setCount(0)
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      const { results, count: total } = await fetchBillingInvoices(tenantSlug, {
        search: search || undefined,
        page,
        pageSize: pageSize === 0 ? 500 : pageSize,
        month: monthFilter || undefined,
        year: yearFilter || undefined,
        ordering: sortBy || '-total',
        locationType: locationTypeFilter === 'all' ? undefined : locationTypeFilter,
      })
      let next = results
      if (paymentStatusFilter !== 'all') {
        next = next.filter((r) => paymentStatusOfInvoice(r.status) === paymentStatusFilter)
      }
      if (locationTypeFilter !== 'all') {
        next = next.filter(
          (r) => String(r.location_type || '').toUpperCase() === locationTypeFilter,
        )
      }
      setRows(next)
      setCount(total)
    } catch (err) {
      setRows([])
      setCount(0)
      setLoadError(apiErrorMessage(err, 'Could not load invoices.'))
    } finally {
      setLoading(false)
    }
  }, [
    tenantSlug,
    search,
    page,
    pageSize,
    monthFilter,
    yearFilter,
    sortBy,
    paymentStatusFilter,
    locationTypeFilter,
  ])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    setPage(1)
  }, [
    tenantSlug,
    search,
    pageSize,
    monthFilter,
    yearFilter,
    sortBy,
    paymentStatusFilter,
    locationTypeFilter,
  ])

  const applySearch = () => {
    setPage(1)
    setSearch(searchInput.trim())
  }

  const clearSearch = () => {
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  const clearStatusFilter = () => setPaymentStatusFilter('all')
  const clearLocationFilter = () => setLocationTypeFilter('all')

  const clearAllFilters = () => {
    clearSearch()
    clearStatusFilter()
    clearLocationFilter()
  }

  const cycleLocation = (dir = 1) => {
    const idx = LOCATION_CYCLE.indexOf(locationTypeFilter)
    const next = (idx + dir + LOCATION_CYCLE.length) % LOCATION_CYCLE.length
    setLocationTypeFilter(LOCATION_CYCLE[next])
  }

  const cellValue = (colId, row) => {
    const booking = row.booking && typeof row.booking === 'object' ? row.booking : null
    const pay0 = Array.isArray(row.payments)
      ? row.payments.find((p) => p && typeof p === 'object')
      : null
    const moneyAlias = {
      subtotal: row.subtotal,
      discount: row.discount ?? row.discount_amount,
      premium: row.premium ?? row.premium_amount,
      tax: row.tax ?? row.tax_amount,
      total: row.total ?? row.total_amount,
      amount_paid: row.amount_paid ?? row.paid_amount,
      balance_due: row.balance_due ?? row.remaining_amount,
    }
    switch (colId) {
      case 'number':
        return row.number || row.invoice_number
      case 'patient_id':
        return row.patient_id || row.patient || pay0?.patient
      case 'patient_name':
        return row.patient_name || pay0?.patient_name
      case 'phone':
        return (
          row.phone ||
          row.patient_phone ||
          pay0?.patient_phone_number ||
          pay0?.patient_phone
        )
      case 'booking_order':
        return row.booking_order || booking?.order_id
      case 'venue_name':
        return row.venue_name || booking?.venue
      case 'locality':
        return row.locality || booking?.locality
      case 'location_type': {
        const lt = row.location_type || booking?.location_type
        return lt ? String(lt).replace(/_/g, ' ') : ''
      }
      case 'service_name':
        return row.service_name || booking?.service
      case 'package_name':
        return row.package_name || booking?.package
      case 'period_start':
        return shortDate(row.period_start)
      case 'period_end':
        return shortDate(row.period_end)
      case 'subtotal':
      case 'discount':
      case 'premium':
      case 'tax':
      case 'total':
      case 'amount_paid':
      case 'balance_due':
        return money(moneyAlias[colId], row.currency)
      case 'paid_date':
        return paidDatesJoined(row)
      case 'status':
        return paymentStatusLabel(row.status)
      case 'issue_date':
        return shortDate(row.issue_date || row.issued_date)
      case 'due_date':
        return shortDate(row.due_date)
      case 'created_at':
        return shortDate(row.created_at)
      case 'updated_at':
        return shortDate(row.updated_at)
      case 'id':
        return row.id
      default:
        return row[colId] ?? ''
    }
  }

  const openInvoicePdf = async (row) => {
    setPdfBusyId(row.id)
    try {
      const detail = await fetchBillingInvoice(tenantSlug, row.id).catch(() => row)
      const w = window.open('', '_blank', 'noopener,noreferrer,width=900,height=720')
      if (!w) {
        setStatus({ type: 'error', message: 'Allow pop-ups to open invoice PDF.' })
        return
      }
      const pays = Array.isArray(detail.payments) ? detail.payments : []
      const payRows = pays
        .map(
          (p) =>
            `<tr><td>${shortDate(p.paid_date || p.paid_at)}</td><td>${p.method || '—'}</td><td style="text-align:right">${money(p.amount)}</td><td>${p.reference || '—'}</td></tr>`,
        )
        .join('')
      w.document.write(`<!doctype html><html><head><title>${detail.number || 'Invoice'}</title>
        <style>
          body{font-family:Segoe UI,system-ui,sans-serif;padding:28px;color:#1e1e2c}
          h1{font-size:20px;margin:0 0 4px} .muted{color:#78716c;font-size:12px}
          table{border-collapse:collapse;width:100%;font-size:12px;margin-top:16px}
          th,td{border:1px solid #e7e5e4;padding:6px 8px;text-align:left}
          th{background:#f5f5f4} .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px;margin-top:16px;font-size:13px}
          .label{color:#78716c;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
        </style></head><body>
        <h1>${detail.number || 'Invoice'}</h1>
        <p class="muted">${paymentStatusLabel(detail.status)} · Issued ${shortDate(detail.issue_date)} · Due ${shortDate(detail.due_date)}</p>
        <div class="grid">
          <div><div class="label">Patient</div>${detail.patient_name || '—'} (${detail.patient_id || detail.patient || '—'})</div>
          <div><div class="label">Patient phone</div>${detail.phone || '—'}</div>
          <div><div class="label">Booking</div>${detail.booking_order || '—'}</div>
          <div><div class="label">Service / Package</div>${detail.service_name || '—'} / ${detail.package_name || '—'}</div>
          <div><div class="label">Venue / Locality</div>${detail.venue_name || '—'} / ${detail.locality || '—'}</div>
          <div><div class="label">Period</div>${shortDate(detail.period_start)} – ${shortDate(detail.period_end)}</div>
          <div><div class="label">Location type</div>${detail.location_type ? String(detail.location_type).replace(/_/g, ' ') : '—'}</div>
          <div><div class="label">Address</div>${detail.address || '—'}</div>
        </div>
        <table>
          <thead><tr><th>Subtotal</th><th>Discount</th><th>Premium</th><th>Tax</th><th>Total</th><th>Paid</th><th>Remaining</th></tr></thead>
          <tbody><tr>
            <td>${money(detail.subtotal)}</td><td>${money(detail.discount)}</td><td>${money(detail.premium)}</td>
            <td>${money(detail.tax)}</td><td><strong>${money(detail.total)}</strong></td>
            <td>${money(detail.amount_paid)}</td><td>${money(detail.balance_due)}</td>
          </tr></tbody>
        </table>
        ${
          payRows
            ? `<h2 style="font-size:14px;margin:24px 0 8px">Payments</h2>
               <table><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Reference</th></tr></thead>
               <tbody>${payRows}</tbody></table>`
            : ''
        }
        </body></html>`)
      w.document.close()
      w.focus()
      w.print()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not open invoice.') })
    } finally {
      setPdfBusyId('')
    }
  }

  const openInvoiceWhatsApp = (row) => {
    const id = String(row?.id || '').trim()
    if (!tenantSlug || !id) return
    if (isVoidInvoiceStatus(row.status)) {
      setStatus({ type: 'error', message: 'This invoice is voided and cannot be sent on WhatsApp.' })
      return
    }
    const seller = readDocumentSeller({
      isSuperAdmin: access.isSuperAdmin,
      tenantId: access.tenant?.id,
      tenant: access.tenant,
    })
    setWhatsappTarget({
      id,
      label: row.number || row.invoice_number || `Invoice #${id}`,
      phone: pickPhone(row.patient_phone, row.phone),
      patientId: row.patient_id || row.patient || '',
      prepare: async () => {
        const detail = await fetchBillingInvoice(tenantSlug, id)
        if (isVoidInvoiceStatus(detail.status)) {
          throw new Error('This invoice is voided and cannot be sent on WhatsApp.')
        }
        const { file } = await buildInvoicePdf(billingInvoicePdfDoc(detail, seller))
        return {
          file,
          phone: pickPhone(detail.patient_phone, detail.phone, row.patient_phone, row.phone),
          patientId: detail.patient_id || detail.patient || row.patient_id || '',
        }
      },
    })
  }

  const exportPdf = () => {
    const w = window.open('', '_blank', 'noopener,noreferrer,width=1024,height=768')
    if (!w) {
      setStatus({ type: 'error', message: 'Allow pop-ups to export PDF.' })
      return
    }
    const head = visibleColumns.map((c) => `<th>${c.label}</th>`).join('')
    const body = rows
      .map(
        (row) =>
          `<tr>${visibleColumns
            .map((c) => `<td>${String(cellValue(c.id, row) || '—')}</td>`)
            .join('')}</tr>`,
      )
      .join('')
    w.document.write(`<!doctype html><html><head><title>Invoices</title>
      <style>body{font-family:Segoe UI,system-ui,sans-serif;padding:24px}table{border-collapse:collapse;width:100%;font-size:11px}th,td{border:1px solid #e7e5e4;padding:6px 8px;text-align:left}th{background:#f5f5f4}</style>
      </head><body><h1>Invoices — ${periodLabel}</h1><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`)
    w.document.close()
    w.focus()
    w.print()
  }

  const moneyCols = new Set(['subtotal', 'discount', 'premium', 'tax', 'total', 'amount_paid', 'balance_due'])
  const hasActiveFilters =
    Boolean(search) || paymentStatusFilter !== 'all' || locationTypeFilter !== 'all'

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={access.tenant?.name || 'Operations'}
        title="Invoices"
        description="Invoice list for the selected period."
      />

      <XTenantBanner slug={tenantSlug} />
      <StatusBanner type={status.type} message={status.message} />

      <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <FiSearch
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
              aria-hidden
            />
            <input
              className={`${fieldClass} !w-[300px] !pl-8`}
              placeholder="Search invoices (invoice number, patient, phone)"
              aria-label="Search invoices"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applySearch()
              }}
            />
          </div>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            onClick={applySearch}
            disabled={!tenantSlug}
          >
            Search
          </button>
          <button type="button" className={btnGhost} onClick={clearSearch}>
            Clear
          </button>
          {search ? (
            <span className="text-xs font-medium text-stone-500">Filtering: {search}</span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
          <select
            className={`${fieldClass} !w-auto min-w-[140px]`}
            aria-label="Month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
          >
            {MONTHS.map((m) => (
              <option key={m.value || 'all'} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            className={`${fieldClass} !w-auto min-w-[110px]`}
            aria-label="Year"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select
            className={`${fieldClass} !w-auto min-w-[100px]`}
            aria-label="Rows"
            value={pageSize}
            onChange={(e) => {
              setPage(1)
              setPageSize(Number(e.target.value))
            }}
          >
            {[20, 40, 60, 0].map((n) => (
              <option key={n || 'all'} value={n}>
                {n === 0 ? 'All' : n}
              </option>
            ))}
          </select>
          <ColumnChooser
            columns={INVOICE_COLUMNS}
            visibleIds={visibleIds}
            onToggle={(id) => toggleColumn(id, { minVisible: 2 })}
            onShowAll={showAll}
            onShowDefault={showDefault}
            buttonLabel="Column Chooser"
          />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
              disabled={!rows.length}
              onClick={exportPdf}
            >
              <FiFileText className="h-4 w-4" aria-hidden />
              Export PDF
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              disabled={!rows.length}
              onClick={() => {
                try {
                  downloadExcelTable(
                    'tenant-invoices',
                    visibleColumns.map((c) => c.label),
                    rows.map((row) => visibleColumns.map((c) => cellValue(c.id, row))),
                  )
                  setStatus({
                    type: 'success',
                    message: `Exported ${rows.length} invoice${rows.length === 1 ? '' : 's'} to Excel.`,
                  })
                } catch (err) {
                  setStatus({
                    type: 'error',
                    message: err?.message || 'Could not export invoices.',
                  })
                }
              }}
            >
              <FiDownload className="h-4 w-4" aria-hidden />
              Export Excel
            </button>
            <button
              type="button"
              className={btnSecondary}
              onClick={load}
              disabled={!tenantSlug || loading}
            >
              <FiRefreshCw className={loading ? 'animate-spin' : ''} aria-hidden />
              Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[
            { label: 'Period', value: periodLabel },
            { label: 'Invoices', value: count },
            { label: 'Invoice rows (this page)', value: rows.length },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                {card.label}
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-stone-900">{card.value}</p>
            </div>
          ))}
        </div>
      </div>

      <div className={tableWrapClass}>
        {!tenantSlug ? (
          <EmptyState bare title="No tenant selected" hint="Invoices load once a tenant is selected." />
        ) : loading ? (
          <LoadingState label="Loading invoices…" />
        ) : loadError ? (
          <ErrorState bare message={loadError} onRetry={load} />
        ) : rows.length === 0 ? (
          <div className="grid place-items-center px-4 py-14 text-center">
            <EmptyState
              bare
              title={`No invoices found for ${periodLabel}`}
              hint="Try another period or clear active filters."
            />
            {hasActiveFilters ? (
              <div className="mt-1 flex flex-wrap justify-center gap-2">
                {search ? (
                  <button type="button" className={btnSecondary} onClick={clearSearch}>
                    Clear search
                  </button>
                ) : null}
                {paymentStatusFilter !== 'all' ? (
                  <button type="button" className={btnSecondary} onClick={clearStatusFilter}>
                    Clear status
                  </button>
                ) : null}
                {locationTypeFilter !== 'all' ? (
                  <button type="button" className={btnSecondary} onClick={clearLocationFilter}>
                    Clear location type
                  </button>
                ) : null}
                <button type="button" className={btnPrimary} onClick={clearAllFilters}>
                  Clear all filters
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className={tableHeadClass}>
                <tr>
                  {visibleColumns.map((col) => {
                    const right = moneyCols.has(col.id)
                    if (col.id === 'status') {
                      return (
                        <th key={col.id} className="px-2 py-2">
                          <HeaderFilter
                            label="Status"
                            active={paymentStatusFilter !== 'all'}
                            open={openHeaderFilter === 'status'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'status' ? null : 'status'))
                            }
                            options={PAYMENT_STATUS_FILTERS}
                            value={paymentStatusFilter}
                            onChange={(v) => {
                              setPaymentStatusFilter(v)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </th>
                      )
                    }
                    if (col.id === 'location_type') {
                      return (
                        <th key={col.id} className="px-2 py-2">
                          <button
                            type="button"
                            className={`inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide ${
                              locationTypeFilter !== 'all' ? 'text-brand-700' : 'text-stone-500'
                            }`}
                            onClick={() => cycleLocation(1)}
                            onContextMenu={(e) => {
                              e.preventDefault()
                              cycleLocation(-1)
                            }}
                            aria-label="Cycle location type filter"
                          >
                            ◀ {LOCATION_LABELS[locationTypeFilter]} ▶
                          </button>
                        </th>
                      )
                    }
                    if (col.id === 'total' || col.id === 'amount_paid' || col.id === 'balance_due') {
                      return (
                        <th key={col.id} className="px-2 py-2 text-right">
                          <HeaderFilter
                            label={col.label}
                            active={sortBy === 'total' || sortBy === '-total'}
                            open={openHeaderFilter === `amt-${col.id}`}
                            onToggle={() =>
                              setOpenHeaderFilter((v) =>
                                v === `amt-${col.id}` ? null : `amt-${col.id}`,
                              )
                            }
                            options={[
                              { value: '-total', label: 'High to low' },
                              { value: 'total', label: 'Low to high' },
                            ]}
                            value={sortBy === 'total' || sortBy === '-total' ? sortBy : '-total'}
                            onChange={(v) => {
                              setSortBy(v)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </th>
                      )
                    }
                    if (col.id === 'patient_name') {
                      return (
                        <th key={col.id} className="px-2 py-2">
                          <HeaderFilter
                            label="Patient Name"
                            active={sortBy === 'patient_name' || sortBy === '-patient_name'}
                            open={openHeaderFilter === 'patient_name'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) =>
                                v === 'patient_name' ? null : 'patient_name',
                              )
                            }
                            options={[
                              { value: 'patient_name', label: 'A to Z' },
                              { value: '-patient_name', label: 'Z to A' },
                            ]}
                            value={
                              sortBy === 'patient_name' || sortBy === '-patient_name'
                                ? sortBy
                                : 'patient_name'
                            }
                            onChange={(v) => {
                              setSortBy(v)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </th>
                      )
                    }
                    return (
                      <DraggableTh
                        key={col.id}
                        id={col.id}
                        onReorder={moveColumn}
                        align={right ? 'right' : 'left'}
                        className="px-2 py-2 text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                      >
                        {col.label}
                      </DraggableTh>
                    )
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-stone-50">
                    {visibleColumns.map((col) => {
                      const right = moneyCols.has(col.id)
                      if (col.id === 'number') {
                        return (
                          <td key={col.id} className="px-2 py-1.5 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                className="font-semibold text-sky-700 hover:underline disabled:opacity-50"
                                disabled={pdfBusyId === row.id}
                                onClick={() => openInvoicePdf(row)}
                              >
                                {row.number || '—'}
                              </button>
                              <button
                                type="button"
                                className={btnGhost}
                                disabled={!row.id || isVoidInvoiceStatus(row.status)}
                                aria-label={`Send ${row.number || 'invoice'} on WhatsApp`}
                                title={
                                  isVoidInvoiceStatus(row.status)
                                    ? 'Voided invoices cannot be sent on WhatsApp'
                                    : 'Send invoice on WhatsApp'
                                }
                                onClick={() => openInvoiceWhatsApp(row)}
                              >
                                <FaWhatsapp className="h-4 w-4 text-emerald-600" aria-hidden />
                              </button>
                            </div>
                          </td>
                        )
                      }
                      if (col.id === 'status') {
                        return (
                          <td key={col.id} className="px-2 py-1.5">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusChipClass(row.status)}`}
                            >
                              {paymentStatusLabel(row.status)}
                            </span>
                          </td>
                        )
                      }
                      if (col.id === 'venue_name') {
                        return (
                          <td
                            key={col.id}
                            className="max-w-[14rem] px-2 py-1.5 text-stone-700 break-words whitespace-normal"
                          >
                            {cellValue(col.id, row) || '—'}
                          </td>
                        )
                      }
                      return (
                        <td
                          key={col.id}
                          className={`px-2 py-1.5 text-stone-700 ${right ? 'text-right tabular-nums' : 'whitespace-nowrap'}`}
                        >
                          {cellValue(col.id, row) || '—'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {tenantSlug && count > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-stone-500">
            Page {page} of {totalPages} ({count} total)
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
              disabled={loading || page >= totalPages || pageSize === 0}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}

      <SendWhatsAppInvoiceModal
        open={Boolean(whatsappTarget)}
        tenantSlug={tenantSlug}
        invoiceLabel={whatsappTarget?.label}
        initialPhone={whatsappTarget?.phone || ''}
        patientId={whatsappTarget?.patientId || ''}
        prepare={whatsappTarget?.prepare}
        send={({ phone, file }) =>
          sendBillingInvoiceWhatsApp(tenantSlug, whatsappTarget.id, { phone, file })
        }
        onClose={() => setWhatsappTarget(null)}
        onSent={(result, phone) => {
          const number = result?.invoice_number || whatsappTarget?.label || 'Invoice'
          setWhatsappTarget(null)
          setStatus({
            type: 'success',
            message: `${number} sent on WhatsApp to ${result?.phone || phone}.`,
          })
        }}
      />
    </div>
  )
}

export default TenantInvoicesPage
