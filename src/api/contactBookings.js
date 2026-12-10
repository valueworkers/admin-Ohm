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

const str = (v) => String(v ?? '').trim()

const patientOf = (row = {}) =>
  row.patient && typeof row.patient === 'object' ? row.patient : {}

const serviceOf = (row = {}) =>
  row.service && typeof row.service === 'object' ? row.service : {}

export const normalizeContactBooking = (row = {}) => {
  const patient = patientOf(row)
  const service = serviceOf(row)
  return {
    id: str(row.id),
    patientId: str(patient.id || row.patient),
    patientName: str(patient.name || patient.full_name || row.patient_name),
    patientPhone: str(patient.phone || row.mobile || row.phone),
    serviceId: str(service.id || row.service),
    serviceName: str(service.name || row.service_name),
    location: str(row.address || row.location || ''),
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    description: str(row.description),
    raw: row,
  }
}

export const buildContactBookingBody = (form = {}) => ({
  patient: str(form.patient || form.patientId),
  service: str(form.service || form.serviceId),
  address: str(form.address || form.location),
  start_date: str(form.startDate || form.start_date),
  end_date: str(form.endDate || form.end_date),
  description: str(form.description),
})

/** GET /api/billing/contact-bookings/ */
export const fetchContactBookings = async (tenantSlug, { page = 1, pageSize = 50 } = {}) => {
  const { data } = await api.get('api/billing/contact-bookings/', {
    params: { page, page_size: pageSize },
    ...tenantOpts(tenantSlug),
  })
  return {
    count: Number(data?.count) || asList(data).length,
    results: asList(data).map(normalizeContactBooking),
  }
}

/** POST /api/billing/contact-bookings/ */
export const createContactBooking = async (tenantSlug, form) => {
  const { data } = await api.post(
    'api/billing/contact-bookings/',
    buildContactBookingBody(form),
    tenantOpts(tenantSlug),
  )
  return normalizeContactBooking(unwrap(data))
}

/** DELETE /api/billing/contact-bookings/{id}/ */
export const deleteContactBooking = async (tenantSlug, id) => {
  const key = str(id)
  if (!key) throw new Error('Contact booking id is required.')
  await api.delete(`api/billing/contact-bookings/${key}/`, tenantOpts(tenantSlug))
  return { id: key }
}
