import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FaWhatsapp } from 'react-icons/fa'
import {
  FiDownload,
  FiFileText,
  FiLoader,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
  FiUpload,
} from 'react-icons/fi'
import {
  createPatientResource,
  deletePatientResource,
  downloadResourceBulkImportTemplate,
  fetchCareCatalogResources,
  fetchPatientResources,
  fetchResourceInvoice,
  fetchResourceInvoiceMonthEnd,
  gstSplitFromUi,
  importResourceBulkExcel,
  issueResourceInvoiceMonthEnd,
  resourceInvoicePk,
  resolveBillingResourcePks,
  sendResourceInvoiceWhatsApp,
  voidResourceInvoice,
} from '../../api/careResourcesApi'
import { fetchServicesDropdown, fetchVenuesDropdown } from '../../api/catalog'
import { fetchPatients } from '../../api/patients'
import SendWhatsAppInvoiceModal from '../../components/SendWhatsAppInvoiceModal'
import { getProduct, listProducts } from '../../api/products'
import InvoiceDocumentPreview from '../../components/InvoiceDocumentPreview'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import ColumnChooser from '../../components/ui/ColumnChooser'
import DraggableTh from '../../components/ui/DraggableTh'
import Modal from '../../components/ui/Modal'
import StatusBanner from '../../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/PageState'
import { loadSettingsForMode } from '../../features/settings/store'
import { useAccess } from '../../hooks/useAccess'
import { useColumnOrder } from '../../hooks/useColumnOrder'
import { useColumnVisibility } from '../../hooks/useColumnVisibility'
import { apiErrorMessage, friendlyError } from '../../utils/errors'
import { downloadExcelTable } from '../../utils/exportExcel'
import {
  buildInvoicePdf,
  isVoidInvoiceStatus,
  mappingPdfDoc,
  pickPhone,
  resourceInvoicePdfDoc,
} from '../../utils/invoicePdfLib'
import { openResourceInvoicePrint } from '../../utils/resourceInvoicePrint'
import { resolveCatalogTenantSlug } from '../../utils/tenantHeader'
import {
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../../utils/ui'

const DAILY_ORDER_KEY = 'resourceBooking_daily_columnOrder_v2'
const DAILY_VIS_KEY = 'resourceBooking_daily_columnVisibility_v2'
const INV_ORDER_KEY = 'resourceBooking_invoice_columnOrder'
const INV_VIS_KEY = 'resourceBooking_invoice_columnVisibility'
const DEFAULT_PDF_LOGO = '/logoVaishnavi.png'
const LOGO_MAX_BYTES = 2 * 1024 * 1024
const LOGO_ACCEPT = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

const GST_HALF = ['0', '2.5', '6', '9', '14']
const GST_FULL = ['0', '5', '12', '18', '28']

const DAILY_COLUMNS = [
  { id: 'actions', label: 'Actions' },
  { id: 'patient', label: 'Patient' },
  { id: 'date', label: 'Date' },
  { id: 'resource', label: 'Resource' },
  { id: 'description', label: 'Description' },
  { id: 'variant', label: 'Variant' },
  { id: 'specification', label: 'Specification' },
  { id: 'hsn', label: 'HSN' },
  { id: 'qty', label: 'Qty' },
  { id: 'uom', label: 'UOM' },
  { id: 'unitPrice', label: 'Unit price' },
  { id: 'gst', label: 'GST %' },
  { id: 'taxable', label: 'Taxable' },
  { id: 'cgst', label: 'CGST' },
  { id: 'sgst', label: 'SGST' },
  { id: 'igst', label: 'IGST' },
  { id: 'amount', label: 'Amount' },
  { id: 'invoice', label: 'Invoice #' },
  { id: 'invoiceStatus', label: 'Status' },
]

const DAILY_DEFAULT = DAILY_COLUMNS.map((c) => c.id)

const INV_COLUMNS = [
  { id: 'date', label: 'Date' },
  { id: 'item', label: 'Item' },
  { id: 'hsn', label: 'HSN' },
  { id: 'qty', label: 'Qty' },
  { id: 'uom', label: 'UOM' },
  { id: 'rate', label: 'Rate' },
  { id: 'gst', label: 'GST %' },
  { id: 'taxable', label: 'Taxable' },
  { id: 'amount', label: 'Amount' },
]

const INV_DEFAULT = INV_COLUMNS.map((c) => c.id)

const todayIso = () => new Date().toISOString().slice(0, 10)
const monthValue = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const pillClass = (active) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
    active
      ? 'bg-white text-stone-900 shadow-sm'
      : 'text-stone-600 hover:text-stone-900'
  }`

const VOID_STATUSES = new Set(['VOID', 'VOIDED', 'CANCELLED'])

const invoiceStatusChip = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'ISSUED') return 'bg-emerald-50 text-emerald-800'
  if (VOID_STATUSES.has(s)) return 'bg-rose-50 text-rose-800'
  return 'bg-amber-50 text-amber-900'
}

const IMPORT_MAX_BYTES = 10 * 1024 * 1024
const IMPORT_SHEETS = [
  'Invoicable consumable master',
  'Inventory',
  'Customer Master',
  'Invoice Raw Data',
]

const dailyCellText = (row, colId) => {
  if (colId === 'patient') return row.patientName || row.patient || ''
  if (colId === 'date') return row.date || ''
  if (colId === 'resource') return row.resourceName || row.resource || ''
  if (colId === 'description') return row.description || ''
  if (colId === 'variant') return row.resourceVariantLabel || ''
  if (colId === 'specification') return row.specification || ''
  if (colId === 'hsn') return row.hsnSac || ''
  if (colId === 'qty') return row.quantity || ''
  if (colId === 'uom') return row.uom || ''
  if (colId === 'unitPrice') return row.unitPrice || ''
  if (colId === 'gst') return row.gstRate || ''
  if (colId === 'taxable') return row.taxable || ''
  if (colId === 'cgst') return row.cgst || ''
  if (colId === 'sgst') return row.sgst || ''
  if (colId === 'igst') return row.igst || ''
  if (colId === 'amount') return row.amount || ''
  if (colId === 'invoice') return row.invoiceNumber || ''
  if (colId === 'invoiceStatus') return row.invoiceStatus || ''
  return ''
}

const SearchPick = ({
  id,
  label,
  items,
  value,
  onChange,
  getLabel,
  getHint,
  placeholder = 'Search…',
  onQueryChange,
}) => {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const selected = items.find((i) => String(i.id) === String(value))

  useEffect(() => {
    if (!onQueryChange) return undefined
    const t = window.setTimeout(() => onQueryChange(q), 300)
    return () => window.clearTimeout(t)
  }, [q, onQueryChange])

  const filtered = useMemo(() => {
    if (onQueryChange) return items
    const needle = q.trim().toLowerCase()
    if (!needle) return items.slice(0, 80)
    return items
      .filter((item) => {
        const hay = [getLabel(item), getHint?.(item), item?.code, item?.phone, item?.email]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(needle)
      })
      .slice(0, 100)
  }, [items, q, getLabel, getHint, onQueryChange])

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
          <span className="min-w-0 truncate font-medium text-stone-900">{getLabel(selected)}</span>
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
                  className="flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-stone-50"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(String(item.id))
                    setOpen(false)
                    setQ('')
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

const emptyMapForm = (date) => ({
  date: date || todayIso(),
  patientId: '',
  source: 'wix',
  resourceId: '',
  variantId: '',
  quantity: '1.00',
  uom: 'PCS',
  unitPrice: '0.00',
  gstMode: 'cgst_sgst',
  gstHalf: '2.5',
  gstFull: '5',
  note: '',
  hsn: '9993',
})

const ResourceBookingPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)
  const tenantId = access.tenant?.id || access.selectedTenantId

  const [subTab, setSubTab] = useState('daily')
  const [status, setStatus] = useState(null)

  const [dateFilter, setDateFilter] = useState(todayIso())
  const [dailyRows, setDailyRows] = useState([])
  const [dailyLoading, setDailyLoading] = useState(false)
  const [dailyError, setDailyError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [selectedDailyId, setSelectedDailyId] = useState('')
  const [whatsappOpen, setWhatsappOpen] = useState(false)
  const [whatsappTarget, setWhatsappTarget] = useState(null)
  const dailyPdfRef = useRef(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importFile, setImportFile] = useState(null)
  const [importBusy, setImportBusy] = useState(false)
  const [importErrors, setImportErrors] = useState([])
  const [templateBusy, setTemplateBusy] = useState(false)
  const [importVenue, setImportVenue] = useState('')
  const [importService, setImportService] = useState('')
  const [importCategory, setImportCategory] = useState('')
  const [importVenues, setImportVenues] = useState([])
  const [importServices, setImportServices] = useState([])
  const importFileRef = useRef(null)

  const [mapOpen, setMapOpen] = useState(false)
  const [mapForm, setMapForm] = useState(() => emptyMapForm(todayIso()))
  const [mapSaving, setMapSaving] = useState(false)
  const [patients, setPatients] = useState([])
  const [wixProducts, setWixProducts] = useState([])
  const [wixVariants, setWixVariants] = useState([])
  const [catalogRows, setCatalogRows] = useState([])
  const [pickingBusy, setPickingBusy] = useState(false)

  const [billingMonth, setBillingMonth] = useState(monthValue())
  const [invoicePatientId, setInvoicePatientId] = useState('')
  const [invoice, setInvoice] = useState(null)
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const [invoiceError, setInvoiceError] = useState('')
  const [issuing, setIssuing] = useState(false)
  const [voiding, setVoiding] = useState(false)
  const [voidOpen, setVoidOpen] = useState(false)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [invoiceDoc, setInvoiceDoc] = useState(null)
  const [invoiceReceived, setInvoiceReceived] = useState(0)
  const fileRef = useRef(null)

  const dailyColIds = useMemo(() => DAILY_COLUMNS.map((c) => c.id), [])
  const invColIds = useMemo(() => INV_COLUMNS.map((c) => c.id), [])
  const { columnOrder: dailyOrder, moveColumn: moveDailyColumn } = useColumnOrder(
    DAILY_ORDER_KEY,
    dailyColIds,
  )
  const {
    visibleIds: dailyVis,
    toggleColumn: toggleDailyCol,
    showAll: showAllDaily,
    showDefault: showDefaultDaily,
  } = useColumnVisibility(DAILY_VIS_KEY, dailyColIds, DAILY_DEFAULT)
  const { columnOrder: invOrder, moveColumn: moveInvColumn } = useColumnOrder(
    INV_ORDER_KEY,
    invColIds,
  )
  const {
    visibleIds: invVis,
    toggleColumn: toggleInvCol,
    showAll: showAllInv,
    showDefault: showDefaultInv,
  } = useColumnVisibility(INV_VIS_KEY, invColIds, INV_DEFAULT)

  const seller = useMemo(() => {
    const settings = loadSettingsForMode('tenant', { tenantId, tenant: access.tenant }) || {}
    const org = settings.organization || {}
    return {
      name: org.name || access.tenant?.name || 'O-HM Senior Care',
      address: [org.addressLine1, org.addressLine2, org.city, org.state, org.pincode]
        .filter(Boolean)
        .join(', '),
      phone: org.phone || '',
      email: org.email || '',
      gstin: settings.billing?.gstin || '',
      logoUrl: org.logoUrl || '',
    }
  }, [tenantId, access.tenant])

  const loadPatients = useCallback(
    async (search = '') => {
      if (!tenantSlug) return
      try {
        const data = await fetchPatients(tenantSlug, {
          page: 1,
          pageSize: 40,
          search: search || undefined,
          ordering: 'first_name',
        })
        setPatients(data.results || [])
      } catch {
        setPatients([])
      }
    },
    [tenantSlug],
  )

  useEffect(() => {
    loadPatients()
  }, [loadPatients])

  const loadDaily = useCallback(
    async ({ keepStatus = false } = {}) => {
      if (!tenantSlug) {
        setDailyRows([])
        setDailyError('Select a tenant first.')
        return
      }
      setDailyLoading(true)
      setDailyError('')
      setSelectedDailyId('')
      dailyPdfRef.current = null
      if (!keepStatus) setStatus(null)
      try {
        const data = await fetchPatientResources(tenantSlug, {
          date: dateFilter,
          page: 1,
          pageSize: 100,
          ordering: '-date',
        })
        setDailyRows(data.results)
      } catch (err) {
        setDailyRows([])
        setDailyError(apiErrorMessage(err, 'Could not load mappings.'))
      } finally {
        setDailyLoading(false)
      }
    },
    [tenantSlug, dateFilter],
  )

  useEffect(() => {
    if (subTab === 'daily') loadDaily()
  }, [subTab, loadDaily])

  const loadMapCatalog = useCallback(
    async (source) => {
      if (!tenantSlug) return
      setPickingBusy(true)
      try {
        if (source === 'wix') {
          const data = await listProducts({ limit: 50 })
          setWixProducts(data?.products || [])
        } else if (source === 'custom') {
          const data = await fetchCareCatalogResources(tenantSlug, {
            page: 1,
            pageSize: 40,
            isActive: true,
          })
          setCatalogRows(data.results)
        }
      } catch (err) {
        setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not load catalog.') })
      } finally {
        setPickingBusy(false)
      }
    },
    [tenantSlug],
  )

  const openMap = async () => {
    setMapForm(emptyMapForm(dateFilter))
    setWixVariants([])
    setMapOpen(true)
    await loadMapCatalog('wix')
  }

  const onSourceChange = async (source) => {
    setMapForm((f) => ({ ...f, source, resourceId: '', variantId: '', unitPrice: '0.00' }))
    setWixVariants([])
    if (source === 'zoho') return
    await loadMapCatalog(source)
  }

  const onResourcePick = async (resourceId) => {
    setMapForm((f) => ({ ...f, resourceId, variantId: '' }))
    if (mapForm.source === 'wix') {
      setPickingBusy(true)
      try {
        const detail = await getProduct(resourceId)
        const variants = detail?.variants || []
        setWixVariants(variants)
        const price =
          variants[0]?.amount ??
          variants[0]?.price ??
          detail?.price ??
          detail?.minPrice ??
          '0.00'
        setMapForm((f) => ({
          ...f,
          resourceId,
          variantId: variants[0]?.id ? String(variants[0].id) : '',
          unitPrice: String(price ?? '0.00'),
        }))
      } catch (err) {
        setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not load product.') })
      } finally {
        setPickingBusy(false)
      }
      return
    }
    if (mapForm.source === 'custom') {
      const row = catalogRows.find((r) => String(r.id) === String(resourceId))
      const variants = row?.variants || []
      const price = variants[0]?.price || row?.rentPrice || '0.00'
      setMapForm((f) => ({
        ...f,
        resourceId,
        variantId: variants[0]?.id ? String(variants[0].id) : '',
        unitPrice: String(price),
      }))
    }
  }

  const submitMap = async (e) => {
    e?.preventDefault?.()
    if (!tenantSlug || mapSaving) return
    if (!mapForm.patientId) {
      setStatus({ type: 'error', message: 'Select a patient.' })
      return
    }
    if (!mapForm.resourceId) {
      setStatus({ type: 'error', message: 'Select a resource.' })
      return
    }
    if (mapForm.source === 'zoho') {
      setStatus({ type: 'error', message: 'Zoho catalog is not available yet.' })
      return
    }

    setMapSaving(true)
    setStatus(null)
    try {
      const gst =
        mapForm.gstMode === 'igst'
          ? gstSplitFromUi('igst', mapForm.gstFull)
          : gstSplitFromUi('cgst_sgst', mapForm.gstHalf)

      let pks
      let specification = ''
      let description = mapForm.note || ''

      if (mapForm.source === 'custom') {
        pks = await resolveBillingResourcePks(tenantSlug, {
          source: 'custom',
          catalogResourceId: mapForm.resourceId,
          catalogVariantId: mapForm.variantId || null,
        })
        const row = catalogRows.find((r) => String(r.id) === String(mapForm.resourceId))
        const variant = (row?.variants || []).find((v) => String(v.id) === String(mapForm.variantId))
        specification = `Custom API · ${variant?.label || row?.name || ''}`.trim()
        if (!description) description = `[Custom API] ${row?.name || ''}`
      } else {
        const listed =
          wixProducts.find((p) => String(p.id) === String(mapForm.resourceId)) || {
            id: mapForm.resourceId,
          }
        let detail = listed
        try {
          detail = (await getProduct(mapForm.resourceId)) || listed
        } catch {
          /* use list row */
        }
        const variant =
          wixVariants.find((v) => String(v.id) === String(mapForm.variantId)) || null
        pks = await resolveBillingResourcePks(tenantSlug, {
          source: 'wix',
          wixProduct: { ...detail, variants: wixVariants },
          wixVariantId: mapForm.variantId,
          wixVariantLabel: variant?.label || variant?.name || '',
          unitPrice: mapForm.unitPrice,
        })
        specification = `Wix · ${variant?.label || variant?.name || detail?.name || ''}`.trim()
        if (!description) description = `[Wix] ${detail?.name || listed?.name || ''}`
      }

      await createPatientResource(tenantSlug, {
        patient: mapForm.patientId,
        date: mapForm.date,
        resource: pks.resource,
        resource_variant: pks.resource_variant,
        quantity: mapForm.quantity,
        uom: mapForm.uom,
        unit_price: mapForm.unitPrice,
        discount_percent: '0.00',
        ...gst,
        hsn_sac: mapForm.hsn || '9993',
        specification,
        description,
      })

      setMapOpen(false)
      setDateFilter(mapForm.date)
      await loadDaily()
      setStatus({ type: 'success', message: 'Resource mapped.' })
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not map resource.') })
    } finally {
      setMapSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!tenantSlug || !deleteTarget) return
    setDeleting(true)
    try {
      await deletePatientResource(tenantSlug, deleteTarget.id)
      setDeleteTarget(null)
      await loadDaily()
      setStatus({ type: 'success', message: 'Mapping deleted.' })
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete mapping.') })
    } finally {
      setDeleting(false)
    }
  }

  const toggleDailyRadio = (id) => {
    setSelectedDailyId((prev) => (String(prev) === String(id) ? '' : String(id)))
  }

  const dailyExportCols = useMemo(
    () =>
      dailyOrder
        .filter((id) => dailyVis.includes(id) && id !== 'actions')
        .map((id) => DAILY_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [dailyOrder, dailyVis],
  )

  const exportDailyExcel = () => {
    if (!dailyRows.length) {
      setStatus({ type: 'error', message: 'Nothing to export for this date.' })
      return
    }
    try {
      downloadExcelTable(
        `resource-mapping-${dateFilter}`,
        dailyExportCols.map((c) => c.label),
        dailyRows.map((row) => dailyExportCols.map((c) => dailyCellText(row, c.id))),
      )
      setStatus({ type: 'success', message: 'Excel downloaded.' })
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Export failed.' })
    }
  }

  const exportDailyPdf = () => {
    if (!dailyRows.length) {
      setStatus({ type: 'error', message: 'Nothing to print for this date.' })
      return
    }
    const headers = dailyExportCols.map((c) => `<th>${c.label}</th>`).join('')
    const body = dailyRows
      .map(
        (row) =>
          `<tr>${dailyExportCols
            .map((c) => `<td>${String(dailyCellText(row, c.id)).replace(/</g, '&lt;')}</td>`)
            .join('')}</tr>`,
      )
      .join('')
    const win = window.open('', '_blank', 'noopener,noreferrer,width=1000,height=700')
    if (!win) {
      setStatus({ type: 'error', message: 'Pop-up blocked. Allow pop-ups to print.' })
      return
    }
    win.document.write(`<!DOCTYPE html><html><head><title>Daily mapping ${dateFilter}</title>
      <style>body{font-family:Segoe UI,sans-serif;font-size:11px;padding:16px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #e7e5e4;padding:4px 6px}
      th{background:#fafaf9;text-align:left;font-size:10px;text-transform:uppercase}</style>
      </head><body><h1>Daily mapping · ${dateFilter}</h1>
      <table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table>
      <script>window.onload=function(){setTimeout(function(){window.print()},200)}</script>
      </body></html>`)
    win.document.close()
  }

  const pdfSeller = useMemo(
    () => ({
      sellerName: seller.name,
      sellerAddress: seller.address,
      sellerEmail: seller.email,
      sellerPhone: seller.phone,
      sellerGstin: seller.gstin,
      logoUrl: seller.logoUrl || DEFAULT_PDF_LOGO,
    }),
    [seller],
  )

  const patientPhoneOf = (patientId) =>
    patients.find((p) => String(p.id) === String(patientId))?.phone || ''

  const prepareDailyPdf = useCallback(
    (row) => {
      if (!row) return Promise.reject(new Error('Select a mapping first.'))
      const cached = dailyPdfRef.current
      if (cached && cached.mappingId === String(row.id)) return cached.promise
      const knownPhone = (patientId) =>
        patients.find((p) => String(p.id) === String(patientId))?.phone || ''
      const promise = (async () => {
        const invoiceId = String(row.invoice || '').trim()
        if (invoiceId) {
          const loaded = await fetchResourceInvoice(tenantSlug, invoiceId)
          const source = (loaded.items || []).length
            ? loaded
            : {
                ...loaded,
                items: [
                  {
                    date: row.date,
                    resourceName: row.resourceName,
                    variantLabel: row.resourceVariantLabel || row.specification,
                    hsn: row.hsnSac,
                    qty: row.quantity,
                    uom: row.uom,
                    unitPrice: row.unitPrice,
                    gstRate: row.gstRate,
                    taxable: row.taxable,
                    amount: row.amount,
                  },
                ],
              }
          const { file } = await buildInvoicePdf(resourceInvoicePdfDoc(source, pdfSeller))
          return {
            file,
            invoice: loaded,
            phone: pickPhone(row.patientPhone, loaded.patientPhone, knownPhone(loaded.patient || row.patient)),
            patientId: loaded.patient || row.patient,
          }
        }
        const { file } = await buildInvoicePdf(mappingPdfDoc(row, pdfSeller))
        return {
          file,
          invoice: null,
          phone: pickPhone(row.patientPhone, knownPhone(row.patient)),
          patientId: row.patient,
        }
      })()
      dailyPdfRef.current = { mappingId: String(row.id), promise }
      promise.catch(() => {
        if (dailyPdfRef.current?.promise === promise) dailyPdfRef.current = null
      })
      return promise
    },
    [tenantSlug, pdfSeller, patients],
  )

  useEffect(() => {
    if (!selectedDailyId) {
      dailyPdfRef.current = null
      return
    }
    const row = dailyRows.find((r) => String(r.id) === String(selectedDailyId))
    if (row) prepareDailyPdf(row).catch(() => {})
  }, [selectedDailyId, dailyRows, prepareDailyPdf])

  const openImport = () => {
    setImportFile(null)
    setImportErrors([])
    setImportVenue('')
    setImportService('')
    setImportCategory('')
    setImportOpen(true)
    if (importFileRef.current) importFileRef.current.value = ''
    if (!tenantSlug) return
    fetchVenuesDropdown(tenantSlug)
      .then(setImportVenues)
      .catch(() => setImportVenues([]))
    fetchServicesDropdown(tenantSlug)
      .then(setImportServices)
      .catch(() => setImportServices([]))
  }

  const onImportFile = (file) => {
    if (!file) {
      setImportFile(null)
      return
    }
    const name = String(file.name || '').toLowerCase()
    if (!/\.(xlsx|xls|xlsm)$/.test(name)) {
      setImportFile(null)
      setImportErrors(['Choose an Excel file (.xlsx, .xls, or .xlsm).'])
      if (importFileRef.current) importFileRef.current.value = ''
      return
    }
    if (file.size > IMPORT_MAX_BYTES) {
      setImportFile(null)
      setImportErrors(['The Excel file must be 10 MB or smaller.'])
      if (importFileRef.current) importFileRef.current.value = ''
      return
    }
    setImportFile(file)
    setImportErrors([])
  }

  const downloadImportTemplate = async () => {
    if (!tenantSlug || templateBusy) return
    setTemplateBusy(true)
    setImportErrors([])
    try {
      await downloadResourceBulkImportTemplate(tenantSlug)
    } catch (err) {
      setImportErrors([friendlyError(err, 'Could not download the Excel template.')])
    } finally {
      setTemplateBusy(false)
    }
  }

  const runImport = async () => {
    if (!importFile || importBusy) return
    if (!tenantSlug) {
      setImportErrors(['Select a tenant first.'])
      return
    }
    setImportBusy(true)
    setImportErrors([])
    try {
      const result = await importResourceBulkExcel(tenantSlug, importFile, {
        venue: importVenue,
        service: importService,
        category: importCategory,
      })
      setImportOpen(false)
      setImportFile(null)
      const parts = [
        `${result.resourcesCreated} resource${result.resourcesCreated === 1 ? '' : 's'} created`,
        `${result.resourcesUpdated} updated`,
        `${result.usageCreated} usage row${result.usageCreated === 1 ? '' : 's'} imported`,
      ]
      if (result.usageSkipped) parts.push(`${result.usageSkipped} skipped`)
      const failed = result.resourcesFailed + result.usageFailed
      if (failed) parts.push(`${failed} failed`)
      if (result.invoicesAffected) {
        parts.push(
          `${result.invoicesAffected} invoice${result.invoicesAffected === 1 ? '' : 's'} affected`,
        )
      }
      setStatus({
        type: failed ? 'warning' : 'success',
        message: `Excel imported: ${parts.join(', ')}.`,
      })
      await loadDaily({ keepStatus: true })
    } catch (err) {
      setImportErrors([friendlyError(err, 'Could not import that Excel file.')])
    } finally {
      setImportBusy(false)
    }
  }

  const openDailyWhatsApp = async () => {
    const row = dailyRows.find((r) => String(r.id) === String(selectedDailyId))
    if (!tenantSlug || !row) return
    setStatus(null)
    const invoiceId = String(row.invoice || '').trim()
    if (!invoiceId) {
      setStatus({
        type: 'warning',
        message: 'Issue the month-end invoice first, then send it on WhatsApp.',
      })
      return
    }
    if (isVoidInvoiceStatus(row.invoiceStatus)) {
      setStatus({ type: 'error', message: 'This invoice is voided and cannot be sent on WhatsApp.' })
      return
    }
    const prepare = () => prepareDailyPdf(row)
    try {
      const prepared = await prepare()
      if (isVoidInvoiceStatus(prepared.invoice?.status)) {
        setStatus({ type: 'error', message: 'This invoice is voided and cannot be sent on WhatsApp.' })
        return
      }
      setWhatsappTarget({
        invoiceId,
        label: prepared.invoice?.invoiceNumber || row.invoiceNumber || `Invoice #${invoiceId}`,
        phone: prepared.phone || '',
        patientId: prepared.patientId || row.patient || '',
        prepare,
      })
      setWhatsappOpen(true)
    } catch {
      setWhatsappTarget({
        invoiceId,
        label: row.invoiceNumber || `Invoice #${invoiceId}`,
        phone: pickPhone(row.patientPhone, patientPhoneOf(row.patient)),
        patientId: row.patient || '',
        prepare,
      })
      setWhatsappOpen(true)
    }
  }

  const loadInvoice = useCallback(async () => {
    if (!tenantSlug) {
      setInvoiceError('Select a tenant first.')
      return
    }
    if (!invoicePatientId) {
      setInvoice(null)
      setInvoiceError('Select a patient.')
      return
    }
    const [year, month] = String(billingMonth).split('-')
    setInvoiceLoading(true)
    setInvoiceError('')
    try {
      const data = await fetchResourceInvoiceMonthEnd(tenantSlug, {
        patient: invoicePatientId,
        year,
        month,
        billingMonth,
      })
      setInvoice(data)
    } catch (err) {
      setInvoice(null)
      setInvoiceError(apiErrorMessage(err, 'Could not load month-end invoice.'))
    } finally {
      setInvoiceLoading(false)
    }
  }, [tenantSlug, invoicePatientId, billingMonth])

  useEffect(() => {
    if (subTab === 'month' && invoicePatientId) loadInvoice()
  }, [subTab, invoicePatientId, billingMonth, loadInvoice])

  const invoiceId = resourceInvoicePk(invoice || {})
  const invoiceStatus = String(invoice?.status || '').toUpperCase()
  const invoiceVoided = VOID_STATUSES.has(invoiceStatus)
  const invoiceLineCount = (invoice?.items || []).length

  const issueInvoice = async () => {
    if (!tenantSlug || issuing) return
    if (!invoicePatientId || !billingMonth) {
      setStatus({ type: 'error', message: 'Select a patient and billing month first.' })
      return
    }
    if (!invoiceLineCount) {
      setStatus({ type: 'error', message: 'Issue needs at least one invoice line.' })
      return
    }
    setIssuing(true)
    setStatus(null)
    try {
      await issueResourceInvoiceMonthEnd(tenantSlug, {
        patient: invoicePatientId,
        billingMonth,
      })
      await loadInvoice()
      setStatus({ type: 'success', message: 'Invoice issued.' })
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not issue invoice.') })
    } finally {
      setIssuing(false)
    }
  }

  const confirmVoid = async () => {
    if (!tenantSlug || !invoiceId || voiding) return
    setVoiding(true)
    setStatus(null)
    try {
      await voidResourceInvoice(tenantSlug, invoiceId)
      setVoidOpen(false)
      setInvoicePatientId('')
      setInvoice(null)
      setInvoiceError('')
      setInvoiceDoc(null)
      setPdfOpen(false)
      setStatus({ type: 'success', message: 'Invoice voided. Pick another patient to continue.' })
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not void invoice.') })
    } finally {
      setVoiding(false)
    }
  }

  const exportInvoiceExcel = () => {
    const lines = invoice?.items || []
    if (!lines.length) {
      setStatus({ type: 'error', message: 'Nothing to export for this patient / month.' })
      return
    }
    try {
      downloadExcelTable(
        `resource-invoice-${invoicePatientId}-${billingMonth}`,
        invCols.map((c) => c.label),
        lines.map((line) =>
          invCols.map((col) => {
            if (col.id === 'date') return line.date
            if (col.id === 'item') return [line.resourceName, line.variantLabel].filter(Boolean).join(' · ')
            if (col.id === 'hsn') return line.hsn
            if (col.id === 'qty') return line.qty
            if (col.id === 'uom') return line.uom
            if (col.id === 'rate') return line.unitPrice
            if (col.id === 'gst') return line.gstRate
            if (col.id === 'taxable') return line.taxable
            if (col.id === 'amount') return line.amount
            return ''
          }),
        ),
      )
      setStatus({ type: 'success', message: 'Excel downloaded.' })
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Export failed.' })
    }
  }

  const buildInvoiceDoc = useCallback(
    (inv) => {
      const patient = patients.find((p) => String(p.id) === String(invoicePatientId))
      const periodRef =
        inv?.periodStart && inv?.periodEnd
          ? `${inv.periodStart} → ${inv.periodEnd}`
          : billingMonth || ''
      const lines = (inv?.items || []).map((line) => ({
        id: line.id,
        kind: 'catalog',
        item: line.resourceName || 'Resource',
        specification: line.variantLabel || '',
        hsn: line.hsn || '9993',
        qty: Number(line.qty) || 0,
        uom: line.uom || 'PCS',
        unitPrice: Number(line.unitPrice) || 0,
        discountPct: Number(line.discountPercent) || 0,
        gstRate: Number(line.gstRate) || 0,
        taxable: Number(line.taxable) || 0,
        total: Number(line.amount) || 0,
        date: line.date || '',
      }))
      return {
        sellerName: seller.name,
        sellerAddress: seller.address,
        sellerPhone: seller.phone,
        sellerGstin: seller.gstin || inv?.raw?.gstin || '',
        sellerEmail: seller.email,
        logoUrl: seller.logoUrl || DEFAULT_PDF_LOGO,
        number: inv?.invoiceNumber || `RES-${billingMonth || 'DRAFT'}`,
        date: inv?.issueDate || '',
        dueDate: inv?.dueDate || '',
        terms:
          inv?.terms ||
          'Payment as agreed for resource usage this billing month.\nSubject to laws of India.',
        notes:
          inv?.notes ||
          `Resource usage for ${billingMonth || '—'}. Generated from Resource Booking.`,
        billToName: inv?.patientName || patient?.full_name || '—',
        billToAttention: patient?.patient_id || String(invoicePatientId || ''),
        billToEmail: inv?.patientEmail || patient?.email || '',
        billToPhone: patient?.phone || '',
        billToAddress: inv?.patientAddress || patient?.address || '',
        billToState: inv?.patientState || '',
        yourRef: periodRef,
        status: inv?.status || '',
        paid: Number(inv?.paid) || 0,
        remaining: Number(inv?.remaining) || 0,
        cgst: Number(inv?.cgst) || 0,
        sgst: Number(inv?.sgst) || 0,
        igst: Number(inv?.igst) || 0,
        subtotal: Number(inv?.subtotal) || 0,
        total: Number(inv?.total) || 0,
        lines,
      }
    },
    [seller, patients, invoicePatientId, billingMonth],
  )

  const openPdfEditor = () => {
    if (!invoice) {
      setStatus({ type: 'error', message: 'Load a month-end invoice first.' })
      return
    }
    if (!(invoice.items || []).length) {
      setStatus({ type: 'error', message: 'Nothing to print — no line items for this period.' })
      return
    }
    setInvoiceReceived(Number(invoice.paid) || 0)
    setInvoiceDoc(buildInvoiceDoc(invoice))
    setPdfOpen(true)
  }

  const editorWhatsAppDisabled = !invoiceId || invoiceVoided || isVoidInvoiceStatus(invoiceDoc?.status)

  const openEditorWhatsApp = () => {
    if (!tenantSlug || !invoiceDoc) return
    const id = resourceInvoicePk(invoice || {})
    if (!id) {
      setStatus({
        type: 'warning',
        message: 'Issue the month-end invoice first, then send it on WhatsApp.',
      })
      return
    }
    if (invoiceVoided || isVoidInvoiceStatus(invoiceDoc.status)) {
      setStatus({ type: 'error', message: 'This invoice is voided and cannot be sent on WhatsApp.' })
      return
    }
    const doc = invoiceDoc
    const patientId = String(invoice?.patient || invoicePatientId || '')
    const prepare = async () => {
      const loaded = await fetchResourceInvoice(tenantSlug, id)
      if (isVoidInvoiceStatus(loaded.status)) {
        throw new Error('This invoice is voided and cannot be sent on WhatsApp.')
      }
      const base = resourceInvoicePdfDoc(loaded, {
        sellerName: doc.sellerName,
        sellerAddress: doc.sellerAddress,
        sellerEmail: doc.sellerEmail,
        sellerPhone: doc.sellerPhone,
        sellerGstin: doc.sellerGstin,
        logoUrl: doc.logoUrl,
      })
      const editedLines = (doc.lines || []).map((line) => ({
        date: line.date || doc.date,
        item: [line.item, line.specification].filter(Boolean).join(' - '),
        hsn: line.hsn,
        qty: line.qty,
        uom: line.uom,
        rate: line.unitPrice,
        gst: line.gstRate,
        taxable: line.taxable,
        amount: line.total,
      }))
      const { file } = await buildInvoicePdf({
        ...base,
        invoiceNumber: doc.number || base.invoiceNumber,
        patient: doc.billToName || base.patient,
        patientAddress: doc.billToAddress || base.patientAddress,
        date: doc.date || base.date,
        dueDate: doc.dueDate || base.dueDate,
        reference: doc.yourRef || '',
        status: doc.status || base.status,
        lines: editedLines.length ? editedLines : base.lines,
        subtotal: doc.subtotal ?? base.subtotal,
        tax: (Number(doc.cgst) || 0) + (Number(doc.sgst) || 0) + (Number(doc.igst) || 0),
        total: doc.total ?? base.total,
        notes: doc.notes ?? base.notes,
        terms: doc.terms ?? base.terms,
      })
      return {
        file,
        invoice: loaded,
        phone: pickPhone(doc.billToPhone, loaded.patientPhone, patientPhoneOf(loaded.patient || patientId)),
        patientId: loaded.patient || patientId,
      }
    }
    setWhatsappTarget({
      invoiceId: id,
      label: doc.number || invoice?.invoiceNumber || `Invoice #${id}`,
      phone: pickPhone(doc.billToPhone, invoice?.patientPhone, patientPhoneOf(patientId)),
      patientId,
      prepare,
    })
    setWhatsappOpen(true)
  }

  const patchInvoiceDoc = (key, value) => {
    setInvoiceDoc((d) => (d ? { ...d, [key]: value } : d))
  }

  const invoiceDocTotals = useMemo(() => {
    const cgst = Number(invoiceDoc?.cgst) || 0
    const sgst = Number(invoiceDoc?.sgst) || 0
    const igst = Number(invoiceDoc?.igst) || 0
    const subtotal = Number(invoiceDoc?.subtotal) || 0
    const total = Number(invoiceDoc?.total) || 0
    return {
      subtotal,
      cgst,
      sgst,
      igst,
      gst: cgst + sgst + igst,
      total,
      intraState: igst <= 0,
    }
  }, [invoiceDoc])

  const printInvoice = () => {
    if (!invoiceDoc) return
    try {
      const printInvoicePayload = {
        invoiceNumber: invoiceDoc.number,
        status: invoiceDoc.status || invoice?.status || '',
        patientName: invoiceDoc.billToName,
        patientAddress: invoiceDoc.billToAddress,
        patientEmail: invoiceDoc.billToEmail,
        patientState: invoiceDoc.billToState || '',
        issueDate: invoiceDoc.date,
        dueDate: invoiceDoc.dueDate,
        billingMonth,
        periodStart: invoice?.periodStart || '',
        periodEnd: invoice?.periodEnd || '',
        subtotal: String(invoiceDocTotals.subtotal.toFixed(2)),
        cgst: String(invoiceDocTotals.cgst.toFixed(2)),
        sgst: String(invoiceDocTotals.sgst.toFixed(2)),
        igst: String(invoiceDocTotals.igst.toFixed(2)),
        total: String(invoiceDocTotals.total.toFixed(2)),
        paid: String(Number(invoiceReceived || 0).toFixed(2)),
        remaining: String(
          Math.max(0, invoiceDocTotals.total - Number(invoiceReceived || 0)).toFixed(2),
        ),
        notes: invoiceDoc.notes,
        terms: invoiceDoc.terms,
        items: (invoiceDoc.lines || []).map((ln) => ({
          id: ln.id,
          date: ln.date || '',
          resourceName: ln.item,
          variantLabel: ln.specification,
          hsn: ln.hsn || '9993',
          qty: String(Number(ln.qty) || 0),
          uom: ln.uom || 'PCS',
          unitPrice: String(Number(ln.unitPrice) || 0),
          gstRate: String(Number(ln.gstRate) || 0),
          taxable: String(Number(ln.taxable) || 0),
          amount: String(Number(ln.total) || 0),
        })),
      }
      openResourceInvoicePrint({
        invoice: printInvoicePayload,
        seller: {
          name: invoiceDoc.sellerName,
          address: invoiceDoc.sellerAddress,
          phone: invoiceDoc.sellerPhone,
          email: invoiceDoc.sellerEmail,
          gstin: invoiceDoc.sellerGstin,
          logoUrl: invoiceDoc.logoUrl,
        },
        logoDataUrl: invoiceDoc.logoUrl,
        notes: invoiceDoc.notes,
        terms: invoiceDoc.terms,
      })
    } catch (err) {
      setStatus({ type: 'error', message: err.message || 'Print failed.' })
    }
  }

  const onLogoFile = (file) => {
    if (!file) return
    if (!LOGO_ACCEPT.includes(file.type)) {
      setStatus({ type: 'error', message: 'Logo must be PNG, JPG, WebP, or GIF.' })
      return
    }
    if (file.size > LOGO_MAX_BYTES) {
      setStatus({ type: 'error', message: 'Logo must be 2MB or smaller.' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => patchInvoiceDoc('logoUrl', String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const resetLogo = () => {
    patchInvoiceDoc('logoUrl', seller.logoUrl || DEFAULT_PDF_LOGO)
    if (fileRef.current) fileRef.current.value = ''
  }

  const recordInvoicePayment = () => {
    setStatus({
      type: 'error',
      message:
        'Record payment API is not ready yet. WhatsApp and Email can still be used to send this invoice.',
    })
  }

  const dailyCols = useMemo(
    () => dailyOrder.filter((id) => dailyVis.includes(id)).map((id) => DAILY_COLUMNS.find((c) => c.id === id)).filter(Boolean),
    [dailyOrder, dailyVis],
  )
  const invCols = useMemo(
    () => invOrder.filter((id) => invVis.includes(id)).map((id) => INV_COLUMNS.find((c) => c.id === id)).filter(Boolean),
    [invOrder, invVis],
  )

  const catalogVariants = useMemo(() => {
    const row = catalogRows.find((r) => String(r.id) === String(mapForm.resourceId))
    return row?.variants || []
  }, [catalogRows, mapForm.resourceId])

  const patientLabel = (p) =>
    p.full_name ||
    [p.first_name, p.last_name].filter(Boolean).join(' ') ||
    p.name ||
    `Patient ${p.id}`

  if (!tenantSlug) {
    return (
      <EmptyState
        title="Select a tenant"
        hint="Pick a tenant in the header so X-Tenant can be sent to CARE billing APIs."
      />
    )
  }

  return (
    <div className="space-y-4">
      {status ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-1">
        <button type="button" className={pillClass(subTab === 'daily')} onClick={() => setSubTab('daily')}>
          Daily mapping
        </button>
        <button type="button" className={pillClass(subTab === 'month')} onClick={() => setSubTab('month')}>
          Month-end invoice
        </button>
      </div>

      {subTab === 'daily' ? (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
            <div>
              <label className={labelClass} htmlFor="rb-date">
                Date
              </label>
              <input
                id="rb-date"
                type="date"
                className={fieldClass}
                value={dateFilter}
                onChange={(e) => {
                  setSelectedDailyId('')
                  dailyPdfRef.current = null
                  setDateFilter(e.target.value)
                }}
              />
            </div>
            <button type="button" className={btnSecondary} onClick={loadDaily} disabled={dailyLoading}>
              <FiRefreshCw className={`h-4 w-4 ${dailyLoading ? 'animate-spin' : ''}`} aria-hidden />
              Refresh
            </button>
            <ColumnChooser
              columns={DAILY_COLUMNS}
              visibleIds={dailyVis}
              onToggle={toggleDailyCol}
              onShowAll={showAllDaily}
              onShowDefault={showDefaultDaily}
            />
            <button
              type="button"
              className={btnSecondary}
              disabled={!dailyRows.length}
              onClick={exportDailyPdf}
            >
              <FiFileText className="h-4 w-4" aria-hidden />
              Export PDF
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={!dailyRows.length}
              onClick={exportDailyExcel}
            >
              <FiDownload className="h-4 w-4" aria-hidden />
              Export Excel
            </button>
            <button type="button" className={btnSecondary} onClick={openImport}>
              <FiUpload className="h-4 w-4" aria-hidden />
              Import Excel
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={!selectedDailyId || whatsappOpen}
              onClick={openDailyWhatsApp}
            >
              <FaWhatsapp className="h-4 w-4 text-emerald-600" aria-hidden />
              WhatsApp
            </button>
            <button type="button" className={btnPrimary} onClick={openMap}>
              <FiPlus className="h-4 w-4" aria-hidden />
              Map resource
            </button>
          </div>

          <div className={`${tableWrapClass} min-w-0`}>
            {dailyLoading ? (
              <LoadingState label="Loading mappings…" />
            ) : dailyError ? (
              <ErrorState message={dailyError} onRetry={loadDaily} />
            ) : dailyRows.length === 0 ? (
              <EmptyState
                title="No mappings for this date"
                hint="Map a Wix or CARE catalog resource to a patient."
                actionLabel="Map resource"
                onAction={openMap}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className={tableHeadClass}>
                    <tr>
                      <th className="w-12 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                        Select
                      </th>
                      {dailyCols.map((col) => (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveDailyColumn}
                          className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                        >
                          {col.label}
                        </DraggableTh>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dailyRows.map((row) => (
                      <tr key={row.id} className="border-t border-stone-100 hover:bg-stone-50/80">
                        <td className="px-3 py-2">
                          <input
                            type="radio"
                            name="daily-mapping-select"
                            className="border-stone-300 text-brand-600 focus:ring-brand-500"
                            checked={String(selectedDailyId) === String(row.id)}
                            onClick={() => toggleDailyRadio(row.id)}
                            onChange={() => {}}
                            aria-label={`Select mapping for ${row.patientName || row.patient}`}
                          />
                        </td>
                        {dailyCols.map((col) => {
                          let content = '—'
                          if (col.id === 'patient') content = row.patientName || row.patient
                          if (col.id === 'date') content = row.date
                          if (col.id === 'resource') content = row.resourceName || row.resource
                          if (col.id === 'description') content = row.description || '—'
                          if (col.id === 'variant') content = row.resourceVariantLabel || '—'
                          if (col.id === 'specification') content = row.specification || '—'
                          if (col.id === 'hsn') content = row.hsnSac
                          if (col.id === 'qty') content = row.quantity
                          if (col.id === 'uom') content = row.uom
                          if (col.id === 'unitPrice') content = `₹${row.unitPrice}`
                          if (col.id === 'gst') content = row.gstRate
                          if (col.id === 'taxable') content = `₹${row.taxable}`
                          if (col.id === 'cgst') content = `₹${row.cgst}`
                          if (col.id === 'sgst') content = `₹${row.sgst}`
                          if (col.id === 'igst') content = `₹${row.igst}`
                          if (col.id === 'amount') content = `₹${row.amount}`
                          if (col.id === 'invoice') content = row.invoiceNumber || '—'
                          if (col.id === 'invoiceStatus') content = row.invoiceStatus || '—'
                          if (col.id === 'actions') {
                            content = (
                              <button
                                type="button"
                                className={btnGhost}
                                aria-label="Delete mapping"
                                onClick={() => setDeleteTarget(row)}
                              >
                                <FiTrash2 className="h-3.5 w-3.5 text-rose-600" />
                              </button>
                            )
                          }
                          return (
                            <td
                              key={col.id}
                              className={`px-3 py-2 text-stone-700 ${
                                ['qty', 'unitPrice', 'gst', 'taxable', 'cgst', 'sgst', 'igst', 'amount'].includes(
                                  col.id,
                                )
                                  ? 'whitespace-nowrap tabular-nums'
                                  : ''
                              }`}
                            >
                              {content}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
            <div>
              <label className={labelClass} htmlFor="rb-month">
                Month
              </label>
              <input
                id="rb-month"
                type="month"
                className={fieldClass}
                value={billingMonth}
                onChange={(e) => setBillingMonth(e.target.value)}
              />
            </div>
            <div className="min-w-[220px] flex-1 sm:max-w-sm">
              <SearchPick
                id="rb-inv-patient"
                label="Patient"
                items={patients}
                value={invoicePatientId}
                onChange={setInvoicePatientId}
                getLabel={patientLabel}
                getHint={(p) => p.phone || p.email || ''}
                onQueryChange={loadPatients}
              />
            </div>
            <button type="button" className={btnSecondary} onClick={loadInvoice} disabled={invoiceLoading}>
              <FiRefreshCw className={`h-4 w-4 ${invoiceLoading ? 'animate-spin' : ''}`} aria-hidden />
              Refresh
            </button>
            <ColumnChooser
              columns={INV_COLUMNS}
              visibleIds={invVis}
              onToggle={toggleInvCol}
              onShowAll={showAllInv}
              onShowDefault={showDefaultInv}
            />
            <button
              type="button"
              className={btnPrimary}
              disabled={!invoicePatientId || !billingMonth || !invoiceLineCount || issuing || voiding}
              onClick={issueInvoice}
            >
              {issuing ? <FiLoader className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {issuing ? 'Issuing…' : 'Issue'}
            </button>
            <button
              type="button"
              className={btnDanger}
              disabled={!invoiceId || invoiceVoided || voiding || issuing}
              onClick={() => setVoidOpen(true)}
            >
              Void
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={!invoice}
              onClick={openPdfEditor}
            >
              <FiFileText className="h-4 w-4" aria-hidden />
              PDF
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={!invoiceLineCount}
              onClick={exportInvoiceExcel}
            >
              <FiDownload className="h-4 w-4" aria-hidden />
              Excel
            </button>
          </div>

          {invoice ? (
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-md bg-brand-50 px-2.5 py-1 font-semibold text-brand-800">
                {invoice.invoiceNumber || 'Draft'}
              </span>
              <span className={`rounded-md px-2.5 py-1 font-medium ${invoiceStatusChip(invoice.status)}`}>
                {invoice.status || 'DRAFT'}
              </span>
              <span className="rounded-md bg-stone-100 px-2.5 py-1 text-stone-600">
                Total ₹{invoice.total}
              </span>
              <span className="rounded-md bg-stone-100 px-2.5 py-1 text-stone-600">
                Tax CGST ₹{invoice.cgst} · SGST ₹{invoice.sgst} · IGST ₹{invoice.igst}
              </span>
            </div>
          ) : null}

          <div className={`${tableWrapClass} min-w-0`}>
            {invoiceLoading ? (
              <LoadingState label="Loading invoice…" />
            ) : invoiceError ? (
              <ErrorState message={invoiceError} onRetry={loadInvoice} />
            ) : !invoice ? (
              <EmptyState
                title="Select patient and month"
                hint="Load or issue a month-end resource invoice."
              />
            ) : (invoice.items || []).length === 0 ? (
              <EmptyState
                title="No line items"
                hint="No patient-resource rows for this period."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className={tableHeadClass}>
                    <tr>
                      {invCols.map((col) => (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveInvColumn}
                          className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                        >
                          {col.label}
                        </DraggableTh>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.items.map((line) => (
                      <tr key={line.id} className="border-t border-stone-100 hover:bg-stone-50/80">
                        {invCols.map((col) => {
                          let content = '—'
                          if (col.id === 'date') content = line.date
                          if (col.id === 'item') {
                            content = [line.resourceName, line.variantLabel].filter(Boolean).join(' · ')
                          }
                          if (col.id === 'hsn') content = line.hsn
                          if (col.id === 'qty') content = line.qty
                          if (col.id === 'uom') content = line.uom
                          if (col.id === 'rate') content = `₹${line.unitPrice}`
                          if (col.id === 'gst') content = `${line.gstRate}%`
                          if (col.id === 'taxable') content = `₹${line.taxable}`
                          if (col.id === 'amount') content = `₹${line.amount}`
                          return (
                            <td key={col.id} className="px-3 py-2 text-stone-700">
                              {content}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <Modal
        open={mapOpen}
        onClose={() => !mapSaving && setMapOpen(false)}
        title="Map resource"
        wide
      >
        <form className="space-y-4" onSubmit={submitMap}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="map-date">
                Date
              </label>
              <input
                id="map-date"
                type="date"
                className={fieldClass}
                value={mapForm.date}
                onChange={(e) => setMapForm((f) => ({ ...f, date: e.target.value }))}
                required
              />
            </div>
            <SearchPick
              id="map-patient"
              label="Patient"
              items={patients}
              value={mapForm.patientId}
              onChange={(id) => setMapForm((f) => ({ ...f, patientId: id }))}
              getLabel={patientLabel}
              getHint={(p) => p.phone || p.email || ''}
              onQueryChange={loadPatients}
            />
          </div>

          <div>
            <p className={labelClass}>Catalog source</p>
            <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-1">
              {['wix', 'zoho', 'custom'].map((src) => (
                <button
                  key={src}
                  type="button"
                  className={pillClass(mapForm.source === src)}
                  onClick={() => onSourceChange(src)}
                  disabled={mapSaving || pickingBusy}
                >
                  {src === 'custom' ? 'Custom API' : src === 'wix' ? 'Wix' : 'Zoho'}
                </button>
              ))}
            </div>
          </div>

          {mapForm.source === 'zoho' ? (
            <EmptyState title="Zoho coming soon" hint="Use Wix or Custom API for mapping." />
          ) : (
            <>
              <div>
                <label className={labelClass} htmlFor="map-resource">
                  Resource
                </label>
                <select
                  id="map-resource"
                  className={fieldClass}
                  value={mapForm.resourceId}
                  onChange={(e) => onResourcePick(e.target.value)}
                  required
                  disabled={pickingBusy}
                >
                  <option value="">Select…</option>
                  {mapForm.source === 'wix'
                    ? wixProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name || p.title || p.id}
                        </option>
                      ))
                    : catalogRows.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                </select>
              </div>

              {(mapForm.source === 'wix' ? wixVariants : catalogVariants).length > 0 ? (
                <div>
                  <label className={labelClass} htmlFor="map-variant">
                    Variant
                  </label>
                  <select
                    id="map-variant"
                    className={fieldClass}
                    value={mapForm.variantId}
                    onChange={(e) => {
                      const vid = e.target.value
                      if (mapForm.source === 'wix') {
                        const v = wixVariants.find((x) => String(x.id) === String(vid))
                        setMapForm((f) => ({
                          ...f,
                          variantId: vid,
                          unitPrice: String(v?.amount ?? v?.price ?? f.unitPrice),
                        }))
                      } else {
                        const v = catalogVariants.find((x) => String(x.id) === String(vid))
                        setMapForm((f) => ({
                          ...f,
                          variantId: vid,
                          unitPrice: String(v?.price ?? f.unitPrice),
                        }))
                      }
                    }}
                  >
                    <option value="">None</option>
                    {mapForm.source === 'wix'
                      ? wixVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label || v.name || v.id}
                          </option>
                        ))
                      : catalogVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label || v.id}
                          </option>
                        ))}
                  </select>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelClass} htmlFor="map-qty">
                    Qty
                  </label>
                  <input
                    id="map-qty"
                    className={fieldClass}
                    value={mapForm.quantity}
                    onChange={(e) => setMapForm((f) => ({ ...f, quantity: e.target.value }))}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="map-uom">
                    UOM
                  </label>
                  <input
                    id="map-uom"
                    className={fieldClass}
                    value={mapForm.uom}
                    onChange={(e) => setMapForm((f) => ({ ...f, uom: e.target.value }))}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="map-rate">
                    Rate
                  </label>
                  <input
                    id="map-rate"
                    className={fieldClass}
                    value={mapForm.unitPrice}
                    onChange={(e) => setMapForm((f) => ({ ...f, unitPrice: e.target.value }))}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className={labelClass}>GST type</p>
                  <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-1">
                    <button
                      type="button"
                      className={pillClass(mapForm.gstMode === 'cgst_sgst')}
                      onClick={() => setMapForm((f) => ({ ...f, gstMode: 'cgst_sgst' }))}
                    >
                      CGST + SGST
                    </button>
                    <button
                      type="button"
                      className={pillClass(mapForm.gstMode === 'igst')}
                      onClick={() => setMapForm((f) => ({ ...f, gstMode: 'igst' }))}
                    >
                      IGST
                    </button>
                  </div>
                </div>
                <div>
                  <label className={labelClass} htmlFor="map-gst">
                    {mapForm.gstMode === 'igst' ? 'IGST %' : 'Half rate % (CGST/SGST)'}
                  </label>
                  <select
                    id="map-gst"
                    className={fieldClass}
                    value={mapForm.gstMode === 'igst' ? mapForm.gstFull : mapForm.gstHalf}
                    onChange={(e) =>
                      setMapForm((f) =>
                        f.gstMode === 'igst'
                          ? { ...f, gstFull: e.target.value }
                          : { ...f, gstHalf: e.target.value },
                      )
                    }
                  >
                    {(mapForm.gstMode === 'igst' ? GST_FULL : GST_HALF).map((r) => (
                      <option key={r} value={r}>
                        {r}%
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={labelClass} htmlFor="map-note">
                  Note
                </label>
                <input
                  id="map-note"
                  className={fieldClass}
                  value={mapForm.note}
                  onChange={(e) => setMapForm((f) => ({ ...f, note: e.target.value }))}
                  placeholder="Becomes description"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-stone-100 pt-4">
            <button
              type="button"
              className={btnSecondary}
              disabled={mapSaving}
              onClick={() => setMapOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={btnPrimary}
              disabled={mapSaving || mapForm.source === 'zoho'}
            >
              {mapSaving ? 'Saving…' : 'Map'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={pdfOpen}
        title="Invoice PDF editor"
        full
        onClose={() => {
          setPdfOpen(false)
          setInvoiceDoc(null)
        }}
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setPdfOpen(false)
                setInvoiceDoc(null)
              }}
            >
              Close
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={editorWhatsAppDisabled}
              onClick={openEditorWhatsApp}
            >
              <FaWhatsapp className="h-4 w-4 text-emerald-600" aria-hidden />
              WhatsApp
            </button>
            <button type="button" className={btnPrimary} onClick={printInvoice}>
              <FiFileText className="h-4 w-4" aria-hidden />
              Print
            </button>
          </div>
        }
      >
        {status ? (
          <div className="mb-3">
            <StatusBanner type={status.type} message={status.message} />
          </div>
        ) : null}
        {invoiceDoc ? (
          <div className="grid max-h-[75vh] gap-4 lg:grid-cols-2">
            <div className="inventory-invoice-print min-h-0 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-2">
              <InvoiceDocumentPreview
                sellerName={invoiceDoc.sellerName}
                sellerAddress={invoiceDoc.sellerAddress}
                sellerPhone={invoiceDoc.sellerPhone}
                sellerGstin={invoiceDoc.sellerGstin}
                sellerEmail={invoiceDoc.sellerEmail}
                logoUrl={invoiceDoc.logoUrl}
                number={invoiceDoc.number}
                date={invoiceDoc.date || undefined}
                dueDate={invoiceDoc.dueDate || ''}
                terms={invoiceDoc.terms}
                billToName={invoiceDoc.billToName}
                billToAttention={invoiceDoc.billToAttention}
                billToEmail={invoiceDoc.billToEmail}
                billToPhone={invoiceDoc.billToPhone}
                billToAddress={invoiceDoc.billToAddress}
                billToState={invoiceDoc.billToState}
                yourRef={invoiceDoc.yourRef}
                notes={invoiceDoc.notes}
                lines={invoiceDoc.lines}
                subtotal={invoiceDocTotals.subtotal}
                cgstTotal={invoiceDocTotals.cgst}
                sgstTotal={invoiceDocTotals.sgst}
                igstTotal={invoiceDocTotals.igst}
                gstAmount={invoiceDocTotals.gst}
                total={invoiceDocTotals.total}
                received={Number(invoiceReceived) || 0}
                intraState={invoiceDocTotals.intraState}
                statusLabel="Resource booking invoice"
                showComplianceBadges={false}
                showLead={false}
                electronicSignature
                patientPayActions
                onRecordPayment={recordInvoicePayment}
                onWhatsApp={openEditorWhatsApp}
                whatsAppDisabled={editorWhatsAppDisabled}
              />
            </div>

            <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
              <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-stone-400">
                  Logo
                </p>
                <div className="flex flex-wrap items-start gap-3">
                  {invoiceDoc.logoUrl ? (
                    <img
                      src={invoiceDoc.logoUrl}
                      alt=""
                      className="h-14 w-14 rounded-lg border border-stone-200 bg-white object-contain"
                    />
                  ) : (
                    <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-ink text-xs font-bold text-white">
                      Logo
                    </span>
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="block w-full text-xs text-stone-600 file:mr-2 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-brand-800"
                      onChange={(e) => onLogoFile(e.target.files?.[0])}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={btnGhost} onClick={resetLogo}>
                        Reset default
                      </button>
                    </div>
                    <input
                      className={fieldClass}
                      placeholder="Or paste logo URL"
                      value={invoiceDoc.logoUrl?.startsWith('data:') ? '' : invoiceDoc.logoUrl}
                      onChange={(e) => {
                        if (fileRef.current) fileRef.current.value = ''
                        patchInvoiceDoc('logoUrl', e.target.value)
                      }}
                    />
                    <p className="text-xs text-stone-500">PNG / JPG / WebP / GIF · max 2MB</p>
                  </div>
                </div>
              </section>

              <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-stone-400">
                  Organization
                </p>
                <div>
                  <label className={labelClass} htmlFor="pdf-org">
                    Organization
                  </label>
                  <input
                    id="pdf-org"
                    className={fieldClass}
                    value={invoiceDoc.sellerName}
                    onChange={(e) => patchInvoiceDoc('sellerName', e.target.value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass} htmlFor="pdf-email">
                      Email
                    </label>
                    <input
                      id="pdf-email"
                      className={fieldClass}
                      value={invoiceDoc.sellerEmail}
                      onChange={(e) => patchInvoiceDoc('sellerEmail', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="pdf-phone">
                      Phone
                    </label>
                    <input
                      id="pdf-phone"
                      className={fieldClass}
                      value={invoiceDoc.sellerPhone}
                      onChange={(e) => patchInvoiceDoc('sellerPhone', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="pdf-gstin">
                      GSTIN
                    </label>
                    <input
                      id="pdf-gstin"
                      className={fieldClass}
                      value={invoiceDoc.sellerGstin}
                      onChange={(e) => patchInvoiceDoc('sellerGstin', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="pdf-number">
                      Invoice #
                    </label>
                    <input
                      id="pdf-number"
                      className={fieldClass}
                      value={invoiceDoc.number}
                      onChange={(e) => patchInvoiceDoc('number', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="pdf-ref">
                      Ref
                    </label>
                    <input
                      id="pdf-ref"
                      className={fieldClass}
                      value={invoiceDoc.yourRef}
                      onChange={(e) => patchInvoiceDoc('yourRef', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="pdf-due">
                      Due
                    </label>
                    <input
                      id="pdf-due"
                      type="date"
                      className={fieldClass}
                      value={String(invoiceDoc.dueDate || '').slice(0, 10)}
                      onChange={(e) => patchInvoiceDoc('dueDate', e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className={labelClass} htmlFor="pdf-notes">
                    Notes
                  </label>
                  <textarea
                    id="pdf-notes"
                    rows={3}
                    className={fieldClass}
                    value={invoiceDoc.notes}
                    onChange={(e) => patchInvoiceDoc('notes', e.target.value)}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="pdf-terms">
                    Terms
                  </label>
                  <textarea
                    id="pdf-terms"
                    rows={3}
                    className={fieldClass}
                    value={invoiceDoc.terms}
                    onChange={(e) => patchInvoiceDoc('terms', e.target.value)}
                  />
                </div>
              </section>
              <p className="text-xs text-stone-500">
                Edits are preview/print only — they do not update the invoice on the server.
              </p>
            </div>
          </div>
        ) : (
          <EmptyState title="Nothing to preview" hint="Load a month-end invoice first." />
        )}
      </Modal>

      <Modal
        open={importOpen}
        title="Import from Excel"
        wide
        onClose={() => !importBusy && setImportOpen(false)}
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={btnSecondary}
              disabled={importBusy}
              onClick={() => setImportOpen(false)}
            >
              Close
            </button>
            <button
              type="button"
              className={btnPrimary}
              disabled={!importFile || importBusy || !tenantSlug}
              onClick={runImport}
            >
              {importBusy ? <FiLoader className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {importBusy ? 'Importing…' : 'Import'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <p className="text-sm font-semibold text-stone-800">Workbook sheets</p>
            <p className="mt-1 text-xs text-stone-500">
              Invoice Raw Data is imported into monthly patient resource invoices. Resource and
              variant IDs must be integer catalog IDs.
            </p>
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-stone-600">
              {IMPORT_SHEETS.map((sheet) => (
                <li key={sheet}>{sheet}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className={btnSecondary}
            disabled={templateBusy || importBusy || !tenantSlug}
            onClick={downloadImportTemplate}
          >
            {templateBusy ? (
              <FiLoader className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <FiDownload className="h-4 w-4" aria-hidden />
            )}
            {templateBusy ? 'Downloading…' : 'Download Excel template'}
          </button>
          <div>
            <label className={labelClass} htmlFor="rb-import-file">
              Excel file (.xlsx, .xls, or .xlsm, max 10 MB)
            </label>
            <input
              ref={importFileRef}
              id="rb-import-file"
              type="file"
              accept=".xlsx,.xls,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.ms-excel.sheet.macroEnabled.12"
              disabled={importBusy}
              className="block w-full text-sm text-stone-600 file:mr-2 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-brand-800"
              onChange={(e) => onImportFile(e.target.files?.[0])}
            />
            {importFile ? (
              <p className="mt-1 text-xs text-stone-500">{importFile.name}</p>
            ) : (
              <p className="mt-1 text-xs text-stone-500">Import stays disabled until a file is chosen.</p>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className={labelClass} htmlFor="rb-import-venue">
                Venue (optional)
              </label>
              <select
                id="rb-import-venue"
                className={fieldClass}
                value={importVenue}
                disabled={importBusy}
                onChange={(e) => setImportVenue(e.target.value)}
              >
                <option value="">None</option>
                {importVenues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name || v.id}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="rb-import-service">
                Service (optional)
              </label>
              <select
                id="rb-import-service"
                className={fieldClass}
                value={importService}
                disabled={importBusy}
                onChange={(e) => setImportService(e.target.value)}
              >
                <option value="">None</option>
                {importServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name || s.id}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="rb-import-category">
                Category (optional)
              </label>
              <input
                id="rb-import-category"
                className={fieldClass}
                value={importCategory}
                disabled={importBusy}
                onChange={(e) => setImportCategory(e.target.value)}
                placeholder="Default for new resources"
              />
            </div>
          </div>
          {importErrors.length ? (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              {importErrors.map((msg) => (
                <p key={msg}>{msg}</p>
              ))}
            </div>
          ) : null}
        </div>
      </Modal>

      <SendWhatsAppInvoiceModal
        open={whatsappOpen && Boolean(whatsappTarget)}
        tenantSlug={tenantSlug}
        invoiceLabel={whatsappTarget?.label}
        initialPhone={whatsappTarget?.phone || ''}
        patientId={whatsappTarget?.patientId || ''}
        prepare={whatsappTarget?.prepare}
        send={({ phone, file }) =>
          sendResourceInvoiceWhatsApp(tenantSlug, whatsappTarget.invoiceId, { phone, file })
        }
        onClose={() => setWhatsappOpen(false)}
        onSent={(result, phone) => {
          setWhatsappOpen(false)
          const number = result?.invoice_number || whatsappTarget?.label || 'Invoice'
          setStatus({
            type: 'success',
            message: `${number} sent on WhatsApp to ${result?.phone || phone}.`,
          })
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete mapping?"
        message="Remove this patient-resource row from CARE billing?"
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => !deleting && setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={voidOpen}
        title="Void invoice?"
        message={`Void ${invoice?.invoiceNumber || 'this invoice'}? This cannot be undone from this screen.`}
        confirmLabel="Void"
        loading={voiding}
        onConfirm={confirmVoid}
        onClose={() => !voiding && setVoidOpen(false)}
      />
    </div>
  )
}

export default ResourceBookingPage
