import { useCallback, useEffect, useMemo, useState } from 'react'
import { FiDownload, FiLoader, FiRefreshCw, FiX } from 'react-icons/fi'
import {
  fetchAnalyticsInvoiceCount,
  fetchAnalyticsInvoices,
  fetchDailyCollection,
  fetchMonthWisePerformance,
  fetchPaymentModeAnalytics,
  monthKeyToYearMonth,
  paymentStatusLabel,
} from '../api/paymentMaster'
import ColumnChooser from '../components/ui/ColumnChooser'
import DraggableTh from '../components/ui/DraggableTh'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState, Panel } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { useColumnOrder } from '../hooks/useColumnOrder'
import { useColumnVisibility } from '../hooks/useColumnVisibility'
import { apiErrorMessage } from '../utils/errors'
import { downloadExcelTable } from '../utils/exportExcel'
import { resolveCatalogTenantSlug } from '../utils/tenantHeader'
import { btnGhost, btnPrimary, btnSecondary, fieldClass, labelClass, tableHeadClass, tableWrapClass } from '../utils/ui'

const MONTHLY_COLUMNS = [
  { id: 'month', label: 'Month' },
  { id: 'bookings_executed', label: 'Booking initiated' },
  { id: 'bookings_ended', label: 'Booking ended' },
  { id: 'no_invoices', label: 'No. of Invoices' },
  { id: 'paid_invoices', label: 'Fully paid invoice' },
  { id: 'partially_paid_invoices', label: 'Partially paid' },
  { id: 'pending', label: 'Unpaid invoices' },
  { id: 'unmapped_count', label: 'Unmapped count' },
  { id: 'unmapped_amount', label: 'Unmapped amount' },
  { id: 'invoice_value', label: 'Invoice Value' },
  { id: 'amt_collected', label: 'Amt Collected' },
  { id: 'balance', label: 'Balance' },
  { id: 'collection_pct', label: 'Collection %' },
]

const MONTHLY_COLUMN_IDS = MONTHLY_COLUMNS.map((c) => c.id)

const DETAILS_COLUMNS = [
  { id: 'billNo', label: 'Bill number' },
  { id: 'patient', label: 'Patient name' },
  { id: 'from', label: 'Start Date' },
  { id: 'to', label: 'End Date' },
  { id: 'total', label: 'Total bill (₹)' },
  { id: 'paid', label: 'Paid so far (₹)' },
  { id: 'due', label: 'Balance due (₹)' },
  { id: 'status', label: 'Payment status' },
  { id: 'booking', label: 'Booking ref.' },
  { id: 'venue', label: 'Centre / place' },
  { id: 'service', label: 'Service type' },
  { id: 'pkg', label: 'Package' },
]

const DETAILS_COLUMN_IDS = DETAILS_COLUMNS.map((c) => c.id)

const TABS = [
  { id: 'monthly', label: 'Monthly Summary' },
  { id: 'daily', label: 'Daily Breakup' },
  { id: 'modes', label: 'Payment Modes' },
]

const METHOD_META = {
  UPI: { label: 'UPI', color: '#0052cc' },
  CARD: { label: 'Card', color: '#00875a' },
  BANK: { label: 'Bank', color: '#6c4ecb' },
  CASH: { label: 'Cash', color: '#b45309' },
  CHEQUE: { label: 'Cheque', color: '#9b1c1c' },
}

const money = (v) => {
  if (v == null || v === '') return '—'
  const n = Number(v)
  if (!Number.isFinite(n)) return '—'
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

const pct = (v) => {
  if (v == null || v === '') return '—'
  const n = Number(v)
  if (!Number.isFinite(n)) return '—'
  return `${n.toFixed(1)}%`
}

const stamp = () => {
  const d = new Date()
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
}

const printHtml = (title, bodyHtml) => {
  const w = window.open('', '_blank', 'noopener,noreferrer,width=1024,height=768')
  if (!w) throw new Error('Allow pop-ups to export PDF.')
  w.document.write(`<!doctype html><html><head><title>${title}</title>
    <style>
      body{font-family:Segoe UI,system-ui,sans-serif;padding:24px;color:#1e1e2c}
      h1{font-size:18px;margin:0 0 12px}
      table{border-collapse:collapse;width:100%;font-size:11px}
      th,td{border:1px solid #e7e5e4;padding:6px 8px;text-align:left}
      th{background:#fafaf9}
      .cal{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}
      .cell{border:1px solid #e2e8f0;padding:6px;text-align:center;font-size:10px}
      .pos{background:#eff6ff}
    </style></head><body>
    <h1>${title}</h1>${bodyHtml}</body></html>`)
  w.document.close()
  w.focus()
  w.print()
}

const KpiCard = ({ label, value, sub, accent = 'default' }) => {
  const accents = {
    blue: 'text-blue-700',
    green: 'text-green-700',
    amber: 'text-amber-700',
    red: 'text-red-700',
    default: 'text-slate-700',
  }
  return (
    <div className="min-w-[84px] rounded-lg border border-slate-200 bg-white px-1.5 py-1">
      <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`text-xs font-bold tabular-nums ${accents[accent] || accents.default}`}>{value}</p>
      {sub ? <p className="text-[9px] text-slate-500">{sub}</p> : null}
    </div>
  )
}

const PaymentMasterPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)

  const [tab, setTab] = useState('monthly')
  const [yearType, setYearType] = useState('CY')
  const [year, setYear] = useState(() => String(new Date().getFullYear()))
  const [selectedMonth, setSelectedMonth] = useState('')
  const [showAllMonths, setShowAllMonths] = useState(true)

  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(null)
  const [monthlyLoading, setMonthlyLoading] = useState(false)
  const [monthlyError, setMonthlyError] = useState('')

  const [dailyByDay, setDailyByDay] = useState({})
  const [dailyLoading, setDailyLoading] = useState(false)
  const [dailyError, setDailyError] = useState('')

  const [modes, setModes] = useState(null)
  const [modesLoading, setModesLoading] = useState(false)
  const [modesError, setModesError] = useState('')

  const [detailsOpen, setDetailsOpen] = useState(false)
  const [detailStatus, setDetailStatus] = useState('UNPAID')
  const [detailLocation, setDetailLocation] = useState('')
  const [detailPage, setDetailPage] = useState(1)
  const [detailRows, setDetailRows] = useState([])
  const [detailCount, setDetailCount] = useState(0)
  const [detailTotalPages, setDetailTotalPages] = useState(1)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [partlyCount, setPartlyCount] = useState(0)
  const [unpaidCount, setUnpaidCount] = useState(0)
  const [exportError, setExportError] = useState('')

  const { columnOrder, moveColumn } = useColumnOrder(
    'paymentMaster.monthlyColumns.v1',
    MONTHLY_COLUMN_IDS,
  )
  const { visibleIds, toggleColumn, showAll, showDefault } = useColumnVisibility(
    'paymentMaster.monthlyColumns.visible.v1',
    MONTHLY_COLUMN_IDS,
  )
  const visibleColumns = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id) || id === 'month')
        .map((id) => MONTHLY_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds],
  )

  const {
    columnOrder: detailColOrder,
    moveColumn: moveDetailCol,
  } = useColumnOrder('paymentMaster.invoiceDetailsColumns.v1', DETAILS_COLUMN_IDS)
  const {
    visibleIds: detailVisibleIds,
    toggleColumn: toggleDetailCol,
    showAll: showAllDetailCols,
    showDefault: showDefaultDetailCols,
  } = useColumnVisibility('paymentMaster.invoiceDetailsColumns.visible.v1', DETAILS_COLUMN_IDS)
  const detailVisibleColumns = useMemo(
    () =>
      detailColOrder
        .filter((id) => detailVisibleIds.includes(id))
        .map((id) => DETAILS_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [detailColOrder, detailVisibleIds],
  )

  const selectedYear = Number(year) || new Date().getFullYear()
  const apiYear = yearType === 'FY' ? selectedYear + 1 : selectedYear
  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear()
    return [current, current - 1, current - 2, current - 3]
  }, [])

  const yearLabel =
    yearType === 'FY'
      ? `FY ${selectedYear}-${String((selectedYear + 1) % 100).padStart(2, '0')}`
      : `CY ${selectedYear}`

  const selectedParsed = useMemo(() => monthKeyToYearMonth(selectedMonth), [selectedMonth])

  const loadMonthly = useCallback(async () => {
    if (!tenantSlug) {
      setRows([])
      setSummary(null)
      return
    }
    setMonthlyLoading(true)
    setMonthlyError('')
    try {
      const data = await fetchMonthWisePerformance(tenantSlug, {
        year: apiYear,
        yearType,
      })
      setRows(data.rows)
      setSummary(data.summary)
      setSelectedMonth((prev) => {
        if (data.rows.some((r) => r.month === prev)) return prev
        const now = new Date()
        const prefer = `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][now.getMonth()]}'${now.getFullYear()}`
        return data.rows.find((r) => r.month === prefer)?.month || data.rows[0]?.month || ''
      })
    } catch (err) {
      setRows([])
      setSummary(null)
      setMonthlyError(apiErrorMessage(err, 'Could not load month-wise performance.'))
    } finally {
      setMonthlyLoading(false)
    }
  }, [tenantSlug, apiYear, yearType])

  const loadDaily = useCallback(async () => {
    if (!tenantSlug || !selectedParsed) {
      setDailyByDay({})
      return
    }
    setDailyLoading(true)
    setDailyError('')
    try {
      const map = await fetchDailyCollection(tenantSlug, {
        ...selectedParsed,
        yearType,
      })
      setDailyByDay(map)
    } catch (err) {
      setDailyByDay({})
      setDailyError(apiErrorMessage(err, 'Could not load daily collection.'))
    } finally {
      setDailyLoading(false)
    }
  }, [tenantSlug, selectedParsed, yearType])

  const loadModes = useCallback(async () => {
    if (!tenantSlug) {
      setModes(null)
      return
    }
    setModesLoading(true)
    setModesError('')
    try {
      let params
      if (showAllMonths) {
        params = { year: apiYear, yearType }
      } else {
        if (!selectedParsed) {
          setModesError('Invalid month selection.')
          setModes(null)
          return
        }
        params = { year: selectedParsed.year, month: selectedParsed.month, yearType }
      }
      const data = await fetchPaymentModeAnalytics(tenantSlug, params)
      setModes(data)
    } catch (err) {
      setModes(null)
      setModesError(apiErrorMessage(err, 'Could not load payment mode analytics.'))
    } finally {
      setModesLoading(false)
    }
  }, [tenantSlug, showAllMonths, apiYear, yearType, selectedParsed])

  const detailQueryBase = useMemo(() => {
    const base = {
      year: apiYear,
      yearType,
      bookingType: detailLocation || undefined,
    }
    if (!showAllMonths && selectedParsed) {
      base.year = selectedParsed.year
      base.month = selectedParsed.month
    }
    return base
  }, [apiYear, yearType, detailLocation, showAllMonths, selectedParsed])

  const loadDetailCounts = useCallback(async () => {
    if (!tenantSlug) {
      setPartlyCount(0)
      setUnpaidCount(0)
      return
    }
    try {
      const [partly, unpaid] = await Promise.all([
        fetchAnalyticsInvoiceCount(tenantSlug, {
          ...detailQueryBase,
          status: 'PARTIALLY_PAID',
        }),
        fetchAnalyticsInvoiceCount(tenantSlug, {
          ...detailQueryBase,
          status: 'UNPAID',
        }),
      ])
      setPartlyCount(partly)
      setUnpaidCount(unpaid)
    } catch (err) {
      // Keep KPI fallbacks; don't hard-zero if monthly summary already has counts.
      setExportError(apiErrorMessage(err, 'Could not load unpaid / partly paid counts.'))
    }
  }, [tenantSlug, detailQueryBase])

  const loadDetails = useCallback(async () => {
    if (!tenantSlug || !detailsOpen) return
    setDetailLoading(true)
    setDetailError('')
    try {
      const res = await fetchAnalyticsInvoices(tenantSlug, {
        ...detailQueryBase,
        status: detailStatus,
        page: detailPage,
        pageSize: 20,
        ordering: '-issue_date',
      })
      setDetailRows(res.results)
      setDetailCount(res.count)
      setDetailTotalPages(Math.max(1, res.totalPages || 1))
    } catch (err) {
      setDetailRows([])
      setDetailCount(0)
      setDetailError(apiErrorMessage(err, 'Could not load invoice details.'))
    } finally {
      setDetailLoading(false)
    }
  }, [tenantSlug, detailsOpen, detailQueryBase, detailStatus, detailPage])

  useEffect(() => {
    loadMonthly()
  }, [loadMonthly])

  useEffect(() => {
    if (tab !== 'daily') return
    loadDaily()
  }, [tab, loadDaily])

  useEffect(() => {
    if (tab !== 'modes') return
    loadModes()
  }, [tab, loadModes])

  useEffect(() => {
    setShowAllMonths(true)
    setDetailsOpen(false)
  }, [selectedYear, yearType])

  useEffect(() => {
    if (tab !== 'monthly') return
    loadDetailCounts()
  }, [tab, loadDetailCounts])

  useEffect(() => {
    loadDetails()
  }, [loadDetails])

  useEffect(() => {
    setDetailPage(1)
  }, [detailStatus, detailLocation, showAllMonths, selectedMonth, apiYear, yearType])

  const visibleRows = showAllMonths ? rows : rows.filter((r) => r.month === selectedMonth)
  const selectedRow = rows.find((r) => r.month === selectedMonth) || null

  const kpiSource = useMemo(() => {
    const sumRows = (pick) => rows.reduce((s, r) => s + (Number(pick(r)) || 0), 0)
    if (showAllMonths) {
      const fromRows = {
        bookingsStarting: sumRows((r) => r.bookingsStarting),
        bookingsEnding: sumRows((r) => r.bookingsEnding),
        partiallyPaid: sumRows((r) => r.partiallyPaidInvoices),
        unpaid: sumRows((r) => r.unpaidInvoices),
        invoiceValue: sumRows((r) => r.invoiceValue),
        amtCollected: sumRows((r) => r.amtCollected),
        balance: sumRows((r) =>
          r.balance != null ? r.balance : r.invoiceValue - r.amtCollected,
        ),
      }
      if (!summary && !rows.length) return null
      return {
        bookingsStarting: summary?.totalBookingsStarting || fromRows.bookingsStarting,
        bookingsEnding: summary?.totalBookingsEnding || fromRows.bookingsEnding,
        partiallyPaid: summary?.totalPartiallyPaidInvoices || fromRows.partiallyPaid,
        unpaid: summary?.totalUnpaidInvoices || fromRows.unpaid,
        invoiceValue: summary?.totalInvoiceValue || fromRows.invoiceValue,
        amtCollected: summary?.totalAmtCollected || fromRows.amtCollected,
        balance: summary?.totalBalance ?? fromRows.balance,
      }
    }
    if (selectedRow) {
      return {
        bookingsStarting: selectedRow.bookingsStarting,
        bookingsEnding: selectedRow.bookingsEnding,
        partiallyPaid: selectedRow.partiallyPaidInvoices,
        unpaid: selectedRow.unpaidInvoices,
        invoiceValue: selectedRow.invoiceValue,
        amtCollected: selectedRow.amtCollected,
        balance:
          selectedRow.balance != null
            ? selectedRow.balance
            : selectedRow.invoiceValue - selectedRow.amtCollected,
      }
    }
    return null
  }, [showAllMonths, summary, selectedRow, rows])

  const collectionShare =
    kpiSource && kpiSource.invoiceValue > 0
      ? (kpiSource.amtCollected / kpiSource.invoiceValue) * 100
      : null
  const balanceVal = kpiSource?.balance ?? 0
  const avgBooking =
    kpiSource && kpiSource.bookingsStarting > 0
      ? kpiSource.invoiceValue / kpiSource.bookingsStarting
      : null

  const calendar = useMemo(() => {
    if (!selectedParsed) return { startDay: 0, days: 30 }
    const first = new Date(selectedParsed.year, selectedParsed.month - 1, 1)
    return {
      startDay: first.getDay(),
      days: new Date(selectedParsed.year, selectedParsed.month, 0).getDate(),
    }
  }, [selectedParsed])

  const modeSplit = Array.isArray(modes?.mode_split) ? modes.mode_split : []
  const modeTrend = Array.isArray(modes?.monthly_trend) ? modes.monthly_trend : []
  const cards = modes?.summary_cards || {}

  const modeMethods = useMemo(() => {
    const keys = new Set(Object.keys(METHOD_META))
    modeTrend.forEach((tr) => {
      Object.keys(tr.methods || {}).forEach((k) => keys.add(String(k).toUpperCase()))
    })
    modeSplit.forEach((m) => keys.add(String(m.method || '').toUpperCase()))
    return [...keys].filter(Boolean)
  }, [modeTrend, modeSplit])

  const monthlyCellRaw = (colId, r) => {
    switch (colId) {
      case 'month':
        return r.month
      case 'bookings_executed':
        return r.bookingsStarting
      case 'bookings_ended':
        return r.bookingsEnding
      case 'no_invoices':
        return r.totalInvoices
      case 'paid_invoices':
        return r.paidInvoices
      case 'partially_paid_invoices':
        return r.partiallyPaidInvoices
      case 'pending':
        return r.unpaidInvoices
      case 'unmapped_count':
        return r.unmappedCount
      case 'unmapped_amount':
        return r.unmappedAmount
      case 'invoice_value':
        return r.invoiceValue
      case 'amt_collected':
        return r.amtCollected
      case 'balance':
        return r.balance ?? r.invoiceValue - r.amtCollected
      case 'collection_pct':
        return r.collectionPct ?? ''
      default:
        return ''
    }
  }

  const renderMonthlyCell = (colId, r) => {
    const raw = monthlyCellRaw(colId, r)
    if (colId === 'month') {
      return (
        <td key={colId} className="px-3 py-2.5 font-medium text-stone-900">
          {r.month}
        </td>
      )
    }
    if (
      ['invoice_value', 'amt_collected', 'balance', 'unmapped_amount'].includes(colId)
    ) {
      return (
        <td key={colId} className="px-3 py-2.5 tabular-nums">
          {money(raw)}
        </td>
      )
    }
    if (colId === 'collection_pct') {
      return (
        <td key={colId} className="px-3 py-2.5">
          {pct(raw)}
        </td>
      )
    }
    return (
      <td key={colId} className="px-3 py-2.5 tabular-nums">
        {raw}
      </td>
    )
  }

  const detailCellRaw = (colId, row) => {
    if (colId === 'total' || colId === 'paid' || colId === 'due') return row[colId]
    if (colId === 'status') return paymentStatusLabel(row.status)
    return row[colId] ?? ''
  }

  const exportMonthlyExcel = () => {
    if (!visibleRows.length || !visibleColumns.length) return
    downloadExcelTable(
      `payment-master-monthly-${stamp()}`,
      visibleColumns.map((c) => c.label),
      visibleRows.map((r) => visibleColumns.map((c) => monthlyCellRaw(c.id, r))),
    )
  }

  const exportMonthlyPdf = () => {
    try {
      const head = visibleColumns.map((c) => `<th>${c.label}</th>`).join('')
      const body = visibleRows
        .map(
          (r) =>
            `<tr>${visibleColumns
              .map((c) => {
                const v = monthlyCellRaw(c.id, r)
                const show =
                  ['invoice_value', 'amt_collected', 'balance', 'unmapped_amount'].includes(c.id)
                    ? money(v)
                    : c.id === 'collection_pct'
                      ? pct(v)
                      : String(v ?? '—')
                return `<td>${show}</td>`
              })
              .join('')}</tr>`,
        )
        .join('')
      printHtml(`Payment Master · Monthly · ${yearLabel}`, `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`)
    } catch (err) {
      setExportError(err?.message || 'Could not export PDF.')
    }
  }

  const exportDailyExcel = () => {
    if (!selectedParsed) return
    const days = Array.from({ length: calendar.days }, (_, i) => i + 1)
    downloadExcelTable(
      `payment-master-daily-${stamp()}`,
      ['Day', 'Amount'],
      days.map((d) => [d, dailyByDay[d] ?? 0]),
    )
  }

  const exportDailyPdf = () => {
    try {
      const cells = []
      for (let i = 0; i < calendar.startDay; i += 1) cells.push('<div class="cell"></div>')
      for (let d = 1; d <= calendar.days; d += 1) {
        const amount = dailyByDay[d]
        const pos = Number(amount) > 0
        cells.push(
          `<div class="cell${pos ? ' pos' : ''}"><div>${d}</div><div>${amount == null ? '—' : money(amount)}</div></div>`,
        )
      }
      printHtml(
        `Payment Master · Daily · ${selectedMonth || yearLabel}`,
        `<div class="cal">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cell"><b>${d}</b></div>`).join('')}${cells.join('')}</div>`,
      )
    } catch (err) {
      setExportError(err?.message || 'Could not export PDF.')
    }
  }

  const exportModesExcel = () => {
    const splitRows = modeSplit.map((m) => [
      METHOD_META[String(m.method || '').toUpperCase()]?.label || m.method,
      m.amount,
      m.pct,
    ])
    const trendHead = ['Month', ...modeMethods.map((k) => METHOD_META[k]?.label || k), 'Total']
    const trendRows = modeTrend.map((tr) => [
      tr.month,
      ...modeMethods.map((k) => tr.methods?.[k] ?? tr.methods?.[k.toLowerCase()] ?? 0),
      tr.total,
    ])
    downloadExcelTable(`payment-master-modes-${stamp()}`, ['Mode', 'Amount', 'Share %'], splitRows)
    if (trendRows.length) {
      downloadExcelTable(`payment-master-modes-trend-${stamp()}`, trendHead, trendRows)
    }
  }

  const exportModesPdf = () => {
    try {
      const split = `<h2>Mode split</h2><table><thead><tr><th>Mode</th><th>Amount</th><th>Share</th></tr></thead><tbody>${modeSplit
        .map(
          (m) =>
            `<tr><td>${METHOD_META[String(m.method || '').toUpperCase()]?.label || m.method}</td><td>${money(m.amount)}</td><td>${pct(m.pct)}</td></tr>`,
        )
        .join('')}</tbody></table>`
      const head = ['Month', ...modeMethods.map((k) => METHOD_META[k]?.label || k), 'Total']
        .map((h) => `<th>${h}</th>`)
        .join('')
      const body = modeTrend
        .map(
          (tr) =>
            `<tr><td>${tr.month || '—'}</td>${modeMethods
              .map((k) => `<td>${money(tr.methods?.[k] ?? tr.methods?.[k.toLowerCase()] ?? 0)}</td>`)
              .join('')}<td>${money(tr.total)}</td></tr>`,
        )
        .join('')
      printHtml(
        `Payment Master · Modes · ${yearLabel}`,
        `${split}<h2>Month-wise trend</h2><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`,
      )
    } catch (err) {
      setExportError(err?.message || 'Could not export PDF.')
    }
  }

  const exportDetailsExcel = () => {
    if (!detailRows.length || !detailVisibleColumns.length) return
    downloadExcelTable(
      `payment-master-details-${stamp()}`,
      detailVisibleColumns.map((c) => c.label),
      detailRows.map((r) =>
        detailVisibleColumns.map((c) => {
          const v = detailCellRaw(c.id, r)
          if (['total', 'paid', 'due'].includes(c.id)) return v
          return v
        }),
      ),
    )
  }

  const exportDetailsPdf = () => {
    try {
      const head = detailVisibleColumns.map((c) => `<th>${c.label}</th>`).join('')
      const body = detailRows
        .map(
          (r) =>
            `<tr>${detailVisibleColumns
              .map((c) => {
                const v = detailCellRaw(c.id, r)
                const show = ['total', 'paid', 'due'].includes(c.id) ? money(v) : String(v ?? '—')
                return `<td>${show}</td>`
              })
              .join('')}</tr>`,
        )
        .join('')
      printHtml(
        `Payment Master · Details · ${paymentStatusLabel(detailStatus)}`,
        `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`,
      )
    } catch (err) {
      setExportError(err?.message || 'Could not export PDF.')
    }
  }

  const partlyDisplay = Math.max(partlyCount, kpiSource?.partiallyPaid || 0)
  const unpaidDisplay = Math.max(unpaidCount, kpiSource?.unpaid || 0)
  const selectedDetailCount =
    detailStatus === 'PARTIALLY_PAID' ? partlyDisplay : unpaidDisplay

  const refreshActive = () => {
    if (tab === 'monthly') loadMonthly()
    else if (tab === 'daily') loadDaily()
    else loadModes()
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Analytics"
        title="Payment Master"
        description={`Collection breakdowns for ${access.tenant?.name || 'your organization'}.`}
      />

      {!tenantSlug ? (
        <StatusBanner type="warning" message="Select a tenant to load payment analytics." />
      ) : null}
      {exportError ? <StatusBanner type="error" message={exportError} /> : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <p className={labelClass}>Year type</p>
            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5">
              {['CY', 'FY'].map((yt) => (
                <button
                  key={yt}
                  type="button"
                  className={`rounded-md px-3 py-1.5 text-sm font-semibold ${
                    yearType === yt ? 'bg-ink text-white' : 'text-stone-600 hover:bg-stone-50'
                  }`}
                  onClick={() => setYearType(yt)}
                >
                  {yt}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="pm-year">
              Year
            </label>
            <select
              id="pm-year"
              className={`${fieldClass} w-auto`}
              value={year}
              onChange={(e) => setYear(e.target.value)}
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {yearType === 'FY' ? `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}` : y}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className={btnSecondary} onClick={refreshActive} disabled={!tenantSlug}>
            <FiRefreshCw className="h-4 w-4" />
            Refresh
          </button>
          {tab === 'monthly' ? (
            <>
              <ColumnChooser
                columns={MONTHLY_COLUMNS}
                visibleIds={visibleIds}
                onToggle={(id) => {
                  if (id === 'month') return
                  toggleColumn(id, { minVisible: 2 })
                }}
                onShowAll={showAll}
                onShowDefault={showDefault}
              />
              <button
                type="button"
                className={btnSecondary}
                onClick={exportMonthlyPdf}
                disabled={!visibleRows.length}
              >
                PDF
              </button>
              <button
                type="button"
                className={btnPrimary}
                onClick={exportMonthlyExcel}
                disabled={!visibleRows.length}
              >
                <FiDownload className="h-4 w-4" />
                Excel
              </button>
            </>
          ) : null}
          {tab === 'daily' ? (
            <>
              <button type="button" className={btnSecondary} onClick={exportDailyPdf} disabled={!selectedParsed}>
                PDF
              </button>
              <button type="button" className={btnPrimary} onClick={exportDailyExcel} disabled={!selectedParsed}>
                <FiDownload className="h-4 w-4" />
                Excel
              </button>
            </>
          ) : null}
          {tab === 'modes' ? (
            <>
              <button
                type="button"
                className={btnSecondary}
                onClick={exportModesPdf}
                disabled={!modeSplit.length && !modeTrend.length}
              >
                PDF
              </button>
              <button
                type="button"
                className={btnPrimary}
                onClick={exportModesExcel}
                disabled={!modeSplit.length && !modeTrend.length}
              >
                <FiDownload className="h-4 w-4" />
                Excel
              </button>
            </>
          ) : null}
        </div>
        <p className="text-sm text-stone-500">{yearLabel}</p>
      </div>

      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-white p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              tab === t.id ? 'bg-brand-500 text-white' : 'text-stone-600 hover:bg-stone-50'
            }`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {rows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${btnGhost} ${showAllMonths ? 'border-brand-300 bg-brand-50 text-brand-800' : ''}`}
            onClick={() => setShowAllMonths(true)}
          >
            Show all months
          </button>
          {rows.map((r) => (
            <button
              key={r.month}
              type="button"
              className={`${btnGhost} ${
                !showAllMonths && selectedMonth === r.month
                  ? 'border-brand-300 bg-brand-50 text-brand-800'
                  : ''
              }`}
              onClick={() => {
                setShowAllMonths(false)
                setSelectedMonth(r.month)
              }}
            >
              {r.month}
            </button>
          ))}
          {!showAllMonths ? (
            <button type="button" className={btnGhost} onClick={() => setShowAllMonths(true)}>
              Selected month only · off
            </button>
          ) : null}
        </div>
      ) : null}

      {tab === 'monthly' ? (
        <>
          {kpiSource ? (
            <div className="flex flex-wrap gap-2">
              <KpiCard label="Booking initiated" value={kpiSource.bookingsStarting} accent="blue" />
              <KpiCard label="Booking ended" value={kpiSource.bookingsEnding} accent="blue" />
              <KpiCard label="Partially paid" value={kpiSource.partiallyPaid} accent="amber" />
              <KpiCard label="Unpaid invoices" value={kpiSource.unpaid} accent="red" />
              <KpiCard label="Total Invoice Amount" value={money(kpiSource.invoiceValue)} />
              <KpiCard
                label="Amt Collected"
                value={money(kpiSource.amtCollected)}
                sub={collectionShare != null ? pct(collectionShare) : undefined}
                accent="green"
              />
              <KpiCard
                label="Balance"
                value={money(balanceVal)}
                sub={balanceVal > 0 ? 'Shortfall' : balanceVal < 0 ? 'Surplus' : undefined}
                accent={balanceVal > 0 ? 'red' : 'green'}
              />
              <KpiCard label="Avg / Booking" value={money(avgBooking)} accent="amber" />
            </div>
          ) : null}

          {monthlyError ? <ErrorState message={monthlyError} onRetry={loadMonthly} /> : null}
          {monthlyLoading ? <LoadingState label="Loading month-wise performance…" /> : null}
          {!monthlyLoading && !monthlyError && tenantSlug ? (
            visibleRows.length === 0 ? (
              <EmptyState title="No performance data" hint="Try another year or refresh." />
            ) : (
              <div className={tableWrapClass}>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className={tableHeadClass}>
                      <tr>
                        {visibleColumns.map((col) => (
                          <DraggableTh key={col.id} id={col.id} onReorder={moveColumn}>
                            {col.label}
                          </DraggableTh>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((r) => (
                        <tr
                          key={r.month}
                          className={`cursor-pointer border-t border-stone-100 hover:bg-stone-50/80 ${
                            selectedMonth === r.month ? 'bg-brand-50/40' : ''
                          }`}
                          onClick={() => {
                            setShowAllMonths(false)
                            setSelectedMonth(r.month)
                          }}
                        >
                          {visibleColumns.map((col) => renderMonthlyCell(col.id, r))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-end gap-3 border-t border-stone-100 px-4 py-3">
                  <div>
                    <label className={labelClass} htmlFor="pm-detail-status">
                      Status
                    </label>
                    <select
                      id="pm-detail-status"
                      className={`${fieldClass} w-auto min-w-[160px]`}
                      value={detailStatus}
                      onChange={(e) => setDetailStatus(e.target.value)}
                    >
                      <option value="PARTIALLY_PAID">Partly paid ({partlyDisplay})</option>
                      <option value="UNPAID">Unpaid ({unpaidDisplay})</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="pm-detail-loc">
                      Booking location
                    </label>
                    <select
                      id="pm-detail-loc"
                      className={`${fieldClass} w-auto`}
                      value={detailLocation}
                      onChange={(e) => setDetailLocation(e.target.value)}
                    >
                      <option value="">All</option>
                      <option value="IN_HOUSE">In House</option>
                      <option value="CLIENT_SIDE">Client Side</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={!tenantSlug}
                    title={
                      selectedDetailCount <= 0
                        ? 'No invoices for this status in the current filters'
                        : undefined
                    }
                    onClick={() => setDetailsOpen(true)}
                  >
                    Details{selectedDetailCount > 0 ? ` (${selectedDetailCount})` : ''}
                  </button>
                  {detailsOpen ? (
                    <button type="button" className={btnSecondary} onClick={() => setDetailsOpen(false)}>
                      <FiX className="h-4 w-4" />
                      Close
                    </button>
                  ) : null}
                </div>
              </div>
            )
          ) : null}

          {detailsOpen ? (
            <Panel className="p-0 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
                <p className="text-sm font-semibold text-stone-900">
                  Invoice details · {paymentStatusLabel(detailStatus)} · {detailCount}
                </p>
                <div className="flex flex-wrap gap-2">
                  <ColumnChooser
                    columns={DETAILS_COLUMNS}
                    visibleIds={detailVisibleIds}
                    onToggle={(id) => toggleDetailCol(id, { minVisible: 2 })}
                    onShowAll={showAllDetailCols}
                    onShowDefault={showDefaultDetailCols}
                  />
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={exportDetailsPdf}
                    disabled={!detailRows.length}
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    className={btnPrimary}
                    onClick={exportDetailsExcel}
                    disabled={!detailRows.length}
                  >
                    <FiDownload className="h-4 w-4" />
                    Excel
                  </button>
                </div>
              </div>
              {detailError ? (
                <div className="p-4">
                  <ErrorState message={detailError} onRetry={loadDetails} />
                </div>
              ) : null}
              {detailLoading ? (
                <div className="flex items-center gap-2 p-8 text-sm text-stone-500">
                  <FiLoader className="h-4 w-4 animate-spin" /> Loading invoices…
                </div>
              ) : detailRows.length === 0 ? (
                <div className="p-4">
                  <EmptyState title="No invoices" hint="Try another status or location." />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className={tableHeadClass}>
                      <tr>
                        {detailVisibleColumns.map((col) => (
                          <DraggableTh key={col.id} id={col.id} onReorder={moveDetailCol}>
                            {col.label}
                          </DraggableTh>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {detailRows.map((r) => (
                        <tr key={r.id || `${r.billNo}-${r.patient}`} className="border-t border-stone-100">
                          {detailVisibleColumns.map((col) => {
                            const v = detailCellRaw(col.id, r)
                            return (
                              <td key={col.id} className="px-3 py-2.5">
                                {['total', 'paid', 'due'].includes(col.id) ? money(v) : String(v ?? '—')}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-4 py-3">
                <p className="text-xs text-stone-500">
                  Page {detailPage} / {detailTotalPages} · {detailCount} invoices
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={detailPage <= 1 || detailLoading}
                    onClick={() => setDetailPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={detailPage >= detailTotalPages || detailLoading}
                    onClick={() => setDetailPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            </Panel>
          ) : null}
        </>
      ) : null}

      {tab === 'daily' ? (
        <Panel className="p-0 overflow-hidden">
          <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
            <p className="text-sm font-semibold text-stone-900">
              Daily collection · {selectedMonth || 'Select a month'}
            </p>
            <button type="button" className={btnGhost} onClick={loadDaily} disabled={dailyLoading}>
              {dailyLoading ? <FiLoader className="h-4 w-4 animate-spin" /> : <FiRefreshCw className="h-4 w-4" />}
              Retry
            </button>
          </div>
          {dailyError ? (
            <div className="p-4">
              <StatusBanner type="error" message={dailyError} />
            </div>
          ) : null}
          {dailyLoading ? (
            <div className="flex items-center gap-2 p-8 text-sm text-stone-500">
              <FiLoader className="h-4 w-4 animate-spin" /> Loading daily collection…
            </div>
          ) : (
            <div className="p-4">
              <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: calendar.startDay }).map((_, i) => (
                  <div key={`e-${i}`} />
                ))}
                {Array.from({ length: calendar.days }, (_, i) => i + 1).map((day) => {
                  const amount = dailyByDay[day]
                  const positive = Number(amount) > 0
                  return (
                    <div
                      key={day}
                      className={`rounded-lg border px-1 py-2 text-center ${
                        positive ? 'border-blue-200 bg-blue-50' : 'border-stone-100 bg-stone-50'
                      }`}
                    >
                      <div className="text-xs font-semibold text-stone-700">{day}</div>
                      <div className="mt-1 text-[11px] tabular-nums text-stone-600">
                        {amount == null ? '·' : money(amount)}
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-stone-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded border border-blue-200 bg-blue-50" /> Has collection
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded border border-stone-100 bg-stone-50" /> No data
                </span>
              </div>
            </div>
          )}
        </Panel>
      ) : null}

      {tab === 'modes' ? (
        <>
          {modesError ? <ErrorState message={modesError} onRetry={loadModes} /> : null}
          {modesLoading ? <LoadingState label="Loading payment modes…" /> : null}
          {!modesLoading && !modesError ? (
            <>
              <div className="flex flex-wrap gap-2">
                <KpiCard
                  label="Digital"
                  value={money(cards.digital_payments?.amount)}
                  sub={pct(cards.digital_payments?.pct_of_total)}
                  accent="blue"
                />
                <KpiCard
                  label="Cash"
                  value={money(cards.cash_payments?.amount)}
                  sub={pct(cards.cash_payments?.pct_of_total)}
                  accent="amber"
                />
                <KpiCard
                  label="Cheque"
                  value={money(cards.cheque_payments?.amount)}
                  sub={pct(cards.cheque_payments?.pct_of_total)}
                  accent="red"
                />
                <KpiCard
                  label="Total Collected"
                  value={money(cards.total_collected?.amount)}
                  sub={cards.total_collected?.period}
                  accent="green"
                />
              </div>

              {!modeSplit.length && !modeTrend.length ? (
                <EmptyState title="No payment mode data" hint="Try another period." />
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  <Panel className="p-4">
                    <p className="mb-3 text-sm font-semibold text-stone-900">Payment mode split</p>
                    <div className="space-y-3">
                      {modeSplit.map((m) => {
                        const key = String(m.method || '').toUpperCase()
                        const meta = METHOD_META[key] || { label: m.method, color: '#78716c' }
                        const share = Number(m.pct) || 0
                        return (
                          <div key={key || meta.label}>
                            <div className="mb-1 flex items-center justify-between text-sm">
                              <span className="font-medium text-stone-800">{meta.label}</span>
                              <span className="tabular-nums text-stone-600">
                                {money(m.amount)} · {pct(m.pct)}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-stone-100">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${Math.min(100, Math.max(0, share))}%`,
                                  backgroundColor: meta.color,
                                }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </Panel>

                  <div className={tableWrapClass}>
                    <div className="border-b border-stone-100 px-4 py-3 text-sm font-semibold">
                      Month-wise mode trend
                    </div>
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-left text-sm">
                        <thead className={tableHeadClass}>
                          <tr>
                            <th className="px-3 py-2.5">Month</th>
                            {modeMethods.map((k) => (
                              <th key={k} className="px-3 py-2.5">
                                {METHOD_META[k]?.label || k}
                              </th>
                            ))}
                            <th className="px-3 py-2.5">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {modeTrend.map((tr) => (
                            <tr key={tr.month} className="border-t border-stone-100">
                              <td className="px-3 py-2.5 font-medium">{tr.month || '—'}</td>
                              {modeMethods.map((k) => (
                                <td key={k} className="px-3 py-2.5 tabular-nums">
                                  {money(tr.methods?.[k] ?? tr.methods?.[k.toLowerCase()] ?? 0)}
                                </td>
                              ))}
                              <td className="px-3 py-2.5 tabular-nums">{money(tr.total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

export default PaymentMasterPage
