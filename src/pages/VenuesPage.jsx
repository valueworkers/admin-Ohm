import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiDownload,
  FiEdit2,
  FiImage,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
} from 'react-icons/fi'
import {
  createVenue,
  deleteVenue,
  fetchVenues,
  updateVenue,
  uploadCatalogPhoto,
} from '../api/catalog'
import CatalogPhotosModal from '../components/CatalogPhotosModal'
import ColumnChooser from '../components/ui/ColumnChooser'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import DraggableTh from '../components/ui/DraggableTh'
import Modal from '../components/ui/Modal'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { useColumnOrder } from '../hooks/useColumnOrder'
import { useColumnVisibility } from '../hooks/useColumnVisibility'
import { useVenueScope } from '../hooks/useVenueScope'
import { apiErrorMessage } from '../utils/errors'
import { downloadExcelTable } from '../utils/exportExcel'
import { resolveCatalogTenantSlug } from '../utils/tenantHeader'
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../utils/ui'

const VENUE_COLUMNS = [
  { id: 'venue', label: 'Venue', defaultOn: true },
  { id: 'locality', label: 'Locality', defaultOn: true },
  { id: 'type', label: 'Type', defaultOn: true },
  { id: 'capacity', label: 'Capacity', defaultOn: true },
  { id: 'facilities', label: 'Facilities', defaultOn: true },
  { id: 'address', label: 'Address', defaultOn: false },
  { id: 'city', label: 'City', defaultOn: false },
  { id: 'state', label: 'State', defaultOn: false },
  { id: 'amenities', label: 'Amenities', defaultOn: false },
  { id: 'status', label: 'Status', defaultOn: true },
]

const amenitiesList = (row) =>
  Array.isArray(row.amenities)
    ? row.amenities
    : String(row.amenities || '')
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)

const facilitiesText = (row) =>
  `Rooms ${row.rooms ?? '—'} · Floors ${row.floors ?? '—'} · Park 2W ${row.bike_parking ?? 0} · 4W ${row.car_parking ?? 0}`

const statusText = (row, selectedId) => {
  const active = row.active !== false && row.is_active !== false
  const parts = [active ? 'Active' : 'Hidden']
  if (String(row.id) === String(selectedId)) parts.push('Selected')
  return parts.join(', ')
}

const LOCATION_TYPES = [
  { value: 'OPD', label: 'OPD' },
  { value: 'IN_HOUSE', label: 'IN HOUSE' },
  { value: 'CLIENT_SIDE', label: 'CLIENT SIDE' },
]

const EMPTY = {
  name: '',
  description: '',
  capacity: '',
  building_name: '',
  address_line1: '',
  address_line2: '',
  locality: '',
  location_type: '',
  city: '',
  state: '',
  postal_code: '',
  country: 'India',
  rooms: '',
  floors: '',
  car_parking: '',
  bike_parking: '',
  halls: [],
  amenities: [],
  is_active: true,
}

const REQUIRED = [
  ['name', 'Venue name'],
  ['capacity', 'Capacity'],
  ['building_name', 'Building name'],
  ['address_line1', 'Address line 1'],
  ['address_line2', 'Address line 2'],
  ['locality', 'Locality'],
  ['location_type', 'Locality type'],
  ['city', 'City'],
  ['state', 'State'],
  ['postal_code', 'Postal code'],
]

const formatAddress = (row) => {
  const parts = [row.address_line1, row.address_line2, row.locality, row.city, row.state, row.postal_code].filter(
    Boolean
  )
  return parts.join(', ') || '—'
}

const venuePhotoUrls = (row = {}) => {
  const fromList = (Array.isArray(row.photos) ? row.photos : [])
    .map((p) => (typeof p === 'string' ? p : p?.url || p?.image || ''))
    .filter(Boolean)
  if (fromList.length) return [...new Set(fromList)]
  return row.photo_url ? [row.photo_url] : []
}

const TextField = ({ id, label, required, form, set, name, type = 'text', ...rest }) => (
  <div>
    <label className={labelClass} htmlFor={id}>
      {label} {required ? <span className="text-rose-600">*</span> : null}
    </label>
    <input
      id={id}
      type={type}
      className={fieldClass}
      value={form[name]}
      onChange={(e) => set(name, e.target.value)}
      required={required}
      {...rest}
    />
  </div>
)

const VenuesPage = ({ tenantId: tenantIdProp, canWrite: canWriteProp, eyebrow } = {}) => {
  const access = useAccess()
  const tenantId = tenantIdProp || access.tenantId
  const canWrite = canWriteProp ?? access.canWrite
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)

  const colIds = VENUE_COLUMNS.map((c) => c.id)
  const defaultVisible = VENUE_COLUMNS.filter((c) => c.defaultOn).map((c) => c.id)
  const { columnOrder, moveColumn } = useColumnOrder('sc_venues_order_v1', colIds)
  const { visibleIds, toggleColumn, showAll, showDefault } = useColumnVisibility(
    'sc_venues_cols_v1',
    colIds,
    defaultVisible,
  )
  const visibleColumns = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id))
        .map((id) => VENUE_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds],
  )

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const {
    mode,
    selectedId,
    displayVenues,
    allVenues,
    switchMode,
    selectVenue,
    isSingle,
    canConfigureMode,
    tenantRestricted,
  } = useVenueScope(tenantId, rows)

  const cellValue = (colId, row) => {
    switch (colId) {
      case 'venue':
        return row.name || ''
      case 'locality':
        return row.locality || row.city || ''
      case 'type':
        return String(row.location_type || '').replace(/_/g, ' ')
      case 'capacity':
        return row.capacity ?? ''
      case 'facilities':
        return facilitiesText(row)
      case 'address':
        return formatAddress(row)
      case 'city':
        return row.city || ''
      case 'state':
        return row.state || ''
      case 'amenities':
        return amenitiesList(row).join(', ')
      case 'status':
        return statusText(row, selectedId)
      default:
        return ''
    }
  }

  const exportExcel = () => {
    try {
      downloadExcelTable(
        'venues',
        visibleColumns.map((c) => c.label),
        filteredVenues.map((row) => visibleColumns.map((c) => cellValue(c.id, row))),
      )
      setStatus({
        type: 'success',
        message: `Exported ${filteredVenues.length} venue${filteredVenues.length === 1 ? '' : 's'} to Excel.`,
      })
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Could not export venues.' })
    }
  }

  const [status, setStatus] = useState({ type: '', message: '' })
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [photoTarget, setPhotoTarget] = useState(null)
  const [photoPreview, setPhotoPreview] = useState(null)
  const [photoFiles, setPhotoFiles] = useState([])
  const [amenityInput, setAmenityInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 10

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const filteredVenues = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = displayVenues || []
    if (!q) return list
    return list.filter((row) => {
      const hay = [
        row.name,
        row.locality,
        row.city,
        row.state,
        row.building_name,
        row.location_type,
        formatAddress(row),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [displayVenues, search])

  const addAmenity = () => {
    const value = amenityInput.trim()
    if (!value) return
    setForm((f) => ({
      ...f,
      amenities: f.amenities.includes(value) ? f.amenities : [...f.amenities, value],
    }))
    setAmenityInput('')
  }

  const removeAmenity = (value) =>
    setForm((f) => ({ ...f, amenities: f.amenities.filter((a) => a !== value) }))

  const addHall = () =>
    setForm((f) => ({ ...f, halls: [...f.halls, { name: '', capacity: '' }] }))

  const setHall = (index, key, value) =>
    setForm((f) => ({
      ...f,
      halls: f.halls.map((h, i) => (i === index ? { ...h, [key]: value } : h)),
    }))

  const removeHall = (index) =>
    setForm((f) => ({ ...f, halls: f.halls.filter((_, i) => i !== index) }))

  const totalPages = Math.max(1, Math.ceil((filteredVenues?.length || 0) / pageSize))
  const pagedVenues = useMemo(() => {
    const list = filteredVenues || []
    const start = (page - 1) * pageSize
    return list.slice(start, start + pageSize)
  }, [filteredVenues, page])

  useEffect(() => {
    setPage(1)
  }, [tenantSlug, mode, selectedId, displayVenues?.length, search])

  const load = useCallback(async () => {
    if (!tenantSlug) {
      setRows([])
      setLoadError('')
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      setRows(await fetchVenues(tenantSlug))
    } catch (err) {
      setRows([])
      setLoadError(apiErrorMessage(err, 'Could not load venues.'))
    } finally {
      setLoading(false)
    }
  }, [tenantSlug])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm({ ...EMPTY, halls: [], amenities: [] })
    setPhotoFiles([])
    setAmenityInput('')
    setModalOpen(true)
  }

  const openEdit = (row) => {
    setEditing(row)
    setPhotoFiles([])
    setAmenityInput('')
    setForm({
      name: row.name || '',
      description: row.description || '',
      capacity: row.capacity ?? '',
      building_name: row.building_name || '',
      address_line1: row.address_line1 || '',
      address_line2: row.address_line2 || '',
      locality: row.locality || '',
      location_type: row.location_type || '',
      city: row.city || '',
      state: row.state || '',
      postal_code: row.postal_code || '',
      country: row.country || 'India',
      rooms: row.rooms ?? '',
      floors: row.floors ?? '',
      car_parking: row.car_parking ?? '',
      bike_parking: row.bike_parking ?? '',
      halls: Array.isArray(row.halls)
        ? row.halls.map((h) => ({
            name: h?.name || '',
            capacity: h?.capacity ?? '',
          }))
        : [],
      amenities: Array.isArray(row.amenities) ? row.amenities.map(String) : [],
      is_active: row.is_active !== false,
    })
    setModalOpen(true)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (!tenantSlug) return
    for (const [key, label] of REQUIRED) {
      if (!String(form[key] ?? '').trim()) {
        setStatus({ type: 'error', message: `${label} is required.` })
        return
      }
    }

    setSaving(true)
    try {
      if (editing) {
        await updateVenue(tenantSlug, editing.id, form)
        if (photoFiles.length) {
          for (let i = 0; i < photoFiles.length; i += 1) {
            await uploadCatalogPhoto(tenantSlug, {
              entityType: 'venue',
              objectId: editing.id,
              image: photoFiles[i],
              isPrimary: i === 0,
            })
          }
        }
        setStatus({ type: 'success', message: 'Venue updated.' })
        setModalOpen(false)
      } else {
        const created = await createVenue(tenantSlug, form)
        if (created?.id && photoFiles.length) {
          for (let i = 0; i < photoFiles.length; i += 1) {
            await uploadCatalogPhoto(tenantSlug, {
              entityType: 'venue',
              objectId: created.id,
              image: photoFiles[i],
              isPrimary: i === 0,
            })
          }
        }
        setStatus({ type: 'success', message: 'Venue created.' })
        setModalOpen(false)
        if (created?.id) {
          setPhotoTarget({ id: created.id, name: created.name || form.name })
        }
      }
      setPhotoFiles([])
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not save venue.') })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    const target = deleteTarget
    if (!target || !tenantSlug) return
    setDeleting(true)
    try {
      await deleteVenue(tenantSlug, target.id)
      setStatus({ type: 'success', message: 'Venue removed.' })
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete venue.') })
    } finally {
      setDeleting(false)
      setDeleteTarget(null)
    }
  }

  const locationOptions =
    form.location_type && !LOCATION_TYPES.some((t) => t.value === form.location_type)
      ? [{ value: form.location_type, label: form.location_type }, ...LOCATION_TYPES]
      : LOCATION_TYPES

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={eyebrow || 'Organization'}
        title="Venues"
        description={
          canConfigureMode
            ? isSingle
              ? 'Single (Super Admin) — tenants only see the selected venue. You can still add more venues here.'
              : 'Multi (Super Admin) — tenants see all venues. You can add and manage every location.'
            : tenantRestricted
              ? 'Your organization is in Single venue mode. Only the venue assigned by Super Admin is shown.'
              : 'Clinics and care venues for your organization.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canConfigureMode ? (
              <>
                <div
                  className="flex rounded-lg border border-stone-200 bg-stone-50 p-0.5"
                  role="group"
                  aria-label="Venue mode for tenant"
                >
                  {['single', 'multi'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`rounded-md px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                        mode === m ? 'bg-brand-600 text-white' : 'text-stone-600 hover:bg-white'
                      }`}
                      onClick={() => switchMode(m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {isSingle && allVenues.length > 0 ? (
                  <select
                    className={`${fieldClass} w-auto min-w-[10rem] py-1.5 text-xs`}
                    value={selectedId}
                    onChange={(e) => selectVenue(e.target.value)}
                    aria-label="Selected venue for tenant"
                  >
                    {allVenues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </>
            ) : null}
            {canWrite ? (
              <button
                type="button"
                className={btnPrimary}
                onClick={openCreate}
                disabled={!tenantSlug}
              >
                <FiPlus className="h-4 w-4" aria-hidden />
                Add venue
              </button>
            ) : (
              <span className="rounded-lg bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600">
                Read only
              </span>
            )}
          </div>
        }
      />

      {!tenantSlug ? (
        <StatusBanner type="warning" message="Select or activate a tenant first." />
      ) : null}
      <StatusBanner type={status.type} message={status.message} />

      {tenantSlug && !loading && !loadError && allVenues.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3">
          <div className="relative min-w-[12rem] flex-1">
            <FiSearch
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
              aria-hidden
            />
            <input
              className={`${fieldClass} pl-9`}
              placeholder="Search venues…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search venues"
            />
          </div>
          <button type="button" className={btnSecondary} onClick={load} disabled={loading}>
            <FiRefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </button>
          <ColumnChooser
            columns={VENUE_COLUMNS}
            visibleIds={visibleIds}
            onToggle={(id) => toggleColumn(id, { minVisible: 2 })}
            onShowAll={showAll}
            onShowDefault={showDefault}
            buttonLabel="Columns"
          />
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            disabled={!filteredVenues.length}
            onClick={exportExcel}
          >
            <FiDownload className="h-4 w-4" aria-hidden />
            Export Excel
          </button>
          <p className="text-xs text-stone-500">
            {filteredVenues.length} of {displayVenues.length} shown
          </p>
        </div>
      ) : null}

      <div className={tableWrapClass}>
        {!tenantSlug ? (
          <EmptyState
            bare
            title="No tenant selected"
            hint="Venues load once a tenant is selected."
          />
        ) : loading ? (
          <LoadingState label="Loading venues…" />
        ) : loadError ? (
          <ErrorState bare message={loadError} onRetry={load} />
        ) : allVenues.length === 0 ? (
          <EmptyState
            bare
            title="No venues yet"
            hint={canWrite ? 'Add a venue so services can link locations.' : 'Nothing on file.'}
            actionLabel={canWrite ? 'Add venue' : undefined}
            onAction={canWrite ? openCreate : undefined}
          />
        ) : displayVenues.length === 0 ? (
          <EmptyState
            bare
            title="No venue assigned"
            hint="Super Admin has not selected a venue for Single mode yet."
          />
        ) : filteredVenues.length === 0 ? (
          <EmptyState bare title="No matches" hint="Try another search." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className={tableHeadClass}>
                  <tr>
                    {visibleColumns.map((col) => (
                      <DraggableTh
                        key={col.id}
                        id={col.id}
                        onReorder={moveColumn}
                        align={col.id === 'capacity' ? 'right' : 'left'}
                        className="px-4 py-3.5 text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                      >
                        {col.label}
                      </DraggableTh>
                    ))}
                    {canWrite || canConfigureMode ? (
                      <th className="px-4 py-3.5 text-right text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                        Actions
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pagedVenues.map((row) => {
                    const active = row.active !== false && row.is_active !== false
                    const isSelected = String(row.id) === String(selectedId)
                    const photos = venuePhotoUrls(row)
                    const photo = photos[0] || ''
                    const amenities = amenitiesList(row)
                    return (
                      <tr key={row.id} className="hover:bg-stone-50">
                        {visibleColumns.map((col) => {
                          if (col.id === 'venue') {
                            return (
                              <td key={col.id} className="px-4 py-4">
                                <div className="flex min-w-0 items-center gap-3">
                                  {photo ? (
                                    <button
                                      type="button"
                                      className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-stone-200 bg-stone-50 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 sm:h-20 sm:w-20"
                                      onClick={() =>
                                        setPhotoPreview({
                                          name: row.name,
                                          urls: photos,
                                          index: 0,
                                        })
                                      }
                                      aria-label={`View photos for ${row.name}`}
                                    >
                                      <img
                                        src={photo}
                                        alt=""
                                        className="h-full w-full object-cover"
                                        loading="lazy"
                                      />
                                      {photos.length > 1 ? (
                                        <span className="absolute bottom-1 right-1 rounded bg-ink/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                          {photos.length}
                                        </span>
                                      ) : null}
                                    </button>
                                  ) : (
                                    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-stone-50 text-stone-300 sm:h-20 sm:w-20">
                                      <FiImage className="h-6 w-6" aria-hidden />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="truncate text-base font-semibold text-stone-900">
                                      {row.name}
                                    </p>
                                    <p className="mt-0.5 truncate text-sm text-stone-500">
                                      {row.building_name || formatAddress(row)}
                                    </p>
                                  </div>
                                </div>
                              </td>
                            )
                          }
                          if (col.id === 'locality') {
                            return (
                              <td
                                key={col.id}
                                className="max-w-[12rem] px-4 py-4 text-sm text-stone-700 break-words whitespace-normal"
                              >
                                {row.locality || row.city || '—'}
                              </td>
                            )
                          }
                          if (col.id === 'type') {
                            return (
                              <td key={col.id} className="px-4 py-4">
                                <span className="inline-flex rounded-md bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800">
                                  {String(row.location_type || '').replace(/_/g, ' ') || '—'}
                                </span>
                              </td>
                            )
                          }
                          if (col.id === 'capacity') {
                            return (
                              <td
                                key={col.id}
                                className="px-4 py-4 text-right text-sm tabular-nums text-stone-700"
                              >
                                {row.capacity ?? '—'}
                              </td>
                            )
                          }
                          if (col.id === 'facilities') {
                            return (
                              <td key={col.id} className="px-4 py-4 text-sm text-stone-600">
                                <p>
                                  Rooms {row.rooms ?? '—'} · Floors {row.floors ?? '—'}
                                </p>
                                <p className="mt-0.5 text-stone-400">
                                  Park 2W {row.bike_parking ?? 0} · 4W {row.car_parking ?? 0}
                                </p>
                              </td>
                            )
                          }
                          if (col.id === 'amenities') {
                            return (
                              <td
                                key={col.id}
                                className="max-w-[12rem] px-4 py-4 text-sm text-stone-600 break-words"
                              >
                                {amenities.length ? amenities.join(', ') : '—'}
                              </td>
                            )
                          }
                          if (col.id === 'status') {
                            return (
                              <td key={col.id} className="px-4 py-4">
                                <div className="flex flex-col gap-1.5">
                                  <span
                                    className={`inline-flex w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${
                                      active
                                        ? 'bg-emerald-50 text-emerald-800'
                                        : 'bg-stone-100 text-stone-600'
                                    }`}
                                  >
                                    {active ? 'Active' : 'Hidden'}
                                  </span>
                                  {isSelected ? (
                                    <span className="inline-flex w-fit rounded bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-800">
                                      Selected
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                            )
                          }
                          return (
                            <td
                              key={col.id}
                              className="max-w-[14rem] px-4 py-4 text-sm text-stone-700 break-words whitespace-normal"
                            >
                              {cellValue(col.id, row) || '—'}
                            </td>
                          )
                        })}
                        {canWrite || canConfigureMode ? (
                          <td className="px-4 py-4">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {canConfigureMode && !isSelected ? (
                                <button
                                  type="button"
                                  className={btnGhost}
                                  onClick={() => selectVenue(row.id)}
                                  aria-label={`Set ${row.name} as tenant selected venue`}
                                >
                                  <FiCheck className="h-3.5 w-3.5" aria-hidden />
                                  Use
                                </button>
                              ) : null}
                              {canWrite ? (
                                <>
                                  <button
                                    type="button"
                                    className={btnGhost}
                                    onClick={() => openEdit(row)}
                                    aria-label={`Edit ${row.name}`}
                                  >
                                    <FiEdit2 className="h-3.5 w-3.5" aria-hidden />
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className={btnGhost}
                                    onClick={() =>
                                      setPhotoTarget({
                                        id: row.id,
                                        name: row.name,
                                        photos: row.photos,
                                      })
                                    }
                                    aria-label={`Photos for ${row.name}`}
                                  >
                                    <FiImage className="h-3.5 w-3.5" aria-hidden />
                                  </button>
                                  <button
                                    type="button"
                                    className={`${btnGhost} text-rose-600 hover:bg-rose-50`}
                                    onClick={() => setDeleteTarget(row)}
                                    aria-label={`Delete ${row.name}`}
                                  >
                                    <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {filteredVenues.length > pageSize ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-3 py-2.5 text-xs text-stone-500">
                <p>
                  Page {page} of {totalPages} ({filteredVenues.length} venues)
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit venue' : 'Add venue'}
        onClose={() => setModalOpen(false)}
        wide
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="venue-form" className={btnPrimary} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add Venue'}
            </button>
          </div>
        }
      >
        <form id="venue-form" className="space-y-3" onSubmit={handleSave}>
          <TextField
            id="ven-name"
            label="Venue Name"
            required
            form={form}
            set={set}
            name="name"
            placeholder="Enter venue name"
          />
          <div>
            <label className={labelClass} htmlFor="ven-desc">
              Description
            </label>
            <textarea
              id="ven-desc"
              rows={3}
              className={fieldClass}
              placeholder="Enter venue description"
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              id="ven-cap"
              label="Capacity"
              required
              form={form}
              set={set}
              name="capacity"
              type="number"
              min="0"
              placeholder="Enter capacity"
            />
            <TextField
              id="ven-building"
              label="Building Name"
              required
              form={form}
              set={set}
              name="building_name"
              placeholder="Enter building name"
            />
            <TextField
              id="ven-a1"
              label="Address Line 1"
              required
              form={form}
              set={set}
              name="address_line1"
              placeholder="Enter address line 1"
            />
            <TextField
              id="ven-a2"
              label="Address Line 2"
              required
              form={form}
              set={set}
              name="address_line2"
              placeholder="Enter address line 2"
            />
            <TextField
              id="ven-locality"
              label="Locality"
              required
              form={form}
              set={set}
              name="locality"
              placeholder="Enter locality"
            />
            <div>
              <label className={labelClass} htmlFor="ven-loc-type">
                Locality Type <span className="text-rose-600">*</span>
              </label>
              <select
                id="ven-loc-type"
                className={fieldClass}
                value={form.location_type}
                onChange={(e) => set('location_type', e.target.value)}
                required
              >
                <option value="">Select locality type</option>
                {locationOptions.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <TextField
              id="ven-city"
              label="City"
              required
              form={form}
              set={set}
              name="city"
              placeholder="Enter city"
            />
            <TextField
              id="ven-state"
              label="State"
              required
              form={form}
              set={set}
              name="state"
              placeholder="Enter state"
            />
            <TextField
              id="ven-pin"
              label="Postal Code"
              required
              form={form}
              set={set}
              name="postal_code"
              placeholder="Enter postal code"
            />
            <TextField
              id="ven-country"
              label="Country"
              form={form}
              set={set}
              name="country"
              placeholder="India"
            />
            <TextField
              id="ven-rooms"
              label="Rooms"
              form={form}
              set={set}
              name="rooms"
              type="number"
              min="0"
              placeholder="Rooms"
            />
            <TextField
              id="ven-floors"
              label="Floors"
              form={form}
              set={set}
              name="floors"
              type="number"
              min="0"
              placeholder="Floors"
            />
            <TextField
              id="ven-car"
              label="Car Parking"
              form={form}
              set={set}
              name="car_parking"
              type="number"
              min="0"
              placeholder="Car spaces"
            />
            <TextField
              id="ven-bike"
              label="Bike Parking"
              form={form}
              set={set}
              name="bike_parking"
              type="number"
              min="0"
              placeholder="Bike spaces"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className={labelClass}>Halls (optional)</p>
              <button type="button" className={btnSecondary} onClick={addHall}>
                <FiPlus className="h-3.5 w-3.5" aria-hidden />
                Add Hall
              </button>
            </div>
            {form.halls.length === 0 ? (
              <p className="rounded-lg border border-dashed border-stone-200 px-3 py-3 text-sm text-stone-500">
                No halls added.
              </p>
            ) : (
              <div className="space-y-2">
                {form.halls.map((hall, index) => (
                  <div key={`hall-${index}`} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
                    <input
                      className={fieldClass}
                      placeholder="Hall name"
                      value={hall.name}
                      onChange={(e) => setHall(index, 'name', e.target.value)}
                      aria-label={`Hall ${index + 1} name`}
                    />
                    <input
                      type="number"
                      min="0"
                      className={fieldClass}
                      placeholder="Capacity"
                      value={hall.capacity}
                      onChange={(e) => setHall(index, 'capacity', e.target.value)}
                      aria-label={`Hall ${index + 1} capacity`}
                    />
                    <button
                      type="button"
                      className={`${btnGhost} text-rose-600`}
                      onClick={() => removeHall(index)}
                      aria-label={`Remove hall ${index + 1}`}
                    >
                      <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className={labelClass} htmlFor="ven-photos">
              Venue Photos
            </label>
            <input
              id="ven-photos"
              type="file"
              accept="image/*"
              multiple
              className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-stone-700`}
              onChange={(e) => setPhotoFiles(Array.from(e.target.files || []))}
            />
            <p className="mt-1 text-xs text-stone-500">
              {photoFiles.length
                ? `${photoFiles.length} file${photoFiles.length === 1 ? '' : 's'} chosen`
                : 'No file chosen'}
            </p>
          </div>

          <div>
            <label className={labelClass} htmlFor="ven-amenity">
              Amenities
            </label>
            <div className="flex gap-2">
              <input
                id="ven-amenity"
                className={fieldClass}
                placeholder="Add amenity (press Enter)"
                value={amenityInput}
                onChange={(e) => setAmenityInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addAmenity()
                  }
                }}
              />
              <button type="button" className={btnSecondary} onClick={addAmenity}>
                Add
              </button>
            </div>
            {form.amenities.length ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {form.amenities.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold text-brand-800"
                    onClick={() => removeAmenity(a)}
                    aria-label={`Remove ${a}`}
                  >
                    {a}
                    <span aria-hidden>×</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              className="rounded border-stone-300 text-brand-600 focus:ring-brand-500"
              checked={form.is_active !== false}
              onChange={(e) => set('is_active', e.target.checked)}
            />
            Enable this venue
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete venue?"
        message="Services linked to this venue may be affected."
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />

      <Modal
        open={Boolean(photoPreview?.urls?.length)}
        title={
          photoPreview?.urls?.length > 1
            ? `${photoPreview?.name || 'Venue'} · ${(photoPreview?.index || 0) + 1} / ${photoPreview.urls.length}`
            : photoPreview?.name || 'Venue photo'
        }
        onClose={() => setPhotoPreview(null)}
        wide
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setPhotoPreview(null)}
            >
              Close
            </button>
          </div>
        }
      >
        {photoPreview?.urls?.length ? (
          <div className="space-y-3">
            <div className="relative flex max-h-[60vh] items-center justify-center overflow-hidden rounded-xl bg-stone-100 p-2">
              {photoPreview.urls.length > 1 ? (
                <>
                  <button
                    type="button"
                    className="absolute left-2 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-700 shadow-sm hover:bg-stone-50"
                    aria-label="Previous photo"
                    onClick={() =>
                      setPhotoPreview((p) =>
                        p
                          ? {
                              ...p,
                              index: (p.index - 1 + p.urls.length) % p.urls.length,
                            }
                          : p,
                      )
                    }
                  >
                    <FiChevronLeft className="h-5 w-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="absolute right-2 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-700 shadow-sm hover:bg-stone-50"
                    aria-label="Next photo"
                    onClick={() =>
                      setPhotoPreview((p) =>
                        p ? { ...p, index: (p.index + 1) % p.urls.length } : p,
                      )
                    }
                  >
                    <FiChevronRight className="h-5 w-5" aria-hidden />
                  </button>
                </>
              ) : null}
              <img
                src={photoPreview.urls[photoPreview.index] || photoPreview.urls[0]}
                alt={photoPreview.name || 'Venue'}
                className="max-h-[55vh] w-auto max-w-full rounded-lg object-contain"
              />
            </div>
            {photoPreview.urls.length > 1 ? (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {photoPreview.urls.map((url, i) => (
                  <button
                    key={`${url}-${i}`}
                    type="button"
                    className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition-colors ${
                      i === photoPreview.index
                        ? 'border-brand-500'
                        : 'border-stone-200 hover:border-stone-300'
                    }`}
                    onClick={() => setPhotoPreview((p) => (p ? { ...p, index: i } : p))}
                    aria-label={`Photo ${i + 1}`}
                    aria-current={i === photoPreview.index ? 'true' : undefined}
                  >
                    <img
                      src={url}
                      alt=""
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <CatalogPhotosModal
        open={Boolean(photoTarget?.id)}
        onClose={() => {
          setPhotoTarget(null)
          load()
        }}
        tenantSlug={tenantSlug}
        entityType="venue"
        initialPhotos={photoTarget?.photos}
        objectId={photoTarget?.id}
        title={
          photoTarget?.name
            ? `Photos · ${photoTarget.name}`
            : `Photos · venue #${photoTarget?.id || ''}`
        }
        canWrite={canWrite}
      />
    </div>
  )
}

export default VenuesPage
