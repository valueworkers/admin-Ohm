import { loadSettingsForMode } from '../settings/store'

/** Super Admin / platform letterhead defaults (O-HM). */
export const PLATFORM_SELLER = {
  name: 'O-HM Senior Care',
  email: 'support@o-hm.com',
  address:
    '#136, 1st Phase, 4th main,\nDoddakammanahalli, Ramanashree Nagar, Bengaluru-560076',
  phone: '+91 96112 36211',
  gstin: '29AAZFV4451B1ZP',
  udyam: 'UDYAM-KR-03-0558282',
  duns: '581379712',
}

const joinAddress = (...parts) =>
  parts
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .join(', ')

/**
 * Letterhead defaults for quotations / invoices.
 * Super Admin → O-HM + account settings overlays.
 * Tenant admin → tenant organization / billing settings.
 */
export const readDocumentSeller = ({ isSuperAdmin, tenantId, tenant } = {}) => {
  const mode = isSuperAdmin ? 'account' : 'tenant'
  const settings = loadSettingsForMode(mode, { tenantId, tenant }) || {}
  const org = settings.organization || {}
  const billing = settings.billing || {}
  const manualPay = settings.payments?.manual || {}

  const settingsAddress = joinAddress(
    billing.address,
    org.address_line1,
    org.address_line2,
    org.locality,
    org.city,
    org.country,
  )
  const phone = String(
    manualPay.phone || billing.phone || org.phone || '',
  ).trim()
  const logoUrl = String(org.logoUrl || '').trim()

  if (isSuperAdmin) {
    const sellerAddress = settingsAddress || PLATFORM_SELLER.address
    return {
      sellerName: PLATFORM_SELLER.name,
      sellerEmail: PLATFORM_SELLER.email,
      sellerAddress,
      sellerPhone: phone || PLATFORM_SELLER.phone,
      sellerGstin: billing.gstin || PLATFORM_SELLER.gstin,
      sellerUdyam: billing.udyam || org.udyam || PLATFORM_SELLER.udyam,
      sellerDuns: billing.duns || org.duns || PLATFORM_SELLER.duns,
      logoUrl,
      contactName: PLATFORM_SELLER.name,
      contactEmail: PLATFORM_SELLER.email,
      contactPhone: phone || PLATFORM_SELLER.phone,
      showMsmeBadge: true,
      showDunsBadge: true,
      brandLinks: [
        {
          id: 'bl-ohm',
          name: 'O-HM',
          email: 'connect@o-hm.com',
          website: 'www.o-hm.com',
        },
      ],
    }
  }

  const orgName =
    String(org.name || tenant?.name || tenant?.organization_name || '').trim() ||
    'Your organization'
  const orgEmail = String(org.email || '').trim()
  const website = String(org.website || '').trim()
  const sellerAddress = settingsAddress || String(tenant?.address || '').trim()
  const sellerUdyam = String(billing.udyam || org.udyam || '').trim()
  const sellerDuns = String(billing.duns || org.duns || '').trim()

  return {
    sellerName: orgName,
    sellerEmail: orgEmail,
    sellerAddress,
    sellerPhone: phone,
    sellerGstin: String(billing.gstin || org.gstin || '').trim(),
    sellerUdyam,
    sellerDuns,
    logoUrl,
    contactName: orgName,
    contactEmail: orgEmail,
    contactPhone: phone,
    showMsmeBadge: Boolean(sellerUdyam),
    showDunsBadge: Boolean(sellerDuns),
    brandLinks:
      orgName || orgEmail || website
        ? [
            {
              id: 'bl-tenant',
              name: orgName,
              email: orgEmail,
              website,
            },
          ]
        : [],
  }
}
