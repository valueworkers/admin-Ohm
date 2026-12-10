import api from './axiosClient'

const asList = (data) => {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.results)) return data.results
  if (Array.isArray(data?.result)) return data.result
  if (Array.isArray(data?.data?.results)) return data.data.results
  if (Array.isArray(data?.data)) return data.data
  return []
}

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'ALL'),
  )

const tenantOpts = (tenantSlug) => {
  const slug = String(tenantSlug || '').trim()
  if (!slug) throw new Error('Select a tenant first so X-Tenant can be sent.')
  return { xTenant: slug }
}

const str = (v) => String(v ?? '').trim()

const addressText = (value) => {
  if (!value) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'object') {
    return str(value.address || value.line1 || value.full || value.location || '')
  }
  return str(value)
}

const patientOf = (row = {}) =>
  row.patient && typeof row.patient === 'object' ? row.patient : {}

const firstSecondaryLocality = (row = {}) => {
  const list = Array.isArray(row.secondary_orders)
    ? row.secondary_orders
    : Array.isArray(row.secondary_bookings)
      ? row.secondary_bookings
      : []
  for (const so of list) {
    const loc = str(so?.location_locality) || addressText(so?.client_address)
    if (loc) return loc
  }
  return ''
}

const primaryLocation = (row = {}) =>
  str(row.location) ||
  str(row.location_locality) ||
  str(row.venue_name) ||
  addressText(row.client_address)

const secondaryLocation = (row = {}) =>
  str(row.location_locality) ||
  addressText(row.client_address) ||
  str(row.venue_name)

export const BOOKING_TYPE_OPTIONS = [
  { value: 'ALL', label: 'All location types' },
  { value: 'IN_HOUSE', label: 'In House' },
  { value: 'OPD', label: 'OPD' },
  { value: 'CLIENT_SIDE', label: 'Client Side' },
]

export const BOOKING_STATUS_FILTERS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'YET_TO_START', label: 'Yet to start' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'FULFILLED', label: 'Fulfilled' },
  { value: 'UNFULFILLED', label: 'Unfulfilled' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

export const BOOKING_ORDERING_OPTIONS = [
  { value: 'patient__first_name', label: 'Patient Name A–Z' },
  { value: '-patient__first_name', label: 'Patient Name Z–A' },
  { value: '-end_datetime', label: 'Ending date ↓' },
  { value: 'end_datetime', label: 'Ending date ↑' },
  { value: 'auto_continue', label: 'Auto-renew ↑' },
  { value: '-auto_continue', label: 'Auto-renew ↓' },
]

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100]

/** Allowed status moves for change_status UI. */
export const STATUS_TRANSITIONS = {
  DRAFT: ['BOOKED', 'CANCELLED'],
  BOOKED: ['CANCELLED', 'HOLD', 'DELAYED'],
  YET_TO_START: ['CANCELLED', 'HOLD', 'MODIFIED', 'RESCHEDULED'],
  IN_PROGRESS: [
    'CANCELLED',
    'UNFULFILLED',
    'PARTIALLY_FULFILLED',
    'MODIFIED',
    'RESCHEDULED',
  ],
  HOLD: ['BOOKED', 'CANCELLED', 'IN_PROGRESS'],
  UNFULFILLED: ['FULFILLED', 'PARTIALLY_FULFILLED'],
}

export const LOBBY_STATUS_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'LOBBY', label: 'Lobby' },
  { value: 'HOLD', label: 'Hold' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

export const LOBBY_ACTIONS = ['APPROVE', 'HOLD', 'REJECT']

/** Primary booking — GET /api/billing/bookings/ */
export const normalizePrimaryBooking = (row = {}) => {
  const patient = patientOf(row)
  const emergencyContact = str(patient.emergency_contact)
  const emergencyPhone = str(patient.emergency_phone)
  return {
    id: str(row.id),
    orderId: str(row.order_id),
    bookingEntity: str(row.booking_entity),
    bookingType: str(row.booking_type),
    status: str(row.status),
    patientId: str(patient.patient_id || row.patient_id),
    patientPk: patient.id != null ? str(patient.id) : '',
    patientName: str(patient.name || row.patient_name),
    phone: str(patient.phone || row.phone),
    email: str(patient.email || row.email),
    age: patient.age ?? row.age ?? null,
    packageName: str(row.package_name),
    packageId: row.package ?? row.package_id ?? null,
    serviceName: str(row.service_name),
    serviceId: row.service ?? row.service_id ?? null,
    locationType: str(row.booking_type),
    locality: firstSecondaryLocality(row),
    location: primaryLocation(row),
    venueName: str(row.venue_name),
    venue: row.venue ?? null,
    userEmail: str(row.user_email),
    startDatetime: row.start_datetime || '',
    endDatetime: row.end_datetime || '',
    autoContinue: Boolean(row.auto_continue),
    emergencyContact,
    emergencyPhone,
    emergencyDisplay: [emergencyContact, emergencyPhone].filter(Boolean).join(' · '),
    totalBill: row.total_bill ?? null,
    subtotal: row.subtotal ?? null,
    discountAmount: row.discount_amount ?? '',
    premiumAmount: row.premium_amount ?? '',
    createdAt: row.created_at || '',
    modifiedAt: row.modified_at || row.updated_at || '',
    raw: row,
  }
}

/** Secondary period — GET /api/billing/secondary-bookings/?primary_order= */
export const normalizeSecondaryBooking = (row = {}) => ({
  id: str(row.id),
  orderId: str(row.order_id),
  primaryOrderId: str(
    row.primary_order ?? row.primary_order_id ?? row.primary_booking ?? '',
  ),
  serviceName: str(row.service_name),
  packageName: str(row.package_name || row.service_package_name),
  packageId: row.package ?? row.package_id ?? null,
  status: str(row.status),
  bookingType: str(row.booking_type),
  bookingEntity: str(row.booking_entity),
  location: secondaryLocation(row),
  startDatetime: row.start_datetime || '',
  endDatetime: row.end_datetime || '',
  createdAt: row.created_at || '',
  modifiedAt: row.modified_at || row.updated_at || '',
  subtotal: row.subtotal ?? row.service_total_price ?? null,
  discountAmount: row.discount_amount ?? '',
  premiumAmount: row.premium_amount ?? '',
  raw: row,
})

/** Lobby primary row — GET /api/billing/lobby/ */
export const normalizeLobbyBooking = (row = {}) => {
  const patient = patientOf(row)
  return {
    ...normalizePrimaryBooking(row),
    patientName: str(patient.name || row.patient_name),
    phone: str(patient.phone || row.phone),
    serviceName: str(row.service_name || row.service?.name || ''),
    packageName: str(row.package_name || ''),
    secondaryOrders: Array.isArray(row.secondary_orders)
      ? row.secondary_orders.map(normalizeSecondaryBooking)
      : [],
  }
}

const toIstDatetime = (date, time = '09:00') => {
  const d = str(date)
  if (!d) return ''
  const t = str(time) || '09:00'
  const hhmm = t.length === 5 ? `${t}:00` : t
  return `${d}T${hhmm}+05:30`
}

export const splitDatetime = (value) => {
  if (!value) return { date: '', time: '09:00' }
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) {
    const m = String(value).match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/)
    if (m) return { date: m[1], time: m[2] }
    return { date: String(value).slice(0, 10), time: '09:00' }
  }
  const pad = (n) => String(n).padStart(2, '0')
  // Display in local; API uses IST offset on write
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  }
}

export const buildBookingEditBody = (form = {}) => {
  const body = {
    start_datetime: toIstDatetime(form.startDate, form.startTime || '09:00'),
    end_datetime: toIstDatetime(form.endDate, form.endTime || '18:00'),
  }
  if (form.packageId !== '' && form.packageId != null) {
    const pkg = Number(form.packageId)
    if (Number.isFinite(pkg)) body.package = pkg
  }
  if (form.discountAmount !== '' && form.discountAmount != null) {
    const n = Number(form.discountAmount)
    if (Number.isFinite(n)) body.discount_amount = n
  }
  if (form.premiumAmount !== '' && form.premiumAmount != null) {
    const n = Number(form.premiumAmount)
    if (Number.isFinite(n)) body.premium_amount = n
  }
  return body
}

const money2 = (value) => {
  const n = Number(value)
  return (Number.isFinite(n) ? n : 0).toFixed(2)
}

/** POST /api/billing/bookings/ */
export const createPrimaryBooking = async (tenantSlug, form = {}) => {
  const patient = String(form.patient || form.patientId || '').trim()
  const pkg = String(form.package || form.packageId || '').trim()
  if (!patient) throw new Error('Patient is required.')
  if (!pkg) throw new Error('Package is required.')

  const body = {
    patient,
    package: Number(pkg) || pkg,
    start_datetime: toIstDatetime(form.startDate, form.startTime || '09:00'),
    end_datetime: toIstDatetime(form.endDate, form.endTime || '18:00'),
    discount_amount: money2(form.discountAmount ?? 0),
    premium_amount: money2(form.premiumAmount ?? 0),
    auto_continue: Boolean(form.autoContinue),
    notes: String(form.notes || ''),
  }

  const bookingType = String(form.bookingType || '').toUpperCase()
  if (bookingType) body.booking_type = bookingType

  const venue = String(form.venue || form.venueId || '').trim()
  const clientAddress = String(form.clientAddress || form.client_address || '').trim()
  if (bookingType === 'CLIENT_SIDE' || bookingType === 'AT_HOME') {
    if (clientAddress) body.client_address = clientAddress
    else if (venue) body.venue = Number(venue) || venue
  } else if (venue) {
    body.venue = Number(venue) || venue
  }

  const { data } = await api.post('api/billing/bookings/', body, tenantOpts(tenantSlug))
  return normalizePrimaryBooking(data?.data || data)
}

/** DELETE /api/billing/bookings/{id}/ */
export const deletePrimaryBooking = async (tenantSlug, bookingId) => {
  const id = String(bookingId ?? '').trim()
  if (!id) throw new Error('Booking id is required.')
  await api.delete(`api/billing/bookings/${id}/`, tenantOpts(tenantSlug))
  return { id }
}

/** POST /api/billing/bookings/{id}/create-ternary-service/ */
export const createTernaryService = async (tenantSlug, bookingId, form = {}) => {
  const id = String(bookingId ?? '').trim()
  if (!id) throw new Error('Booking id is required.')
  const body = {
    service: String(form.service || form.serviceId || '').trim(),
    package: String(form.package || form.packageId || '').trim(),
    start_datetime: toIstDatetime(form.startDate, form.startTime || '09:00'),
    end_datetime: toIstDatetime(form.endDate, form.endTime || '18:00'),
    discount_amount: money2(form.discountAmount ?? 0),
    premium_amount: money2(form.premiumAmount ?? 0),
  }
  const venue = String(form.venue || form.venueId || '').trim()
  if (venue) body.venue = venue
  const { data } = await api.post(
    `api/billing/bookings/${id}/create-ternary-service/`,
    body,
    tenantOpts(tenantSlug),
  )
  return data
}

/** GET /api/billing/bookings/ */
export const fetchPrimaryBookings = async (
  tenantSlug,
  {
    page = 1,
    pageSize = 20,
    status,
    search,
    bookingType,
    serviceId,
    startDate,
    endDate,
    pastOrder,
    ongoing,
    upcoming,
    ordering = '-end_datetime',
  } = {},
) => {
  const { data } = await api.get('api/billing/bookings/', {
    params: cleanParams({
      page,
      page_size: pageSize,
      status,
      search,
      booking_type: bookingType,
      service_id: serviceId,
      start_date: startDate,
      end_date: endDate,
      past_order: pastOrder ? true : undefined,
      ongoing: ongoing ? true : undefined,
      upcoming: upcoming ? true : undefined,
      ordering,
    }),
    ...tenantOpts(tenantSlug),
  })
  return {
    count: Number(data?.count) || asList(data).length,
    next: data?.next || null,
    previous: data?.previous || null,
    currentPage: Number(data?.current_page) || page,
    totalPages: Number(data?.total_pages) || Math.max(1, Math.ceil((Number(data?.count) || 0) / pageSize)),
    results: asList(data).map(normalizePrimaryBooking),
  }
}

/** GET /api/billing/secondary-bookings/?primary_order= */
export const fetchSecondaryBookings = async (
  tenantSlug,
  primaryOrderId,
  { page = 1, pageSize = 50 } = {},
) => {
  const id = String(primaryOrderId ?? '').trim()
  if (!id) throw new Error('Primary booking id is required.')

  const { data } = await api.get('api/billing/secondary-bookings/', {
    params: cleanParams({
      primary_order: id,
      page,
      page_size: pageSize,
    }),
    ...tenantOpts(tenantSlug),
  })
  return {
    count: Number(data?.count) || asList(data).length,
    next: data?.next || null,
    previous: data?.previous || null,
    results: asList(data).map(normalizeSecondaryBooking),
  }
}

/** PATCH /api/billing/bookings/{id}/ */
export const patchPrimaryBooking = async (tenantSlug, bookingId, body) => {
  const id = String(bookingId ?? '').trim()
  if (!id) throw new Error('Booking id is required.')
  const { data } = await api.patch(`api/billing/bookings/${id}/`, body, tenantOpts(tenantSlug))
  return normalizePrimaryBooking(data?.data || data)
}

/** PATCH /api/billing/bookings/{id}/ — auto_continue */
export const patchPrimaryAutoContinue = async (tenantSlug, bookingId, autoContinue) =>
  patchPrimaryBooking(tenantSlug, bookingId, { auto_continue: Boolean(autoContinue) })

/** PATCH /api/billing/bookings/{id}/change_status/ */
export const changePrimaryBookingStatus = async (tenantSlug, bookingId, status) => {
  const id = String(bookingId ?? '').trim()
  if (!id) throw new Error('Booking id is required.')
  const { data } = await api.patch(
    `api/billing/bookings/${id}/change_status/`,
    { status: String(status || '').trim() },
    tenantOpts(tenantSlug),
  )
  return data
}

/** PATCH /api/billing/secondary-bookings/{id}/ */
export const patchSecondaryBooking = async (tenantSlug, secondaryId, body) => {
  const id = String(secondaryId ?? '').trim()
  if (!id) throw new Error('Secondary booking id is required.')
  const { data } = await api.patch(
    `api/billing/secondary-bookings/${id}/`,
    body,
    tenantOpts(tenantSlug),
  )
  return normalizeSecondaryBooking(data?.data || data)
}

/** GET /api/billing/lobby/?status= */
export const fetchLobbyBookings = async (
  tenantSlug,
  { page = 1, pageSize = 20, status } = {},
) => {
  const { data } = await api.get('api/billing/lobby/', {
    params: cleanParams({
      page,
      page_size: pageSize,
      status,
    }),
    ...tenantOpts(tenantSlug),
  })
  return {
    count: Number(data?.count) || asList(data).length,
    next: data?.next || null,
    previous: data?.previous || null,
    currentPage: Number(data?.current_page) || page,
    totalPages:
      Number(data?.total_pages) ||
      Math.max(1, Math.ceil((Number(data?.count) || 0) / pageSize)),
    results: asList(data).map(normalizeLobbyBooking),
  }
}

/** POST /api/billing/lobby/{primaryId}/bulk-action/ */
export const lobbyBulkAction = async (
  tenantSlug,
  primaryId,
  { ids, action, reason = '', notifyCustomer = false },
) => {
  const id = String(primaryId ?? '').trim()
  if (!id) throw new Error('Primary booking id is required.')
  const list = (Array.isArray(ids) ? ids : []).map((x) => Number(x) || x).filter(Boolean)
  if (!list.length) throw new Error('Select at least one secondary booking.')
  const act = String(action || '').trim().toUpperCase()
  if (!LOBBY_ACTIONS.includes(act)) throw new Error('Invalid lobby action.')

  const { data } = await api.post(
    `api/billing/lobby/${id}/bulk-action/`,
    {
      ids: list,
      action: act,
      reason: String(reason || ''),
      notify_customer: Boolean(notifyCustomer),
    },
    tenantOpts(tenantSlug),
  )
  return data
}
