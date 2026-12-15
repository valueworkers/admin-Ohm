import api from './axiosClient'

const unwrap = (data) => data?.data || data

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'all'),
  )

const num = (v, fallback = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

const moneyStr = (v) => {
  if (v == null || v === '') return '0.00'
  const n = Number(v)
  return Number.isFinite(n) ? n.toFixed(2) : String(v)
}

/**
 * GET /api/platform/home-dashboard/
 * Super Admin: omit X-Tenant. Tenant Admin: pass tenantSlug → X-Tenant.
 */
export const fetchHomeDashboard = async ({
  period = 'all',
  startDate,
  endDate,
  tenantSlug,
} = {}) => {
  const slug = String(tenantSlug || '').trim()
  const { data } = await api.get('api/platform/home-dashboard/', {
    params: cleanParams({
      period: period === 'all' ? undefined : period,
      start_date: startDate,
      end_date: endDate,
    }),
    ...(slug ? { xTenant: slug } : {}),
  })
  const row = unwrap(data) || {}
  const tenantsByStatus =
    row.tenants_by_status && typeof row.tenants_by_status === 'object'
      ? row.tenants_by_status
      : {}
  const subscriptionsByStatus =
    row.subscriptions_by_status && typeof row.subscriptions_by_status === 'object'
      ? row.subscriptions_by_status
      : {}
  const recent = Array.isArray(row.recent_onboarding_requests)
    ? row.recent_onboarding_requests
    : []

  return {
    date: String(row.date || ''),
    period: String(row.period || period || 'all'),
    startDate: row.start_date || null,
    endDate: row.end_date || null,
    currency: String(row.currency || 'INR'),
    noOfTenants: num(row.no_of_tenants),
    noOfVendors: num(row.no_of_vendors),
    noOfEmployees: num(row.no_of_employees),
    noOfBookings: num(row.no_of_bookings),
    amountCollected: moneyStr(row.amount_collected),
    lobbyPending: num(row.lobby_pending),
    tenantsByStatus: {
      provisioning: num(tenantsByStatus.provisioning),
      active: num(tenantsByStatus.active),
      suspended: num(tenantsByStatus.suspended),
    },
    subscriptionsByStatus: {
      trial: num(subscriptionsByStatus.trial),
      active: num(subscriptionsByStatus.active),
      expired: num(subscriptionsByStatus.expired),
      suspended: num(subscriptionsByStatus.suspended),
    },
    recentOnboardingRequests: recent.map((r) => ({
      id: String(r.id ?? ''),
      organizationName: String(r.organization_name || ''),
      slug: String(r.slug || ''),
      applicantEmail: String(r.applicant_email || ''),
      requestedPlan: String(r.requested_plan || ''),
      status: String(r.status || ''),
      createdAt: String(r.created_at || ''),
    })),
    raw: row,
  }
}

const normalizeTenantMetrics = (row = {}) => ({
  id: String(row.id ?? ''),
  name: String(row.name || ''),
  schemaName: String(row.schema_name || ''),
  status: String(row.status || ''),
  createdAt: String(row.created_at || ''),
  schemaReady: Boolean(row.schema_ready),
  totalBookings: num(row.total_bookings),
  bookingValue: moneyStr(row.booking_value),
  amountCollected: moneyStr(row.amount_collected),
  patients: num(row.patients),
  employees: num(row.employees),
  services: num(row.services),
  vendors: num(row.vendors),
  venues: num(row.venues),
  resources: num(row.resources),
  staffForHire: num(row.staff_for_hire),
  raw: row,
})

/** GET /api/platform/analytics/ — Super Admin platform analytics (no X-Tenant). */
export const fetchPlatformAnalytics = async ({
  period = 'all',
  startDate,
  endDate,
  status,
  tenant,
} = {}) => {
  const { data } = await api.get('api/platform/analytics/', {
    params: cleanParams({
      period: period === 'all' ? undefined : period,
      start_date: startDate,
      end_date: endDate,
      status,
      tenant,
    }),
  })
  const row = unwrap(data) || {}
  const summary = row.summary && typeof row.summary === 'object' ? row.summary : {}
  const lobby = row.lobby && typeof row.lobby === 'object' ? row.lobby : {}
  const billing =
    row.platform_billing && typeof row.platform_billing === 'object' ? row.platform_billing : {}
  const tenants = Array.isArray(row.tenants) ? row.tenants : []

  return {
    filters: row.filters || {},
    currency: String(row.currency || 'INR'),
    summary: {
      tenants: num(summary.tenants),
      lobbyPending: num(summary.lobby_pending),
      bookingValue: moneyStr(summary.booking_value),
      totalBookings: num(summary.total_bookings),
      patients: num(summary.patients),
      employees: num(summary.employees),
      services: num(summary.services),
      vendors: num(summary.vendors),
      amountCollected: moneyStr(summary.amount_collected),
      venues: num(summary.venues),
      resources: num(summary.resources),
      staffForHire: num(summary.staff_for_hire),
      activeTenants: num(summary.active_tenants),
      provisioningTenants: num(summary.provisioning_tenants),
      suspendedTenants: num(summary.suspended_tenants),
    },
    lobby: {
      submitted: num(lobby.submitted),
      approved: num(lobby.approved),
      rejected: num(lobby.rejected),
      provisioning: num(lobby.provisioning),
      provisioned: num(lobby.provisioned),
    },
    platformBilling: {
      activeSubscriptions: num(billing.active_subscriptions),
      trialSubscriptions: num(billing.trial_subscriptions),
      platformRevenueCollected: moneyStr(billing.platform_revenue_collected),
      platformBookingsCount: num(billing.platform_bookings_count),
    },
    tenants: tenants.map(normalizeTenantMetrics).filter((t) => t.id),
    raw: row,
  }
}

/** GET /api/platform/analytics/:tenantId/ — inspect one tenant (no X-Tenant). */
export const fetchTenantAnalytics = async (
  tenantId,
  { period = 'all', startDate, endDate } = {},
) => {
  const id = String(tenantId ?? '').trim()
  if (!id) throw new Error('Tenant id is required.')
  const { data } = await api.get(`api/platform/analytics/${id}/`, {
    params: cleanParams({
      period: period === 'all' ? undefined : period,
      start_date: startDate,
      end_date: endDate,
    }),
  })
  const row = unwrap(data) || {}
  const tenant = row.tenant && typeof row.tenant === 'object' ? row.tenant : {}
  const byStatus =
    tenant.bookings_by_status && typeof tenant.bookings_by_status === 'object'
      ? tenant.bookings_by_status
      : {}
  const monthly = Array.isArray(tenant.monthly_revenue) ? tenant.monthly_revenue : []
  const domains = Array.isArray(tenant.domains) ? tenant.domains : []
  const sub =
    tenant.active_subscription && typeof tenant.active_subscription === 'object'
      ? tenant.active_subscription
      : null

  return {
    filters: row.filters || {},
    currency: String(row.currency || 'INR'),
    tenant: {
      ...normalizeTenantMetrics(tenant),
      bookingsByStatus: Object.fromEntries(
        Object.entries(byStatus).map(([k, v]) => [
          k,
          {
            count: num(v?.count),
            value: moneyStr(v?.value),
          },
        ]),
      ),
      monthlyRevenue: monthly.map((m) => ({
        month: String(m.month || ''),
        amountCollected: moneyStr(m.amount_collected),
        paymentsCount: num(m.payments_count),
      })),
      recentBookings: Array.isArray(tenant.recent_bookings) ? tenant.recent_bookings : [],
      domains: domains.map((d) => ({
        domain: String(d.domain || ''),
        isPrimary: Boolean(d.is_primary),
        verified: Boolean(d.verified),
      })),
      activeSubscription: sub
        ? {
            id: String(sub.id ?? ''),
            plan: String(sub.plan || ''),
            status: String(sub.status || ''),
            startsAt: String(sub.starts_at || ''),
            endsAt: sub.ends_at || null,
            trialEndsAt: sub.trial_ends_at || null,
          }
        : null,
    },
    raw: row,
  }
}
