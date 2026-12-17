import { useState } from 'react'
import PageHeader from '../../components/ui/PageHeader'
import { EmptyState } from '../../components/ui/PageState'
import ResourcesPage from '../ResourcesPage'
import CatalogResourcesPage from './CatalogResourcesPage'
import ResourceBookingPage from './ResourceBookingPage'

const shellPill = (active) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
    active
      ? 'bg-white text-stone-900 shadow-sm'
      : 'text-stone-600 hover:text-stone-900'
  }`

const sourcePill = (active) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
    active
      ? 'bg-brand-500 text-white'
      : 'bg-white text-stone-600 hover:bg-stone-50'
  }`

/** Shell: Resources | Resource Booking (in-page pills). Catalog source: Wix | Zoho | Custom API */
const ResourcesDashboard = () => {
  const [tab, setTab] = useState('resources')
  const [source, setSource] = useState('wix')

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Ops"
        title={tab === 'booking' ? 'Resource Booking' : 'Resources'}
        description={
          tab === 'booking'
            ? 'Daily patient-resource mapping and month-end resource invoices.'
            : 'Catalog from Wix, Zoho (soon), or CARE Custom API.'
        }
      />

      <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-1">
        <button
          type="button"
          className={shellPill(tab === 'resources')}
          onClick={() => setTab('resources')}
        >
          Resources
        </button>
        <button
          type="button"
          className={shellPill(tab === 'booking')}
          onClick={() => setTab('booking')}
        >
          Resource Booking
        </button>
      </div>

      {tab === 'resources' ? (
        <div className="space-y-4">
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-stone-200 bg-white p-1">
            <button
              type="button"
              className={sourcePill(source === 'wix')}
              onClick={() => setSource('wix')}
            >
              Wix
            </button>
            <button
              type="button"
              className={sourcePill(source === 'zoho')}
              onClick={() => setSource('zoho')}
            >
              Zoho
            </button>
            <button
              type="button"
              className={sourcePill(source === 'custom')}
              onClick={() => setSource('custom')}
            >
              Custom API
            </button>
          </div>

          {source === 'wix' ? (
            <ResourcesPage embedded />
          ) : source === 'zoho' ? (
            <EmptyState
              title="Zoho coming soon"
              hint="Zoho Inventory / Books catalog sync is not wired yet. Use Wix or Custom API."
            />
          ) : (
            <CatalogResourcesPage />
          )}
        </div>
      ) : (
        <ResourceBookingPage />
      )}
    </div>
  )
}

export default ResourcesDashboard
