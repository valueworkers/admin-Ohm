import api from './axiosClient'
import { normalizeTenantRow } from './tenants'
import {
  rememberTenantSlug,
  resolveRolesTenantSlug,
  slugFromTenantRow,
} from '../utils/tenantHeader'

const asList = (data) => {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.results)) return data.results
  if (Array.isArray(data?.data)) return data.data
  if (Array.isArray(data?.tenants)) return data.tenants
  if (data && typeof data === 'object' && (data.id != null || data.schema_name || data.name)) {
    return [data]
  }
  if (
    data?.data &&
    typeof data.data === 'object' &&
    (data.data.id != null || data.data.schema_name || data.data.name)
  ) {
    return [data.data]
  }
  return []
}

const resolveSlug = (tenantOrSlug) => {
  const fromArg =
    typeof tenantOrSlug === 'string'
      ? String(tenantOrSlug || '').trim()
      : slugFromTenantRow(tenantOrSlug)
  const slug = fromArg && fromArg !== 'public' ? fromArg : resolveRolesTenantSlug()
  return slug && slug !== 'public' ? slug : ''
}

const withTenant = (tenantOrSlug) => {
  const slug = resolveSlug(tenantOrSlug)
  if (!slug) {
    throw new Error(
      'X-Tenant is required. Sign in again so tenant_schema is stored, or activate a tenant.',
    )
  }
  rememberTenantSlug(slug)
  return {
    xTenant: slug,
    headers: { 'X-Tenant': slug },
  }
}

/** GET /api/platform/my/tenants/ — requires X-Tenant = tenant_schema. */
export const fetchMyTenants = async (tenantSlug) => {
  const { data } = await api.get('api/platform/my/tenants/', withTenant(tenantSlug))
  const rows = asList(data).map(normalizeTenantRow)
  rows.forEach((row) => {
    if (row.schema_name) rememberTenantSlug(row.schema_name)
  })
  return rows
}

export const fetchMyTenantById = async (tenantId, tenantOrSlug) => {
  const { data } = await api.get(
    `api/platform/my/tenants/${tenantId}/`,
    withTenant(tenantOrSlug),
  )
  const row = normalizeTenantRow(data?.data || data)
  if (row.schema_name) rememberTenantSlug(row.schema_name)
  return row
}

export const updateMyTenant = async (tenantId, payload, tenantOrSlug) => {
  const { data } = await api.patch(
    `api/platform/my/tenants/${tenantId}/`,
    payload,
    withTenant(tenantOrSlug),
  )
  const row = normalizeTenantRow(data?.data || data)
  if (row.schema_name) rememberTenantSlug(row.schema_name)
  return row
}

export const replaceMyTenant = async (tenantId, payload, tenantOrSlug) => {
  const { data } = await api.put(
    `api/platform/my/tenants/${tenantId}/`,
    payload,
    withTenant(tenantOrSlug),
  )
  const row = normalizeTenantRow(data?.data || data)
  if (row.schema_name) rememberTenantSlug(row.schema_name)
  return row
}

export const activateMyTenant = async (tenantId, tenantOrSlug) => {
  const { data } = await api.post(
    `api/platform/my/tenants/${tenantId}/activate/`,
    {},
    withTenant(tenantOrSlug),
  )
  return data?.data || data
}
