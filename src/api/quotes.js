import api from './axiosClient'
import { normalizeUom } from '../features/billing/gstLines'
import { IN_STATES } from '../features/quotes/states'

const resolveStateCode = (state) => {
  const raw = String(state || '').trim()
  if (!raw) return ''
  if (/^\d{2}$/.test(raw)) return raw
  const byName = IN_STATES.find(
    (s) => s.name.toLowerCase() === raw.toLowerCase(),
  )
  return byName?.code || raw
}

const asList = (data) => {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.results)) return data.results
  if (Array.isArray(data?.data)) return data.data
  return []
}

const num = (value) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

const normalizeLine = (line = {}, index = 0) => {
  const kind = (() => {
    const v = String(line.kind || line.category || 'custom').trim().toLowerCase()
    if (v === 'catalog' || v === 'stocked') return 'catalog'
    if (v === 'custom') return 'custom'
    if (v === 'service_visit' || v === 'service') return 'service_visit'
    if (v === 'manpower' || v === 'on_request') return 'manpower'
    return 'custom'
  })()
  return {
    id: String(line.id ?? `ln-${index + 1}`),
    item: line.item || '',
    hsn: line.hsn_sac || line.hsn || '',
    specification: line.specification || '',
    qty: num(line.qty) ?? 1,
    uom: normalizeUom(line.uom || line.unit),
    unitPrice: num(line.unit_price) ?? 0,
    discountPct:
      num(line.discount_percent ?? line.discount_pct ?? line.discountPct) ?? 0,
    // API lead_time ↔ editor "Lead time" field
    leadTime: String(line.lead_time ?? line.leadTime ?? ''),
    category: kind,
    onRequest: Boolean(line.on_request) || kind === 'manpower',
    gstRate: num(line.gst_rate),
    plan: line.plan ?? null,
    position: line.position ?? index + 1,
  }
}

const money2 = (value, fallback = 0) => {
  const n = Number(value)
  return (Number.isFinite(n) ? n : fallback).toFixed(2)
}

const normalizeEvent = (event = {}) => ({
  type: event.kind || event.type || 'created',
  at: event.at || '',
  by: event.actor != null ? String(event.actor) : event.by || '',
  detail: event.detail || '',
  to: event.to || undefined,
})

const personLabel = (value) => {
  if (value == null || value === '') return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (typeof value !== 'object') return ''
  const name = [value.first_name, value.last_name].filter(Boolean).join(' ').trim()
  return (
    name ||
    value.full_name ||
    value.name ||
    value.email ||
    value.username ||
    (value.id != null ? String(value.id) : '')
  )
}

const createdByFromEvents = (events = []) => {
  const created = events.find((e) => String(e.kind || e.type || '').toLowerCase() === 'created')
  if (!created) return ''
  if (created.actor_name || created.actor_email) {
    return created.actor_name || created.actor_email
  }
  return personLabel(created.actor) || personLabel(created.by)
}

const latestEventAt = (events = []) => {
  let latest = ''
  let latestMs = 0
  for (const ev of events) {
    const at = ev?.at || ''
    const ms = new Date(at).getTime()
    if (!Number.isNaN(ms) && ms >= latestMs) {
      latestMs = ms
      latest = at
    }
  }
  return latest || null
}

/** Map platform quote API row → UI / editor shape. */
export const normalizePlatformQuote = (row = {}) => {
  const revision = Number(row.revision) || 0
  const number = String(row.number || '').trim()
  const total = num(row.total)
  const subtotal = num(row.subtotal)
  const cgst = num(row.cgst)
  const sgst = num(row.sgst)
  const igst = num(row.igst)
  const status = String(row.status || 'draft').trim().toUpperCase() || 'DRAFT'
  const events = Array.isArray(row.events) ? row.events : []
  const stateCode =
    resolveStateCode(row.state_code) || resolveStateCode(row.state) || ''
  const createdBy =
    personLabel(row.created_by) ||
    personLabel(row.created_by_name) ||
    personLabel(row.creator) ||
    createdByFromEvents(events) ||
    ''

  return {
    id: String(row.id ?? ''),
    groupId: row.group_id || (row.id != null ? `qg-${row.id}` : ''),
    revision,
    numberRaw: number,
    number: number ? `${number} R${revision}` : row.id != null ? `Quote #${row.id}` : '—',
    forName: row.company || '—',
    customer: row.company || row.customer || row.customer_name || '—',
    attention: row.attention || '',
    address: row.address || '',
    gstin: String(row.gstin || '').trim().toUpperCase(),
    state: row.state || '',
    stateCode,
    buyerEmail: row.buyer_email || '',
    yourRef: row.your_ref || '',
    status,
    date: row.quote_date || String(row.created_at || '').slice(0, 10),
    quoteDate: row.quote_date || String(row.created_at || '').slice(0, 10) || '',
    createdAt: row.created_at || row.created_date || null,
    lastModifiedAt:
      row.updated_at ||
      row.modified_at ||
      row.last_modified_at ||
      row.last_modified ||
      latestEventAt(events) ||
      row.sent_at ||
      row.created_at ||
      null,
    createdBy: createdBy || '—',
    validFrom: row.valid_from || row.quote_date || String(row.created_at || '').slice(0, 10) || '',
    validUntil: row.valid_until || '',
    validDays: num(row.valid_days) ?? 30,
    assignTo:
      personLabel(row.assigned_to) ||
      personLabel(row.assign_to) ||
      personLabel(row.assignee) ||
      personLabel(row.assigned_to_name) ||
      '—',
    subtotal,
    cgst,
    sgst,
    igst,
    totalInclGst: total,
    gstSet: total != null,
    sentAt: row.sent_at || null,
    acceptedAt: row.accepted_at || null,
    supplyType: row.supply_type_display || row.supply_type || '',
    history: events.map(normalizeEvent),
    payload: {
      company: row.company || '',
      legalName: row.legal_name || row.legalName || '',
      attention: row.attention || '',
      address: row.address || '',
      gstin: String(row.gstin || '').trim().toUpperCase(),
      stateCode,
      buyerEmail: row.buyer_email || '',
      ccEmails: Array.isArray(row.cc_emails)
        ? row.cc_emails.join(', ')
        : String(row.cc_emails || row.cc || ''),
      bccEmails: Array.isArray(row.bcc_emails)
        ? row.bcc_emails.join(', ')
        : String(row.bcc_emails || row.bcc || ''),
      shipTo: row.ship_to || '',
      yourRef: row.your_ref || '',
      quoteNumber: number || '',
      validityDays: num(row.valid_days) ?? 30,
      notes: row.notes || '',
      terms: row.terms || '',
      sellerName: row.seller_name || row.company_header_name || '',
      sellerAddress: row.seller_address || row.company_header_address || '',
      sellerPhone: row.seller_phone || row.company_header_phone || '',
      sellerGstin: row.seller_gstin || '',
      sellerUdyam: row.seller_udyam || row.udyam || '',
      sellerDuns: row.seller_duns || row.duns || '',
      logoUrl: row.logo_url || row.seller_logo || '',
      showMsmeBadge:
        row.show_msme_badge != null ? Boolean(row.show_msme_badge) : undefined,
      showDunsBadge:
        row.show_duns_badge != null ? Boolean(row.show_duns_badge) : undefined,
      brandLinks: Array.isArray(row.brand_links)
        ? row.brand_links.map((b, i) => ({
            id: b.id || `bl-${i}`,
            name: String(b.name || b.website_name || '').trim(),
            email: String(b.email || '').trim(),
            website: String(b.website || b.website_url || b.url || '').trim(),
          }))
        : row.website_name || row.website_url
          ? [
              {
                id: 'bl-0',
                name: String(row.website_name || '').trim(),
                email: String(row.website_email || '').trim(),
                website: String(row.website_url || '').trim(),
              },
            ]
          : [
              {
                id: 'bl-ohm',
                name: 'O-HM',
                email: 'connect@o-hm.com',
                website: 'www.o-hm.com',
              },
            ],
      contactName: row.contact_name || 'O-HM Senior Care',
      contactPhone: row.contact_phone || '',
      contactEmail: row.contact_email || 'support@o-hm.com',
      secondaryContactName: row.secondary_contact_name || '',
      secondaryContactPhone: row.secondary_contact_phone || '',
      secondaryContactEmail: row.secondary_contact_email || '',
      tertiaryContactName: row.tertiary_contact_name || '',
      tertiaryContactPhone: row.tertiary_contact_phone || '',
      tertiaryContactEmail: row.tertiary_contact_email || '',
      showSecondaryContact: Boolean(
        row.secondary_contact_name ||
          row.secondary_contact_phone ||
          row.secondary_contact_email ||
          row.tertiary_contact_name ||
          row.tertiary_contact_phone ||
          row.tertiary_contact_email ||
          row.show_secondary_contact,
      ),
      showTertiaryContact: Boolean(
        row.tertiary_contact_name ||
          row.tertiary_contact_phone ||
          row.tertiary_contact_email ||
          row.show_tertiary_contact,
      ),
      lines: Array.isArray(row.lines) ? row.lines.map(normalizeLine) : [],
      subtotal,
      cgst,
      sgst,
      igst,
      freight: num(row.freight),
      packing: num(row.packing),
      chargesGstRate: num(row.charges_gst_rate ?? row.chargesGstRate),
      total,
    },
  }
}

/**
 * Build GET /api/platform/quotes/ query params.
 * Supports: status, supply_type, quote_date_after/before, total_min/max,
 * line_item, hsn_sac, latest_only, search, ordering, page, page_size.
 */
export const buildPlatformQuotesListParams = ({
  status,
  supplyType,
  quoteDateAfter,
  quoteDateBefore,
  totalMin,
  totalMax,
  lineItem,
  hsnSac,
  latestOnly,
  search,
  ordering,
  page,
  pageSize,
} = {}) => {
  const params = {}
  const statusVal = String(status || '').trim().toLowerCase()
  if (statusVal && statusVal !== 'all') params.status = statusVal
  const supply = String(supplyType || '').trim().toLowerCase()
  if (supply) params.supply_type = supply
  if (quoteDateAfter) params.quote_date_after = quoteDateAfter
  if (quoteDateBefore) params.quote_date_before = quoteDateBefore
  if (totalMin !== '' && totalMin != null && Number.isFinite(Number(totalMin))) {
    params.total_min = Number(totalMin)
  }
  if (totalMax !== '' && totalMax != null && Number.isFinite(Number(totalMax))) {
    params.total_max = Number(totalMax)
  }
  const line = String(lineItem || '').trim()
  if (line) params.line_item = line
  const hsn = String(hsnSac || '').trim()
  if (hsn) params.hsn_sac = hsn
  if (latestOnly === true || latestOnly === 'true') params.latest_only = true
  if (latestOnly === false || latestOnly === 'false') params.latest_only = false
  const q = String(search || '').trim()
  if (q) params.search = q
  if (ordering) params.ordering = ordering
  if (page != null && Number(page) > 0) params.page = Number(page)
  if (pageSize != null && Number(pageSize) > 0) params.page_size = Number(pageSize)
  return params
}

/** GET /api/platform/quotes/ — Super Admin platform quotes list. */
export const fetchPlatformQuotes = async (params = {}) => {
  const query =
    params && typeof params === 'object' && !Array.isArray(params)
      ? buildPlatformQuotesListParams(params)
      : {}
  const { data } = await api.get('api/platform/quotes/', { params: query })
  const rows = asList(data).map(normalizePlatformQuote)
  return {
    count: Number(data?.count) || rows.length,
    next: data?.next ?? null,
    previous: data?.previous ?? null,
    results: rows,
  }
}

/** GET /api/platform/quotes/:id/ — Super Admin quote detail. */
export const fetchPlatformQuoteById = async (quoteId) => {
  const id = String(quoteId || '').trim()
  if (!id) throw new Error('Quote id is required.')
  const { data } = await api.get(`api/platform/quotes/${id}/`)
  const row = data?.data || data?.quote || data
  return normalizePlatformQuote(row)
}

/** Normalize GET /api/platform/quotes/stats/ */
export const normalizeQuoteStats = (row = {}) => {
  const winRaw = Number(row.win_rate)
  const winRate = Number.isFinite(winRaw) ? winRaw : 0
  return {
    open: Number(row.open) || 0,
    accepted: Number(row.accepted) || 0,
    rejected: Number(row.rejected) || 0,
    expired: Number(row.expired) || 0,
    pipeline: num(row.pipeline),
    winRate,
  }
}

/**
 * GET /api/platform/quotes/stats/?from=YYYY-MM-DD&to=YYYY-MM-DD
 * from = today minus N days, to = today (for 30/90/180/365 range chips).
 */
export const fetchPlatformQuoteStats = async ({ from, to } = {}) => {
  const { data } = await api.get('api/platform/quotes/stats/', {
    params: { from, to },
  })
  const row = data?.data || data?.stats || data
  return normalizeQuoteStats(row)
}

const lineKindForApi = (line = {}) => {
  const raw = String(line.category || line.kind || 'custom').toLowerCase()
  if (raw === 'catalog' || raw === 'stocked') return 'catalog'
  if (raw === 'custom') return 'custom'
  if (raw === 'service_visit' || raw === 'service') return 'service_visit'
  if (raw === 'manpower' || raw === 'on_request') return 'manpower'
  return 'custom'
}

const parseEmails = (raw) =>
  String(raw || '')
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)

const buildQuoteLines = (form = {}) =>
  (Array.isArray(form.lines) ? form.lines : []).map((ln) => {
    const onReq =
      Boolean(ln.onRequest) || lineKindForApi(ln) === 'manpower'
    const qty = Number(ln.qty)
    const unit = onReq ? 0 : Number(ln.unitPrice)
    const rawGst = ln.gstRate
    let gst = 18
    if (rawGst === 'na' || rawGst === 'NA') gst = 0
    else if (rawGst === '' || rawGst == null) gst = 18
    else {
      const n = Number(rawGst)
      gst = Number.isFinite(n) ? n : 18
    }
    const disc = Number(ln.discountPct)
    return {
      kind: lineKindForApi(ln),
      item: String(ln.item || '').trim(),
      specification: String(ln.specification || '').trim(),
      hsn_sac: String(ln.hsn || '').trim(),
      uom: normalizeUom(ln.uom),
      qty: money2(qty, 0),
      unit_price: money2(unit, 0),
      discount_percent: money2(
        Number.isFinite(disc) ? Math.max(0, Math.min(100, disc)) : 0,
        0,
      ),
      gst_rate: money2(gst, 18),
    }
  })

/** Resolve buyer GSTIN + state name/code for create/send. */
export const resolveBuyerTaxPlace = (form = {}) => {
  const gstin = String(form.gstin || '').trim().toUpperCase()
  let stateCode = resolveStateCode(form.stateCode || form.state || '')
  if (!/^\d{2}$/.test(stateCode) && /^\d{2}/.test(gstin)) {
    stateCode = gstin.slice(0, 2)
  }
  const stateName =
    IN_STATES.find((s) => s.code === stateCode)?.name ||
    (stateCode && !/^\d{2}$/.test(stateCode) ? stateCode : '') ||
    ''
  return { gstin, stateCode, stateName }
}

/** True when a loaded quote already has buyer GSTIN or state on the server. */
export const quoteHasBuyerTaxPlace = (quote) => {
  if (!quote) return false
  const gstin = String(quote.gstin || quote.payload?.gstin || '').trim()
  const state =
    String(quote.state || '').trim() ||
    String(quote.stateCode || quote.payload?.stateCode || '').trim()
  return Boolean(gstin || state)
}

/**
 * Build POST /api/platform/quotes/ body.
 * Apidog create: company, attention, address, state (required), buyer_email,
 * cc/bcc, ship_to, your_ref, valid_days, notes, terms, freight, packing,
 * charges_gst_rate, lines, tenant. gstin/state_code stored on model (list filters).
 */
export const buildPlatformQuotePayload = (
  form = {},
  { freight = 0, packing = 0, chargesGstRate = 18 } = {},
) => {
  const { gstin, stateCode, stateName } = resolveBuyerTaxPlace(form)

  const freightVal =
    form.freight != null && form.freight !== '' ? form.freight : freight
  const packingVal =
    form.packing != null && form.packing !== '' ? form.packing : packing
  const chargesRateVal =
    form.chargesGstRate != null && form.chargesGstRate !== ''
      ? form.chargesGstRate
      : chargesGstRate

  const number = String(form.quoteNumber || form.number || '')
    .trim()
    .replace(/\s*R\d+\s*$/i, '')

  const brandLinks = (Array.isArray(form.brandLinks) ? form.brandLinks : [])
    .map((b) => ({
      name: String(b.name || '').trim(),
      email: String(b.email || '').trim(),
      website: String(b.website || '').trim(),
    }))
    .filter((b) => b.name || b.email || b.website)

  const body = {
    company: String(form.company || '').trim(),
    attention: String(form.attention || '').trim(),
    address: String(form.address || '').trim(),
    state: stateName,
    buyer_email: String(form.buyerEmail || '').trim(),
    cc_emails: parseEmails(form.ccEmails),
    bcc_emails: parseEmails(form.bccEmails),
    ship_to:
      String(form.shipTo || '').trim() || String(form.address || '').trim(),
    your_ref: String(form.yourRef || '').trim(),
    valid_days: Math.max(1, Math.min(3650, Number(form.validityDays) || 30)),
    notes: String(form.notes || '').trim(),
    terms: String(form.terms || '').trim(),
    freight: money2(freightVal, 0),
    packing: money2(packingVal, 0),
    charges_gst_rate: money2(chargesRateVal, 18),
    brand_links: brandLinks,
    seller_name: String(form.sellerName || '').trim(),
    seller_address: String(form.sellerAddress || '').trim(),
    seller_phone: String(form.sellerPhone || '').trim(),
    seller_gstin: String(form.sellerGstin || '').trim(),
    seller_udyam: String(form.sellerUdyam || '').trim(),
    seller_duns: String(form.sellerDuns || '').trim(),
    logo_url: String(form.logoUrl || '').trim(),
    show_msme_badge: Boolean(form.showMsmeBadge),
    show_duns_badge: Boolean(form.showDunsBadge),
    contact_name: String(form.contactName || '').trim(),
    contact_phone: String(form.contactPhone || '').trim(),
    contact_email: String(form.contactEmail || '').trim(),
    secondary_contact_name: form.showSecondaryContact
      ? String(form.secondaryContactName || '').trim()
      : '',
    secondary_contact_phone: form.showSecondaryContact
      ? String(form.secondaryContactPhone || '').trim()
      : '',
    secondary_contact_email: form.showSecondaryContact
      ? String(form.secondaryContactEmail || '').trim()
      : '',
    tertiary_contact_name: form.showTertiaryContact
      ? String(form.tertiaryContactName || '').trim()
      : '',
    tertiary_contact_phone: form.showTertiaryContact
      ? String(form.tertiaryContactPhone || '').trim()
      : '',
    tertiary_contact_email: form.showTertiaryContact
      ? String(form.tertiaryContactEmail || '').trim()
      : '',
    lines: buildQuoteLines(form),
  }
  if (gstin) body.gstin = gstin
  if (/^\d{2}$/.test(stateCode)) body.state_code = stateCode
  if (number) body.number = number
  const tenant = String(form.tenantId || form.tenant || '').trim()
  if (tenant) body.tenant = tenant
  return body
}

/**
 * Apidog PATCH only: terms, freight, packing, lines.
 * Buyer state/gstin are create-only — PATCH cannot persist them.
 */
export const buildPlatformQuotePatchPayload = (
  form = {},
  { freight = 0, packing = 0 } = {},
) => {
  const freightVal =
    form.freight != null && form.freight !== '' ? form.freight : freight
  const packingVal =
    form.packing != null && form.packing !== '' ? form.packing : packing
  return {
    terms: String(form.terms || '').trim(),
    freight: money2(freightVal, 0),
    packing: money2(packingVal, 0),
    lines: buildQuoteLines(form),
  }
}

/** GET /api/platform/quotes/tax-settings/ */
export const fetchQuoteTaxSettings = async () => {
  const { data } = await api.get('api/platform/quotes/tax-settings/')
  return data?.data || data || {}
}

/** PATCH /api/platform/quotes/tax-settings/ — { gstin } */
export const updateQuoteTaxSettings = async (gstin) => {
  const value = String(gstin || '').trim().toUpperCase()
  if (!value) throw new Error('Seller GSTIN is required.')
  const { data } = await api.patch('api/platform/quotes/tax-settings/', {
    gstin: value,
  })
  return data?.data || data || {}
}

/** Ensure seller tax-settings has GSTIN or state before send. */
export const ensureQuoteSellerTaxSettings = async (sellerGstin) => {
  const gstin = String(sellerGstin || '').trim().toUpperCase()
  let row = {}
  try {
    row = await fetchQuoteTaxSettings()
  } catch {
    row = {}
  }
  const has =
    String(row.gstin || '').trim() ||
    String(row.state || row.state_code || '').trim()
  if (has) return row
  if (!gstin) {
    throw new Error(
      'Set a valid seller GSTIN in quote tax settings before sending.',
    )
  }
  return updateQuoteTaxSettings(gstin)
}

/** POST /api/platform/quotes/ — create platform quote. */
export const createPlatformQuote = async (form, options = {}) => {
  const body = buildPlatformQuotePayload(form, options)
  if (!String(body.state || '').trim() && !String(body.gstin || '').trim()) {
    throw new Error('Set a valid GSTIN or state before creating this quote.')
  }
  const { data } = await api.post('api/platform/quotes/', body)
  const row = data?.data || data?.quote || data
  return normalizePlatformQuote(row)
}

/** PATCH /api/platform/quotes/:id/ — lines/terms/freight/packing only. */
export const updatePlatformQuote = async (quoteId, form, options = {}) => {
  const id = String(quoteId || '').trim()
  if (!id) throw new Error('Quote id is required.')
  const body = buildPlatformQuotePatchPayload(form, options)
  const { data } = await api.patch(`api/platform/quotes/${id}/`, body)
  const row = data?.data || data?.quote || data
  return normalizePlatformQuote(row)
}

/** POST /api/platform/quotes/:id/send/ — Apidog body is {}. */
export const sendPlatformQuote = async (quoteId) => {
  const id = String(quoteId || '').trim()
  if (!id) throw new Error('Quote id is required.')
  const { data } = await api.post(`api/platform/quotes/${id}/send/`, {})
  const row = data?.data || data?.quote || data
  if (row && (row.id != null || row.number)) {
    return normalizePlatformQuote(row)
  }
  return fetchPlatformQuoteById(id)
}

/**
 * POST /api/platform/quotes/:id/revise/
 * Same body as create via buildPlatformQuotePayload.
 */
export const revisePlatformQuote = async (quoteId, form = {}, options = {}) => {
  const id = String(quoteId || '').trim()
  if (!id) throw new Error('Quote id is required.')
  const body = buildPlatformQuotePayload(form, options)
  const { data } = await api.post(`api/platform/quotes/${id}/revise/`, body)
  const row = data?.data || data?.quote || data
  if (row && (row.id != null || row.number)) {
    return normalizePlatformQuote(row)
  }
  return fetchPlatformQuoteById(id)
}

/** GET /api/platform/quotes/:id/pdf/ — download quote PDF. */
export const downloadPlatformQuotePdf = async (quoteId) => {
  const id = String(quoteId || '').trim()
  if (!id) throw new Error('Quote id is required.')
  const response = await api.get(`api/platform/quotes/${id}/pdf/`, {
    responseType: 'blob',
  })
  const blob = response.data
  const disposition = String(response.headers?.['content-disposition'] || '')
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^\";]+)/i)
  const filename = match
    ? decodeURIComponent(match[1].replace(/"/g, '').trim())
    : `quote-${id}.pdf`
  return { blob, filename }
}

/** POST /api/platform/quotes/:id/send-test/ — send test email(s). */
export const sendPlatformQuoteTest = async (quoteId, recipients = []) => {
  const id = String(quoteId || '').trim()
  if (!id) throw new Error('Quote id is required.')
  const list = (Array.isArray(recipients) ? recipients : [])
    .map((e) => String(e || '').trim().toLowerCase())
    .filter(Boolean)
  if (!list.length) throw new Error('Add at least one recipient email.')
  const { data } = await api.post(`api/platform/quotes/${id}/send-test/`, {
    recipients: list,
  })
  return data?.data || data
}
