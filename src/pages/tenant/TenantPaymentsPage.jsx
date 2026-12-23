import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { FaWhatsapp } from 'react-icons/fa'
import {
  FiCheckCircle,
  FiChevronDown,
  FiChevronRight,
  FiDownload,
  FiEdit2,
  FiMoreVertical,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
  FiX,
  FiXCircle,
} from 'react-icons/fi'
import {
  PAYMENT_METHODS,
  adjustBillingInvoice,
  createInvoicePayment,
  createUnmappedBillingPayment,
  deleteBillingPayment,
  fetchBillingInvoice,
  fetchBillingInvoices,
  fetchBillingInvoicesSummary,
  sendBillingInvoiceWhatsApp,
  fetchBillingPayments,
  fetchBillingPaymentsSummary,
  patchBillingPayment,
  paymentStatusOfInvoice,
} from '../../api/tenantBilling'
import SendWhatsAppInvoiceModal from '../../components/SendWhatsAppInvoiceModal'
import ColumnChooser from '../../components/ui/ColumnChooser'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import DraggableTh from '../../components/ui/DraggableTh'
import Modal from '../../components/ui/Modal'
import PageHeader from '../../components/ui/PageHeader'
import StatusBanner from '../../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/PageState'
import {
  Field,
  RefSelect,
  XTenantBanner,
  money,
  shortDate,
  useBillingRefs,
} from '../../features/billing/TenantBillingShared'
import { readDocumentSeller } from '../../features/billing/documentSeller'
import { useAccess } from '../../hooks/useAccess'
import { billingInvoicePdfDoc, buildInvoicePdf, isVoidInvoiceStatus, pickPhone } from '../../utils/invoicePdfLib'
import { useColumnOrder } from '../../hooks/useColumnOrder'
import { useColumnVisibility } from '../../hooks/useColumnVisibility'
import { apiErrorMessage } from '../../utils/errors'
import { downloadExcelTable } from '../../utils/exportExcel'
import { resolveCatalogTenantSlug } from '../../utils/tenantHeader'
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  tableHeadClass,
  tableWrapClass,
} from '../../utils/ui'

const INVOICE_STATUS_FILTERS = [
  { value: '', label: 'Filter by Status' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'partly', label: 'Partially Paid' },
  { value: 'fully', label: 'Paid' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'refunded', label: 'Refunded' },
]

const CUSTOMER_COLS = [
  { id: 'customer', label: 'Customer', defaultOn: true },
  { id: 'patient', label: 'Patient', defaultOn: true },
  { id: 'patientId', label: 'Patient ID', defaultOn: true },
  { id: 'phone', label: 'Patient phone', defaultOn: true },
  { id: 'onboarded', label: 'Onboarded date', defaultOn: true },
  { id: 'totalInvoice', label: 'Total Invoice', defaultOn: true },
  { id: 'totalPayment', label: 'Total Payment', defaultOn: true },
  { id: 'balance', label: 'Balance/Excess', defaultOn: true },
]

const MONTHLY_COLS = [
  { id: 'patient_name', label: 'Patient Name', defaultOn: true },
  { id: 'patient_phone', label: 'Patient Phone', defaultOn: true },
  { id: 'amount', label: 'Amount', defaultOn: true },
  { id: 'invoice_status', label: 'Invoice Status', defaultOn: true },
  { id: 'invoice_total', label: 'Invoice Total', defaultOn: true },
  { id: 'remaining', label: 'Remaining Amount', defaultOn: true },
  { id: 'method', label: 'Method', defaultOn: true },
  { id: 'paid_at', label: 'Paid Date', defaultOn: true },
  { id: 'reference', label: 'Reference', defaultOn: true },
  { id: 'is_mapped', label: 'Is Mapped', defaultOn: true },
  { id: 'invoice', label: 'Invoice', defaultOn: true },
  { id: 'patient', label: 'Patient', defaultOn: true },
  { id: 'created_at', label: 'Created At', defaultOn: true },
  { id: 'updated_at', label: 'Updated At', defaultOn: true },
  { id: 'mapping_meta', label: 'Mapping Meta', defaultOn: false },
  { id: 'mapping_status', label: 'Mapping Status', defaultOn: false },
]

const METHODS = ['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE', ...PAYMENT_METHODS].filter(
  (m, i, arr) => arr.indexOf(m) === i,
)

const EMPTY_PAY = {
  invoice: '',
  patient: '',
  amount: '',
  method: 'UPI',
  reference: '',
  paid_date: '',
  paid_time: '12:00',
  paid_ampm: 'PM',
  is_verified: true,
}

const EMPTY_MODIFY = {
  discount_amount: '',
  premium_amount: '',
  issued_date: '',
}

const to24h = (time12, ampm) => {
  const [hRaw, mRaw = '00'] = String(time12 || '12:00').split(':')
  let h = Number(hRaw) || 12
  const m = String(mRaw).padStart(2, '0')
  const ap = String(ampm || 'PM').toUpperCase()
  if (ap === 'AM') {
    if (h === 12) h = 0
  } else if (h < 12) h += 12
  return `${String(h).padStart(2, '0')}:${m}`
}

const fromIsoTime = (iso) => {
  if (!iso) return { paid_time: '12:00', paid_ampm: 'PM' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { paid_time: '12:00', paid_ampm: 'PM' }
  let h = d.getHours()
  const m = String(d.getMinutes()).padStart(2, '0')
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12
  if (h === 0) h = 12
  return { paid_time: `${String(h).padStart(2, '0')}:${m}`, paid_ampm: ampm }
}

const statusChip = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'PAID' || s.includes('FULL')) {
    return 'bg-emerald-50 text-emerald-800 ring-emerald-200'
  }
  if (s.includes('PARTIAL') || s === 'PARTIALLY_PAID') {
    return 'bg-amber-50 text-amber-900 ring-amber-200'
  }
  if (s.includes('OVERDUE')) return 'bg-orange-50 text-orange-900 ring-orange-200'
  if (s.includes('VOID') || s.includes('CANCEL')) return 'bg-stone-100 text-stone-600 ring-stone-200'
  if (s.includes('REFUND')) return 'bg-violet-50 text-violet-800 ring-violet-200'
  return 'bg-rose-50 text-rose-800 ring-rose-200'
}

const invoiceBalance = (inv) =>
  inv.balance_due != null || inv.remaining_amount != null
    ? Number(inv.balance_due ?? inv.remaining_amount) || 0
    : (Number(inv.total ?? inv.total_amount) || 0) -
      (Number(inv.amount_paid ?? inv.paid_amount) || 0)

const TenantPaymentsPage = () => {
  const access = useAccess()
  const canWrite = access.canWrite
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)

  const [tab, setTab] = useState('customers')
  const [paymentRows, setPaymentRows] = useState([])
  const [invoiceRows, setInvoiceRows] = useState([])
  const [invoiceSummary, setInvoiceSummary] = useState(null)
  const [paymentSummary, setPaymentSummary] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [filters, setFilters] = useState({
    mapped: '',
    month: String(new Date().getMonth() + 1),
    year: String(new Date().getFullYear()),
    allMonths: false,
  })
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('patient')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [listCount, setListCount] = useState(0)
  const [status, setStatus] = useState({ type: '', message: '' })
  const [whatsappTarget, setWhatsappTarget] = useState(null)
  const [expandedId, setExpandedId] = useState(null)

  const [payModal, setPayModal] = useState(null) // 'update' | 'add' | 'edit'
  const [editing, setEditing] = useState(null)
  const [payTargetInvoice, setPayTargetInvoice] = useState(null)
  const [form, setForm] = useState(EMPTY_PAY)
  const [saving, setSaving] = useState(false)

  const [modifyOpen, setModifyOpen] = useState(false)
  const [modifyTarget, setModifyTarget] = useState(null)
  const [modifyForm, setModifyForm] = useState(EMPTY_MODIFY)
  const [modifyLoading, setModifyLoading] = useState(false)

  const [detailsOpen, setDetailsOpen] = useState(false)
  const [detailsInvoice, setDetailsInvoice] = useState(null)
  const [menuPayId, setMenuPayId] = useState('')

  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const refs = useBillingRefs(tenantSlug, payModal === 'add' || payModal === 'edit')
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }))

  const customerColIds = CUSTOMER_COLS.map((c) => c.id)
  const monthlyColIds = MONTHLY_COLS.map((c) => c.id)
  const customerVisibility = useColumnVisibility(
    'sc_ops_payment_customer_cols_v1',
    customerColIds,
    CUSTOMER_COLS.filter((c) => c.defaultOn).map((c) => c.id),
  )
  const monthlyVisibility = useColumnVisibility(
    'sc_ops_payment_monthly_cols_v2',
    monthlyColIds,
    MONTHLY_COLS.filter((c) => c.defaultOn).map((c) => c.id),
  )
  const customerOrder = useColumnOrder('sc_ops_payment_customer_order_v1', customerColIds)
  const monthlyOrder = useColumnOrder('sc_ops_payment_monthly_order_v2', monthlyColIds)
  const yearOptions = useMemo(() => {
    const y = new Date().getFullYear()
    return Array.from({ length: 6 }, (_, i) => String(y - i))
  }, [])
  const activeChooser = tab === 'customers' ? customerVisibility : monthlyVisibility
  const { columnOrder, moveColumn } = tab === 'customers' ? customerOrder : monthlyOrder
  const activeColumns = useMemo(() => {
    const defs = tab === 'customers' ? CUSTOMER_COLS : MONTHLY_COLS
    const visible =
      tab === 'customers' ? customerVisibility.visibleIds : monthlyVisibility.visibleIds
    return columnOrder
      .filter((id) => visible.includes(id))
      .map((id) => defs.find((c) => c.id === id))
      .filter(Boolean)
  }, [tab, columnOrder, customerVisibility.visibleIds, monthlyVisibility.visibleIds])

  const load = useCallback(async () => {
    if (!tenantSlug) {
      setPaymentRows([])
      setInvoiceRows([])
      setListCount(0)
      setInvoiceSummary(null)
      setPaymentSummary(null)
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      if (tab === 'customers') {
        const statusParam =
          invoiceStatusFilter === 'unpaid'
            ? 'UNPAID'
            : invoiceStatusFilter === 'partly'
              ? 'PARTIALLY_PAID'
              : invoiceStatusFilter === 'fully'
                ? 'PAID'
                : undefined
        const invoiceOrdering = (() => {
          const s = String(sortBy || '')
          if (s === 'total' || s === 'totalInvoice' || s === 'total_invoice_amount') {
            return 'total_invoice_amount'
          }
          if (s === '-total' || s === '-totalInvoice' || s === '-total_invoice_amount') {
            return '-total_invoice_amount'
          }
          if (s === 'patient' || s === 'patient_name' || s === 'patient_first_name') {
            return 'patient_first_name'
          }
          if (s === '-patient' || s === '-patient_name' || s === '-patient_first_name') {
            return '-patient_first_name'
          }
          return '-created_at'
        })()
        const [invoices, summary] = await Promise.all([
          fetchBillingInvoices(tenantSlug, {
            search: search || undefined,
            page,
            pageSize: pageSize || 10,
            ordering: invoiceOrdering,
            status: statusParam,
          }),
          fetchBillingInvoicesSummary(tenantSlug, {
            search: search || undefined,
            status: statusParam,
          }).catch(() => null),
        ])
        setInvoiceRows(invoices.results)
        setPaymentRows([])
        setListCount(invoices.count)
        setInvoiceSummary(summary)
        setPaymentSummary(null)
      } else {
        // GET /api/billing/payments/?paid_date__year=YYYY&paid_date__month=M&page_size=20
        const year = filters.year || String(new Date().getFullYear())
        const month = filters.allMonths
          ? undefined
          : filters.month || String(new Date().getMonth() + 1)
        const size = pageSize === 0 ? 500 : pageSize || 20
        const mappedParam =
          filters.mapped === 'true' || filters.mapped === true
            ? true
            : filters.mapped === 'false' || filters.mapped === false
              ? false
              : undefined
        // Do not send ordering — live list is
        // /api/billing/payments/?page=&page_size=&paid_date__year=&paid_date__month=
        // Amount High–Low is applied client-side in monthlyRows.
        const [payments, summary] = await Promise.all([
          fetchBillingPayments(tenantSlug, {
            search: search || undefined,
            page,
            pageSize: size,
            month,
            year,
            isMapped: mappedParam,
          }),
          fetchBillingPaymentsSummary(tenantSlug, {
            search: search || undefined,
            month,
            year,
            isMapped: mappedParam,
          }).catch(() => null),
        ])
        setPaymentRows(payments.results)
        setInvoiceRows([])
        setListCount(payments.count)
        setPaymentSummary(summary)
        setInvoiceSummary(null)
      }
    } catch (err) {
      if (tab === 'customers') {
        setInvoiceRows([])
        setLoadError(apiErrorMessage(err, 'Could not load invoices.'))
      } else {
        setPaymentRows([])
        setLoadError(apiErrorMessage(err, 'Could not load payments.'))
      }
      setListCount(0)
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, filters, tab, search, sortBy, page, pageSize, invoiceStatusFilter])

  useEffect(() => {
    load()
  }, [load])

  const customerGroups = useMemo(() => {
    const map = new Map()
    let rows = invoiceRows
    // Client-only status chips (paid/partly/unpaid go to the API).
    if (
      invoiceStatusFilter === 'overdue' ||
      invoiceStatusFilter === 'cancelled' ||
      invoiceStatusFilter === 'refunded'
    ) {
      rows = invoiceRows.filter((inv) => {
        const ps = paymentStatusOfInvoice(inv.status)
        if (invoiceStatusFilter === 'overdue') {
          return (
            ps !== 'fully' && inv.due_date && new Date(inv.due_date).getTime() < Date.now()
          )
        }
        if (invoiceStatusFilter === 'cancelled') {
          return String(inv.status).includes('VOID') || String(inv.status).includes('CANCEL')
        }
        return String(inv.status).includes('REFUND')
      })
    }
    for (const inv of rows) {
      const pays = Array.isArray(inv.payments) ? inv.payments : []
      const pay0 = pays.find((p) => p && typeof p === 'object') || null
      const patientName =
        inv.patient_name || pay0?.patient_name || inv.customer_name || '—'
      const phone =
        inv.phone ||
        inv.patient_phone ||
        pay0?.patient_phone_number ||
        pay0?.patient_phone ||
        ''
      const patientKey =
        inv.patient_id || inv.patient || pay0?.patient || inv.id
      const key = String(patientKey)
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          customer: inv.customer_name || patientName,
          patient: patientName,
          patientId: patientKey || '—',
          phone,
          onboarded: inv.registration_date || inv.created_at || '',
          totalInvoice: 0,
          totalPayment: 0,
          invoices: [],
        })
      }
      const g = map.get(key)
      if ((!g.phone || g.phone === '') && phone) g.phone = phone
      if ((!g.patient || g.patient === '—') && patientName && patientName !== '—') {
        g.patient = patientName
        g.customer = inv.customer_name || patientName
      }
      g.totalInvoice += Number(inv.total ?? inv.total_amount) || 0
      g.totalPayment += Number(inv.amount_paid ?? inv.paid_amount) || 0
      g.invoices.push(inv)
    }
    return [...map.values()].map((g) => ({
      ...g,
      balance: g.totalInvoice - g.totalPayment,
    }))
  }, [invoiceRows, invoiceStatusFilter])

  const customerTotalPages = Math.max(
    1,
    Math.ceil((listCount || 0) / (pageSize || 10)) || 1,
  )
  /** Current API page invoices, grouped by customer (server-paginated). */
  const customerPage = customerGroups

  const collectionStats = useMemo(() => {
    // OHM CustomerPayment: "Customers" KPI = invoices list count (totalCount).
    const invoiceCount =
      Number(invoiceSummary?.invoiceCount) ||
      Number(listCount) ||
      invoiceRows.length ||
      0
    if (invoiceSummary) {
      return {
        customers: Number(invoiceSummary.customers) || invoiceCount,
        unpaid: invoiceSummary.unpaid || 0,
        partly: invoiceSummary.partly || 0,
        overdue: invoiceSummary.overdue || 0,
        due: invoiceSummary.due || 0,
        total: invoiceSummary.total || 0,
        invoiceCount,
      }
    }
    let unpaid = 0
    let partly = 0
    let overdue = 0
    let due = 0
    let total = 0
    for (const inv of invoiceRows) {
      const ps = paymentStatusOfInvoice(inv.status)
      if (ps === 'unpaid') unpaid += 1
      else if (ps === 'partly') partly += 1
      if (String(inv.status || '').toLowerCase().includes('overdue')) overdue += 1
      total += Number(inv.total ?? inv.total_amount) || 0
      const bal = invoiceBalance(inv)
      due += bal > 0 ? bal : 0
    }
    return {
      customers: invoiceCount,
      unpaid,
      partly,
      overdue,
      due,
      total,
      invoiceCount,
    }
  }, [invoiceRows, invoiceSummary, listCount])

  const pageInvoiceCount = useMemo(
    () => customerPage.reduce((n, g) => n + (g.invoices?.length || 0), 0),
    [customerPage],
  )

  const monthlyRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    let filtered = paymentRows.filter((row) => {
      if (q) {
        const hay = [
          row.reference,
          row.method,
          row.amount,
          row.invoice_number,
          row.invoice,
          row.patient_name,
          row.patient_phone,
          row.patient,
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      if (invoiceStatusFilter) {
        const ps = paymentStatusOfInvoice(row.invoice_status)
        if (invoiceStatusFilter === 'overdue') {
          if (ps === 'fully') return false
        } else if (invoiceStatusFilter === 'cancelled') {
          if (
            !String(row.invoice_status).includes('VOID') &&
            !String(row.invoice_status).includes('CANCEL')
          )
            return false
        } else if (invoiceStatusFilter === 'refunded') {
          if (!String(row.invoice_status).includes('REFUND')) return false
        } else if (ps !== invoiceStatusFilter) {
          return false
        }
      }
      return true
    })
    const desc = sortBy.startsWith('-')
    const field = desc ? sortBy.slice(1) : sortBy
    filtered = [...filtered].sort((a, b) => {
      let diff = 0
      if (field === 'amount') diff = (Number(a.amount) || 0) - (Number(b.amount) || 0)
      else if (field === 'patient' || field === 'patient_name') {
        diff = String(a.patient_name || '').localeCompare(String(b.patient_name || ''))
      } else {
        diff =
          new Date(a.paid_at || a.created_at || 0).getTime() -
          new Date(b.paid_at || b.created_at || 0).getTime()
      }
      return desc ? -diff : diff
    })
    return filtered
  }, [paymentRows, search, sortBy, invoiceStatusFilter])

  const monthlyTotalPages = Math.max(
    1,
    Math.ceil((listCount || monthlyRows.length) / (pageSize || 500)) || 1,
  )
  const monthlyPage = monthlyRows

  const monthlyPageAmount = useMemo(
    () => monthlyPage.reduce((s, r) => s + (Number(r.amount) || 0), 0),
    [monthlyPage],
  )

  const periodLabel = useMemo(() => {
    if (filters.allMonths) return filters.year ? `All months ${filters.year}` : 'All periods'
    const m = Number(filters.month)
    const name =
      m >= 1 && m <= 12
        ? new Date(2000, m - 1, 1).toLocaleString('en-IN', { month: 'long' })
        : '—'
    return `${name} ${filters.year || ''}`.trim()
  }, [filters])

  useEffect(() => {
    setPage(1)
    setExpandedId(null)
  }, [tab, search, invoiceStatusFilter, pageSize, filters, sortBy, tenantSlug])

  const openUpdatePayment = (invoice) => {
    setEditing(null)
    setPayTargetInvoice(invoice)
    const today = new Date().toISOString().slice(0, 10)
    const bal = invoiceBalance(invoice)
    setForm({
      ...EMPTY_PAY,
      invoice: invoice?.id || '',
      patient: invoice?.patient || '',
      amount: bal > 0 ? Number(bal).toFixed(2) : '0.00',
      method: 'CASH',
      paid_date: today,
      paid_time: '12:00',
      paid_ampm: 'PM',
      is_verified: true,
    })
    setPayModal('update')
  }

  const openAddPayment = () => {
    setEditing(null)
    setPayTargetInvoice(null)
    const today = new Date().toISOString().slice(0, 10)
    setForm({
      ...EMPTY_PAY,
      method: 'CASH',
      paid_date: today,
      paid_time: '12:00',
      paid_ampm: 'PM',
      is_verified: true,
      reference: '',
    })
    setPayModal('add')
  }

  const openEditPayment = (row) => {
    setEditing(row)
    setPayTargetInvoice(null)
    setMenuPayId('')
    const paid = row.paid_at ? new Date(row.paid_at) : null
    const timeBits = fromIsoTime(row.paid_at)
    setForm({
      ...EMPTY_PAY,
      invoice: row.invoice || '',
      patient: row.patient || '',
      amount: row.amount != null ? String(row.amount) : '',
      method: row.method || 'UPI',
      reference: row.reference || '',
      paid_date:
        paid && !Number.isNaN(paid.getTime()) ? paid.toISOString().slice(0, 10) : '',
      paid_time: timeBits.paid_time,
      paid_ampm: timeBits.paid_ampm,
      is_verified: Boolean(row.is_verified),
    })
    setPayModal('edit')
  }

  const openModify = (invoice) => {
    setModifyTarget(invoice)
    setModifyForm({
      discount_amount:
        invoice.discount != null ? Number(invoice.discount).toFixed(2) : '0.00',
      premium_amount:
        invoice.premium != null ? Number(invoice.premium).toFixed(2) : '0.00',
      issued_date: (invoice.issue_date || '').slice(0, 10),
    })
    setModifyLoading(false)
    setModifyOpen(true)
  }

  const openPaymentDetails = (invoice) => {
    setDetailsInvoice(invoice)
    setDetailsOpen(true)
    setMenuPayId('')
  }

  const clearFilters = () => {
    setSearchInput('')
    setSearch('')
    setFilters({
      mapped: '',
      month: String(new Date().getMonth() + 1),
      year: String(new Date().getFullYear()),
      allMonths: false,
    })
    setInvoiceStatusFilter('')
    setSortBy(tab === 'customers' ? 'patient' : '-amount')
  }

  const handleSavePayment = async (e) => {
    e.preventDefault()
    if (!(Number(form.amount) > 0)) {
      setStatus({ type: 'error', message: 'Enter a payment amount.' })
      return
    }
    setSaving(true)
    try {
      const paid_time = to24h(form.paid_time, form.paid_ampm)
      const payload = { ...form, paid_time, is_verified: Boolean(form.is_verified) }
      if (payModal === 'update' && payTargetInvoice) {
        await createInvoicePayment(tenantSlug, {
          invoice_id: payTargetInvoice.id,
          amount: form.amount,
          method: form.method || 'CASH',
          paid_date: form.paid_date,
          is_verified: true,
        })
        setStatus({ type: 'success', message: 'Payment recorded against invoice.' })
      } else if (payModal === 'edit' && editing) {
        await patchBillingPayment(tenantSlug, editing.id, payload)
        setStatus({ type: 'success', message: 'Payment updated.' })
        if (detailsInvoice) {
          setDetailsInvoice((inv) =>
            inv
              ? {
                  ...inv,
                  payments: (inv.payments || []).map((p) =>
                    String(p.id) === String(editing.id)
                      ? {
                          ...p,
                          amount: form.amount,
                          method: form.method,
                          reference: form.reference,
                          paid_date: form.paid_date,
                          is_verified: Boolean(form.is_verified),
                        }
                      : p,
                  ),
                }
              : inv,
          )
        }
      } else {
        await createUnmappedBillingPayment(tenantSlug, {
          ...payload,
          patient_id: form.patient || undefined,
          is_verified: true,
        })
        setStatus({ type: 'success', message: 'Payment recorded.' })
      }
      setPayModal(null)
      setEditing(null)
      setPayTargetInvoice(null)
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not save payment.') })
    } finally {
      setSaving(false)
    }
  }

  const handleModifySave = async (e) => {
    e.preventDefault()
    if (!modifyTarget?.id) return
    setModifyLoading(true)
    try {
      await adjustBillingInvoice(tenantSlug, modifyTarget.id, {
        discount_amount: modifyForm.discount_amount,
        premium_amount: modifyForm.premium_amount,
        issued_date: modifyForm.issued_date,
      })
      setStatus({ type: 'success', message: 'Invoice discount / premium updated.' })
      setModifyOpen(false)
      setModifyTarget(null)
      await load()
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not update invoice.'),
      })
    } finally {
      setModifyLoading(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteBillingPayment(tenantSlug, deleteTarget.id)
      setStatus({ type: 'success', message: 'Payment deleted.' })
      if (detailsInvoice) {
        setDetailsInvoice((inv) =>
          inv
            ? {
                ...inv,
                payments: (inv.payments || []).filter(
                  (p) => String(p.id) !== String(deleteTarget.id),
                ),
              }
            : inv,
        )
      }
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete payment.') })
    } finally {
      setDeleting(false)
      setDeleteTarget(null)
    }
  }

  const balanceLabel = (amount) => {
    const n = Number(amount) || 0
    if (n > 0) return { text: `${money(n)} (B)`, className: 'text-rose-600' }
    if (n < 0) return { text: `${money(Math.abs(n))} (E)`, className: 'text-emerald-600' }
    return { text: money(0), className: 'text-stone-600' }
  }

  const exportRows = () => {
    if (tab === 'customers') {
      const headers = [
        ...activeColumns.map((c) => c.label),
        'Invoice Date',
        'Invoice',
        'Period Start',
        'Period End',
        'Booking ID',
        'Service',
        'Package',
        'Location type',
        'Venue',
        'Locality',
        'Status',
        'Invoice Amt',
        'Paid',
        'Balance/Excess',
      ]
      const rows = []
      for (const g of customerGroups) {
        for (const inv of g.invoices) {
          rows.push([
            ...activeColumns.map((c) => {
              switch (c.id) {
                case 'customer':
                  return g.customer
                case 'patient':
                  return g.patient
                case 'patientId':
                  return g.patientId
                case 'phone':
                  return g.phone
                case 'onboarded':
                  return shortDate(g.onboarded)
                case 'totalInvoice':
                  return g.totalInvoice
                case 'totalPayment':
                  return g.totalPayment
                case 'balance':
                  return g.balance
                default:
                  return ''
              }
            }),
            shortDate(inv.issue_date || inv.created_at),
            inv.number,
            shortDate(inv.period_start),
            shortDate(inv.period_end),
            inv.booking_order || '',
            inv.service_name || '',
            inv.package_name || '',
            inv.location_type ? String(inv.location_type).replace(/_/g, ' ') : '',
            inv.venue_name || '',
            inv.locality || '',
            inv.status || '',
            inv.total,
            inv.amount_paid,
            invoiceBalance(inv),
          ])
        }
      }
      downloadExcelTable('customer-invoices', headers, rows)
    } else {
      downloadExcelTable(
        'monthly-payments',
        activeColumns.map((c) => c.label),
        monthlyRows.map((row) =>
          activeColumns.map((c) => {
            switch (c.id) {
              case 'paid_at':
                return shortDate(row.paid_at)
              case 'invoice':
                return row.invoice_number || row.invoice
              case 'patient':
                return row.patient || row.patient_name
              case 'patient_name':
                return row.patient_name
              case 'patient_phone':
                return row.patient_phone
              case 'method':
                return row.method
              case 'reference':
                return row.reference
              case 'invoice_status':
                return row.invoice_status
              case 'invoice_total':
                return row.invoice_total
              case 'remaining':
                return row.remaining_amount
              case 'is_mapped':
                return row.is_mapped ? 'Yes' : 'No'
              case 'created_at':
                return shortDate(row.created_at)
              case 'updated_at':
                return shortDate(row.updated_at)
              case 'mapping_meta':
                return typeof row.mapping_meta === 'object'
                  ? JSON.stringify(row.mapping_meta)
                  : row.mapping_meta
              case 'mapping_status':
                return row.mapping_status
              case 'amount':
                return row.amount
              default:
                return row[c.id] ?? ''
            }
          }),
        ),
      )
    }
  }

  const openInvoiceWhatsApp = (inv) => {
    const id = String(inv?.id || '').trim()
    if (!tenantSlug || !id) return
    if (isVoidInvoiceStatus(inv.status)) {
      setStatus({ type: 'error', message: 'This invoice is voided and cannot be sent on WhatsApp.' })
      return
    }
    const seller = readDocumentSeller({
      isSuperAdmin: access.isSuperAdmin,
      tenantId: access.tenant?.id,
      tenant: access.tenant,
    })
    setWhatsappTarget({
      id,
      label: inv.number || inv.invoice_number || `Invoice #${id}`,
      phone: pickPhone(inv.patient_phone, inv.phone),
      patientId: inv.patient_id || inv.patient || '',
      prepare: async () => {
        const detail = await fetchBillingInvoice(tenantSlug, id)
        if (isVoidInvoiceStatus(detail.status)) {
          throw new Error('This invoice is voided and cannot be sent on WhatsApp.')
        }
        const { file } = await buildInvoicePdf(billingInvoicePdfDoc(detail, seller))
        return {
          file,
          phone: pickPhone(detail.patient_phone, detail.phone, inv.patient_phone, inv.phone),
          patientId: detail.patient_id || detail.patient || inv.patient_id || '',
        }
      },
    })
  }

  const exportPdf = () => {
    const w = window.open('', '_blank', 'noopener,noreferrer,width=1024,height=768')
    if (!w) {
      setStatus({ type: 'error', message: 'Allow pop-ups to export PDF.' })
      return
    }
    const head = activeColumns.map((c) => `<th>${c.label}</th>`).join('')
    const body = monthlyRows
      .map((row) => {
        const cells = activeColumns.map((c) => {
          let v = '—'
          switch (c.id) {
            case 'patient_name':
              v = row.patient_name || '—'
              break
            case 'patient_phone':
              v = row.patient_phone || '—'
              break
            case 'amount':
              v = money(row.amount)
              break
            case 'invoice_status':
              v = row.invoice_status || '—'
              break
            case 'invoice_total':
              v = money(row.invoice_total)
              break
            case 'remaining':
              v = money(row.remaining_amount)
              break
            case 'method':
              v = row.method || '—'
              break
            case 'paid_at':
              v = shortDate(row.paid_at)
              break
            case 'reference':
              v = row.reference || '—'
              break
            case 'is_mapped':
              v = row.is_mapped ? 'Yes' : 'No'
              break
            case 'invoice':
              v = row.invoice_number || row.invoice || '—'
              break
            case 'patient':
              v = row.patient || '—'
              break
            case 'created_at':
              v = shortDate(row.created_at)
              break
            case 'updated_at':
              v = shortDate(row.updated_at)
              break
            default:
              v = row[c.id] ?? '—'
          }
          return `<td>${String(v)}</td>`
        })
        return `<tr>${cells.join('')}</tr>`
      })
      .join('')
    w.document.write(`<!doctype html><html><head><title>Monthly Payments</title>
      <style>body{font-family:Segoe UI,system-ui,sans-serif;padding:24px}table{border-collapse:collapse;width:100%;font-size:11px}th,td{border:1px solid #e7e5e4;padding:6px 8px;text-align:left}th{background:#f5f5f4}</style>
      </head><body><h1>Monthly Payments — ${periodLabel}</h1><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`)
    w.document.close()
    w.focus()
    w.print()
  }

  const renderPaymentLines = (inv) => {
    const pays = Array.isArray(inv.payments) ? inv.payments : []
    if (!pays.length) return <span className="text-stone-400">—</span>
    const shown = pays.slice(0, 3)
    const rest = pays.length - shown.length
    return (
      <div className="space-y-0.5 text-[10px] leading-snug text-stone-600">
        {shown.map((p) => (
          <div key={p.id}>
            {shortDate(p.paid_date || p.paid_at)} · {p.method || '—'} · {money(p.amount)}
          </div>
        ))}
        {rest > 0 ? (
          <button
            type="button"
            className="font-semibold text-sky-700 hover:underline"
            onClick={() => openPaymentDetails(inv)}
          >
            More ({pays.length})
          </button>
        ) : pays.length > 0 ? (
          <button
            type="button"
            className="font-semibold text-sky-700 hover:underline"
            onClick={() => openPaymentDetails(inv)}
          >
            Details
          </button>
        ) : null}
      </div>
    )
  }

  const switchTab = (id) => {
    setTab(id)
    setExpandedId(null)
    setSortBy(id === 'customers' ? 'patient' : '-amount')
    setPageSize(id === 'customers' ? 10 : 20)
    setPage(1)
    if (id === 'monthly') {
      setFilters((f) => ({
        ...f,
        year: f.year || String(new Date().getFullYear()),
        month: f.month || String(new Date().getMonth() + 1),
        allMonths: false,
      }))
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={access.tenant?.name || 'Operations'}
        title="Collections"
        description="Customer invoice balances and monthly payment ledger."
        actions={
          <button
            type="button"
            className={btnSecondary}
            onClick={load}
            disabled={!tenantSlug || loading}
          >
            <FiRefreshCw className={loading ? 'animate-spin' : ''} aria-hidden />
            Refresh
          </button>
        }
      />

      <XTenantBanner slug={tenantSlug} />
      <StatusBanner type={status.type} message={status.message} />

      <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-200">
          <div className="flex gap-1">
            {[
              { id: 'customers', label: 'Customer Invoices' },
              { id: 'monthly', label: 'Monthly Payments' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
                  tab === t.id
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-stone-500 hover:text-stone-800'
                }`}
                onClick={() => switchTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-2">
            <ColumnChooser
              columns={tab === 'customers' ? CUSTOMER_COLS : MONTHLY_COLS}
              visibleIds={activeChooser.visibleIds}
              onToggle={(id) => activeChooser.toggleColumn(id, { minVisible: 2 })}
              onShowAll={activeChooser.showAll}
              onShowDefault={activeChooser.showDefault}
              buttonLabel="Columns"
            />
            {tab === 'monthly' ? (
              <button
                type="button"
                className={btnSecondary}
                disabled={!monthlyRows.length}
                onClick={exportPdf}
              >
                Export PDF
              </button>
            ) : null}
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              disabled={!(tab === 'customers' ? customerGroups.length : monthlyRows.length)}
              onClick={() => {
                try {
                  exportRows()
                  setStatus({ type: 'success', message: 'Exported to Excel.' })
                } catch (err) {
                  setStatus({ type: 'error', message: err?.message || 'Could not export.' })
                }
              }}
            >
              <FiDownload className="h-4 w-4" aria-hidden />
              Export Excel
            </button>
            <select
              className={`${fieldClass} !w-auto min-w-[90px]`}
              aria-label="Rows"
              value={pageSize}
              onChange={(e) => {
                setPage(1)
                setPageSize(Number(e.target.value))
              }}
            >
              {(tab === 'customers' ? [10, 30, 60, 100] : [20, 40, 60, 0]).map((n) => (
                <option key={n || 'all'} value={n}>
                  {n === 0 ? 'All rows' : `${n} rows`}
                </option>
              ))}
            </select>
            <span className="text-xs font-medium text-stone-600">
              {tab === 'customers'
                ? `Invoices ${pageInvoiceCount} of ${listCount || 0} · Page ${page}/${customerTotalPages}`
                : `Payments ${monthlyPage.length}/${listCount || monthlyRows.length} · Page ${page}/${monthlyTotalPages}`}
            </span>
          </div>
        </div>

        {tab === 'customers' ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {[
              {
                label: 'Unpaid invoices',
                value: collectionStats.unpaid,
                className: 'border-rose-200 bg-rose-50 text-rose-900',
              },
              {
                label: 'Partially paid',
                value: collectionStats.partly,
                className: 'border-amber-200 bg-amber-50 text-amber-900',
              },
              {
                label: 'Overdue',
                value: collectionStats.overdue,
                className: 'border-rose-300 bg-rose-100 text-rose-950',
              },
              {
                label: 'Payment due',
                value: money(collectionStats.due),
                className: 'border-orange-200 bg-orange-50 text-orange-900',
              },
              {
                label: 'Total amount',
                value: money(collectionStats.total),
                className: 'border-blue-200 bg-blue-50 text-blue-900',
              },
            ].map((card) => (
              <div key={card.label} className={`rounded-lg border px-3 py-2.5 ${card.className}`}>
                <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                  {card.label}
                </p>
                <p className="mt-0.5 text-base font-bold tabular-nums">{card.value}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Period', value: periodLabel },
              {
                label: 'Rows range',
                value: `${monthlyPage.length} / ${listCount || monthlyRows.length}`,
              },
              { label: 'Amount (this page)', value: money(monthlyPageAmount) },
              {
                label: filters.allMonths ? 'Amount (year)' : 'Amount (month)',
                value: money(paymentSummary?.amount ?? monthlyPageAmount),
              },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                  {card.label}
                </p>
                <p className="mt-0.5 text-base font-bold tabular-nums text-stone-900">
                  {card.value}
                </p>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            className={`${fieldClass} !w-[280px]`}
            type="search"
            placeholder={
              tab === 'customers'
                ? 'Search by patient, phone, id...'
                : 'Search payments (reference, method, patient, invoice…)'
            }
            aria-label="Search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setSearch(searchInput.trim())
            }}
          />
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            onClick={() => setSearch(searchInput.trim())}
            disabled={!tenantSlug}
          >
            <FiSearch className="h-4 w-4" aria-hidden />
            Search
          </button>
          <select
            className={`${fieldClass} !w-auto min-w-[160px]`}
            aria-label="Invoice status"
            value={invoiceStatusFilter}
            onChange={(e) => setInvoiceStatusFilter(e.target.value)}
          >
            {INVOICE_STATUS_FILTERS.map((s) => (
              <option key={s.value || 'all'} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          {tab === 'customers' ? (
            <select
              className={`${fieldClass} !w-auto min-w-[180px]`}
              aria-label="Sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="patient">Patient name A–Z</option>
              <option value="-patient">Patient name Z–A</option>
              <option value="totalInvoice">Total Invoice Low–High</option>
              <option value="-totalInvoice">Total Invoice High–Low</option>
            </select>
          ) : (
            <>
              <select
                className={`${fieldClass} !w-auto min-w-[120px]`}
                aria-label="Month"
                value={filters.month}
                disabled={filters.allMonths}
                onChange={(e) => setFilter('month', e.target.value)}
              >
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    {new Date(2000, i, 1).toLocaleString('en-IN', { month: 'short' })}
                  </option>
                ))}
              </select>
              <select
                className={`${fieldClass} !w-auto min-w-[100px]`}
                aria-label="Year"
                value={filters.year}
                onChange={(e) => setFilter('year', e.target.value)}
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600">
                <input
                  type="checkbox"
                  className="rounded border-stone-300"
                  checked={filters.allMonths}
                  onChange={(e) => setFilter('allMonths', e.target.checked)}
                />
                All months
              </label>
              <select
                className={`${fieldClass} !w-auto min-w-[130px]`}
                aria-label="Mapped filter"
                value={filters.mapped}
                onChange={(e) => setFilter('mapped', e.target.value)}
              >
                <option value="">All</option>
                <option value="true">Mapped</option>
                <option value="false">Unmapped</option>
              </select>
              <select
                className={`${fieldClass} !w-auto min-w-[160px]`}
                aria-label="Sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="-amount">Amount High–Low</option>
                <option value="amount">Amount Low–High</option>
              </select>
            </>
          )}

          {tab === 'customers' && canWrite ? (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
              onClick={openAddPayment}
              disabled={!tenantSlug}
            >
              <FiPlus className="h-4 w-4" aria-hidden />
              Add Payment
            </button>
          ) : null}
          <button type="button" className={btnSecondary} onClick={clearFilters}>
            <FiX className="h-3.5 w-3.5" aria-hidden />
            Clear filters
          </button>
        </div>
      </div>

      <div className={tableWrapClass}>
        {!tenantSlug ? (
          <EmptyState bare title="No tenant selected" hint="Payments load once a tenant is selected." />
        ) : loading ? (
          <LoadingState label="Loading…" />
        ) : loadError ? (
          <ErrorState bare message={loadError} onRetry={load} />
        ) : tab === 'customers' ? (
          customerGroups.length === 0 ? (
            <EmptyState bare title="No customer invoices" hint="Invoices appear here once created." />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className={tableHeadClass}>
                  <tr>
                    <th className="w-8 px-1.5 py-2" />
                    {activeColumns.map((col) => {
                      const right = ['totalInvoice', 'totalPayment', 'balance'].includes(col.id)
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          align={right ? 'right' : 'left'}
                          className="px-2 py-2 text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                        >
                          {col.label}
                        </DraggableTh>
                      )
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {customerPage.map((g) => {
                    const open = expandedId === g.id
                    const bal = balanceLabel(g.balance)
                    return (
                      <Fragment key={g.id}>
                        <tr className="hover:bg-stone-50">
                          <td className="px-1.5 py-1.5">
                            <button
                              type="button"
                              className={`${btnGhost} !p-1`}
                              aria-expanded={open}
                              aria-label={open ? 'Collapse' : 'Expand'}
                              onClick={() => setExpandedId(open ? null : g.id)}
                            >
                              {open ? (
                                <FiChevronDown className="h-3.5 w-3.5" aria-hidden />
                              ) : (
                                <FiChevronRight className="h-3.5 w-3.5" aria-hidden />
                              )}
                            </button>
                          </td>
                          {activeColumns.map((col) => {
                            if (col.id === 'totalPayment') {
                              return (
                                <td
                                  key={col.id}
                                  className="px-2 py-1.5 text-right font-semibold text-emerald-600"
                                >
                                  {money(g.totalPayment)}
                                </td>
                              )
                            }
                            if (col.id === 'balance') {
                              return (
                                <td
                                  key={col.id}
                                  className={`px-2 py-1.5 text-right font-semibold ${bal.className}`}
                                >
                                  {bal.text}
                                </td>
                              )
                            }
                            let value = '—'
                            if (col.id === 'customer') value = g.customer
                            if (col.id === 'patient') value = g.patient
                            if (col.id === 'patientId') value = g.patientId
                            if (col.id === 'phone') value = g.phone || '—'
                            if (col.id === 'onboarded') value = shortDate(g.onboarded)
                            if (col.id === 'totalInvoice') value = money(g.totalInvoice)
                            const right = col.id === 'totalInvoice'
                            return (
                              <td
                                key={col.id}
                                className={`px-2 py-1.5 ${right ? 'text-right font-medium text-stone-800' : 'text-stone-700'}`}
                              >
                                {value}
                              </td>
                            )
                          })}
                        </tr>
                        {open ? (
                          <tr className="bg-stone-50/80">
                            <td colSpan={activeColumns.length + 1} className="px-2 py-2">
                              <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
                                <table className="min-w-[1100px] w-full text-[11px]">
                                  <thead>
                                    <tr className="text-left text-[10px] uppercase tracking-wide text-stone-500">
                                      <th className="px-2 py-1">Invoice Date</th>
                                      <th className="px-2 py-1">Invoice</th>
                                      <th className="px-2 py-1">Period Start</th>
                                      <th className="px-2 py-1">Period End</th>
                                      <th className="px-2 py-1">Booking ID</th>
                                      <th className="px-2 py-1">Service</th>
                                      <th className="px-2 py-1">Package</th>
                                      <th className="px-2 py-1">Location type</th>
                                      <th className="px-2 py-1">Venue</th>
                                      <th className="px-2 py-1">Locality</th>
                                      <th className="px-2 py-1">Status</th>
                                      <th className="px-2 py-1 text-right">Invoice Amt</th>
                                      <th className="px-2 py-1 text-right">Paid</th>
                                      <th className="px-2 py-1 text-right">Balance/Excess</th>
                                      <th className="px-2 py-1">Payment details</th>
                                      <th className="px-2 py-1">Discount/Premium</th>
                                      <th className="px-2 py-1">Payment Action</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {g.invoices.map((inv) => {
                                      const invBal = balanceLabel(invoiceBalance(inv))
                                      return (
                                        <tr key={inv.id} className="border-t border-stone-100">
                                          <td className="px-2 py-1 whitespace-nowrap">
                                            {shortDate(inv.issue_date || inv.created_at)}
                                          </td>
                                          <td className="px-2 py-1">
                                            <span className="font-semibold text-sky-700">
                                              {inv.number || inv.invoice_number || '—'}
                                            </span>
                                          </td>
                                          <td className="px-2 py-1 whitespace-nowrap">
                                            {shortDate(inv.period_start)}
                                          </td>
                                          <td className="px-2 py-1 whitespace-nowrap">
                                            {shortDate(inv.period_end)}
                                          </td>
                                          <td className="px-2 py-1">{inv.booking_order || '—'}</td>
                                          <td className="px-2 py-1">{inv.service_name || '—'}</td>
                                          <td className="px-2 py-1">{inv.package_name || '—'}</td>
                                          <td className="px-2 py-1">
                                            {inv.location_type
                                              ? String(inv.location_type).replace(/_/g, ' ')
                                              : '—'}
                                          </td>
                                          <td className="px-2 py-1">{inv.venue_name || '—'}</td>
                                          <td className="px-2 py-1">{inv.locality || '—'}</td>
                                          <td className="px-2 py-1">
                                            <span
                                              className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusChip(inv.status)}`}
                                            >
                                              {inv.status || '—'}
                                            </span>
                                          </td>
                                          <td className="px-2 py-1 text-right tabular-nums">
                                            {money(inv.total ?? inv.total_amount)}
                                          </td>
                                          <td className="px-2 py-1 text-right font-medium tabular-nums text-emerald-600">
                                            {money(inv.amount_paid ?? inv.paid_amount)}
                                          </td>
                                          <td
                                            className={`px-2 py-1 text-right font-semibold tabular-nums ${invBal.className}`}
                                          >
                                            {invBal.text}
                                          </td>
                                          <td className="px-2 py-1">{renderPaymentLines(inv)}</td>
                                          <td className="px-2 py-1">
                                            <div className="flex flex-col gap-0.5">
                                              <span className="whitespace-nowrap text-stone-600">
                                                {money(inv.discount)} / {money(inv.premium)}
                                              </span>
                                              {canWrite ? (
                                                <button
                                                  type="button"
                                                  className="text-left text-[10px] font-semibold text-indigo-700 hover:underline"
                                                  onClick={() => openModify(inv)}
                                                >
                                                  Modify
                                                </button>
                                              ) : null}
                                            </div>
                                          </td>
                                          <td className="px-2 py-1 whitespace-nowrap">
                                            <div className="inline-flex items-center gap-1">
                                              {canWrite ? (
                                                <button
                                                  type="button"
                                                  className="rounded-md bg-sky-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-sky-700"
                                                  onClick={() => openUpdatePayment(inv)}
                                                >
                                                  Update Payment
                                                </button>
                                              ) : null}
                                              <button
                                                type="button"
                                                className={btnGhost}
                                                disabled={!inv.id || isVoidInvoiceStatus(inv.status)}
                                                aria-label={`Send ${inv.number || inv.invoice_number || 'invoice'} on WhatsApp`}
                                                title={
                                                  isVoidInvoiceStatus(inv.status)
                                                    ? 'Voided invoices cannot be sent on WhatsApp'
                                                    : 'Send invoice on WhatsApp'
                                                }
                                                onClick={() => openInvoiceWhatsApp(inv)}
                                              >
                                                <FaWhatsapp className="h-4 w-4 text-emerald-600" aria-hidden />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      )
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : monthlyRows.length === 0 ? (
          <EmptyState bare title="No payments found" hint="Try another month or clear filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className={tableHeadClass}>
                <tr>
                  {activeColumns.map((col) => {
                    const right = ['amount', 'invoice_total', 'remaining'].includes(col.id)
                    return (
                      <DraggableTh
                        key={col.id}
                        id={col.id}
                        onReorder={moveColumn}
                        align={right ? 'right' : 'left'}
                        className="px-2 py-2 text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                      >
                        {col.label}
                      </DraggableTh>
                    )
                  })}
                  {canWrite ? (
                    <th className="px-2 py-2 text-right text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                      Actions
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {monthlyPage.map((row) => (
                  <tr key={row.id} className="hover:bg-stone-50">
                    {activeColumns.map((col) => {
                      const right = ['amount', 'invoice_total', 'remaining'].includes(col.id)
                      let value = '—'
                      switch (col.id) {
                        case 'patient_name':
                          value = row.patient_name || '—'
                          break
                        case 'patient_phone':
                          value = row.patient_phone || '—'
                          break
                        case 'amount':
                          value = money(row.amount, row.currency)
                          break
                        case 'invoice_status':
                          value = row.invoice_status ? (
                            <span
                              className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusChip(row.invoice_status)}`}
                            >
                              {row.invoice_status}
                            </span>
                          ) : (
                            '—'
                          )
                          break
                        case 'invoice_total':
                          value = money(row.invoice_total)
                          break
                        case 'remaining':
                          value = money(row.remaining_amount)
                          break
                        case 'method':
                          value = row.method ? row.method.replace(/_/g, ' ') : '—'
                          break
                        case 'paid_at':
                          value = shortDate(row.paid_at)
                          break
                        case 'reference':
                          value = row.reference || '—'
                          break
                        case 'is_mapped':
                          value = row.is_mapped ? 'Yes' : 'No'
                          break
                        case 'invoice':
                          value = row.invoice_number || row.invoice || '—'
                          break
                        case 'patient':
                          value = row.patient || row.patient_name || '—'
                          break
                        case 'created_at':
                          value = shortDate(row.created_at)
                          break
                        case 'updated_at':
                          value = shortDate(row.updated_at)
                          break
                        case 'mapping_meta':
                          value =
                            typeof row.mapping_meta === 'object'
                              ? JSON.stringify(row.mapping_meta)
                              : row.mapping_meta || '—'
                          break
                        case 'mapping_status':
                          value = row.mapping_status
                            ? row.mapping_status.replace(/_/g, ' ')
                            : '—'
                          break
                        default:
                          value = row[col.id] ?? '—'
                      }
                      return (
                        <td
                          key={col.id}
                          className={`px-2 py-1.5 text-stone-600 ${right ? 'text-right font-medium tabular-nums' : 'whitespace-nowrap'}`}
                        >
                          {value}
                        </td>
                      )
                    })}
                    {canWrite ? (
                      <td className="px-2 py-1.5">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            className={`${btnGhost} !p-1`}
                            onClick={() => openEditPayment(row)}
                            aria-label="Edit payment"
                          >
                            <FiEdit2 className="h-3.5 w-3.5" aria-hidden />
                          </button>
                          <button
                            type="button"
                            className={`${btnGhost} !p-1 text-rose-600 hover:bg-rose-50`}
                            onClick={() => setDeleteTarget(row)}
                            aria-label="Delete payment"
                          >
                            <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {tenantSlug &&
      ((tab === 'customers' && customerGroups.length > 0) ||
        (tab === 'monthly' && (listCount > 0 || monthlyRows.length > 0))) ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-stone-500">
            {tab === 'customers'
              ? `Page ${page} of ${customerTotalPages} · ${listCount || 0} invoices`
              : `Page ${page} of ${monthlyTotalPages} · ${listCount || monthlyRows.length} payments`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={btnSecondary}
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={
                loading ||
                (tab === 'customers' ? page >= customerTotalPages : page >= monthlyTotalPages)
              }
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}

      {/* Update / Add / Edit payment */}
      <Modal
        open={Boolean(payModal)}
        title={
          payModal === 'update'
            ? 'Pay invoice'
            : payModal === 'edit'
              ? 'Edit payment'
              : 'Add Payment'
        }
        onClose={() => setPayModal(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={() => setPayModal(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="tenant-payment-form"
              className={btnPrimary}
              disabled={saving}
            >
              {saving
                ? 'Saving…'
                : payModal === 'edit'
                  ? 'Save'
                  : 'Submit payment'}
            </button>
          </div>
        }
      >
        <form
          id="tenant-payment-form"
          className={`grid gap-3 ${payModal === 'update' ? '' : 'sm:grid-cols-2'}`}
          onSubmit={handleSavePayment}
        >
          {payModal === 'update' && payTargetInvoice ? (
            <p className="text-sm text-stone-600">
              Invoice:{' '}
              <span className="font-semibold text-ink">{payTargetInvoice.number}</span>
              {' · '}
              Balance:{' '}
              <span
                className={
                  invoiceBalance(payTargetInvoice) > 0
                    ? 'font-semibold text-rose-600'
                    : 'font-semibold text-ink'
                }
              >
                {money(invoiceBalance(payTargetInvoice))}
              </span>
            </p>
          ) : null}
          {payModal === 'add' ? (
            <Field id="tp-patient" label="Patient (optional)">
              <RefSelect
                id="tp-patient"
                value={form.patient}
                onChange={(v) => set('patient', v)}
                rows={refs.patients}
                placeholder="Select patient (optional)…"
              />
            </Field>
          ) : null}
          <Field
            id="tp-paid-date"
            label={payModal === 'update' ? 'Paid date (IST)' : 'Paid date'}
            required
          >
            <input
              id="tp-paid-date"
              type="date"
              className={fieldClass}
              value={form.paid_date}
              onChange={(e) => set('paid_date', e.target.value)}
              required
            />
          </Field>
          <Field id="tp-amount" label="Amount (₹)" required>
            <input
              id="tp-amount"
              type="number"
              min="0"
              step="0.01"
              className={fieldClass}
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              required
            />
          </Field>
          <Field id="tp-method" label="Method" required>
            <select
              id="tp-method"
              className={fieldClass}
              value={form.method}
              onChange={(e) => set('method', e.target.value)}
            >
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m === 'CASH' ? 'Cash' : m.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Field>
          {payModal === 'update' || payModal === 'add' || payModal === 'edit' ? (
            <Field id="tp-reference" label="Reference">
              <input
                id="tp-reference"
                className={fieldClass}
                placeholder="e.g. UPI123, cheque number"
                value={form.reference}
                onChange={(e) => set('reference', e.target.value)}
              />
            </Field>
          ) : null}
          {payModal !== 'update' ? (
            <Field id="tp-paid-time" label="Paid time">
              <div className="flex gap-2">
                <input
                  id="tp-paid-time"
                  type="text"
                  inputMode="numeric"
                  placeholder="12:00"
                  className={fieldClass}
                  value={form.paid_time}
                  onChange={(e) => set('paid_time', e.target.value)}
                />
                <select
                  className={`${fieldClass} !w-24`}
                  aria-label="AM/PM"
                  value={form.paid_ampm}
                  onChange={(e) => set('paid_ampm', e.target.value)}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
              </div>
            </Field>
          ) : null}
          {payModal === 'edit' ? (
            <Field id="tp-verified" label="Verified">
              <select
                id="tp-verified"
                className={fieldClass}
                value={form.is_verified ? 'yes' : 'no'}
                onChange={(e) => set('is_verified', e.target.value === 'yes')}
              >
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </Field>
          ) : null}
        </form>
      </Modal>

      {/* Modify discount / premium — API later */}
      <Modal
        open={modifyOpen}
        title="Adjust discount & premium"
        onClose={() => setModifyOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={() => setModifyOpen(false)}>
              Close
            </button>
            <button
              type="submit"
              form="modify-invoice-form"
              className={btnPrimary}
              disabled={modifyLoading}
            >
              {modifyLoading ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        }
      >
        <form id="modify-invoice-form" className="space-y-3" onSubmit={handleModifySave}>
          {modifyTarget ? (
            <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-700">
              <p className="font-semibold text-ink">{modifyTarget.number || 'Invoice'}</p>
              <p className="mt-1 text-xs text-stone-500">
                Amount {money(modifyTarget.total)} · Already discounted{' '}
                {money(modifyTarget.discount)} · Premium{' '}
                {Number(modifyTarget.premium) > 0
                  ? money(modifyTarget.premium)
                  : 'Not applied'}
              </p>
            </div>
          ) : null}
          <Field id="mi-discount" label="Discount (₹)">
            <input
              id="mi-discount"
              type="number"
              min="0"
              step="0.01"
              className={fieldClass}
              value={modifyForm.discount_amount}
              onChange={(e) =>
                setModifyForm((f) => ({ ...f, discount_amount: e.target.value }))
              }
            />
          </Field>
          <Field id="mi-premium" label="Premium (₹)">
            <input
              id="mi-premium"
              type="number"
              min="0"
              step="0.01"
              className={fieldClass}
              value={modifyForm.premium_amount}
              onChange={(e) =>
                setModifyForm((f) => ({ ...f, premium_amount: e.target.value }))
              }
            />
          </Field>
          <Field id="mi-issued" label="Issued date">
            <input
              id="mi-issued"
              type="date"
              className={fieldClass}
              value={modifyForm.issued_date}
              onChange={(e) => setModifyForm((f) => ({ ...f, issued_date: e.target.value }))}
            />
          </Field>
          <p className="text-xs text-stone-500">
            You can update discount, premium, and issued date for this invoice. Leave a field
            blank to keep it unchanged.
          </p>
        </form>
      </Modal>

      {/* Payment details */}
      <Modal
        open={detailsOpen}
        title={`Payments · ${detailsInvoice?.number || ''}`}
        onClose={() => {
          setDetailsOpen(false)
          setMenuPayId('')
        }}
        wide
      >
        {!detailsInvoice?.payments?.length ? (
          <EmptyState bare title="No payments" hint="No payment lines on this invoice." />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-2 py-1.5 text-[10px] uppercase tracking-wide">Date</th>
                  <th className="px-2 py-1.5 text-[10px] uppercase tracking-wide">Method</th>
                  <th className="px-2 py-1.5 text-right text-[10px] uppercase tracking-wide">
                    Amount
                  </th>
                  <th className="px-2 py-1.5 text-[10px] uppercase tracking-wide">Verified</th>
                  <th className="px-2 py-1.5 text-[10px] uppercase tracking-wide">Reference</th>
                  {canWrite ? (
                    <th className="px-2 py-1.5 text-right text-[10px] uppercase tracking-wide">
                      Actions
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {(detailsInvoice.payments || []).map((p) => (
                  <tr key={p.id}>
                    <td className="px-2 py-1.5">{shortDate(p.paid_date || p.paid_at)}</td>
                    <td className="px-2 py-1.5">{p.method || '—'}</td>
                    <td className="px-2 py-1.5 text-right font-medium tabular-nums">
                      {money(p.amount)}
                    </td>
                    <td className="px-2 py-1.5">
                      {p.is_verified ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <FiCheckCircle className="h-3 w-3" aria-hidden /> Yes
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-stone-500">
                          <FiXCircle className="h-3 w-3" aria-hidden /> No
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">{p.reference || '—'}</td>
                    {canWrite ? (
                      <td className="relative px-2 py-1.5 text-right">
                        <button
                          type="button"
                          className={`${btnGhost} !p-1`}
                          aria-label="Payment actions"
                          onClick={() =>
                            setMenuPayId(menuPayId === String(p.id) ? '' : String(p.id))
                          }
                        >
                          <FiMoreVertical className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        {menuPayId === String(p.id) ? (
                          <div className="absolute right-2 z-10 mt-1 w-28 rounded-lg border border-stone-200 bg-white py-1 shadow-lg">
                            <button
                              type="button"
                              className="block w-full px-2.5 py-1 text-left text-xs hover:bg-stone-50"
                              onClick={() => openEditPayment(normalizePayFromNested(p))}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="block w-full px-2.5 py-1 text-left text-xs text-rose-600 hover:bg-rose-50"
                              onClick={() => {
                                setMenuPayId('')
                                setDeleteTarget(normalizePayFromNested(p))
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete payment?"
        message="This payment record will be permanently removed."
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />

      <SendWhatsAppInvoiceModal
        open={Boolean(whatsappTarget)}
        tenantSlug={tenantSlug}
        invoiceLabel={whatsappTarget?.label}
        initialPhone={whatsappTarget?.phone || ''}
        patientId={whatsappTarget?.patientId || ''}
        prepare={whatsappTarget?.prepare}
        send={({ phone, file }) =>
          sendBillingInvoiceWhatsApp(tenantSlug, whatsappTarget.id, { phone, file })
        }
        onClose={() => setWhatsappTarget(null)}
        onSent={(result, phone) => {
          const number = result?.invoice_number || whatsappTarget?.label || 'Invoice'
          setWhatsappTarget(null)
          setStatus({
            type: 'success',
            message: `${number} sent on WhatsApp to ${result?.phone || phone}.`,
          })
        }}
      />
    </div>
  )
}

const normalizePayFromNested = (p = {}) => ({
  id: String(p.id ?? ''),
  invoice: p.invoice,
  patient: p.patient,
  amount: p.amount,
  method: p.method,
  reference: p.reference || '',
  paid_at: p.paid_date || p.paid_at || '',
  is_verified: Boolean(p.is_verified),
})

export default TenantPaymentsPage
