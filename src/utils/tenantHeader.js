/** Decode JWT payload (no verify) — backend puts schema on the access token. */
export const schemaFromAccessToken = () => {
  try {
    const token = localStorage.getItem('access_token') || ''
    const part = token.split('.')[1]
    if (!part) return ''
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'))
    const payload = JSON.parse(json)
    return String(payload.schema || payload.schema_name || '').trim()
  } catch {
    return ''
  }
}

export const slugFromTenantRow = (row) => {
  if (!row || typeof row !== 'object') return ''
  return String(
    row.schema_name || row.tenant_schema || row.slug || row.schema || row.tenant_slug || '',
  ).trim()
}

const normalizeRoleKey = (raw) =>
  String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_')

/** Platform-only super roles (includes bare ADMIN for legacy SA accounts). */
export const SUPER_ADMIN_ROLE_KEYS = new Set([
  'SUPER_ADMIN',
  'SUPERADMIN',
  'SUPER_USER',
  'SUPERUSER',
  'MASTER_ADMIN',
  'ADMIN',
])

/** Never treat these as Super Admin even if role label contains "Admin". */
const TENANT_ROLE_KEYS = new Set([
  'TENANT_OWNER',
  'TENANT_ADMIN',
  'OPS_ADMIN',
  'OWNER',
  'VSRE_OWNER',
])

const LAST_TENANT_SLUG_KEY = 'admin_last_tenant_slug'

export const rememberTenantSlug = (slug) => {
  const s = String(slug || '').trim()
  if (!s || s === 'public') return
  try {
    localStorage.setItem(LAST_TENANT_SLUG_KEY, s)
  } catch {
    // ignore
  }
}

export const clearRememberedTenantSlug = () => {
  try {
    localStorage.removeItem(LAST_TENANT_SLUG_KEY)
  } catch {
    // ignore
  }
}

const sessionUser = () => {
  try {
    const raw = localStorage.getItem('authUser')
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/**
 * True for platform Super Admin / Super User.
 * Excludes Tenant Admin / Owner / Ops Admin even when their display role is "Admin".
 */
export const isSuperAdminSession = () => {
  try {
    const user = sessionUser()
    // Prefer display / primary role (Super Admin, Super User) over a stale user_type.
    const roleKey = normalizeRoleKey(
      user?.primary_role || user?.role || user?.role_label || '',
    )
    if (SUPER_ADMIN_ROLE_KEYS.has(roleKey) && !TENANT_ROLE_KEYS.has(roleKey)) return true
    if (TENANT_ROLE_KEYS.has(roleKey)) return false

    const userType = normalizeRoleKey(
      localStorage.getItem('user_type') || user?.user_type || user?.userType || '',
    )
    if (TENANT_ROLE_KEYS.has(userType)) return false
    return SUPER_ADMIN_ROLE_KEYS.has(userType)
  } catch {
    return false
  }
}

/**
 * Value for X-Tenant.
 * Super Admin: '' (omit) unless a page sets config.xTenant.
 * Tenant Admin login returns tenant_schema while JWT schema is often "public" —
 * prefer authUser.tenant_schema / tenant_slug over JWT.
 */
export const resolveRolesTenantSlug = () => {
  if (isSuperAdminSession()) return ''

  try {
    const user = sessionUser()
    // 1) Login response tenant_schema (authoritative for Tenant Admin)
    const fromUser = String(
      user?.tenant_schema || user?.tenant_slug || user?.schema_name || '',
    ).trim()
    if (fromUser && fromUser !== 'public') return fromUser

    // 2) Selected / stored my-tenants row
    const selectedId = localStorage.getItem('admin_selected_tenant_id') || ''
    const rawTenants = localStorage.getItem('admin_tenants')
    const tenants = rawTenants ? JSON.parse(rawTenants) : []
    if (selectedId && Array.isArray(tenants)) {
      const row = tenants.find((t) => String(t.id) === String(selectedId))
      const slug = slugFromTenantRow(row)
      if (slug && slug !== 'public') return slug
    }
    if (Array.isArray(tenants) && tenants.length === 1) {
      const slug = slugFromTenantRow(tenants[0])
      if (slug && slug !== 'public') return slug
    }
    if (Array.isArray(tenants) && tenants.length > 1) {
      const active =
        tenants.find((t) => String(t.status || '').toLowerCase() === 'active') || tenants[0]
      const slug = slugFromTenantRow(active)
      if (slug && slug !== 'public') return slug
    }

    // 3) Last remembered slug from prior successful tenant call
    const last = String(localStorage.getItem(LAST_TENANT_SLUG_KEY) || '').trim()
    if (last && last !== 'public') return last
  } catch {
    // ignore
  }

  // 4) JWT schema only if not public
  const fromJwt = schemaFromAccessToken()
  return fromJwt && fromJwt !== 'public' ? fromJwt : ''
}

/**
 * Tenant slug for settings APIs (X-Tenant).
 * Account / Super Admin platform settings → leave empty.
 * Tenant settings → selected tenant slug, else session tenant_schema.
 */
export const resolveSettingsTenantSlug = (tenant) => {
  const fromRow = slugFromTenantRow(tenant)
  if (fromRow && fromRow !== 'public') return fromRow
  if (isSuperAdminSession()) return ''
  return resolveRolesTenantSlug()
}

/**
 * Tenant slug for catalog APIs — always requires X-Tenant when possible.
 * Super Admin → selected tenant. Tenant Admin → tenant_schema from login / selection.
 */
export const resolveCatalogTenantSlug = (tenant) => {
  const fromRow = slugFromTenantRow(tenant)
  if (fromRow && fromRow !== 'public') return fromRow

  try {
    const selectedId = localStorage.getItem('admin_selected_tenant_id') || ''
    const rawTenants = localStorage.getItem('admin_tenants')
    const tenants = rawTenants ? JSON.parse(rawTenants) : []
    if (selectedId && Array.isArray(tenants)) {
      const row = tenants.find((t) => String(t.id) === String(selectedId))
      const slug = slugFromTenantRow(row)
      if (slug && slug !== 'public') return slug
    }
  } catch {
    // ignore
  }

  if (!isSuperAdminSession()) {
    const slug = resolveRolesTenantSlug()
    if (slug && slug !== 'public') return slug
  }

  return ''
}
