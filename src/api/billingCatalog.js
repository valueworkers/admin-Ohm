import api from './axiosClient'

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

const money2 = (value) => {
  const n = Number(value)
  return (Number.isFinite(n) ? n : 0).toFixed(2)
}

const idOf = (value) =>
  value != null && typeof value === 'object' ? String(value.id ?? '') : String(value ?? '')

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'all'),
  )

const addressFromRow = (row = {}) => {
  const addr =
    row.address && typeof row.address === 'object' ? row.address : {}
  return {
    line1: String(addr.line1 || row.address_line1 || '').trim(),
    line2: String(addr.line2 || row.address_line2 || '').trim(),
    locality: String(addr.locality || row.locality || '').trim(),
    city: String(addr.city || row.city || '').trim(),
    state: String(addr.state || row.state || '').trim(),
    pincode: String(addr.pincode || row.postal_code || row.pincode || '').trim(),
  }
}

/** Billing location — /api/billing/locations/ */
export const normalizeLocation = (row = {}) => {
  const address = addressFromRow(row)
  return {
    ...row,
    id: row.id != null ? String(row.id) : '',
    name: String(row.name || row.building_name || '').trim(),
    phone: String(row.phone || '').trim(),
    email: String(row.email || '').trim(),
    address,
    // Flat aliases for table/forms
    building_name: String(row.name || row.building_name || '').trim(),
    address_line1: address.line1,
    address_line2: address.line2,
    locality: address.locality,
    city: address.city,
    state: address.state,
    postal_code: address.pincode,
  }
}

export const buildLocationBody = (form = {}) => ({
  name: String(form.name || form.building_name || '').trim(),
  phone: String(form.phone || '').trim(),
  email: String(form.email || '').trim(),
  address: {
    line1: String(form.address?.line1 || form.address_line1 || '').trim(),
    line2: String(form.address?.line2 || form.address_line2 || '').trim(),
    locality: String(form.address?.locality || form.locality || '').trim(),
    city: String(form.address?.city || form.city || '').trim(),
    state: String(form.address?.state || form.state || '').trim(),
    pincode: String(
      form.address?.pincode || form.postal_code || form.pincode || '',
    ).trim(),
  },
})

/** API package_type: IN_HOUSE | CLIENT_SIDE | OPD */
export const PACKAGE_TYPES = ['IN_HOUSE', 'CLIENT_SIDE', 'OPD']

/** Billing package — /api/billing/packages/ (resource target) */
export const normalizePackage = (row = {}) => {
  const rawType = String(row.package_type || 'IN_HOUSE').toUpperCase()
  const package_type = PACKAGE_TYPES.includes(rawType) ? rawType : rawType || 'IN_HOUSE'
  const resourceRaw = row.resource
  const resourceId = idOf(resourceRaw)
  const resourceName =
    String(row.resource_name || '').trim() ||
    (resourceRaw && typeof resourceRaw === 'object'
      ? String(resourceRaw.name || resourceRaw.label || '').trim()
      : '')
  return {
    ...row,
    id: row.id != null ? String(row.id) : '',
    name: String(row.name || ''),
    description: String(row.description || ''),
    price: money2(row.price),
    registration_fees: money2(row.registration_fees ?? row.registrationFees ?? 0),
    package_type,
    period: String(row.period || 'MONTHLY'),
    resource: resourceId,
    resource_name: resourceName,
    object_id: String(row.object_id ?? row.objectId ?? ''),
    belongs_to_type: String(row.belongs_to_type || row.belongsToType || ''),
    is_active: row.is_active !== false && row.is_deleted !== true,
  }
}

/** Create: price/registration as numbers; update: price as "25000.00" string. */
export const buildPackageBody = (form = {}, { forUpdate = false } = {}) => {
  const objectIdRaw = form.object_id ?? form.objectId
  const objectIdNum = Number(objectIdRaw)
  const priceNum = Number(form.price)
  const regNum = Number(form.registration_fees ?? form.registrationFees ?? 0)
  const body = {
    object_id: Number.isFinite(objectIdNum) ? objectIdNum : String(objectIdRaw || '').trim(),
    name: String(form.name || '').trim(),
    description: String(form.description || '').trim(),
    price: forUpdate
      ? money2(priceNum)
      : Number.isFinite(priceNum)
        ? priceNum
        : 0,
    registration_fees: Number.isFinite(regNum) ? regNum : 0,
    period: String(form.period || 'MONTHLY'),
    belongs_to_type:
      String(form.belongs_to_type || form.belongsToType || 'service').trim() || 'service',
  }
  if (forUpdate || typeof form.is_active === 'boolean' || form.is_active != null) {
    body.is_active = form.is_active !== false
  }
  return body
}

/** GET /api/billing/locations/ */
export const fetchLocations = async (tenantSlug, { page = 1, pageSize = 100 } = {}) => {
  const { data } = await api.get('api/billing/locations/', {
    params: { page, page_size: pageSize },
    ...tenantOpts(tenantSlug),
  })
  return asList(data).map(normalizeLocation)
}

/** POST /api/billing/locations/ */
export const createLocation = async (tenantSlug, form) => {
  const { data } = await api.post(
    'api/billing/locations/',
    buildLocationBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeLocation(unwrap(data))
}

/** GET /api/billing/locations/:id/ */
export const fetchLocation = async (tenantSlug, locationId) => {
  const id = requireId(locationId, 'Location')
  const { data } = await api.get(`api/billing/locations/${id}/`, tenantOpts(tenantSlug))
  return normalizeLocation(unwrap(data))
}

/** PATCH /api/billing/locations/:id/ */
export const updateLocation = async (tenantSlug, locationId, form) => {
  const id = requireId(locationId, 'Location')
  const { data } = await api.patch(
    `api/billing/locations/${id}/`,
    buildLocationBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeLocation(unwrap(data))
}

/** PUT /api/billing/locations/:id/ */
export const replaceLocation = async (tenantSlug, locationId, form) => {
  const id = requireId(locationId, 'Location')
  const { data } = await api.put(
    `api/billing/locations/${id}/`,
    buildLocationBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeLocation(unwrap(data))
}

/** DELETE /api/billing/locations/:id/ */
export const deleteLocation = async (tenantSlug, locationId) => {
  const id = requireId(locationId, 'Location')
  await api.delete(`api/billing/locations/${id}/`, tenantOpts(tenantSlug))
  return { id }
}

/** GET /api/billing/packages/ */
export const fetchPackages = async (
  tenantSlug,
  { page = 1, pageSize = 100, packageType, period, objectId, isActive } = {},
) => {
  const { data } = await api.get('api/billing/packages/', {
    params: cleanParams({
      page,
      page_size: pageSize,
      package_type: packageType,
      period,
      object_id: objectId,
      is_active: isActive,
    }),
    ...tenantOpts(tenantSlug),
  })
  return asList(data).map(normalizePackage)
}

/**
 * GET /api/billing/packages/by_belongs_to/?entity=&id=
 * entity: service | Venue (also tries venue)
 * Fallback: GET /api/billing/packages/?object_id=&package_type=&is_active=true
 */
export const fetchPackagesByBelongsTo = async (
  tenantSlug,
  { entity, id, packageType, entities } = {},
) => {
  const objectId = requireId(id, 'Belongs-to')
  const primary = String(entity || 'service').trim() || 'service'
  const tryEntities = [
    ...new Set(
      (Array.isArray(entities) && entities.length ? entities : [primary]).map((e) =>
        String(e || '').trim(),
      ).filter(Boolean),
    ),
  ]

  let lastErr = null
  for (const ent of tryEntities) {
    try {
      const { data } = await api.get('api/billing/packages/by_belongs_to/', {
        params: cleanParams({ entity: ent, id: objectId }),
        ...tenantOpts(tenantSlug),
      })
      return asList(data).map(normalizePackage)
    } catch (err) {
      lastErr = err
      const status = err?.response?.status
      if (status && status !== 404 && status !== 400) throw err
    }
  }

  try {
    return await fetchPackages(tenantSlug, {
      objectId,
      packageType,
      isActive: true,
      pageSize: 100,
    })
  } catch (fallbackErr) {
    throw lastErr || fallbackErr
  }
}

/** POST /api/billing/packages/ */
export const createPackage = async (tenantSlug, form) => {
  const { data } = await api.post(
    'api/billing/packages/',
    buildPackageBody(form, { forUpdate: false }),
    tenantOpts(tenantSlug),
  )
  return normalizePackage(unwrap(data))
}

/** GET /api/billing/packages/:id/ */
export const fetchPackage = async (tenantSlug, packageId) => {
  const id = requireId(packageId, 'Package')
  const { data } = await api.get(`api/billing/packages/${id}/`, tenantOpts(tenantSlug))
  return normalizePackage(unwrap(data))
}

/** PATCH /api/billing/packages/:id/ */
export const updatePackage = async (tenantSlug, packageId, form) => {
  const id = requireId(packageId, 'Package')
  const { data } = await api.patch(
    `api/billing/packages/${id}/`,
    buildPackageBody(form, { forUpdate: true }),
    tenantOpts(tenantSlug),
  )
  return normalizePackage(unwrap(data))
}

/** PUT /api/billing/packages/:id/ */
export const replacePackage = async (tenantSlug, packageId, form) => {
  const id = requireId(packageId, 'Package')
  const { data } = await api.put(
    `api/billing/packages/${id}/`,
    buildPackageBody(form, { forUpdate: true }),
    tenantOpts(tenantSlug),
  )
  return normalizePackage(unwrap(data))
}

/** DELETE /api/billing/packages/:id/ */
export const deletePackage = async (tenantSlug, packageId) => {
  const id = requireId(packageId, 'Package')
  await api.delete(`api/billing/packages/${id}/`, tenantOpts(tenantSlug))
  return { id }
}
