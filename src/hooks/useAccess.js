import { useCallback, useEffect, useState } from 'react'
import {
  defaultTenantFeatures,
  normalizeTenantRole,
  TENANT_ROLES,
} from '../config/features'
import {
  canSwitchTenants,
  canWriteTenantData,
  getAuthUser,
  getTenantRole,
  isOpsAdmin,
  isSuperAdmin,
  isTenantAdmin,
  isTenantOwner,
} from '../utils/auth'
import { getTenant, getTenantFeatures, subscribePlatform } from '../store/platformStore'
import { getSelectedTenant, getSelectedTenantId, getStoredTenants } from '../utils/tenants'

export const useAccess = () => {
  const [storeTick, setStoreTick] = useState(0)

  useEffect(() => {
    const sync = () => setStoreTick((n) => n + 1)
    window.addEventListener('auth-changed', sync)
    window.addEventListener('tenant-selection-changed', sync)
    window.addEventListener('tenants-changed', sync)
    window.addEventListener('api-tenants-refreshed', sync)
    const unsub = subscribePlatform(sync)
    return () => {
      window.removeEventListener('auth-changed', sync)
      window.removeEventListener('tenant-selection-changed', sync)
      window.removeEventListener('tenants-changed', sync)
      window.removeEventListener('api-tenants-refreshed', sync)
      unsub()
    }
  }, [])

  void storeTick

  const user = getAuthUser()
  const superAdmin = isSuperAdmin(user)

  useEffect(() => {
    // Heal stale sessions where role is Super Admin / Super User but user_type was wrong.
    if (!user || !superAdmin) return
    const typeKey = String(user.user_type || '')
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_')
    if (typeKey === 'SUPER_ADMIN' && !user.tenant_id && !user.tenant_schema) return
    try {
      const healed = {
        ...user,
        user_type: 'SUPER_ADMIN',
        tenant_id: null,
        organization_name: '',
        tenant_schema: '',
        tenant_slug: '',
        schema_name: '',
      }
      localStorage.setItem('authUser', JSON.stringify(healed))
      localStorage.setItem('user_type', 'SUPER_ADMIN')
      window.setTimeout(() => window.dispatchEvent(new Event('auth-changed')), 0)
    } catch {
      // ignore
    }
  }, [superAdmin, user?.id, user?.user_type, user?.role, user?.primary_role])

  // Prefer explicit header selection for SA and multi-org tenant owners.
  const selectedId = getSelectedTenantId() || null
  const tenantId = superAdmin
    ? selectedId
    : selectedId || user?.tenant_id || null
  const tenant = tenantId
    ? getSelectedTenant() ||
      getStoredTenants().find((t) => String(t.id) === String(tenantId)) ||
      getTenant(tenantId)
    : null
  const tenantRole = superAdmin ? TENANT_ROLES.ADMIN : getTenantRole(user)
  const features = tenantId
    ? getTenantFeatures(tenantId, tenantRole)
    : defaultTenantFeatures()

  const hasFeature = useCallback((key) => Boolean(features?.[key]), [features])

  return {
    user,
    isSuperAdmin: superAdmin,
    isTenantOwner: isTenantOwner(user),
    isTenantAdmin: isTenantAdmin(user),
    isOpsAdmin: isOpsAdmin(user),
    tenantRole: normalizeTenantRole(tenantRole),
    tenantId: tenant ? String(tenant.id) : null,
    tenant,
    features,
    hasFeature,
    canWrite: canWriteTenantData(user),
    canSwitch: canSwitchTenants(user),
    hasTenantSelected: Boolean(tenant),
  }
}
