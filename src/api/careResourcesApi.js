/**
 * CARE Resources + Resource Booking APIs.
 * See `.cursor/rules/resources-api.mdc`.
 *
 * Auth: Bearer + X-Tenant (via tenantOpts).
 * Money: always "0.00" strings on writes.
 * Billing FKs resource / resource_variant: integer catalog PKs only — never Wix UUIDs.
 */
import api from './axiosClient'

const asList = (data) => {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.results)) return data.results
  if (Array.isArray(data?.data?.results)) return data.data.results
  if (Array.isArray(data?.data)) return data.data
  if (Array.isArray(data?.items)) return data.items
  return []
}

const unwrap = (data) => data?.data || data

const tenantOpts = (tenantSlug) => {
  const slug = String(tenantSlug || '').trim()
  if (!slug) throw new Error('Select a tenant first so X-Tenant can be sent.')
  return { xTenant: slug }
}

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'all'),
  )

export const money2 = (v) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return '0.00'
  return n.toFixed(2)
}

const numOrNull = (v) => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const intPk = (v) => {
  if (v == null || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || String(v).includes('-')) return null
  return Math.trunc(n)
}

const str = (v) => String(v ?? '').trim()

const optionLabel = (optionValues = {}) => {
  if (!optionValues || typeof optionValues !== 'object') return ''
  const parts = []
  if (optionValues.Type) parts.push(String(optionValues.Type))
  if (optionValues.Quantity) parts.push(String(optionValues.Quantity))
  if (parts.length) return parts.join(' / ')
  return Object.entries(optionValues)
    .filter(([k]) => k !== 'WixVariantId')
    .map(([, v]) => String(v))
    .filter(Boolean)
    .join(' / ')
}

export const normalizeCatalogVariant = (row = {}) => {
  const optionValues =
    row.option_values && typeof row.option_values === 'object' ? { ...row.option_values } : {}
  return {
    id: row.id != null ? String(row.id) : '',
    pk: intPk(row.id),
    optionValues,
    label: optionLabel(optionValues) || str(row.label || row.name),
    price: money2(row.price ?? 0),
    compareAtPrice: row.compare_at_price != null ? money2(row.compare_at_price) : '',
    totalQuantity: numOrNull(row.total_quantity) ?? 0,
    availableQuantity: numOrNull(row.available_quantity) ?? 0,
    isActive: row.is_active !== false,
    wixVariantId: str(optionValues.WixVariantId || ''),
    raw: row,
  }
}

export const normalizeCareCatalogResource = (row = {}) => {
  const variants = Array.isArray(row.variants)
    ? row.variants.map(normalizeCatalogVariant)
    : []
  const photos = Array.isArray(row.photos) ? row.photos : []
  const tags = Array.isArray(row.tags) ? row.tags.map(String) : []
  return {
    id: row.id != null ? String(row.id) : '',
    pk: intPk(row.id),
    name: str(row.name || row.title || row.label),
    brand: str(row.brand),
    category: str(row.category),
    address: str(row.address),
    description: str(row.description),
    totalQuantity: numOrNull(row.total_quantity) ?? 0,
    availableQuantity: numOrNull(row.available_quantity) ?? 0,
    rentPrice: money2(row.rent_price_per_unit_per_day ?? 0),
    tags,
    venue: row.venue ?? null,
    service: row.service ?? null,
    isActive: row.is_active !== false,
    variants,
    photos,
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    wixTag: tags.find((t) => String(t).startsWith('wix:')) || '',
    raw: row,
  }
}

export const buildCatalogResourceBody = (form = {}) => {
  const variants = Array.isArray(form.variants)
    ? form.variants.map((v) => {
        const body = {
          option_values: v.option_values || v.optionValues || {},
          price: money2(v.price),
          total_quantity: Number(v.total_quantity ?? v.totalQuantity) || 0,
          available_quantity: Number(v.available_quantity ?? v.availableQuantity) || 0,
          is_active: v.is_active !== false && v.isActive !== false,
        }
        if (v.compare_at_price != null || v.compareAtPrice) {
          body.compare_at_price = money2(v.compare_at_price ?? v.compareAtPrice)
        }
        const id = intPk(v.id)
        if (id != null) body.id = id
        return body
      })
    : []

  return {
    name: str(form.name),
    brand: str(form.brand),
    category: str(form.category),
    address: str(form.address),
    description: str(form.description),
    total_quantity: Number(form.total_quantity ?? form.totalQuantity) || 0,
    available_quantity: Number(form.available_quantity ?? form.availableQuantity) || 0,
    rent_price_per_unit_per_day: money2(
      form.rent_price_per_unit_per_day ?? form.rentPrice ?? 0,
    ),
    tags: Array.isArray(form.tags) ? form.tags.map(String) : [],
    venue: form.venue ?? null,
    service: form.service ?? null,
    is_active: form.is_active !== false && form.isActive !== false,
    variants,
  }
}

/** GET /api/catalog/resources/ */
export const fetchCareCatalogResources = async (
  tenantSlug,
  {
    page = 1,
    pageSize = 40,
    search,
    category,
    tags,
    ordering = '-created_at',
    isActive = true,
  } = {},
) => {
  const { data } = await api.get('api/catalog/resources/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      page,
      page_size: pageSize,
      search,
      category,
      tags,
      ordering,
      is_active:
        isActive === true || isActive === 'true'
          ? 'true'
          : isActive === false || isActive === 'false'
            ? 'false'
            : undefined,
    }),
  })
  const results = asList(data).map(normalizeCareCatalogResource).filter((r) => r.id)
  const count = Number(data?.count)
  return {
    count: Number.isFinite(count) ? count : results.length,
    next: data?.next || null,
    previous: data?.previous || null,
    results,
  }
}

export const fetchCareCatalogResource = async (tenantSlug, resourceId) => {
  const id = str(resourceId)
  if (!id) throw new Error('Resource id is required.')
  const { data } = await api.get(`api/catalog/resources/${id}/`, tenantOpts(tenantSlug))
  return normalizeCareCatalogResource(unwrap(data))
}

export const createCareCatalogResource = async (tenantSlug, form) => {
  const { data } = await api.post(
    'api/catalog/resources/',
    buildCatalogResourceBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeCareCatalogResource(unwrap(data))
}

export const updateCareCatalogResource = async (tenantSlug, resourceId, form, { replace = false } = {}) => {
  const id = str(resourceId)
  if (!id) throw new Error('Resource id is required.')
  const method = replace ? 'put' : 'patch'
  const { data } = await api[method](
    `api/catalog/resources/${id}/`,
    buildCatalogResourceBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeCareCatalogResource(unwrap(data))
}

export const deleteCareCatalogResource = async (tenantSlug, resourceId) => {
  const id = str(resourceId)
  if (!id) throw new Error('Resource id is required.')
  await api.delete(`api/catalog/resources/${id}/`, tenantOpts(tenantSlug))
  return { id }
}

export const fetchCareCatalogVariants = async (
  tenantSlug,
  resourceId,
  { page = 1, pageSize = 50, isActive } = {},
) => {
  const rid = str(resourceId)
  const { data } = await api.get(`api/catalog/resources/${rid}/variants/`, {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      page,
      page_size: pageSize,
      is_active:
        isActive === true ? 'true' : isActive === false ? 'false' : undefined,
    }),
  })
  return asList(data).map(normalizeCatalogVariant).filter((v) => v.id)
}

export const createCareCatalogVariant = async (tenantSlug, resourceId, form) => {
  const rid = str(resourceId)
  const body = {
    option_values: form.option_values || form.optionValues || {},
    price: money2(form.price),
    total_quantity: Number(form.total_quantity ?? form.totalQuantity) || 0,
    available_quantity: Number(form.available_quantity ?? form.availableQuantity) || 0,
    is_active: form.is_active !== false,
  }
  if (form.compare_at_price != null || form.compareAtPrice) {
    body.compare_at_price = money2(form.compare_at_price ?? form.compareAtPrice)
  }
  const { data } = await api.post(
    `api/catalog/resources/${rid}/variants/`,
    body,
    tenantOpts(tenantSlug),
  )
  return normalizeCatalogVariant(unwrap(data))
}

export const updateCareCatalogVariant = async (tenantSlug, resourceId, variantId, form) => {
  const rid = str(resourceId)
  const vid = str(variantId)
  const body = {
    option_values: form.option_values || form.optionValues || {},
    price: money2(form.price),
    total_quantity: Number(form.total_quantity ?? form.totalQuantity) || 0,
    available_quantity: Number(form.available_quantity ?? form.availableQuantity) || 0,
    is_active: form.is_active !== false,
  }
  if (form.compare_at_price != null || form.compareAtPrice) {
    body.compare_at_price = money2(form.compare_at_price ?? form.compareAtPrice)
  }
  const { data } = await api.patch(
    `api/catalog/resources/${rid}/variants/${vid}/`,
    body,
    tenantOpts(tenantSlug),
  )
  return normalizeCatalogVariant(unwrap(data))
}

export const deleteCareCatalogVariant = async (tenantSlug, resourceId, variantId) => {
  await api.delete(
    `api/catalog/resources/${str(resourceId)}/variants/${str(variantId)}/`,
    tenantOpts(tenantSlug),
  )
  return true
}

/** Find catalog resource by tag wix:{productId} */
export const findCatalogByWixTag = async (tenantSlug, wixProductId) => {
  const tag = `wix:${String(wixProductId)}`
  const { results } = await fetchCareCatalogResources(tenantSlug, {
    page: 1,
    pageSize: 40,
    search: tag,
    isActive: true,
  })
  const hit =
    results.find((r) => (r.tags || []).includes(tag)) ||
    results.find((r) => (r.tags || []).some((t) => String(t) === tag))
  if (!hit) return null
  return fetchCareCatalogResource(tenantSlug, hit.id)
}

/**
 * Ensure Wix product exists as CARE catalog row; return integer PKs for billing.
 * Never return Wix UUIDs.
 */
export const resolveBillingResourcePks = async (
  tenantSlug,
  {
    source,
    catalogResourceId,
    catalogVariantId,
    wixProduct,
    wixVariantId,
    wixVariantLabel,
    unitPrice,
  } = {},
) => {
  if (source === 'custom' || source === 'catalog') {
    const resource = intPk(catalogResourceId)
    if (resource == null) {
      throw new Error('Catalog resource id must be an integer PK.')
    }
    const resource_variant = intPk(catalogVariantId)
    return { resource, resource_variant }
  }

  if (source !== 'wix') {
    throw new Error('Unsupported catalog source for billing map.')
  }

  const wixId = str(wixProduct?.id || wixProduct)
  if (!wixId) throw new Error('Wix product is required.')

  let catalog = await findCatalogByWixTag(tenantSlug, wixId)

  if (!catalog) {
    const variants = Array.isArray(wixProduct?.variants) ? wixProduct.variants : []
    catalog = await createCareCatalogResource(tenantSlug, {
      name: wixProduct?.name || wixProduct?.title || 'Wix resource',
      brand: wixProduct?.brand || wixProduct?.brandName || '',
      category: wixProduct?.categoryName || '',
      description: wixProduct?.description || wixProduct?.plainDescription || '',
      total_quantity: 0,
      available_quantity: 0,
      rent_price_per_unit_per_day: money2(unitPrice || 0),
      tags: [`wix:${wixId}`, 'wix'],
      is_active: true,
      variants: variants.map((v) => ({
        option_values: {
          Type: v.label || v.name || 'Default',
          ...(v.id ? { WixVariantId: String(v.id) } : {}),
        },
        price: money2(v.amount ?? v.price ?? unitPrice ?? 0),
        compare_at_price: v.compareAtAmount ? money2(v.compareAtAmount) : undefined,
        total_quantity: 0,
        available_quantity: 0,
        is_active: true,
      })),
    })
  }

  const resource = intPk(catalog.pk ?? catalog.id)
  if (resource == null) throw new Error('Could not resolve catalog resource PK.')

  let resource_variant = null
  const wantVid = str(wixVariantId)
  const wantLabel = str(wixVariantLabel)

  if (wantVid || wantLabel) {
    let variants = catalog.variants || []
    if (!variants.length) {
      variants = await fetchCareCatalogVariants(tenantSlug, catalog.id)
    }
    let match =
      variants.find((v) => v.wixVariantId && v.wixVariantId === wantVid) ||
      variants.find((v) => wantLabel && v.label === wantLabel) ||
      null

    if (!match && (wantVid || wantLabel)) {
      match = await createCareCatalogVariant(tenantSlug, catalog.id, {
        option_values: {
          Type: wantLabel || 'Variant',
          ...(wantVid ? { WixVariantId: wantVid } : {}),
        },
        price: money2(unitPrice || 0),
        total_quantity: 0,
        available_quantity: 0,
        is_active: true,
      })
    }
    resource_variant = intPk(match?.pk ?? match?.id)
  }

  return { resource, resource_variant }
}

export const normalizePatientResource = (row = {}) => ({
  id: String(row.id ?? ''),
  invoice:
    row.invoice && typeof row.invoice === 'object'
      ? str(row.invoice.id ?? row.invoice.invoice_id)
      : row.invoice != null
        ? String(row.invoice)
        : str(row.invoice_id),
  invoiceNumber: str(row.invoice_number || row.invoice?.invoice_number),
  invoiceStatus: str(row.invoice_status || row.invoice?.status),
  patient: row.patient != null ? String(row.patient) : '',
  patientName: str(row.patient_name),
  patientPhone: str(row.patient_phone || row.patient_phone_number || row.phone),
  date: str(row.date),
  resource: intPk(row.resource),
  resourceName: str(row.resource_name),
  resourceVariant: intPk(row.resource_variant),
  resourceVariantLabel: str(row.resource_variant_label),
  description: str(row.description),
  specification: str(row.specification),
  quantity: money2(row.quantity ?? 1),
  uom: str(row.uom || 'PCS'),
  unitPrice: money2(row.unit_price ?? 0),
  discountPercent: money2(row.discount_percent ?? 0),
  gstRate: money2(row.gst_rate ?? 0),
  cgstRate: money2(row.cgst_rate ?? 0),
  sgstRate: money2(row.sgst_rate ?? 0),
  igstRate: money2(row.igst_rate ?? 0),
  hsnSac: str(row.hsn_sac || '9993'),
  taxable: money2(row.taxable_amount ?? row.taxable ?? 0),
  cgst: money2(row.cgst_amount ?? row.cgst ?? 0),
  sgst: money2(row.sgst_amount ?? row.sgst ?? 0),
  igst: money2(row.igst_amount ?? row.igst ?? 0),
  amount: money2(row.amount ?? 0),
  raw: row,
})

/** GET /api/billing/patient-resources/ */
export const fetchPatientResources = async (
  tenantSlug,
  {
    page = 1,
    pageSize = 50,
    date,
    dateGte,
    dateLte,
    patient,
    resource,
    year,
    month,
    search,
    ordering = '-date',
  } = {},
) => {
  const { data } = await api.get('api/billing/patient-resources/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      page,
      page_size: pageSize,
      date,
      date__gte: dateGte,
      date__lte: dateLte,
      patient,
      resource,
      year,
      month,
      search,
      ordering,
    }),
  })
  const results = asList(data).map(normalizePatientResource).filter((r) => r.id)
  const count = Number(data?.count)
  return {
    count: Number.isFinite(count) ? count : results.length,
    next: data?.next || null,
    previous: data?.previous || null,
    results,
  }
}

/** POST /api/billing/patient-resources/ */
export const createPatientResource = async (tenantSlug, payload) => {
  const resource = intPk(payload.resource)
  if (resource == null) {
    throw new Error('resource must be an integer catalog PK (not a Wix UUID).')
  }
  const resource_variant = intPk(payload.resource_variant ?? payload.resourceVariant)
  const body = {
    patient: payload.patient != null ? String(payload.patient) : '',
    date: str(payload.date),
    resource,
    quantity: money2(payload.quantity ?? 1),
    uom: str(payload.uom || 'PCS'),
    unit_price: money2(payload.unit_price ?? payload.unitPrice ?? 0),
    discount_percent: money2(payload.discount_percent ?? payload.discountPercent ?? 0),
    gst_rate: money2(payload.gst_rate ?? payload.gstRate ?? 0),
    cgst_rate: money2(payload.cgst_rate ?? payload.cgstRate ?? 0),
    sgst_rate: money2(payload.sgst_rate ?? payload.sgstRate ?? 0),
    igst_rate: money2(payload.igst_rate ?? payload.igstRate ?? 0),
    hsn_sac: str(payload.hsn_sac ?? payload.hsnSac ?? '9993'),
    specification: str(payload.specification),
    description: str(payload.description),
  }
  if (resource_variant != null) body.resource_variant = resource_variant

  const { data } = await api.post(
    'api/billing/patient-resources/',
    body,
    tenantOpts(tenantSlug),
  )
  return normalizePatientResource(unwrap(data))
}

/** DELETE /api/billing/patient-resources/{id}/ */
export const deletePatientResource = async (tenantSlug, id) => {
  await api.delete(`api/billing/patient-resources/${str(id)}/`, tenantOpts(tenantSlug))
  return { id: str(id) }
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const blobError = async (err) => {
  const data = err?.response?.data
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      const text = await data.text()
      try {
        err.response.data = JSON.parse(text)
      } catch {
        err.response.data = text
      }
    } catch {
      /* keep original */
    }
  }
  return err
}

const filenameFromDisposition = (header, fallback) => {
  const raw = String(header || '')
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(raw)
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''))
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(raw)
  return plain ? plain[1].trim() : fallback
}

/** GET /api/catalog/resources/bulk-import-template/ → .xlsx blob */
export const downloadResourceBulkImportTemplate = async (tenantSlug) => {
  try {
    const res = await api.get('api/catalog/resources/bulk-import-template/', {
      ...tenantOpts(tenantSlug),
      responseType: 'blob',
      headers: { Accept: XLSX_MIME },
    })
    const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: XLSX_MIME })
    const filename = filenameFromDisposition(
      res.headers?.['content-disposition'],
      'resource-bulk-import-template.xlsx',
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    return { filename }
  } catch (err) {
    throw await blobError(err)
  }
}

/** POST /api/catalog/resources/bulk-import/ (multipart) */
export const importResourceBulkExcel = async (
  tenantSlug,
  file,
  { venue, service, category } = {},
) => {
  if (!file) throw new Error('Choose an Excel file to import.')
  const body = new FormData()
  body.append('file', file)
  body.append('import_usage', 'true')
  body.append('dry_run', 'false')
  if (str(venue)) body.append('venue', str(venue))
  if (str(service)) body.append('service', str(service))
  if (str(category)) body.append('category', str(category))
  const { data } = await api.post('api/catalog/resources/bulk-import/', body, tenantOpts(tenantSlug))
  const raw = unwrap(data) || {}
  const summary = raw.summary && typeof raw.summary === 'object' ? raw.summary : {}
  const usage = raw.usage && typeof raw.usage === 'object' ? raw.usage : {}
  const resources = raw.resources && typeof raw.resources === 'object' ? raw.resources : {}
  const n = (v) => Number(v) || 0
  return {
    dryRun: Boolean(raw.dry_run),
    resourcesCreated: n(summary.resources_created ?? resources.summary?.created),
    resourcesUpdated: n(summary.resources_updated ?? resources.summary?.updated),
    resourcesFailed: n(summary.resources_failed ?? resources.summary?.failed),
    usageCreated: n(summary.usage_created ?? usage.created_count),
    usageSkipped: n(summary.usage_skipped ?? usage.skipped_count),
    usageFailed: n(summary.usage_failed ?? usage.failed_count),
    invoicesAffected: n(
      summary.invoices_affected ??
        (Array.isArray(usage.invoices_affected) ? usage.invoices_affected.length : 0),
    ),
    raw,
  }
}

export const resourceInvoicePk = (row = {}) => {
  const id = row.id ?? row.invoice_id ?? row.invoice
  if (id && typeof id === 'object') return str(id.id ?? id.invoice_id ?? '')
  return str(id ?? '')
}

/** GET /api/billing/resource-invoices/{id}/ */
export const fetchResourceInvoice = async (tenantSlug, invoiceId) => {
  const id = str(invoiceId)
  if (!id) throw new Error('Invoice id is required.')
  const { data } = await api.get(`api/billing/resource-invoices/${id}/`, tenantOpts(tenantSlug))
  return normalizeResourceInvoice(unwrap(data))
}

/** POST /api/billing/resource-invoices/{id}/send-whatsapp/ (multipart phone + PDF) */
export const sendResourceInvoiceWhatsApp = async (tenantSlug, invoiceId, { phone, file }) => {
  const id = str(invoiceId)
  if (!id) throw new Error('Invoice id is required.')
  if (!file) throw new Error('A PDF file is required to send on WhatsApp.')
  const body = new FormData()
  body.append('phone', str(phone))
  body.append('file', file, file.name || 'invoice.pdf')
  const { data } = await api.post(
    `api/billing/resource-invoices/${id}/send-whatsapp/`,
    body,
    tenantOpts(tenantSlug),
  )
  return unwrap(data) || {}
}

export const normalizeResourceInvoice = (row = {}) => {
  const items = Array.isArray(row.items) ? row.items : []
  const aggregated = Array.isArray(row.aggregated_items) ? row.aggregated_items : []
  const period = row.billing_period && typeof row.billing_period === 'object' ? row.billing_period : {}
  return {
    id: resourceInvoicePk(row),
    invoiceNumber: str(row.invoice_number),
    status: str(row.status),
    patient: row.patient != null ? String(row.patient) : '',
    patientName: str(row.patient_name),
    patientAddress: str(row.patient_address || row.billing_address),
    patientEmail: str(row.patient_email || row.email),
    patientPhone: str(row.patient_phone || row.patient_phone_number || row.phone),
    patientState: str(row.patient_state || row.state),
    issueDate: str(row.issue_date),
    dueDate: str(row.due_date),
    subtotal: money2(row.subtotal ?? 0),
    cgst: money2(row.cgst_amount ?? row.cgst ?? 0),
    sgst: money2(row.sgst_amount ?? row.sgst ?? 0),
    igst: money2(row.igst_amount ?? row.igst ?? 0),
    total: money2(row.total_amount ?? row.total ?? 0),
    paid: money2(row.paid_amount ?? 0),
    remaining: money2(row.remaining_amount ?? 0),
    terms: str(row.terms),
    notes: str(row.notes),
    billingMonth: str(row.billing_month || period.month),
    periodStart: str(period.period_start),
    periodEnd: str(period.period_end),
    year: period.year != null ? Number(period.year) : null,
    month: period.month != null ? Number(period.month) : null,
    items: items.map((it) => ({
      id: String(it.id ?? `${it.resource}-${it.date}`),
      date: str(it.date),
      resourceName: str(it.resource_name || it.item),
      variantLabel: str(it.resource_variant_label || it.specification),
      hsn: str(it.hsn_sac || it.hsn || '9993'),
      qty: money2(it.quantity ?? it.qty ?? 0),
      uom: str(it.uom || 'PCS'),
      unitPrice: money2(it.unit_price ?? 0),
      discountPercent: money2(it.discount_percent ?? 0),
      gstRate: money2(it.gst_rate ?? 0),
      taxable: money2(it.taxable_amount ?? it.taxable ?? 0),
      amount: money2(it.amount ?? it.total ?? 0),
      raw: it,
    })),
    aggregatedItems: aggregated,
    payments: Array.isArray(row.payments) ? row.payments : [],
    raw: row,
  }
}

/** GET /api/billing/resource-invoices/month-end/ */
export const fetchResourceInvoiceMonthEnd = async (
  tenantSlug,
  { patient, year, month, billingMonth } = {},
) => {
  const ym =
    billingMonth ||
    (year && month
      ? `${year}-${String(month).padStart(2, '0')}`
      : '')
  const { data } = await api.get('api/billing/resource-invoices/month-end/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      patient,
      year,
      month,
      billing_month: ym,
    }),
  })
  return normalizeResourceInvoice(unwrap(data))
}

/** POST /api/billing/resource-invoices/month-end/ */
export const issueResourceInvoiceMonthEnd = async (
  tenantSlug,
  { patient, billingMonth },
) => {
  const { data } = await api.post(
    'api/billing/resource-invoices/month-end/',
    {
      patient: patient != null ? String(patient) : '',
      billing_month: str(billingMonth),
    },
    tenantOpts(tenantSlug),
  )
  return normalizeResourceInvoice(unwrap(data))
}

/** POST /api/billing/resource-invoices/{id}/void/ */
export const voidResourceInvoice = async (tenantSlug, invoiceId) => {
  const id = str(invoiceId)
  if (!id) throw new Error('Invoice id is required to void.')
  const { data } = await api.post(
    `api/billing/resource-invoices/${id}/void/`,
    {},
    tenantOpts(tenantSlug),
  )
  return normalizeResourceInvoice(unwrap(data) || { id })
}

/** GET /api/billing/resource-invoices/ */
export const fetchResourceInvoices = async (
  tenantSlug,
  { page = 1, pageSize = 20, patient, status, year, month, search, ordering = '-issue_date' } = {},
) => {
  const { data } = await api.get('api/billing/resource-invoices/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      page,
      page_size: pageSize,
      patient,
      status,
      year,
      month,
      search,
      ordering,
    }),
  })
  const results = asList(data).map(normalizeResourceInvoice).filter((r) => r.id)
  const count = Number(data?.count)
  return {
    count: Number.isFinite(count) ? count : results.length,
    next: data?.next || null,
    previous: data?.previous || null,
    results,
  }
}

/** Build GST split for map modal (guide §7). */
export const gstSplitFromUi = (mode, halfOrTotal) => {
  const rate = Number(halfOrTotal) || 0
  if (mode === 'igst') {
    return {
      gst_rate: money2(rate),
      cgst_rate: '0.00',
      sgst_rate: '0.00',
      igst_rate: money2(rate),
    }
  }
  // CGST + SGST: UI selects half-rate
  return {
    gst_rate: money2(rate * 2),
    cgst_rate: money2(rate),
    sgst_rate: money2(rate),
    igst_rate: '0.00',
  }
}
