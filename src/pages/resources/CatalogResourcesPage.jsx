import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import {
  FiChevronDown,
  FiChevronRight,
  FiEdit2,
  FiPlus,
  FiRefreshCw,
  FiTrash2,
} from 'react-icons/fi'
import {
  createCareCatalogResource,
  deleteCareCatalogResource,
  fetchCareCatalogResources,
  updateCareCatalogResource,
} from '../../api/careResourcesApi'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import ColumnChooser from '../../components/ui/ColumnChooser'
import DraggableTh from '../../components/ui/DraggableTh'
import Modal from '../../components/ui/Modal'
import { useColumnOrder } from '../../hooks/useColumnOrder'
import { useColumnVisibility } from '../../hooks/useColumnVisibility'
import StatusBanner from '../../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/PageState'
import { useAccess } from '../../hooks/useAccess'
import { apiErrorMessage } from '../../utils/errors'
import { resolveCatalogTenantSlug } from '../../utils/tenantHeader'
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../../utils/ui'

const COL_STORAGE_ORDER = 'catalogResources_columnOrder'
const COL_STORAGE_VIS = 'catalogResources_columnVisibility'

const ALL_COLUMNS = [
  { id: 'photo', label: 'Photo' },
  { id: 'name', label: 'Name' },
  { id: 'category', label: 'Category' },
  { id: 'brand', label: 'Brand' },
  { id: 'address', label: 'Address' },
  { id: 'description', label: 'Description' },
  { id: 'tags', label: 'Tags' },
  { id: 'price', label: 'Price' },
  { id: 'rent', label: 'Rent / day' },
  { id: 'stock', label: 'Stock' },
  { id: 'variants', label: 'Variants' },
  { id: 'active', label: 'Active' },
  { id: 'id', label: 'ID' },
  { id: 'actions', label: 'Actions' },
]

const DEFAULT_VISIBLE = [
  'photo',
  'name',
  'category',
  'brand',
  'rent',
  'stock',
  'variants',
  'active',
  'actions',
]

const emptyForm = () => ({
  name: '',
  brand: '',
  category: '',
  address: '',
  description: '',
  totalQuantity: '0',
  availableQuantity: '0',
  rentPrice: '0.00',
  tags: '',
  isActive: true,
  variants: [
    {
      option_values: { Type: 'Default' },
      price: '0.00',
      compare_at_price: '',
      total_quantity: 0,
      available_quantity: 0,
      is_active: true,
    },
  ],
})

const CatalogResourcesPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)

  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const [hasPrev, setHasPrev] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(null)
  const [search, setSearch] = useState('')
  const [searchApplied, setSearchApplied] = useState('')
  const [expanded, setExpanded] = useState(() => new Set())
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const colIds = useMemo(() => ALL_COLUMNS.map((c) => c.id), [])
  const { columnOrder, moveColumn } = useColumnOrder(COL_STORAGE_ORDER, colIds)
  const { visibleIds, toggleColumn, showAll, showDefault } = useColumnVisibility(
    COL_STORAGE_VIS,
    colIds,
    DEFAULT_VISIBLE,
  )
  const visibleCols = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id))
        .map((id) => ALL_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds],
  )

  const load = useCallback(async () => {
    if (!tenantSlug) {
      setRows([])
      setLoading(false)
      setError('Select a tenant first.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await fetchCareCatalogResources(tenantSlug, {
        page,
        pageSize: 40,
        search: searchApplied || undefined,
        ordering: '-created_at',
        isActive: true,
      })
      setRows(data.results)
      setCount(data.count)
      setHasNext(Boolean(data.next))
      setHasPrev(Boolean(data.previous) || page > 1)
    } catch (err) {
      setRows([])
      setError(apiErrorMessage(err, 'Could not load catalog resources.'))
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, page, searchApplied])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm())
    setModalOpen(true)
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm({
      name: row.name || '',
      brand: row.brand || '',
      category: row.category || '',
      address: row.address || '',
      description: row.description || '',
      totalQuantity: String(row.totalQuantity ?? 0),
      availableQuantity: String(row.availableQuantity ?? 0),
      rentPrice: row.rentPrice || '0.00',
      tags: (row.tags || []).join(', '),
      isActive: row.isActive !== false,
      variants: (row.variants || []).map((v) => ({
        id: v.pk ?? v.id,
        option_values: { ...(v.optionValues || {}) },
        price: v.price || '0.00',
        compare_at_price: v.compareAtPrice || '',
        total_quantity: v.totalQuantity ?? 0,
        available_quantity: v.availableQuantity ?? 0,
        is_active: v.isActive !== false,
      })),
    })
    setModalOpen(true)
  }

  const save = async (e) => {
    e?.preventDefault?.()
    if (!tenantSlug || saving) return
    const name = String(form.name || '').trim()
    if (!name) {
      setStatus({ type: 'error', message: 'Name is required.' })
      return
    }
    setSaving(true)
    setStatus(null)
    try {
      const payload = {
        name,
        brand: form.brand,
        category: form.category,
        address: form.address,
        description: form.description,
        totalQuantity: form.totalQuantity,
        availableQuantity: form.availableQuantity,
        rentPrice: form.rentPrice,
        tags: String(form.tags || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        isActive: form.isActive,
        variants: form.variants,
      }
      if (editing) {
        await updateCareCatalogResource(tenantSlug, editing.id, payload, { replace: true })
        setStatus({ type: 'success', message: 'Resource updated.' })
      } else {
        await createCareCatalogResource(tenantSlug, payload)
        setStatus({ type: 'success', message: 'Resource created.' })
      }
      setModalOpen(false)
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not save resource.') })
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!tenantSlug || !deleteTarget) return
    setDeleting(true)
    try {
      await deleteCareCatalogResource(tenantSlug, deleteTarget.id)
      setDeleteTarget(null)
      setStatus({ type: 'success', message: 'Resource deleted.' })
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete.') })
    } finally {
      setDeleting(false)
    }
  }

  const toggleExpand = (id) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const updateVariant = (idx, patch) => {
    setForm((f) => ({
      ...f,
      variants: f.variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)),
    }))
  }

  const cell = (colId, row) => {
    const photo = row.photos?.[0]
    const photoUrl = photo?.url || photo?.image_url || photo?.thumbnail || ''
    switch (colId) {
      case 'photo':
        return photoUrl ? (
          <img src={photoUrl} alt="" className="h-9 w-9 rounded object-cover" />
        ) : (
          <span className="text-stone-300">—</span>
        )
      case 'name':
        return <span className="font-medium text-stone-900">{row.name}</span>
      case 'category':
        return row.category || '—'
      case 'brand':
        return row.brand || '—'
      case 'address':
        return row.address || '—'
      case 'description':
        return (
          <span className="line-clamp-2 max-w-[14rem] text-stone-500">{row.description || '—'}</span>
        )
      case 'tags':
        return (row.tags || []).join(', ') || '—'
      case 'price': {
        const prices = (row.variants || []).map((v) => Number(v.price)).filter(Number.isFinite)
        if (!prices.length) return '—'
        const min = Math.min(...prices)
        const max = Math.max(...prices)
        return min === max ? `₹${min.toFixed(2)}` : `₹${min.toFixed(2)}–${max.toFixed(2)}`
      }
      case 'rent':
        return `₹${row.rentPrice}`
      case 'stock':
        return `${row.availableQuantity}/${row.totalQuantity}`
      case 'variants':
        return (row.variants || []).length
      case 'active':
        return row.isActive ? (
          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
            Active
          </span>
        ) : (
          <span className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-600">
            Inactive
          </span>
        )
      case 'id':
        return row.id
      case 'actions':
        return (
          <div className="flex gap-1">
            <button type="button" className={btnGhost} aria-label="Edit" onClick={() => openEdit(row)}>
              <FiEdit2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className={btnGhost}
              aria-label="Delete"
              onClick={() => setDeleteTarget(row)}
            >
              <FiTrash2 className="h-3.5 w-3.5 text-rose-600" />
            </button>
          </div>
        )
      default:
        return null
    }
  }

  if (!tenantSlug) {
    return (
      <EmptyState
        title="Select a tenant"
        hint="Pick a tenant in the header to load CARE catalog resources."
      />
    )
  }

  return (
    <div className="space-y-4">
      {status ? <StatusBanner type={status.type} message={status.message} /> : null}

      <form
        className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
        onSubmit={(e) => {
          e.preventDefault()
          setPage(1)
          setSearchApplied(search.trim())
        }}
      >
        <input
          className={`${fieldClass} sm:max-w-xs`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search catalog"
          aria-label="Search catalog resources"
        />
        <button type="submit" className={btnSecondary}>
          Search
        </button>
        <button type="button" className={btnSecondary} onClick={load} disabled={loading}>
          <FiRefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
          Refresh
        </button>
        <ColumnChooser
          columns={ALL_COLUMNS}
          visibleIds={visibleIds}
          onToggle={toggleColumn}
          onShowAll={showAll}
          onShowDefault={showDefault}
        />
        <button type="button" className={btnPrimary} onClick={openCreate}>
          <FiPlus className="h-4 w-4" aria-hidden />
          Add resource
        </button>
      </form>

      <div className={`${tableWrapClass} min-w-0`}>
        {loading ? (
          <LoadingState label="Loading catalog…" />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No resources"
            hint="Create a CARE catalog resource, or sync from Wix when mapping."
            actionLabel="Add resource"
            onAction={openCreate}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="w-8 px-2 py-2" />
                  {visibleCols.map((col) => (
                    <DraggableTh
                      key={col.id}
                      id={col.id}
                      onReorder={moveColumn}
                      className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                    >
                      {col.label}
                    </DraggableTh>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const open = expanded.has(row.id)
                  return (
                    <Fragment key={row.id}>
                      <tr className="border-t border-stone-100 hover:bg-stone-50/80">
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            className={btnGhost}
                            aria-label={open ? 'Collapse' : 'Expand'}
                            onClick={() => toggleExpand(row.id)}
                          >
                            {open ? (
                              <FiChevronDown className="h-4 w-4" />
                            ) : (
                              <FiChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                        {visibleCols.map((col) => (
                          <td key={col.id} className="px-3 py-2 align-middle text-stone-700">
                            {cell(col.id, row)}
                          </td>
                        ))}
                      </tr>
                      {open ? (
                        <tr className="border-t border-stone-50 bg-stone-50/60">
                          <td colSpan={visibleCols.length + 1} className="px-4 py-3">
                            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-400">
                              Variants
                            </p>
                            {(row.variants || []).length === 0 ? (
                              <p className="text-sm text-stone-500">No variants</p>
                            ) : (
                              <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
                                <table className="min-w-full text-xs">
                                  <thead className={tableHeadClass}>
                                    <tr>
                                      <th className="px-3 py-1.5">Label</th>
                                      <th className="px-3 py-1.5">Price</th>
                                      <th className="px-3 py-1.5">Stock</th>
                                      <th className="px-3 py-1.5">ID</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {row.variants.map((v) => (
                                      <tr key={v.id} className="border-t border-stone-100">
                                        <td className="px-3 py-1.5">{v.label || '—'}</td>
                                        <td className="px-3 py-1.5">₹{v.price}</td>
                                        <td className="px-3 py-1.5">
                                          {v.availableQuantity}/{v.totalQuantity}
                                        </td>
                                        <td className="px-3 py-1.5 text-stone-500">{v.id}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600">
        <span>
          {count} resource{count === 1 ? '' : 's'} · page {page}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            className={btnSecondary}
            disabled={!hasPrev || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <button
            type="button"
            className={btnSecondary}
            disabled={!hasNext || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? 'Edit resource' : 'Add resource'}
        wide
      >
        <form className="space-y-4" onSubmit={save}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="cr-name">
                Name
              </label>
              <input
                id="cr-name"
                className={fieldClass}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                required
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="cr-brand">
                Brand
              </label>
              <input
                id="cr-brand"
                className={fieldClass}
                value={form.brand}
                onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="cr-cat">
                Category
              </label>
              <input
                id="cr-cat"
                className={fieldClass}
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="cr-addr">
                Address
              </label>
              <input
                id="cr-addr"
                className={fieldClass}
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="cr-rent">
                Rent / unit / day
              </label>
              <input
                id="cr-rent"
                className={fieldClass}
                value={form.rentPrice}
                onChange={(e) => setForm((f) => ({ ...f, rentPrice: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="cr-tags">
                Tags (comma-separated)
              </label>
              <input
                id="cr-tags"
                className={fieldClass}
                value={form.tags}
                onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="cr-tq">
                Total qty
              </label>
              <input
                id="cr-tq"
                className={fieldClass}
                value={form.totalQuantity}
                onChange={(e) => setForm((f) => ({ ...f, totalQuantity: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="cr-aq">
                Available qty
              </label>
              <input
                id="cr-aq"
                className={fieldClass}
                value={form.availableQuantity}
                onChange={(e) => setForm((f) => ({ ...f, availableQuantity: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="cr-desc">
              Description
            </label>
            <textarea
              id="cr-desc"
              className={fieldClass}
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
            />
            Active
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-stone-800">Variants</p>
              <button
                type="button"
                className={btnGhost}
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    variants: [
                      ...f.variants,
                      {
                        option_values: { Type: '' },
                        price: '0.00',
                        compare_at_price: '',
                        total_quantity: 0,
                        available_quantity: 0,
                        is_active: true,
                      },
                    ],
                  }))
                }
              >
                <FiPlus className="h-3.5 w-3.5" /> Add variant
              </button>
            </div>
            {form.variants.map((v, idx) => (
              <div
                key={idx}
                className="grid gap-2 rounded-lg border border-stone-200 p-3 sm:grid-cols-4"
              >
                <div className="sm:col-span-2">
                  <label className={labelClass}>Type</label>
                  <input
                    className={fieldClass}
                    value={v.option_values?.Type || ''}
                    onChange={(e) =>
                      updateVariant(idx, {
                        option_values: { ...v.option_values, Type: e.target.value },
                      })
                    }
                  />
                </div>
                <div>
                  <label className={labelClass}>Quantity label</label>
                  <input
                    className={fieldClass}
                    value={v.option_values?.Quantity || ''}
                    onChange={(e) =>
                      updateVariant(idx, {
                        option_values: { ...v.option_values, Quantity: e.target.value },
                      })
                    }
                  />
                </div>
                <div>
                  <label className={labelClass}>Price</label>
                  <input
                    className={fieldClass}
                    value={v.price}
                    onChange={(e) => updateVariant(idx, { price: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-4 flex justify-end">
                  <button
                    type="button"
                    className={btnGhost}
                    disabled={form.variants.length <= 1}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        variants: f.variants.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-stone-100 pt-4">
            <button
              type="button"
              className={btnSecondary}
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete resource?"
        message={
          deleteTarget
            ? `Delete “${deleteTarget.name}”? This soft-deletes the CARE catalog row.`
            : ''
        }
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  )
}

export default CatalogResourcesPage
