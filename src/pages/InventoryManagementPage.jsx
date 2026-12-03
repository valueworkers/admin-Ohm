import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  FiCalendar,
  FiCheck,
  FiChevronLeft,
  FiDownload,
  FiFileText,
  FiLayers,
  FiPackage,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
  FiUsers,
} from 'react-icons/fi'
import { fetchPatients } from '../api/patients'
import { formatPriceRange, getProduct, listProducts } from '../api/products'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import InvoiceDocumentPreview from '../components/InvoiceDocumentPreview'
import Modal from '../components/ui/Modal'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState, Panel } from '../components/ui/PageState'
import { loadSettingsForMode } from '../features/settings/store'
import {
  CGST_SGST_RATE_OPTIONS,
  GST_NOT_APPL,
  IGST_RATE_OPTIONS,
} from '../features/billing/gstLines'
import { useAccess } from '../hooks/useAccess'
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

const TABS = [
  { id: 'daily', label: 'Daily mapping', icon: FiCalendar },
  { id: 'invoice', label: 'Month-end invoice', icon: FiFileText },
]

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const todayIso = () => new Date().toISOString().slice(0, 10)
const monthKey = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const storageKey = (tenantId) => `sc_inventory_map_v1_${tenantId || 'none'}`
const uid = () => Math.random().toString(36).slice(2, 10)

const loadMaps = (tenantId) => {
  try {
    const raw = localStorage.getItem(storageKey(tenantId))
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const saveMaps = (tenantId, rows) => {
  localStorage.setItem(storageKey(tenantId), JSON.stringify(rows))
}

const numPrice = (raw) => {
  const n = Number(String(raw ?? '').replace(/[^\d.]/g, ''))
  return Number.isFinite(n) ? n : 0
}

const rateFromProduct = (p) =>
  numPrice(
    p?.price ??
      p?.actualPriceRange?.minValue?.amount ??
      p?.price?.actualPrice?.amount ??
      p?.priceData?.price,
  )

const variantLabel = (v) =>
  (v?.choices || []).map((c) => c.choiceName || c.name || '').filter(Boolean).join(' / ') ||
  'Default'

const normalizeVariants = (detail) => {
  const list = Array.isArray(detail?.variants) ? detail.variants : []
  return list
    .filter((v) => v?.visible !== false)
    .map((v) => ({
      id: String(v.id ?? variantLabel(v)),
      label: variantLabel(v),
      rate: numPrice(v.price),
      sku: v.sku || '',
    }))
}

const initials = (name) => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

const formatDay = (iso) => {
  if (!iso) return '—'
  try {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return iso
  }
}

const StatCard = ({ icon: Icon, label, value, hint }) => (
  <div className="rounded-xl border border-stone-200/90 bg-white p-4 shadow-sm">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wide text-stone-400">{label}</p>
        <p className="mt-1 truncate text-xl font-bold tabular-nums text-ink">{value}</p>
        {hint ? <p className="mt-0.5 text-xs text-stone-500">{hint}</p> : null}
      </div>
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-800 ring-1 ring-brand-100/80">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
    </div>
  </div>
)

const GST_MODES = [
  { id: GST_NOT_APPL, label: 'Not applicable' },
  { id: 'cgst_sgst', label: 'CGST + SGST' },
  { id: 'igst', label: 'IGST' },
]

const calcGst = (taxable, gstMode, gstRate) => {
  if (gstMode === GST_NOT_APPL || !gstRate) {
    return { gstAmount: 0, cgst: 0, sgst: 0, igst: 0, grand: taxable }
  }
  const gstAmount = Math.round(taxable * (Number(gstRate) / 100) * 100) / 100
  if (gstMode === 'igst') {
    return { gstAmount, cgst: 0, sgst: 0, igst: gstAmount, grand: taxable + gstAmount }
  }
  const half = Math.round((gstAmount / 2) * 100) / 100
  return { gstAmount, cgst: half, sgst: half, igst: 0, grand: taxable + gstAmount }
}

const gstLabel = (mode, rate) => {
  if (!mode || mode === GST_NOT_APPL) return 'No GST'
  if (mode === 'igst') return `IGST ${rate}%`
  return `CGST+SGST ${rate}%`
}

/** Searchable single-select (patient / resource). */
const SearchPick = ({
  id,
  label,
  items,
  value,
  onChange,
  getLabel,
  getHint,
  placeholder = 'Search…',
}) => {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const selected = items.find((i) => String(i.id) === String(value))
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return items.slice(0, 40)
    return items
      .filter((item) => {
        const hay = `${getLabel(item)} ${getHint?.(item) || ''}`.toLowerCase()
        return hay.includes(needle)
      })
      .slice(0, 40)
  }, [items, q, getLabel, getHint])

  return (
    <div className="relative">
      <label className={labelClass} htmlFor={id}>
        {label}
      </label>
      {selected && !open ? (
        <button
          type="button"
          id={id}
          className={`${fieldClass} flex items-center justify-between gap-2 text-left`}
          onClick={() => {
            setQ('')
            setOpen(true)
          }}
        >
          <span className="min-w-0 truncate">
            <span className="font-medium text-stone-900">{getLabel(selected)}</span>
            {getHint?.(selected) ? (
              <span className="text-stone-400"> · {getHint(selected)}</span>
            ) : null}
          </span>
          <FiSearch className="h-4 w-4 shrink-0 text-stone-400" aria-hidden />
        </button>
      ) : (
        <div className="relative">
          <FiSearch
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
            aria-hidden
          />
          <input
            id={id}
            autoFocus={open}
            className={`${fieldClass} pl-9`}
            placeholder={placeholder}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          />
        </div>
      )}
      {open ? (
        <ul
          className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-xl border border-stone-200 bg-white py-1 shadow-lg"
          role="listbox"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-sm text-stone-500">No matches</li>
          ) : (
            filtered.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  role="option"
                  className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-brand-50"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(String(item.id))
                    setQ('')
                    setOpen(false)
                  }}
                >
                  <span className="font-medium text-stone-900">{getLabel(item)}</span>
                  {getHint?.(item) ? (
                    <span className="text-xs text-stone-500">{getHint(item)}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  )
}

const InventoryManagementPage = () => {
  const access = useAccess()
  const { tenant, tenantId, isSuperAdmin, canWrite } = access
  const tenantSlug = resolveCatalogTenantSlug(tenant)

  const [tab, setTab] = useState('daily')
  const [patients, setPatients] = useState([])
  const [resources, setResources] = useState([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [maps, setMaps] = useState([])
  const [status, setStatus] = useState({ type: '', message: '' })
  const [mapOpen, setMapOpen] = useState(false)
  const [mapStep, setMapStep] = useState('edit') // edit | review
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [variants, setVariants] = useState([])
  const [variantsLoading, setVariantsLoading] = useState(false)
  const [form, setForm] = useState({
    date: todayIso(),
    patientId: '',
    resourceId: '',
    variantId: '',
    qty: '1',
    note: '',
    gstMode: GST_NOT_APPL,
    gstRate: 0,
  })
  const [filterDate, setFilterDate] = useState(todayIso())
  const [invoicePatientId, setInvoicePatientId] = useState('')
  const [invoiceMonth, setInvoiceMonth] = useState(monthKey())
  const [pdfOpen, setPdfOpen] = useState(false)

  useEffect(() => {
    if (!tenantId) {
      setMaps([])
      return
    }
    setMaps(loadMaps(tenantId))
  }, [tenantId])

  const loadCatalogs = useCallback(async () => {
    if (!tenantSlug) {
      setPatients([])
      setResources([])
      setCatalogError('')
      return
    }
    setCatalogLoading(true)
    setCatalogError('')
    try {
      const [patientRes, productRes] = await Promise.all([
        fetchPatients(tenantSlug, { page: 1, pageSize: 200, isActive: true }),
        listProducts({ limit: 100 }),
      ])
      const patientList = (patientRes?.results || []).map((p) => ({
        id: String(p.id),
        name: p.name || p.full_name || 'Patient',
        code: p.patient_id || String(p.id),
      }))
      const productList = (productRes?.products || []).map((p) => ({
        id: String(p.id),
        name: p.name || p.title || 'Resource',
        unit: 'day',
        rate: rateFromProduct(p),
        priceLabel: formatPriceRange(p),
        hasVariants: Boolean(p.hasVariants),
      }))
      setPatients(patientList)
      setResources(productList)
    } catch (err) {
      setPatients([])
      setResources([])
      setCatalogError(apiErrorMessage(err, 'Could not load patients or resources.'))
    } finally {
      setCatalogLoading(false)
    }
  }, [tenantSlug])

  useEffect(() => {
    loadCatalogs()
  }, [loadCatalogs])

  const persist = (next) => {
    setMaps(next)
    if (tenantId) saveMaps(tenantId, next)
  }

  const dailyRows = useMemo(
    () =>
      maps
        .filter((m) => m.date === filterDate)
        .sort((a, b) => String(a.patientName).localeCompare(String(b.patientName))),
    [maps, filterDate],
  )

  const dailyTotal = useMemo(
    () => dailyRows.reduce((s, r) => s + (Number(r.amount) || 0), 0),
    [dailyRows],
  )

  const invoiceLines = useMemo(() => {
    if (!invoicePatientId || !invoiceMonth) return []
    const lines = maps.filter(
      (m) => m.patientId === invoicePatientId && String(m.date || '').startsWith(invoiceMonth),
    )
    const byResource = new Map()
    for (const m of lines) {
      const key = `${m.resourceId}::${m.variantId || m.variantLabel || ''}`
      const prev = byResource.get(key) || {
        resourceId: m.resourceId,
        resourceName: m.resourceName,
        variantLabel: m.variantLabel || '—',
        unit: m.unit,
        rate: m.rate,
        qty: 0,
        taxableAmount: 0,
        gstAmount: 0,
        amount: 0,
        days: new Set(),
      }
      const lineTaxable =
        Number(m.taxableAmount) || (Number(m.qty) || 0) * (Number(m.rate) || 0)
      const lineGst = Number(m.gstAmount) || 0
      const lineGrand = Number(m.amount) || lineTaxable + lineGst
      prev.qty += Number(m.qty) || 0
      prev.taxableAmount += lineTaxable
      prev.gstAmount += lineGst
      prev.amount += lineGrand
      prev.days.add(m.date)
      byResource.set(key, prev)
    }
    return [...byResource.values()].map((r) => {
      const dates = [...r.days].filter(Boolean).sort()
      return {
        ...r,
        dayCount: dates.length,
        dates,
      }
    })
  }, [maps, invoicePatientId, invoiceMonth])

  const invoiceTotal = invoiceLines.reduce((s, r) => s + r.amount, 0)
  const invoicePatient = patients.find((p) => p.id === invoicePatientId)

  const invoiceGstTotals = useMemo(() => {
    if (!invoicePatientId || !invoiceMonth) {
      return { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, intraState: null }
    }
    const lines = maps.filter(
      (m) => m.patientId === invoicePatientId && String(m.date || '').startsWith(invoiceMonth),
    )
    let taxable = 0
    let cgst = 0
    let sgst = 0
    let igst = 0
    for (const m of lines) {
      taxable +=
        Number(m.taxableAmount) || (Number(m.qty) || 0) * (Number(m.rate) || 0)
      cgst += Number(m.cgst) || 0
      sgst += Number(m.sgst) || 0
      igst += Number(m.igst) || 0
    }
    const gst = cgst + sgst + igst
    const intraState = cgst > 0 || sgst > 0 ? true : igst > 0 ? false : null
    return { taxable, cgst, sgst, igst, gst, intraState }
  }, [maps, invoicePatientId, invoiceMonth])

  const formatUsageDates = (dates = []) => {
    if (!dates.length) return ''
    const fmt = (iso) => {
      try {
        return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
        })
      } catch {
        return iso
      }
    }
    if (dates.length <= 6) return dates.map(fmt).join(', ')
    return `${dates.slice(0, 5).map(fmt).join(', ')} +${dates.length - 5} more`
  }

  const invoiceDocLines = useMemo(
    () =>
      invoiceLines.map((r) => ({
        id: `${r.resourceId}-${r.variantLabel}`,
        item: r.resourceName,
        specification: [
          r.variantLabel && r.variantLabel !== '—' ? r.variantLabel : '',
          r.dates?.length ? `Used: ${formatUsageDates(r.dates)}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        qty: r.qty,
        uom: 'DAY',
        unitPrice: r.rate,
        taxable: r.taxableAmount,
        leadTime: r.dayCount ? `${r.dayCount}d` : '—',
      })),
    [invoiceLines],
  )

  const sellerSettings = useMemo(() => {
    try {
      return loadSettingsForMode('tenant', { tenantId, tenant }) || {}
    } catch {
      return {}
    }
  }, [tenantId, tenant])

  const sellerOrg = sellerSettings.organization || {}
  const sellerBilling = sellerSettings.billing || {}
  const sellerAddress = [
    sellerOrg.address_line1,
    sellerOrg.address_line2,
    sellerOrg.locality,
    sellerOrg.city,
    sellerOrg.country,
  ]
    .filter(Boolean)
    .join(', ')
  const selectedVariant = variants.find((v) => v.id === form.variantId)
  const selectedResource = resources.find((r) => r.id === form.resourceId)
  const selectedPatient = patients.find((p) => p.id === form.patientId)
  const formRate = selectedVariant?.rate ?? selectedResource?.rate ?? 0
  const formQty = Math.max(1, Number(form.qty) || 1)
  const formTaxable = formQty * formRate
  const formGst = calcGst(formTaxable, form.gstMode, form.gstRate)
  const monthMaps = useMemo(
    () => maps.filter((m) => String(m.date || '').startsWith(invoiceMonth || '')),
    [maps, invoiceMonth],
  )

  const loadVariantsFor = async (resourceId) => {
    if (!resourceId) {
      setVariants([])
      return
    }
    setVariantsLoading(true)
    try {
      const detail = await getProduct(resourceId)
      const list = normalizeVariants(detail)
      setVariants(list)
      setForm((f) => ({
        ...f,
        resourceId,
        variantId: list[0]?.id || '',
      }))
    } catch {
      setVariants([])
      setForm((f) => ({ ...f, resourceId, variantId: '' }))
    } finally {
      setVariantsLoading(false)
    }
  }

  const openMap = () => {
    const firstResource = resources[0]?.id || ''
    setMapStep('edit')
    setForm({
      date: filterDate || todayIso(),
      patientId: patients[0]?.id || '',
      resourceId: firstResource,
      variantId: '',
      qty: '1',
      note: '',
      gstMode: GST_NOT_APPL,
      gstRate: 0,
    })
    setVariants([])
    setMapOpen(true)
    if (firstResource) loadVariantsFor(firstResource)
  }

  const closeMap = () => {
    setMapOpen(false)
    setMapStep('edit')
  }

  const validateMapForm = () => {
    const patient = patients.find((p) => p.id === form.patientId)
    const resource = resources.find((r) => r.id === form.resourceId)
    const variant = variants.find((v) => v.id === form.variantId)
    if (!patient || !resource || !form.date) {
      setStatus({ type: 'error', message: 'Patient, resource, and date are required.' })
      return null
    }
    if (variants.length && !variant) {
      setStatus({ type: 'error', message: 'Select a size / variant.' })
      return null
    }
    return { patient, resource, variant }
  }

  const goReview = (e) => {
    e.preventDefault()
    if (!validateMapForm()) return
    setStatus({ type: '', message: '' })
    setMapStep('review')
  }

  const confirmSaveMap = () => {
    const checked = validateMapForm()
    if (!checked) return
    const { patient, resource, variant } = checked
    const qty = Math.max(1, Number(form.qty) || 1)
    const rate = variant?.rate ?? resource?.rate ?? 0
    const taxable = qty * rate
    const gst = calcGst(taxable, form.gstMode, form.gstRate)
    const sizeLabel = variant?.label || '—'
    const row = {
      id: uid(),
      date: form.date,
      patientId: patient.id,
      patientName: patient.name,
      patientCode: patient.code,
      resourceId: resource.id,
      resourceName: resource.name,
      variantId: variant?.id || '',
      variantLabel: sizeLabel,
      unit: resource.unit,
      rate,
      qty,
      note: String(form.note || '').trim(),
      gstMode: form.gstMode,
      gstRate: Number(form.gstRate) || 0,
      taxableAmount: taxable,
      gstAmount: gst.gstAmount,
      cgst: gst.cgst,
      sgst: gst.sgst,
      igst: gst.igst,
      amount: gst.grand,
    }
    persist([row, ...maps])
    closeMap()
    setFilterDate(form.date)
    setStatus({
      type: 'success',
      message: `Mapped ${resource.name}${sizeLabel !== '—' ? ` (${sizeLabel})` : ''} → ${patient.name} for ${form.date}.`,
    })
  }

  const confirmDelete = () => {
    if (!deleteTarget) return
    persist(maps.filter((m) => m.id !== deleteTarget.id))
    setDeleteTarget(null)
    setStatus({ type: 'success', message: 'Mapping removed.' })
  }

  const exportExcel = () => {
    if (!invoicePatient || !invoiceLines.length) {
      setStatus({ type: 'error', message: 'Nothing to export for this patient / month.' })
      return
    }
    try {
        downloadExcelTable(
        `inventory-invoice-${invoicePatient.code}-${invoiceMonth}`,
        ['Resource', 'Size / variant', 'Unit', 'Days', 'Qty', 'Rate', 'Taxable', 'GST', 'Amount'],
        [
          ...invoiceLines.map((r) => [
            r.resourceName,
            r.variantLabel || '—',
            r.unit,
            r.dayCount,
            r.qty,
            r.rate,
            r.taxableAmount,
            r.gstAmount,
            r.amount,
          ]),
          ['', '', '', '', '', '', '', 'Total', invoiceTotal],
        ],
      )
      setStatus({ type: 'success', message: 'Excel downloaded.' })
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Export failed.' })
    }
  }

  const exportPdf = () => {
    if (!invoicePatient || !invoiceLines.length) {
      setStatus({ type: 'error', message: 'Nothing to print for this patient / month.' })
      return
    }
    setPdfOpen(true)
  }

  const printInvoicePdf = () => {
    window.print()
  }

  if (!tenantId || !tenantSlug) {
    return (
      <div className="space-y-4">
        <PageHeader
          eyebrow={isSuperAdmin ? 'Tenant' : 'Manage Customer'}
          title="Inventory Management"
          description="Map resources to patients daily; generate month-end invoices."
        />
        <Panel className="p-5">
          <EmptyState
            bare
            title="Select a tenant"
            hint="Choose or activate a tenant first so Customer Master and Resources can load."
          />
        </Panel>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={tenant?.name || 'Manage Customer'}
        title="Inventory Management"
        description="Assign resources to patients by day, then roll up a month-end invoice."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnGhost}
              onClick={loadCatalogs}
              disabled={catalogLoading}
            >
              <FiRefreshCw
                className={`h-3.5 w-3.5 ${catalogLoading ? 'animate-spin' : ''}`}
                aria-hidden
              />
              Refresh
            </button>
            {canWrite ? (
              <button
                type="button"
                className={btnPrimary}
                onClick={openMap}
                disabled={catalogLoading || !patients.length || !resources.length}
              >
                <FiPlus className="h-4 w-4" aria-hidden />
                Map resource
              </button>
            ) : null}
          </div>
        }
      />

      {status.message ? <StatusBanner type={status.type} message={status.message} /> : null}

      {catalogLoading ? <LoadingState label="Loading patients and resources…" /> : null}
      {!catalogLoading && catalogError ? (
        <ErrorState message={catalogError} onRetry={loadCatalogs} />
      ) : null}

      {!catalogLoading && !catalogError ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={FiUsers}
              label="Patients"
              value={patients.length}
              hint="Customer Master"
            />
            <StatCard
              icon={FiPackage}
              label="Resources"
              value={resources.length}
              hint="Resources catalog"
            />
            <StatCard
              icon={FiLayers}
              label="Today’s maps"
              value={dailyRows.length}
              hint={formatDay(filterDate)}
            />
            <StatCard
              icon={FiFileText}
              label="Day total"
              value={money.format(dailyTotal)}
              hint={dailyRows.length ? `${dailyRows.length} line(s)` : 'No lines yet'}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-stone-200/90 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div
              className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-1"
              role="tablist"
              aria-label="Inventory views"
            >
              {TABS.map((item) => {
                const Icon = item.icon
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-brand-500 text-white shadow-sm'
                        : 'text-stone-600 hover:bg-white hover:text-stone-900'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {item.label}
                  </button>
                )
              })}
            </div>
            <p className="px-1 text-xs text-stone-500">
              Local draft until inventory API ships · {maps.length} saved mapping
              {maps.length === 1 ? '' : 's'}
            </p>
          </div>

          {tab === 'daily' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-stone-200/90 bg-white px-4 py-3 shadow-sm">
                <div>
                  <label className={labelClass} htmlFor="inv-filter-date">
                    Working date
                  </label>
                  <input
                    id="inv-filter-date"
                    type="date"
                    className={`${fieldClass} w-auto min-w-[11rem]`}
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                  />
                  <p className="mt-1.5 text-xs text-stone-500">{formatDay(filterDate)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-stone-400">
                    Day total
                  </p>
                  <p className="text-lg font-bold tabular-nums text-ink">{money.format(dailyTotal)}</p>
                </div>
              </div>

              {!patients.length || !resources.length ? (
                <Panel className="p-5">
                  <EmptyState
                    bare
                    title={!patients.length ? 'No patients yet' : 'No resources yet'}
                    hint={
                      !patients.length
                        ? 'Add patients in Customer Master, then refresh.'
                        : 'Add products in Resources, then refresh.'
                    }
                  />
                </Panel>
              ) : dailyRows.length === 0 ? (
                <Panel className="p-8">
                  <EmptyState
                    bare
                    title="Nothing mapped for this day"
                    hint="Link a resource (with size/cost) to a patient to start the day’s usage."
                    actionLabel={canWrite ? 'Map resource' : undefined}
                    onAction={canWrite ? openMap : undefined}
                  />
                </Panel>
              ) : (
                <div className={tableWrapClass}>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className={tableHeadClass}>
                        <tr>
                          <th className="px-4 py-3 text-left">Patient</th>
                          <th className="px-4 py-3 text-left">Resource</th>
                          <th className="px-4 py-3 text-left">Size</th>
                          <th className="px-4 py-3 text-right">Qty</th>
                          <th className="px-4 py-3 text-right">Cost</th>
                          <th className="px-4 py-3 text-right">GST</th>
                          <th className="px-4 py-3 text-right">Amount</th>
                          <th className="px-4 py-3 text-left">Note</th>
                          <th className="px-4 py-3 text-right"> </th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyRows.map((row) => (
                          <tr
                            key={row.id}
                            className="border-t border-stone-100 transition-colors hover:bg-stone-50/80"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-bold text-stone-600 ring-1 ring-stone-200">
                                  {initials(row.patientName)}
                                </span>
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-stone-900">
                                    {row.patientName}
                                  </div>
                                  <div className="text-xs text-stone-400">{row.patientCode}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-stone-700">{row.resourceName}</td>
                            <td className="px-4 py-3">
                              <span className="inline-flex rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-800 ring-1 ring-brand-100/80">
                                {row.variantLabel || '—'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums">{row.qty}</td>
                            <td className="px-4 py-3 text-right tabular-nums text-stone-600">
                              {money.format(row.rate)}
                            </td>
                            <td className="px-4 py-3 text-right text-xs tabular-nums text-stone-500">
                              {row.gstMode && row.gstMode !== GST_NOT_APPL
                                ? money.format(row.gstAmount || 0)
                                : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">
                              {money.format(row.amount)}
                            </td>
                            <td className="max-w-[10rem] truncate px-4 py-3 text-stone-500">
                              {row.note || '—'}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {canWrite ? (
                                <button
                                  type="button"
                                  className={btnGhost}
                                  aria-label={`Remove mapping for ${row.patientName}`}
                                  onClick={() => setDeleteTarget(row)}
                                >
                                  <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
                <div className="rounded-xl border border-stone-200/90 bg-white p-4 shadow-sm">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelClass} htmlFor="inv-patient">
                        Patient
                      </label>
                      <select
                        id="inv-patient"
                        className={fieldClass}
                        value={invoicePatientId}
                        onChange={(e) => setInvoicePatientId(e.target.value)}
                      >
                        <option value="">Select patient…</option>
                        {patients.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass} htmlFor="inv-month">
                        Billing month
                      </label>
                      <input
                        id="inv-month"
                        type="month"
                        className={fieldClass}
                        value={invoiceMonth}
                        onChange={(e) => setInvoiceMonth(e.target.value)}
                      />
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-stone-500">
                    {monthMaps.length} mapping{monthMaps.length === 1 ? '' : 's'} in {invoiceMonth}
                    {invoicePatient ? ` · filtered to ${invoicePatient.name}` : ''}
                  </p>
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200/90 bg-ink px-5 py-4 text-white shadow-sm sm:min-w-[14rem]">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-white/60">
                      Invoice total
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums">
                      {money.format(invoiceTotal)}
                    </p>
                    <p className="mt-1 text-xs text-white/55">
                      {invoiceLines.length
                        ? `${invoiceLines.length} line item${invoiceLines.length === 1 ? '' : 's'}`
                        : 'Select patient + month'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium text-white ring-1 ring-white/20 transition hover:bg-white/15 disabled:opacity-40"
                      disabled={!invoiceLines.length}
                      onClick={exportPdf}
                    >
                      <FiFileText className="h-4 w-4" aria-hidden />
                      PDF
                    </button>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-40"
                      disabled={!invoiceLines.length}
                      onClick={exportExcel}
                    >
                      <FiDownload className="h-4 w-4" aria-hidden />
                      Excel
                    </button>
                  </div>
                </div>
              </div>

              {!invoicePatientId ? (
                <Panel className="p-8">
                  <EmptyState
                    bare
                    title="Choose a patient"
                    hint="Pick who to bill, then review the month’s cumulative resource usage."
                  />
                </Panel>
              ) : invoiceLines.length === 0 ? (
                <Panel className="p-8">
                  <EmptyState
                    bare
                    title="No usage this month"
                    hint="Add daily mappings first, then return here for the roll-up."
                    actionLabel={canWrite ? 'Go to daily mapping' : undefined}
                    onAction={canWrite ? () => setTab('daily') : undefined}
                  />
                </Panel>
              ) : (
                <div className={tableWrapClass}>
                  <div className="flex flex-wrap items-center gap-3 border-b border-stone-100 px-4 py-3">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-800 ring-1 ring-brand-100">
                      {initials(invoicePatient?.name)}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-stone-900">{invoicePatient?.name}</p>
                      <p className="text-xs text-stone-500">
                        {invoicePatient?.code} · {invoiceMonth}
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className={tableHeadClass}>
                        <tr>
                          <th className="px-4 py-3 text-left">Resource</th>
                          <th className="px-4 py-3 text-left">Size</th>
                          <th className="px-4 py-3 text-left">Usage dates</th>
                          <th className="px-4 py-3 text-right">Days</th>
                          <th className="px-4 py-3 text-right">Qty</th>
                          <th className="px-4 py-3 text-right">Taxable</th>
                          <th className="px-4 py-3 text-right">GST</th>
                          <th className="px-4 py-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoiceLines.map((r) => (
                          <tr
                            key={`${r.resourceId}-${r.variantLabel}`}
                            className="border-t border-stone-100 hover:bg-stone-50/80"
                          >
                            <td className="px-4 py-3 font-medium text-stone-900">
                              {r.resourceName}
                            </td>
                            <td className="px-4 py-3">
                              <span className="inline-flex rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700 ring-1 ring-stone-200">
                                {r.variantLabel || '—'}
                              </span>
                            </td>
                            <td className="max-w-[14rem] px-4 py-3 text-xs text-stone-600">
                              {formatUsageDates(r.dates) || '—'}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums">{r.dayCount}</td>
                            <td className="px-4 py-3 text-right tabular-nums">{r.qty}</td>
                            <td className="px-4 py-3 text-right tabular-nums text-stone-600">
                              {money.format(r.taxableAmount)}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-stone-500">
                              {money.format(r.gstAmount || 0)}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">
                              {money.format(r.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-stone-200 bg-stone-50">
                          <td
                            colSpan={7}
                            className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wide text-stone-500"
                          >
                            Total
                          </td>
                          <td className="px-4 py-3 text-right text-base font-bold tabular-nums text-ink">
                            {money.format(invoiceTotal)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      ) : null}

      <Modal
        open={mapOpen}
        title={mapStep === 'review' ? 'Review mapping' : 'Map resource to patient'}
        wide
        onClose={closeMap}
        footer={
          mapStep === 'review' ? (
            <>
              <button type="button" className={btnSecondary} onClick={() => setMapStep('edit')}>
                <FiChevronLeft className="h-4 w-4" aria-hidden />
                Back
              </button>
              <button type="button" className={btnPrimary} onClick={confirmSaveMap}>
                <FiCheck className="h-4 w-4" aria-hidden />
                Confirm save
              </button>
            </>
          ) : (
            <>
              <button type="button" className={btnSecondary} onClick={closeMap}>
                Cancel
              </button>
              <button type="submit" form="inv-map-form" className={btnPrimary}>
                Review
              </button>
            </>
          )
        }
      >
        {mapStep === 'edit' ? (
          <form id="inv-map-form" className="space-y-4" onSubmit={goReview}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="inv-date">
                  Date
                </label>
                <input
                  id="inv-date"
                  type="date"
                  required
                  className={fieldClass}
                  value={form.date}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                />
              </div>
              <SearchPick
                id="inv-map-patient"
                label="Patient"
                items={patients}
                value={form.patientId}
                onChange={(id) => setForm((f) => ({ ...f, patientId: id }))}
                getLabel={(p) => p.name}
                getHint={(p) => p.code}
                placeholder="Search patient name or code…"
              />
            </div>

            <SearchPick
              id="inv-map-resource"
              label="Resource"
              items={resources}
              value={form.resourceId}
              onChange={(id) => loadVariantsFor(id)}
              getLabel={(r) => r.name}
              getHint={(r) =>
                [r.priceLabel && r.priceLabel !== '—' ? r.priceLabel : '', r.hasVariants ? 'has sizes' : '']
                  .filter(Boolean)
                  .join(' · ')
              }
              placeholder="Search resource…"
            />

            <div>
              <p className={`${labelClass} mb-2`}>Size / variant</p>
              {variantsLoading ? (
                <p className="text-sm text-stone-500">Loading sizes…</p>
              ) : variants.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {variants.map((v) => {
                    const active = form.variantId === v.id
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, variantId: v.id }))}
                        className={`rounded-xl border px-3 py-3 text-left transition-colors duration-150 ${
                          active
                            ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/20'
                            : 'border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-stone-900">{v.label}</span>
                          <span className="shrink-0 text-sm font-bold tabular-nums text-ink">
                            {money.format(v.rate)}
                          </span>
                        </div>
                        {v.sku ? (
                          <p className="mt-1 text-[11px] text-stone-400">SKU {v.sku}</p>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50 px-3 py-3 text-sm text-stone-600">
                  No variants — using resource list cost{' '}
                  <span className="font-semibold tabular-nums text-ink">
                    {money.format(selectedResource?.rate || 0)}
                  </span>
                  /day
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="inv-qty">
                  Qty
                </label>
                <input
                  id="inv-qty"
                  type="number"
                  min="1"
                  step="1"
                  required
                  className={fieldClass}
                  value={form.qty}
                  onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="inv-note">
                  Note
                </label>
                <input
                  id="inv-note"
                  className={fieldClass}
                  value={form.note}
                  onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="inv-gst-mode">
                  GST
                </label>
                <select
                  id="inv-gst-mode"
                  className={fieldClass}
                  value={form.gstMode}
                  onChange={(e) => {
                    const mode = e.target.value
                    setForm((f) => ({
                      ...f,
                      gstMode: mode,
                      gstRate:
                        mode === GST_NOT_APPL
                          ? 0
                          : mode === 'igst'
                            ? 18
                            : 18,
                    }))
                  }}
                >
                  {GST_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="inv-gst-rate">
                  Rate
                </label>
                <select
                  id="inv-gst-rate"
                  className={fieldClass}
                  disabled={form.gstMode === GST_NOT_APPL}
                  value={form.gstMode === GST_NOT_APPL ? 0 : form.gstRate}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, gstRate: Number(e.target.value) || 0 }))
                  }
                >
                  {form.gstMode === GST_NOT_APPL ? (
                    <option value={0}>—</option>
                  ) : form.gstMode === 'igst' ? (
                    IGST_RATE_OPTIONS.map((o) => (
                      <option key={o.rate} value={o.rate}>
                        {o.label}%
                      </option>
                    ))
                  ) : (
                    CGST_SGST_RATE_OPTIONS.map((o) => (
                      <option key={o.half} value={o.half * 2}>
                        {o.label} ({o.half * 2}%)
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="ml-auto min-w-[180px] space-y-0.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-stone-500">Subtotal</span>
                <span className="tabular-nums">{money.format(formTaxable)}</span>
              </div>
              {form.gstMode === 'cgst_sgst' ? (
                <>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-500">CGST</span>
                    <span className="tabular-nums">{money.format(formGst.cgst)}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-500">SGST</span>
                    <span className="tabular-nums">{money.format(formGst.sgst)}</span>
                  </div>
                </>
              ) : form.gstMode === 'igst' ? (
                <div className="flex justify-between gap-4">
                  <span className="text-stone-500">IGST</span>
                  <span className="tabular-nums">{money.format(formGst.igst)}</span>
                </div>
              ) : (
                <div className="flex justify-between gap-4">
                  <span className="text-stone-500">GST</span>
                  <span className="tabular-nums">—</span>
                </div>
              )}
              <div className="flex justify-between gap-4 border-t border-stone-200 pt-1 font-bold text-stone-900">
                <span>Total</span>
                <span className="tabular-nums">{money.format(formGst.grand)}</span>
              </div>
            </div>
          </form>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-stone-300 bg-white shadow-sm">
            <div className="space-y-3 p-4 text-[11px] leading-relaxed text-stone-700">
              <div className="flex items-start justify-between gap-4 border-b border-stone-200 pb-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-stone-400">
                    Inventory mapping
                  </p>
                  <p className="mt-1 text-lg font-bold tracking-tight text-brand-700">
                    {tenant?.name || 'Tenant'}
                  </p>
                  <p className="mt-0.5 text-[10px] text-stone-500">Draft preview · local only</p>
                </div>
                <div className="text-right text-[10px]">
                  <div className="flex justify-end gap-2">
                    <span className="text-stone-500">Date</span>
                    <span className="font-semibold text-stone-900">{formatDay(form.date)}</span>
                  </div>
                  <div className="mt-0.5 flex justify-end gap-2">
                    <span className="text-stone-500">GST</span>
                    <span className="text-stone-800">{gstLabel(form.gstMode, form.gstRate)}</span>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 border-b border-stone-100 pb-3 sm:grid-cols-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-stone-400">
                    Patient
                  </p>
                  <p className="mt-1 font-semibold text-stone-900">
                    {selectedPatient?.name || '—'}
                  </p>
                  <p className="text-stone-500">{selectedPatient?.code}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-stone-400">
                    Resource
                  </p>
                  <p className="mt-1 font-semibold text-stone-900">
                    {selectedResource?.name || '—'}
                  </p>
                  <p className="text-stone-500">
                    {selectedVariant?.label || 'Default'}
                    {form.note ? ` · ${form.note}` : ''}
                  </p>
                </div>
              </div>

              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-stone-200 text-left text-[10px] uppercase tracking-wide text-stone-500">
                    <th className="py-1.5 pr-2 font-semibold">Item</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Qty</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Rate</th>
                    <th className="py-1.5 text-right font-semibold">Taxable</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-stone-100">
                    <td className="py-2 pr-2">
                      <p className="font-medium text-stone-900">{selectedResource?.name}</p>
                      <p className="text-stone-500">{selectedVariant?.label || '—'}</p>
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">{formQty}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{money.format(formRate)}</td>
                    <td className="py-2 text-right font-medium tabular-nums">
                      {money.format(formTaxable)}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="flex justify-end">
                <div className="min-w-[160px] space-y-0.5 border border-stone-200 bg-stone-50 px-2.5 py-2 text-[10px]">
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-500">Subtotal</span>
                    <span className="tabular-nums">{money.format(formTaxable)}</span>
                  </div>
                  {form.gstMode === 'cgst_sgst' ? (
                    <>
                      <div className="flex justify-between gap-4">
                        <span className="text-stone-500">CGST</span>
                        <span className="tabular-nums">{money.format(formGst.cgst)}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-stone-500">SGST</span>
                        <span className="tabular-nums">{money.format(formGst.sgst)}</span>
                      </div>
                    </>
                  ) : form.gstMode === 'igst' ? (
                    <div className="flex justify-between gap-4">
                      <span className="text-stone-500">IGST</span>
                      <span className="tabular-nums">{money.format(formGst.igst)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-4 border-t border-stone-200 pt-1 font-bold text-stone-900">
                    <span>Total</span>
                    <span className="tabular-nums">{money.format(formGst.grand)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove mapping?"
        message={
          deleteTarget
            ? `Remove ${deleteTarget.resourceName}${
                deleteTarget.variantLabel && deleteTarget.variantLabel !== '—'
                  ? ` (${deleteTarget.variantLabel})`
                  : ''
              } for ${deleteTarget.patientName} on ${deleteTarget.date}?`
            : ''
        }
        confirmLabel="Remove"
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />

      <Modal
        open={pdfOpen}
        title="Invoice PDF"
        xl
        onClose={() => setPdfOpen(false)}
        footer={
          <>
            <button type="button" className={btnSecondary} onClick={() => setPdfOpen(false)}>
              Close
            </button>
            <button type="button" className={btnPrimary} onClick={printInvoicePdf}>
              <FiFileText className="h-4 w-4" aria-hidden />
              Print / Save PDF
            </button>
          </>
        }
      >
        <div className="inventory-invoice-print max-h-[70vh] overflow-y-auto">
          <InvoiceDocumentPreview
            sellerName={sellerOrg.name || tenant?.name || 'Organization'}
            sellerAddress={sellerAddress || ''}
            sellerPhone={sellerOrg.phone || ''}
            sellerGstin={sellerBilling.gstin || ''}
            sellerEmail={sellerOrg.email || sellerBilling.billingEmail || ''}
            logoUrl={sellerOrg.logoUrl || ''}
            number={`INV-${invoiceMonth || '—'}-${invoicePatient?.code || 'DRAFT'}`}
            date={
              invoiceMonth
                ? new Date(
                    Number(invoiceMonth.slice(0, 4)),
                    Number(invoiceMonth.slice(5, 7)),
                    0,
                  ).toISOString()
                : undefined
            }
            dueDate=""
            terms={'Payment as agreed for resource usage this billing month.\nSubject to laws of India.'}
            billToName={invoicePatient?.name || '—'}
            billToAttention={invoicePatient?.code || ''}
            billToEmail=""
            yourRef={invoiceMonth || ''}
            notes={`Inventory usage for ${invoiceMonth || '—'}. Generated from Inventory Management.`}
            lines={invoiceDocLines}
            subtotal={invoiceGstTotals.taxable}
            cgstTotal={invoiceGstTotals.cgst}
            sgstTotal={invoiceGstTotals.sgst}
            igstTotal={invoiceGstTotals.igst}
            gstAmount={invoiceGstTotals.gst}
            total={invoiceTotal}
            received={0}
            intraState={invoiceGstTotals.intraState}
            statusLabel="Inventory invoice"
            showComplianceBadges={false}
            electronicSignature
          />
        </div>
      </Modal>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .inventory-invoice-print, .inventory-invoice-print * { visibility: visible !important; }
          .inventory-invoice-print {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-height: none !important;
            overflow: visible !important;
          }
        }
      `}</style>
    </div>
  )
}

export default InventoryManagementPage
