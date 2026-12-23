import api from './axiosClient'
import { normalizeUom } from '../features/billing/gstLines'
import { fetchPatientsDropdown, normalizePatient } from './patients'

export { normalizePatient, patientFullName as patientDisplayName } from './patients'

const asList = (data) => {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.results)) return data.results
  if (Array.isArray(data?.data?.results)) return data.data.results
  if (Array.isArray(data?.data)) return data.data
  return []
}

const unwrap = (data) => data?.data || data

const tenantOpts = (tenantSlug) => {
  const slug = String(tenantSlug || '').trim()
  if (!slug) throw new Error('Select a tenant first so X-Tenant can be sent.')
  return { xTenant: slug }
}

const requireId = (id, label) => {
  const v = String(id ?? '').trim()
  if (!v) throw new Error(`${label} id is required.`)
  return v
}

const money2 = (value, fallback = 0) => {
  const n = Number(value)
  return (Number.isFinite(n) ? n : fallback).toFixed(2)
}

const num = (value) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

const idOf = (value) =>
  value != null && typeof value === 'object' ? String(value.id ?? '') : String(value ?? '')

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'all'),
  )

const listResult = (data, normalize) => {
  const results = asList(data).map(normalize)
  return { count: Number(data?.count) || results.length, results }
}

/**
 * Billing invoices list may be:
 * 1) Flat: results[] = { id, invoice_number, booking, payments[] }
 * 2) Grouped: results[] = { patient_id, patient_name, invoices[] }
 * Flatten to invoice rows and stamp patient fields from the group/payment.
 */
const flattenInvoiceResults = (data) => {
  const raw = asList(data)
  const out = []
  for (const result of raw) {
    if (!result || typeof result !== 'object') continue
    if (Array.isArray(result.invoices)) {
      for (const invoice of result.invoices) {
        if (!invoice || typeof invoice !== 'object') continue
        out.push({
          ...invoice,
          user_id: result.user_id ?? invoice.user_id,
          user_name: result.user_name ?? invoice.user_name,
          patient_id: result.patient_id ?? invoice.patient_id,
          patient_name: result.patient_name ?? invoice.patient_name,
          patient_phone:
            result.patient_phone ??
            result.patient_phone_number ??
            invoice.patient_phone ??
            invoice.patient_phone_number,
          patient_registration_date:
            result.patient_registration_date ?? invoice.patient_registration_date,
          registration_date:
            result.patient_registration_date ??
            result.registration_date ??
            invoice.registration_date,
          total_invoice_amount:
            invoice.total_invoice_amount ??
            invoice.total_amount ??
            result.total_invoice_amount,
          total_paid: invoice.total_paid ?? invoice.paid_amount ?? result.total_paid,
          total_balance:
            invoice.total_balance ?? invoice.remaining_amount ?? result.total_balance,
        })
      }
      continue
    }
    if (result.invoice_number != null || result.id != null) {
      out.push(result)
    }
  }
  return out
}

const parseEmails = (raw) =>
  (Array.isArray(raw) ? raw : String(raw || '').split(/[,;\s]+/))
    .map((e) => String(e || '').trim().toLowerCase())
    .filter(Boolean)

/* ---------- Patients (dropdown) ---------- */

/** GET /api/billing/patients/ — lightweight list for billing selects */
export const fetchBillingPatients = async (tenantSlug, { search } = {}) => {
  const { results } = await fetchPatients(tenantSlug, { search, pageSize: 100 })
  return results.map(normalizePatient)
}

/* ---------- Quotes ---------- */

export const QUOTE_LINE_KINDS = ['service', 'catalog', 'custom', 'manpower']
export const BOOKING_ENTITIES = ['SERVICE', 'VENUE', 'RESOURCE']

const normalizeQuoteLine = (ln = {}, i = 0) => ({
  key: `ln-${ln.id ?? i}-${i}`,
  kind: String(ln.kind || 'service').toLowerCase(),
  item: ln.item || '',
  specification: ln.specification || '',
  hsn_sac: ln.hsn_sac || '',
  uom: normalizeUom(ln.uom),
  qty: ln.qty ?? '1',
  unit_price: ln.unit_price ?? '0',
  discount_percent: ln.discount_percent ?? '0',
  gst_rate: ln.gst_rate ?? '18',
})

export const normalizeBillingQuote = (row = {}) => ({
  ...row,
  id: String(row.id ?? ''),
  number: row.number
    ? `${row.number}${row.revision ? ` R${row.revision}` : ''}`
    : `Quote #${row.id ?? ''}`,
  status: String(row.status || 'draft').toUpperCase(),
  booking_entity: String(row.booking_entity || 'SERVICE').toUpperCase(),
  service: idOf(row.service),
  service_name: row.service_name || row.service?.name || '',
  patient: idOf(row.patient),
  patient_name: row.patient_name || '',
  company: row.company || '',
  attention: row.attention || '',
  address: row.address || '',
  gstin: String(row.gstin || '').toUpperCase(),
  state: row.state || '',
  buyer_email: row.buyer_email || '',
  valid_days: num(row.valid_days) ?? 30,
  freight: row.freight ?? '0',
  packing: row.packing ?? '0',
  charges_gst_rate: row.charges_gst_rate ?? '18',
  notes: row.notes || '',
  total: num(row.total),
  created_at: row.created_at || '',
  lines: Array.isArray(row.lines) ? row.lines.map(normalizeQuoteLine) : [],
})

export const buildBillingQuoteBody = (form = {}) => {
  const body = {
    booking_entity: String(form.booking_entity || 'SERVICE'),
    service: String(form.service || ''),
    company: String(form.company || '').trim(),
    attention: String(form.attention || '').trim(),
    address: String(form.address || '').trim(),
    gstin: String(form.gstin || '').trim().toUpperCase(),
    state: String(form.state || '').trim(),
    buyer_email: String(form.buyer_email || '').trim(),
    valid_days: Math.max(1, Number(form.valid_days) || 30),
    freight: money2(form.freight),
    packing: money2(form.packing),
    charges_gst_rate: money2(form.charges_gst_rate, 18),
    lines: (form.lines || []).map((ln, i) => ({
      position: i + 1,
      kind: ln.kind || 'service',
      item: String(ln.item || '').trim(),
      specification: String(ln.specification || '').trim(),
      hsn_sac: String(ln.hsn_sac || '').trim(),
      uom: normalizeUom(ln.uom),
      qty: money2(ln.qty, 1),
      unit_price: money2(ln.unit_price),
      discount_percent: money2(ln.discount_percent),
      gst_rate: money2(ln.gst_rate, 18),
    })),
    patient: String(form.patient || ''),
  }
  if (form.notes != null) body.notes = String(form.notes).trim()
  return body
}

/** GET /api/billing/quotes/ */
export const fetchBillingQuotes = async (
  tenantSlug,
  { status, search, bookingEntity, company, ordering, page = 1, pageSize = 50 } = {},
) => {
  const { data } = await api.get('api/billing/quotes/', {
    params: cleanParams({
      page,
      page_size: pageSize,
      status: status?.toLowerCase(),
      search,
      booking_entity: bookingEntity,
      company,
      ordering,
    }),
    ...tenantOpts(tenantSlug),
  })
  return listResult(data, normalizeBillingQuote)
}

/** GET /api/billing/quotes/:id/ */
export const fetchBillingQuote = async (tenantSlug, quoteId) => {
  const id = requireId(quoteId, 'Quote')
  const { data } = await api.get(`api/billing/quotes/${id}/`, tenantOpts(tenantSlug))
  return normalizeBillingQuote(unwrap(data))
}

/** POST /api/billing/quotes/ */
export const createBillingQuote = async (tenantSlug, form) => {
  const { data } = await api.post('api/billing/quotes/', buildBillingQuoteBody(form), tenantOpts(tenantSlug))
  return normalizeBillingQuote(unwrap(data))
}

/** PATCH /api/billing/quotes/:id/ — full create-shaped body */
export const updateBillingQuote = async (tenantSlug, quoteId, form) => {
  const id = requireId(quoteId, 'Quote')
  const { data } = await api.patch(
    `api/billing/quotes/${id}/`,
    buildBillingQuoteBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeBillingQuote(unwrap(data))
}

/** DELETE /api/billing/quotes/:id/ */
export const deleteBillingQuote = async (tenantSlug, quoteId) => {
  const id = requireId(quoteId, 'Quote')
  await api.delete(`api/billing/quotes/${id}/`, tenantOpts(tenantSlug))
  return { id }
}

const quoteAction = async (tenantSlug, quoteId, action, body = {}) => {
  const id = requireId(quoteId, 'Quote')
  const { data } = await api.post(`api/billing/quotes/${id}/${action}/`, body, tenantOpts(tenantSlug))
  return unwrap(data)
}

export const sendBillingQuote = (slug, id) => quoteAction(slug, id, 'send')
export const sendBillingQuoteTest = (slug, id, recipients) =>
  quoteAction(slug, id, 'send_test', { recipients: parseEmails(recipients) })
export const reviseBillingQuote = (slug, id) => quoteAction(slug, id, 'revise')
export const recalculateBillingQuote = (slug, id) => quoteAction(slug, id, 'recalculate')
export const convertBillingQuoteToInvoice = (slug, id, issueNow = false) =>
  quoteAction(slug, id, 'convert_to_invoice', { issue_now: Boolean(issueNow) })

/* ---------- Invoices ---------- */

export const INVOICE_TYPE_TAGS = ['STANDARD', 'PROFORMA']
export const INVOICE_LINE_TYPES = ['service', 'product', 'custom']
export const PAYMENT_METHODS = ['UPI', 'CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']

const normalizeInvoiceItem = (it = {}, i = 0) => ({
  key: `it-${it.id ?? i}-${i}`,
  line_type: String(it.line_type || 'service').toLowerCase(),
  description: it.description || '',
  hsn_sac: it.hsn_sac || '',
  quantity: it.quantity ?? '1',
  uom: normalizeUom(it.uom),
  unit_price: it.unit_price ?? '0',
  discount_percent: it.discount_percent ?? '0',
  gst_rate: it.gst_rate ?? '18',
  taxable_amount: it.taxable_amount ?? it.taxable ?? '',
  amount: it.amount ?? it.total ?? it.line_total ?? '',
  date: it.date || it.service_date || '',
})

const bookingAddressText = (address) => {
  if (!address) return ''
  if (typeof address === 'string') return address
  if (typeof address === 'object') {
    return String(address.address || address.line1 || address.full || '').trim()
  }
  return ''
}

export const normalizeBillingInvoice = (row = {}) => {
  const patientObj = row.patient && typeof row.patient === 'object' ? row.patient : null
  const booking = row.booking && typeof row.booking === 'object' ? row.booking : null
  const payments = Array.isArray(row.payments)
    ? row.payments
    : Array.isArray(row.payment_details)
      ? row.payment_details
      : []
  const firstPay = payments.find((p) => p && typeof p === 'object') || null
  const locationType = String(
    booking?.location_type ||
      row.location_type ||
      row.booking_type ||
      row.service_type ||
      '',
  ).toUpperCase()
  const paidDate =
    firstPay?.paid_date ||
    firstPay?.paid_at ||
    row.paid_date ||
    row.last_payment_date ||
    ''
  const patientId =
    row.patient_id ||
    patientObj?.patient_id ||
    patientObj?.id ||
    (typeof row.patient === 'number' || typeof row.patient === 'string'
      ? row.patient
      : '') ||
    firstPay?.patient ||
    ''
  const patientName =
    row.patient_name ||
    patientObj?.name ||
    firstPay?.patient_name ||
    ''
  const phone =
    row.phone ||
    row.patient_phone_number ||
    row.patient_phone ||
    patientObj?.phone_number ||
    patientObj?.phone ||
    patientObj?.mobile ||
    firstPay?.patient_phone_number ||
    firstPay?.patient_phone ||
    ''
  const total =
    num(row.total) ??
    num(row.total_amount) ??
    num(row.total_invoice_amount) ??
    num(row.grand_total) ??
    num(row.invoice_amount)
  const amountPaid =
    num(row.amount_paid) ?? num(row.paid_amount) ?? num(row.total_paid) ?? 0
  const balanceDue =
    num(row.balance_due) ??
    num(row.remaining_amount) ??
    num(row.total_balance) ??
    num(row.amount_due) ??
    (total != null ? total - amountPaid : null)
  return {
    ...row,
    id: String(row.id ?? row.invoice_number ?? ''),
    number: row.number || row.invoice_number || (row.id != null ? `Invoice #${row.id}` : ''),
    invoice_number: row.invoice_number || row.number || '',
    status: String(row.status || 'DRAFT').toUpperCase(),
    invoice_type_tag: String(row.invoice_type_tag || 'STANDARD').toUpperCase(),
    booking_entity: String(row.booking_entity || 'SERVICE').toUpperCase(),
    service: idOf(row.service),
    service_name:
      booking?.service ||
      row.service_name ||
      (row.service && typeof row.service === 'object' ? row.service.name : '') ||
      '',
    package_name: booking?.package || row.package_name || '',
    venue_name:
      booking?.venue ||
      row.venue_name ||
      row.venue ||
      bookingAddressText(booking?.address) ||
      '',
    locality: booking?.locality || row.locality || '',
    location: booking?.location || bookingAddressText(booking?.address) || row.location || '',
    location_type: locationType,
    booking_order:
      booking?.order_id || row.booking_order || row.order_id || row.primary_order || '',
    booking,
    patient: String(patientId || ''),
    patient_id: String(patientId || ''),
    patient_name: patientName,
    phone,
    patient_phone: phone,
    customer_name: row.customer_name || patientName || '',
    attention: row.attention || '',
    address:
      bookingAddressText(booking?.address) ||
      bookingAddressText(row.address) ||
      booking?.location ||
      '',
    buyer_email: row.buyer_email || '',
    gstin: String(row.gstin || '').toUpperCase(),
    state: row.state || '',
    due_days: num(row.due_days) ?? 15,
    currency: row.currency || 'INR',
    notes: row.notes || '',
    subtotal: num(row.subtotal),
    discount: num(row.discount ?? row.discount_amount) ?? 0,
    premium: num(row.premium ?? row.premium_amount) ?? 0,
    tax: num(row.tax ?? row.tax_amount ?? row.gst_amount) ?? 0,
    total: total ?? 0,
    amount_paid: amountPaid,
    balance_due: balanceDue ?? 0,
    paid_date: paidDate,
    period_start: row.period_start || row.start_date || '',
    period_end: row.period_end || row.end_date || '',
    issue_date: row.issue_date || row.issued_date || row.issued_at || '',
    issued_date: row.issued_date || row.issue_date || row.issued_at || '',
    due_date: row.due_date || '',
    registration_date:
      row.registration_date || row.patient_registration_date || '',
    created_at: row.created_at || '',
    updated_at: row.updated_at || row.modified_at || '',
    payments,
    items: Array.isArray(row.items) ? row.items.map(normalizeInvoiceItem) : [],
  }
}

const invoiceListResult = (data) => {
  const results = flattenInvoiceResults(data).map(normalizeBillingInvoice)
  return {
    count: Number(data?.count ?? data?.total_count) || results.length,
    results,
    next: data?.next ?? null,
    previous: data?.previous ?? null,
    current_page: data?.current_page,
    total_pages: data?.total_pages,
  }
}

/** Map API invoice status → Fully / Partly / Unpaid framing. */
export const paymentStatusOfInvoice = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'PAID' || s === 'FULLY_PAID') return 'fully'
  if (s === 'PARTIALLY_PAID' || s === 'PARTLY_PAID') return 'partly'
  if (s === 'DRAFT' || s === 'VOID' || s === 'VOIDED' || s === 'CANCELLED') return 'other'
  return 'unpaid'
}

export const buildBillingInvoiceBody = (form = {}) => {
  const body = {
    invoice_type_tag: String(form.invoice_type_tag || 'STANDARD'),
    booking_entity: String(form.booking_entity || 'SERVICE'),
    service: String(form.service || ''),
    patient: String(form.patient || ''),
    customer_name: String(form.customer_name || '').trim(),
    attention: String(form.attention || '').trim(),
    address: String(form.address || '').trim(),
    buyer_email: String(form.buyer_email || '').trim(),
    gstin: String(form.gstin || '').trim().toUpperCase(),
    state: String(form.state || '').trim(),
    due_days: Math.max(0, Number(form.due_days) || 0),
    currency: String(form.currency || 'INR').trim() || 'INR',
    items: (form.items || []).map((it, i) => ({
      position: i + 1,
      line_type: it.line_type || 'service',
      description: String(it.description || '').trim(),
      hsn_sac: String(it.hsn_sac || '').trim(),
      quantity: money2(it.quantity, 1),
      uom: normalizeUom(it.uom),
      unit_price: money2(it.unit_price),
      discount_percent: money2(it.discount_percent),
      gst_rate: money2(it.gst_rate, 18),
    })),
  }
  if (form.notes != null) body.notes = String(form.notes).trim()
  return body
}

const invoicePeriodParams = (month, year) => {
  const y = String(year || '').trim()
  const m = String(month || '').trim()
  if (!y && !m) return {}
  // Live OHM CustomerPayment uses period_start__year / period_start__month.
  const params = {}
  if (y) {
    params.period_start__year = y
    params.year = y
  }
  if (m) {
    params.period_start__month = m
    params.month = m
  }
  return params
}

const mapInvoiceOrdering = (ordering) => {
  const o = String(ordering || '').trim()
  if (!o) return undefined
  const desc = o.startsWith('-')
  const field = desc ? o.slice(1) : o
  const mapped =
    {
      total: 'total_invoice_amount',
      totalInvoice: 'total_invoice_amount',
      total_amount: 'total_invoice_amount',
      total_invoice_amount: 'total_invoice_amount',
      amount_paid: 'paid_amount',
      balance_due: 'remaining_amount',
      patient: 'patient_first_name',
      patient_name: 'patient_first_name',
      patient_first_name: 'patient_first_name',
      issue_date: 'issued_date',
      issued_date: 'issued_date',
      created_at: 'created_at',
    }[field] || field
  return desc ? `-${mapped}` : mapped
}

/** GET /api/billing/invoices/ */
export const fetchBillingInvoices = async (
  tenantSlug,
  { status, search, page = 1, pageSize = 50, month, year, ordering, locationType, patient } = {},
) => {
  const { data } = await api.get('api/billing/invoices/', {
    params: cleanParams({
      page,
      page_size: pageSize,
      status,
      search,
      patient,
      ordering: mapInvoiceOrdering(ordering),
      location_type: locationType,
      ...invoicePeriodParams(month, year),
    }),
    ...tenantOpts(tenantSlug),
  })
  return invoiceListResult(data)
}

/** GET /api/billing/invoices/summary */
export const fetchBillingInvoicesSummary = async (tenantSlug, params = {}) => {
  const period = invoicePeriodParams(params.month, params.year)
  const { data } = await api.get('api/billing/invoices/summary/', {
    params: cleanParams({
      search: params.search,
      status: params.status,
      patient: params.patient,
      ...period,
      ...params,
      month: undefined,
      year: undefined,
    }),
    ...tenantOpts(tenantSlug),
  })
  const raw = unwrap(data) || {}
  // Live summary: generated_invoices, total_amount, paid_amount, remaining_amount,
  // unpaid_count, partially_paid_count, paid_count, overdue_count.
  // KPI "Total amount" uses total_amount (not paid_amount).
  const invoiceCount =
    Number(
      raw.generated_invoices ??
        raw.total_invoices ??
        raw.invoice_count ??
        raw.invoices ??
        raw.count ??
        0,
    ) || 0
  return {
    customers:
      Number(
        raw.customers ??
          raw.customer_count ??
          raw.unique_customers ??
          raw.patient_count ??
          invoiceCount,
      ) || 0,
    unpaid:
      Number(
        raw.unpaid ??
          raw.unpaid_count ??
          raw.unpaid_invoices ??
          0,
      ) || 0,
    partly:
      Number(
        raw.partly ??
          raw.partially_paid_count ??
          raw.partially_paid ??
          raw.partially_paid_invoices ??
          0,
      ) || 0,
    overdue:
      Number(
        raw.overdue ??
          raw.overdue_count ??
          raw.overdue_invoices ??
          0,
      ) || 0,
    due:
      num(
        raw.due ??
          raw.remaining_amount ??
          raw.payment_due ??
          raw.total_due,
      ) ?? 0,
    total:
      num(raw.total_amount ?? raw.total ?? raw.invoice_total) ?? 0,
    paid: num(raw.paid_amount ?? raw.paid_total) ?? 0,
    invoiceCount,
    paidCount: Number(raw.paid_count ?? 0) || 0,
    ...raw,
  }
}

/** PATCH /api/billing/invoices/:id/ — discount / premium / issued_date only */
export const adjustBillingInvoice = async (tenantSlug, invoiceId, form = {}) => {
  const id = requireId(invoiceId, 'Invoice')
  const body = {}
  if (form.discount_amount != null && form.discount_amount !== '') {
    body.discount_amount = money2(form.discount_amount)
  }
  if (form.premium_amount != null && form.premium_amount !== '') {
    body.premium_amount = money2(form.premium_amount)
  }
  if (form.issued_date || form.issue_date) {
    body.issued_date = String(form.issued_date || form.issue_date).slice(0, 10)
  }
  const { data } = await api.patch(`api/billing/invoices/${id}/`, body, tenantOpts(tenantSlug))
  return normalizeBillingInvoice(unwrap(data))
}

/** GET /api/billing/invoices/:id/ */
export const fetchBillingInvoice = async (tenantSlug, invoiceId) => {
  const id = requireId(invoiceId, 'Invoice')
  const { data } = await api.get(`api/billing/invoices/${id}/`, tenantOpts(tenantSlug))
  return normalizeBillingInvoice(unwrap(data))
}

/** POST /api/billing/invoices/ */
export const createBillingInvoice = async (tenantSlug, form) => {
  const { data } = await api.post(
    'api/billing/invoices/',
    buildBillingInvoiceBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeBillingInvoice(unwrap(data))
}

/** PATCH /api/billing/invoices/:id/ — full create-shaped body */
export const updateBillingInvoice = async (tenantSlug, invoiceId, form) => {
  const id = requireId(invoiceId, 'Invoice')
  const { data } = await api.patch(
    `api/billing/invoices/${id}/`,
    buildBillingInvoiceBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeBillingInvoice(unwrap(data))
}

/** DELETE /api/billing/invoices/:id/ */
export const deleteBillingInvoice = async (tenantSlug, invoiceId) => {
  const id = requireId(invoiceId, 'Invoice')
  await api.delete(`api/billing/invoices/${id}/`, tenantOpts(tenantSlug))
  return { id }
}

const invoiceAction = async (tenantSlug, invoiceId, action, body = {}) => {
  const id = requireId(invoiceId, 'Invoice')
  const { data } = await api.post(`api/billing/invoices/${id}/${action}/`, body, tenantOpts(tenantSlug))
  return unwrap(data)
}

export const issueBillingInvoice = (slug, id) => invoiceAction(slug, id, 'issue')
export const voidBillingInvoice = (slug, id) => invoiceAction(slug, id, 'void')
export const recalculateBillingInvoice = (slug, id) => invoiceAction(slug, id, 'recalculate')
/** POST /api/billing/invoices/{id}/send-whatsapp/ (multipart phone + PDF) */
export const sendBillingInvoiceWhatsApp = async (tenantSlug, invoiceId, { phone, file }) => {
  const id = requireId(invoiceId, 'Invoice')
  if (!file) throw new Error('A PDF file is required to send on WhatsApp.')
  const body = new FormData()
  body.append('phone', String(phone || '').trim())
  body.append('file', file, file.name || 'invoice.pdf')
  const { data } = await api.post(
    `api/billing/invoices/${id}/send-whatsapp/`,
    body,
    tenantOpts(tenantSlug),
  )
  return unwrap(data) || {}
}

export const sendBillingInvoiceEmail = (slug, id, recipients) =>
  invoiceAction(slug, id, 'send_email', { recipients: parseEmails(recipients) })
export const recordBillingInvoicePayment = (slug, id, { amount, method, reference }) =>
  invoiceAction(slug, id, 'record-payment', {
    amount: money2(amount),
    method: String(method || 'UPI'),
    reference: String(reference || '').trim(),
  })

/* ---------- Payments ---------- */

export const MAPPING_STATUSES = ['AUTO_MAPPED', 'MANUAL', 'UNMAPPED']

export const normalizeBillingPayment = (row = {}) => {
  const invoiceObj = row.invoice && typeof row.invoice === 'object' ? row.invoice : null
  const patientObj = row.patient && typeof row.patient === 'object' ? row.patient : null
  const mapped = Boolean(
    row.is_mapped ??
      ((idOf(row.invoice) || invoiceObj) && (idOf(row.patient) || patientObj)),
  )
  return {
    ...row,
    id: String(row.id ?? ''),
    invoice: idOf(row.invoice),
    invoice_number:
      row.invoice_number || invoiceObj?.invoice_number || invoiceObj?.number || '',
    invoice_status: String(
      row.invoice_status || invoiceObj?.status || '',
    ).toUpperCase(),
    invoice_total: num(
      row.invoice_total ??
        row.total_amount ??
        invoiceObj?.total_amount ??
        invoiceObj?.total ??
        invoiceObj?.grand_total,
    ),
    remaining_amount: num(
      row.remaining_amount ?? invoiceObj?.remaining_amount ?? invoiceObj?.balance_due,
    ),
    patient: idOf(row.patient),
    patient_name: row.patient_name || patientObj?.name || '',
    patient_phone:
      row.patient_phone_number ||
      row.patient_phone ||
      patientObj?.phone ||
      '',
    amount: row.amount ?? '0',
    currency: row.currency || 'INR',
    method: String(row.method || 'UPI').toUpperCase(),
    gateway: row.gateway || '',
    reference: row.reference || '',
    mapping_status: String(row.mapping_status || '').toUpperCase(),
    mapping_meta: row.mapping_meta || row.mapping_notes || '',
    is_mapped: mapped,
    is_verified: Boolean(row.is_verified),
    paid_at: row.paid_at || row.paid_date || row.created_at || '',
    created_at: row.created_at || '',
    updated_at: row.updated_at || row.modified_at || '',
  }
}

/** Date-only or date+time → IST datetime `YYYY-MM-DDTHH:mm:ss+05:30`. */
const paidDatePayload = (form = {}, { midnight = false } = {}) => {
  const raw = String(form.paid_date || form.paidDate || '').trim()
  if (!raw) return ''
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(raw)) return raw
  if (raw.includes('T')) {
    return /[+-]\d{2}:\d{2}$/.test(raw) ? raw : `${raw}+05:30`
  }
  let timePart = '00:00:00'
  if (!midnight) {
    const t = String(form.paid_time || form.paidTime || '12:00').trim() || '12:00'
    timePart = t.length === 5 ? `${t}:00` : t
  }
  return `${raw.slice(0, 10)}T${timePart}+05:30`
}

export const buildBillingPaymentBody = (form = {}) => {
  const body = {
    amount: money2(form.amount),
    currency: String(form.currency || 'INR').trim() || 'INR',
    method: String(form.method || 'UPI'),
    gateway: String(
      form.gateway || (String(form.method).toUpperCase() === 'UPI' ? 'razorpay' : 'manual'),
    ).trim() || 'manual',
  }
  const invoiceId = form.invoice_id || form.invoice
  const patientId = form.patient_id || form.patient
  if (invoiceId) {
    body.invoice = String(invoiceId)
    body.invoice_id = String(invoiceId)
  }
  if (patientId) {
    body.patient = String(patientId)
    body.patient_id = String(patientId)
  }
  if (form.reference) body.reference = String(form.reference).trim()
  const paid = paidDatePayload(form)
  if (paid) body.paid_date = paid
  if (form.is_verified != null) body.is_verified = Boolean(form.is_verified)
  if (form.mapping_status) body.mapping_status = form.mapping_status
  return body
}

/**
 * Live Customer Invoices "Update Payment" / Pay:
 * POST /api/billing/payments/ with invoice_id + midnight IST paid_date.
 */
export const createInvoicePayment = async (tenantSlug, form = {}) => {
  const invoiceId = form.invoice_id || form.invoice
  if (!invoiceId) throw new Error('Invoice id is required.')
  const body = {
    invoice_id: Number(invoiceId) || invoiceId,
    amount: money2(form.amount),
    method: String(form.method || 'CASH'),
    paid_date: paidDatePayload(form, { midnight: true }),
    is_verified: true,
  }
  const { data } = await api.post('api/billing/payments/', body, tenantOpts(tenantSlug))
  return normalizeBillingPayment(unwrap(data))
}

/** PATCH /api/billing/payments/:id/ — only filled fields (Customer Invoices edit). */
export const patchBillingPayment = async (tenantSlug, paymentId, form = {}) => {
  const id = requireId(paymentId, 'Payment')
  const body = {}
  if (form.amount != null && form.amount !== '') body.amount = money2(form.amount)
  if (form.method) body.method = String(form.method)
  const paid = paidDatePayload(form, { midnight: !form.paid_time && !form.paidTime })
  if (paid) body.paid_date = paid
  if (form.reference != null && String(form.reference).trim()) {
    body.reference = String(form.reference).trim()
  }
  body.is_verified = Boolean(form.is_verified)
  const { data } = await api.patch(`api/billing/payments/${id}/`, body, tenantOpts(tenantSlug))
  return normalizeBillingPayment(unwrap(data))
}

const mapPaymentsOrdering = (ordering) => {
  const o = String(ordering || '').trim()
  if (!o) return undefined
  // Live OHM MonthlyPayments only accepts these.
  if (o === 'amount' || o === '-amount') return o
  if (o === 'patient' || o === 'patient_name' || o === 'patient__first_name') {
    return 'patient__first_name'
  }
  if (o === '-patient' || o === '-patient_name' || o === '-patient__first_name') {
    return '-patient__first_name'
  }
  if (o === 'paid_date' || o === '-paid_date' || o === 'paid_at' || o === '-paid_at') {
    return o.replace('paid_at', 'paid_date')
  }
  return undefined
}

/**
 * GET /api/billing/payments/
 * Monthly Payments uses paid_date__year (+ paid_date__month) + page_size
 * e.g. ?paid_date__year=2026&paid_date__month=12&page_size=20
 */
export const fetchBillingPayments = async (
  tenantSlug,
  {
    method,
    isVerified,
    mappingStatus,
    search,
    ordering,
    page = 1,
    pageSize = 20,
    month,
    year,
    isMapped,
  } = {},
) => {
  const y = year != null && String(year).trim() !== '' ? String(year).trim() : undefined
  const m =
    month != null && String(month).trim() !== '' && String(month) !== 'all'
      ? String(Number(month) || month)
      : undefined
  const { data } = await api.get('api/billing/payments/', {
    params: cleanParams({
      page,
      page_size: pageSize,
      method,
      is_verified: isVerified,
      mapping_status: mappingStatus,
      search,
      ordering: mapPaymentsOrdering(ordering),
      paid_date__year: y,
      paid_date__month: m,
      is_mapped: isMapped,
    }),
    ...tenantOpts(tenantSlug),
  })
  return listResult(data, normalizeBillingPayment)
}

/** GET /api/billing/payments/summary/ */
export const fetchBillingPaymentsSummary = async (tenantSlug, params = {}) => {
  const { data } = await api.get('api/billing/payments/summary/', {
    params: cleanParams({
      search: params.search,
      paid_date__month: params.month,
      paid_date__year: params.year,
      is_mapped: params.isMapped,
      method: params.method,
    }),
    ...tenantOpts(tenantSlug),
  })
  const raw = unwrap(data) || {}
  return {
    amount: num(raw.amount ?? raw.total_amount ?? raw.total) ?? 0,
    count: Number(raw.count ?? raw.rows ?? 0) || 0,
    ...raw,
  }
}

/** POST /api/billing/payments/ */
export const createBillingPayment = async (tenantSlug, form) => {
  const { data } = await api.post(
    'api/billing/payments/',
    buildBillingPaymentBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeBillingPayment(unwrap(data))
}

/**
 * POST /api/billing/payments/create-unmapped/
 * Live Apidog body:
 * { amount: "200", method, paid_date: "YYYY-MM-DD HH:mm:ss+05:30", is_verified, reference, patient_id? }
 */
export const createUnmappedBillingPayment = async (tenantSlug, form) => {
  const paidRaw = paidDatePayload(form)
  const paid_date = paidRaw ? paidRaw.replace('T', ' ') : ''
  if (!paid_date) throw new Error('Paid date is required.')
  const body = {
    amount: money2(form.amount),
    method: String(form.method || 'CASH'),
    paid_date,
    is_verified: form.is_verified != null ? Boolean(form.is_verified) : true,
    reference: String(form.reference || '').trim(),
  }
  const patientId = form.patient_id || form.patient
  if (patientId != null && String(patientId).trim() !== '') {
    body.patient_id = Number(patientId) || patientId
  }
  const { data } = await api.post(
    'api/billing/payments/create-unmapped/',
    body,
    tenantOpts(tenantSlug),
  )
  return normalizeBillingPayment(unwrap(data))
}

/** GET /api/billing/payments/unmapped-payments/ */
export const fetchUnmappedPayments = async (
  tenantSlug,
  { search, page = 1, pageSize = 40, month, year } = {},
) => {
  const { data } = await api.get('api/billing/payments/unmapped-payments/', {
    params: cleanParams({
      page,
      page_size: pageSize,
      search,
      paid_date__month: month,
      paid_date__year: year,
    }),
    ...tenantOpts(tenantSlug),
  })
  return listResult(data, normalizeBillingPayment)
}

/** GET /api/billing/invoices/dropdown/ */
export const fetchBillingInvoicesDropdown = async (
  tenantSlug,
  { search, patient } = {},
) => {
  const { data } = await api.get('api/billing/invoices/dropdown/', {
    params: cleanParams({ search, patient }),
    ...tenantOpts(tenantSlug),
  })
  return asList(data).map((inv, i) => {
    const id = inv.id ?? inv.invoice_id ?? `inv_${i}`
    const number = inv.invoice_number || inv.number || `Invoice #${id}`
    const patientName = inv.patient_name ? ` — ${inv.patient_name}` : ''
    const total =
      inv.total_amount != null && inv.total_amount !== ''
        ? ` · ₹${Number(inv.total_amount).toLocaleString('en-IN')}`
        : ''
    return {
      id: String(id),
      label: `${number}${patientName}${total}`,
      invoice_number: number,
      patient_name: inv.patient_name || '',
      total_amount: inv.total_amount,
      period_start: inv.period_start || '',
      period_end: inv.period_end || '',
      raw: inv,
    }
  })
}

/**
 * PATCH /api/billing/payments/bulk-map-payments/
 * Body: [{ id, patient, invoice, amount? }, ...]
 */
export const bulkMapBillingPayments = async (tenantSlug, mappings = []) => {
  const body = (Array.isArray(mappings) ? mappings : []).map((m) => {
    const row = {
      id: Number(m.id),
      patient: Number(m.patient),
      invoice: Number(m.invoice),
    }
    if (m.amount != null && String(m.amount).trim() !== '') {
      const n = Number(m.amount)
      if (Number.isFinite(n) && n >= 0) row.amount = n
    }
    return row
  })
  const { data } = await api.patch(
    'api/billing/payments/bulk-map-payments/',
    body,
    tenantOpts(tenantSlug),
  )
  return unwrap(data)
}

/** PATCH /api/billing/payments/:id/ — full create-shaped body */
export const updateBillingPayment = async (tenantSlug, paymentId, form) => {
  const id = requireId(paymentId, 'Payment')
  const { data } = await api.patch(
    `api/billing/payments/${id}/`,
    buildBillingPaymentBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeBillingPayment(unwrap(data))
}

/** DELETE /api/billing/payments/:id/ */
export const deleteBillingPayment = async (tenantSlug, paymentId) => {
  const id = requireId(paymentId, 'Payment')
  await api.delete(`api/billing/payments/${id}/`, tenantOpts(tenantSlug))
  return { id }
}

export const verifyBillingPayment = async (tenantSlug, paymentId, verified = true) => {
  const id = requireId(paymentId, 'Payment')
  const { data } = await api.post(
    `api/billing/payments/${id}/${verified ? 'verify' : 'unverify'}/`,
    {},
    tenantOpts(tenantSlug),
  )
  return unwrap(data)
}
