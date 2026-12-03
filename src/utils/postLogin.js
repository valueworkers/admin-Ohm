import { fetchMyTenants } from '../api/myTenants'
import { getAuthUser, isTenantOwner, persistAuthSession } from './auth'
import { rememberTenantSlug } from './tenantHeader'
import { saveStoredTenants, setSelectedTenantId } from './tenants'

/** After owner login: load my tenants using login tenant_schema as X-Tenant. */
export const syncOwnerTenantsAfterLogin = async () => {
  const user = getAuthUser()
  if (!isTenantOwner(user)) return { tenants: [] }

  const existingSlug = String(
    user?.tenant_schema || user?.tenant_slug || user?.schema_name || '',
  ).trim()
  if (existingSlug) rememberTenantSlug(existingSlug)

  try {
    const tenants = await fetchMyTenants(existingSlug || undefined)
    saveStoredTenants(tenants)

    const preferred =
      tenants.find((t) => String(t.status).toLowerCase() === 'active') ||
      tenants.find((t) => t.is_active === true) ||
      tenants[0] ||
      null

    if (preferred?.id != null) {
      const slug = preferred.schema_name || preferred.slug || existingSlug || ''
      if (slug) rememberTenantSlug(slug)
      setSelectedTenantId(preferred.id)
      persistAuthSession({
        user: {
          ...user,
          tenant_id: preferred.id,
          tenant_slug: slug,
          tenant_schema: slug,
          schema_name: slug,
          organization_name: preferred.name || user.organization_name || '',
        },
      })
    }

    return { tenants }
  } catch {
    return { tenants: [] }
  }
}
