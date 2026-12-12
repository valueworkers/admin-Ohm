import api from './axiosClient'

const tenantOpts = (tenantSlug) => {
  const slug = String(tenantSlug || '').trim()
  if (!slug) throw new Error('Select a tenant first so X-Tenant can be sent.')
  return { xTenant: slug }
}

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'all'),
  )

const unwrap = (data) => data?.data || data

const asList = (data) => {
  const raw = unwrap(data)
  if (Array.isArray(raw?.results)) return { meta: raw, results: raw.results }
  if (Array.isArray(raw?.data?.results)) return { meta: raw.data, results: raw.data.results }
  if (Array.isArray(raw)) return { meta: { count: raw.length }, results: raw }
  if (Array.isArray(data?.results)) return { meta: data, results: data.results }
  return { meta: raw || {}, results: [] }
}

const num = (v) => {
  if (v == null || v === '') return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_ABBREV = Object.fromEntries(MONTH_SHORT.map((m, i) => [m, i]))

export const monthKeyToYearMonth = (raw) => {
  const s = String(raw ?? '').trim()
  if (!s) return null
  let m = /^([A-Za-z]{3})'(\d{4})$/.exec(s)
  if (m && MONTH_ABBREV[m[1]] !== undefined) return { year: +m[2], month: MONTH_ABBREV[m[1]] + 1 }
  m = /^([A-Za-z]{3})-(\d{4})$/.exec(s)
  if (m && MONTH_ABBREV[m[1]] !== undefined) return { year: +m[2], month: MONTH_ABBREV[m[1]] + 1 }
  m = /^([A-Za-z]{3})\s+(\d{4})$/.exec(s)
  if (m && MONTH_ABBREV[m[1]] !== undefined) return { year: +m[2], month: MONTH_ABBREV[m[1]] + 1 }
  m = /^(\d{4})-(\d{2})$/.exec(s)
  if (m) return { year: +m[1], month: +m[2] }
  return null
}

export const normalizeMonthLabel = (monthRaw) => {
  const parsed = monthKeyToYearMonth(monthRaw)
  if (parsed) return `${MONTH_SHORT[parsed.month - 1]}'${parsed.year}`
  return String(monthRaw ?? '').trim() || '—'
}

export const normalizeMonthlyRow = (row = {}, year) => {
  const gen = num(row.generated_invoices)
  const notGen = num(row.not_generated_invoices)
  const hasSplit = row.generated_invoices != null || row.not_generated_invoices != null
  const totalInvoices = hasSplit
    ? gen + notGen
    : num(row.total_invoices ?? row.no_of_invoices ?? row.invoice_count)
  const unpaid = num(row.unpaid_invoices ?? row.pending_invoices)
  return {
    month: normalizeMonthLabel(row.month),
    year,
    bookingsStarting: num(row.bookings_starting ?? row.total_bookings),
    bookingsEnding: num(row.bookings_ending),
    invoiceValue: num(row.invoice_value),
    amtCollected: num(row.amt_collected),
    balance: row.balance == null || row.balance === '' ? null : num(row.balance),
    generatedInvoices: gen,
    notGeneratedInvoices: notGen,
    totalInvoices,
    paidInvoices: num(row.paid_invoices),
    partiallyPaidInvoices: num(row.partially_paid_invoices),
    unpaidInvoices: unpaid,
    unmappedCount: num(row.unmapped_count ?? row.unmapped_payments),
    unmappedAmount: num(row.unmapped_amount),
    collectionPct: row.collection_pct,
    raw: row,
  }
}

export const normalizeMonthlySummary = (summary = {}) => ({
  totalInvoiceValue: num(summary.total_invoice_value),
  totalAmtCollected: num(summary.total_amt_collected),
  totalBalance: num(summary.total_balance),
  totalBookingsStarting: num(summary.total_bookings_starting),
  totalBookingsEnding: num(summary.total_bookings_ending),
  totalGeneratedInvoices: num(summary.total_generated_invoices),
  totalPaidInvoices: num(summary.total_paid_invoices),
  totalPartiallyPaidInvoices: num(summary.total_partially_paid_invoices),
  totalUnpaidInvoices: num(summary.total_unpaid_invoices),
  totalUnmappedCount: num(summary.total_unmapped_count),
  totalUnmappedAmount: num(summary.total_unmapped_amount),
  collectionPct: summary.collection_pct,
})

const apiMonthBucketKey = (year, month) => `${MONTH_SHORT[month - 1]}-${year}`

export const parseDailyCollection = (dailyCollection, year, month) => {
  if (!dailyCollection || typeof dailyCollection !== 'object') return {}
  const preferred = apiMonthBucketKey(year, month)
  let bucket = dailyCollection[preferred]
  if (!bucket) {
    const lower = preferred.toLowerCase()
    const key = Object.keys(dailyCollection).find((k) => k.toLowerCase() === lower)
    if (key) bucket = dailyCollection[key]
  }
  if (!bucket && Object.keys(dailyCollection).length === 1) {
    bucket = dailyCollection[Object.keys(dailyCollection)[0]]
  }
  if (!bucket || typeof bucket !== 'object') return {}
  const out = {}
  Object.entries(bucket).forEach(([dayStr, val]) => {
    const day = parseInt(String(dayStr), 10)
    if (day >= 1 && day <= 31) out[day] = num(val)
  })
  return out
}

const formatDateShort = (v) => {
  if (!v) return '—'
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Flatten analytics invoice list (flat or patient-grouped). */
export const flattenAnalyticsInvoices = (results = []) => {
  const out = []
  for (const item of results || []) {
    if (Array.isArray(item?.invoices)) {
      const groupName = item.patient_name || ''
      const groupId = item.patient_id || item.user_id || ''
      for (const inv of item.invoices) {
        out.push(normalizeAnalyticsInvoice(inv, { patient_name: groupName, patient_id: groupId }))
      }
    } else {
      out.push(normalizeAnalyticsInvoice(item))
    }
  }
  return out
}

export const normalizeAnalyticsInvoice = (row = {}, group = {}) => {
  const booking = row.booking && typeof row.booking === 'object' ? row.booking : null
  const total = num(row.total_amount ?? row.total ?? row.grand_total)
  const paid = num(row.amount_paid ?? row.paid_amount)
  const due = num(
    row.balance_due ??
      row.remaining_amount ??
      row.amount_due ??
      Math.max(0, total - paid),
  )
  const status = String(row.status || '').toUpperCase()
  return {
    id: String(row.id ?? row.invoice_id ?? ''),
    billNo: row.invoice_number || row.bill_no || row.number || (row.id != null ? String(row.id) : '—'),
    patient: row.patient_name || group.patient_name || '—',
    patientId: row.patient_id || group.patient_id || row.patient || '',
    from: formatDateShort(row.period_start || row.start_date || row.issue_date || row.issued_date),
    to: formatDateShort(row.period_end || row.end_date || row.due_date),
    total,
    paid,
    due,
    status,
    booking:
      row.booking_order_id ||
      booking?.order_id ||
      booking?.booking_order_id ||
      row.booking_order ||
      row.order_id ||
      '—',
    venue:
      row.booking_locality ||
      row.booking_venue ||
      booking?.locality ||
      booking?.venue ||
      row.venue_name ||
      row.venue ||
      '—',
    service:
      row.booking_service ||
      booking?.service ||
      row.service_name ||
      row.service ||
      '—',
    pkg:
      row.booking_package ||
      booking?.package ||
      row.package_name ||
      row.package ||
      '—',
    raw: row,
  }
}

export const paymentStatusLabel = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'PARTIALLY_PAID' || s === 'PARTLY_PAID') return 'Partly paid'
  if (s === 'UNPAID') return 'Unpaid'
  if (s === 'PAID' || s === 'FULLY_PAID') return 'Paid'
  return s || '—'
}

/** GET /api/analytics/payment-master/month-wise-performance/ */
export const fetchMonthWisePerformance = async (tenantSlug, { year, yearType = 'CY' } = {}) => {
  const { data } = await api.get('api/analytics/payment-master/month-wise-performance/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({ year, year_type: yearType }),
  })
  const raw = unwrap(data) || {}
  const displayYear = yearType === 'FY' ? Number(year) - 1 : Number(year)
  const rows = Array.isArray(raw.rows) ? raw.rows : Array.isArray(data?.rows) ? data.rows : []
  const summary = raw.summary || data?.summary
  return {
    rows: rows.map((r) => normalizeMonthlyRow(r, displayYear)),
    summary: summary ? normalizeMonthlySummary(summary) : null,
  }
}

/** GET /api/analytics/payment-master/daily-collection/ */
export const fetchDailyCollection = async (
  tenantSlug,
  { year, month, yearType = 'CY' } = {},
) => {
  const y = Number(year)
  const m = Number(month)
  const date = `${y}-${String(m).padStart(2, '0')}-01`
  const { data } = await api.get('api/analytics/payment-master/daily-collection/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({ year: y, month: m, date, year_type: yearType }),
  })
  const raw = unwrap(data) || {}
  return parseDailyCollection(raw.daily_collection ?? data?.daily_collection, y, m)
}

/** GET /api/analytics/payment-master/payment-mode-analytics/ */
export const fetchPaymentModeAnalytics = async (tenantSlug, params = {}) => {
  const query = {
    year: params.year,
    year_type: params.yearType,
    month: params.month,
  }
  if (params.startDate) query.start_date = params.startDate
  if (params.endDate) query.end_date = params.endDate

  const { data } = await api.get('api/analytics/payment-master/payment-mode-analytics/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams(query),
  })
  return unwrap(data) || data
}

/**
 * GET /api/analytics/invoices/
 * status required: UNPAID | PARTIALLY_PAID (UI constraint)
 */
export const fetchAnalyticsInvoices = async (
  tenantSlug,
  {
    status,
    page = 1,
    pageSize = 20,
    ordering = '-issue_date',
    year,
    month,
    yearType,
    patient,
    bookingType,
  } = {},
) => {
  const { data } = await api.get('api/analytics/invoices/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      status,
      page,
      page_size: pageSize,
      ordering,
      year,
      month,
      year_type: yearType,
      patient,
      secondary_order__primary_order__booking_type: bookingType,
    }),
  })
  const { meta, results } = asList(data)
  const count = Number(meta?.count ?? results.length) || 0
  const size = Number(meta?.page_size ?? pageSize) || pageSize
  return {
    count,
    next: meta?.next ?? null,
    previous: meta?.previous ?? null,
    currentPage: Number(meta?.current_page ?? page) || page,
    totalPages:
      Number(meta?.total_pages) ||
      Math.max(1, Math.ceil(count / size) || 1),
    pageSize: size,
    results: flattenAnalyticsInvoices(results),
  }
}

/** Count-only helper (page_size=1) for status chips. */
export const fetchAnalyticsInvoiceCount = async (tenantSlug, params = {}) => {
  const res = await fetchAnalyticsInvoices(tenantSlug, { ...params, page: 1, pageSize: 1 })
  return res.count
}
