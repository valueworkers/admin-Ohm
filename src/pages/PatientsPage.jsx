import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FiDownload,
  FiEdit2,
  FiExternalLink,
  FiFileText,
  FiPlus,
  FiTrash2,
  FiZoomIn,
} from 'react-icons/fi'
import {
  BLOOD_GROUPS,
  GENDERS,
  createPatient,
  fetchPatients,
  patientFullName,
  replacePatient,
  softDeletePatient,
} from '../api/patients'
import {
  createPatientDocument,
  deletePatientDocument,
  fetchPatientDocuments,
} from '../api/patientDocuments'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ColumnChooser from '../components/ui/ColumnChooser'
import DraggableTh from '../components/ui/DraggableTh'
import HeaderFilter, { useHeaderFilterOutsideClose } from '../components/ui/HeaderFilter'
import Modal from '../components/ui/Modal'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { useColumnOrder } from '../hooks/useColumnOrder'
import { useColumnVisibility } from '../hooks/useColumnVisibility'
import { apiErrorMessage } from '../utils/errors'
import { resolveCatalogTenantSlug, resolveRolesTenantSlug } from '../utils/tenantHeader'
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../utils/ui'

const EMPTY = {
  first_name: '',
  last_name: '',
  full_name: '',
  email: '',
  phone: '',
  address: '',
  age: '',
  emergency_contact: '',
  emergency_phone: '',
  emergency_contact_2: '',
  emergency_phone_2: '',
  medical_conditions: '',
  allergies: '',
  present_health_condition: '',
  gender: 'male',
  blood_group: 'O+',
  preferred_language: 'English',
  education_qualifications: '',
  earlier_occupation: '',
  year_of_retirement: '',
  affiliate: '',
  source: '',
  referred_by: '',
  is_probono: false,
  is_registration_fees_paid: false,
}

const EMPTY_DOC = { title: '', remarks: '', files: [] }

const fileUrl = (file) => {
  if (typeof file === 'string') return file.trim()
  return String(
    file?.url || file?.file || file?.image || file?.file_url || file?.download_url || '',
  ).trim()
}

const fileNameOf = (file) => {
  if (typeof file === 'string') {
    const part = file.split('?')[0].split('/').pop()
    return part || 'File'
  }
  return String(file?.name || file?.filename || file?.original_name || 'File').trim() || 'File'
}

const isImageFile = (file) => {
  if (typeof file === 'string') return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file)
  const mime = String(file?.content_type || file?.mime_type || file?.type || '').toLowerCase()
  if (mime.startsWith('image/')) return true
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(fileUrl(file) || fileNameOf(file))
}

const primaryFile = (doc) => (Array.isArray(doc?.files) && doc.files[0] ? doc.files[0] : null)

const openUrl = (url) => {
  if (!url) return
  window.open(url, '_blank', 'noopener,noreferrer')
}

const downloadUrl = (url, name = 'document') => {
  if (!url) return
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

const NAME_SORT_OPTIONS = [
  { value: 'first_name', label: 'Full Name A–Z' },
  { value: '-first_name', label: 'Full Name Z–A' },
]
const ID_SORT_OPTIONS = [
  { value: 'patient_id', label: 'Patient Id Low–High' },
  { value: '-patient_id', label: 'Patient Id High–Low' },
]
const REG_SORT_OPTIONS = [
  { value: '-registration_date', label: 'Registration Date Newest' },
  { value: 'registration_date', label: 'Registration Date Oldest' },
]
const DOCS_SORT_OPTIONS = [
  { value: 'documents_count', label: 'EMR Count · Lowest' },
  { value: '-documents_count', label: 'EMR Count · Highest' },
]

const LOCATION_TYPES = [
  { value: 'CLIENT_SIDE', label: 'Client Side' },
  { value: 'IN_HOUSE', label: 'In House' },
  { value: 'OPD', label: 'OPD' },
]

const PATIENT_COLUMNS = [
  { id: 'full_name', label: 'Full Name', defaultOn: true },
  { id: 'patient_id', label: 'Patient Id', defaultOn: true },
  { id: 'location_type', label: 'Location Type', defaultOn: true },
  { id: 'locality', label: 'Locality', defaultOn: true },
  { id: 'documents_count', label: 'EMR Count', defaultOn: true },
  { id: 'email', label: 'Email', defaultOn: true },
  { id: 'phone', label: 'Phone', defaultOn: true },
  { id: 'address', label: 'Address', defaultOn: true },
  { id: 'age', label: 'Age', defaultOn: true },
  { id: 'emergency_contact', label: 'Emergency Contact', defaultOn: true },
  { id: 'emergency_phone', label: 'Emergency Phone', defaultOn: true },
  { id: 'gender', label: 'Gender', defaultOn: true },
  { id: 'affiliate', label: 'Affiliate', defaultOn: true },
  { id: 'source', label: 'Source', defaultOn: true },
  { id: 'referred_by', label: 'Referred By', defaultOn: true },
  { id: 'is_probono', label: 'Is Probono', defaultOn: true },
  { id: 'is_active', label: 'Is Active', defaultOn: true },
  { id: 'registration_date', label: 'Registration Date', defaultOn: true },
  { id: 'first_name', label: 'First name', defaultOn: false },
  { id: 'last_name', label: 'Last name', defaultOn: false },
  { id: 'blood_group', label: 'Blood group', defaultOn: false },
  { id: 'preferred_language', label: 'Language', defaultOn: false },
  { id: 'emergency_contact_2', label: 'Emergency contact 2', defaultOn: false },
  { id: 'emergency_phone_2', label: 'Emergency phone 2', defaultOn: false },
  { id: 'medical_conditions', label: 'Medical conditions', defaultOn: false },
  { id: 'allergies', label: 'Allergies', defaultOn: false },
  { id: 'present_health_condition', label: 'Present health', defaultOn: false },
  { id: 'education_qualifications', label: 'Education', defaultOn: false },
  { id: 'earlier_occupation', label: 'Earlier occupation', defaultOn: false },
  { id: 'year_of_retirement', label: 'Retirement year', defaultOn: false },
  { id: 'is_registration_fees_paid', label: 'Reg. fees', defaultOn: false },
  { id: 'is_deleted', label: 'Deleted', defaultOn: false },
  { id: 'updated_at', label: 'Updated', defaultOn: false },
  { id: 'registered_by', label: 'Registered by', defaultOn: false },
]

const PATIENT_COLUMN_IDS = PATIENT_COLUMNS.map((c) => c.id)
const DEFAULT_VISIBLE = PATIENT_COLUMNS.filter((c) => c.defaultOn).map((c) => c.id)

const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim())

const shortDate = (v) => {
  if (!v) return '—'
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

const shortDateTime = (v) => {
  if (!v) return '—'
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 16)
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const yesNoChip = (on, yes = 'Yes', no = 'No', yesClass = 'bg-brand-50 text-brand-800') => (
  <span
    className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
      on ? yesClass : 'bg-stone-100 text-stone-600'
    }`}
  >
    {on ? yes : no}
  </span>
)

const cellText = (v, { key, capitalize = false, mono = false, clamp = false } = {}) => {
  const text = v == null || v === '' ? '—' : String(v)
  return (
    <td
      key={key}
      className={`px-3 py-3 text-stone-600 ${mono ? 'font-mono text-xs' : ''} ${
        capitalize ? 'capitalize' : ''
      } ${clamp ? 'max-w-[14rem] truncate' : 'whitespace-nowrap'}`}
      title={clamp && text !== '—' ? text : undefined}
    >
      {capitalize && text !== '—' ? text.replace(/-/g, ' ') : text}
    </td>
  )
}

const renderPatientCell = (colId, row) => {
  switch (colId) {
    case 'patient_id':
      return cellText(row.patient_id || row.id, { key: colId, mono: true })
    case 'full_name':
      return (
        <td key={colId} className="whitespace-nowrap px-3 py-3 font-semibold text-stone-900">
          {patientFullName(row)}
        </td>
      )
    case 'first_name':
    case 'last_name':
    case 'email':
    case 'phone':
    case 'preferred_language':
    case 'emergency_contact':
    case 'emergency_phone':
    case 'emergency_contact_2':
    case 'emergency_phone_2':
    case 'education_qualifications':
    case 'earlier_occupation':
    case 'affiliate':
    case 'source':
    case 'referred_by':
    case 'blood_group':
      return cellText(row[colId], { key: colId })
    case 'address':
    case 'medical_conditions':
    case 'allergies':
    case 'present_health_condition':
      return cellText(row[colId], { key: colId, clamp: true })
    case 'age':
    case 'year_of_retirement':
      return cellText(row[colId] ?? '—', { key: colId })
    case 'gender':
      return cellText(row.gender, { key: colId, capitalize: true })
    case 'is_probono':
      return (
        <td key={colId} className="px-3 py-3">
          {yesNoChip(row.is_probono)}
        </td>
      )
    case 'is_registration_fees_paid':
    case 'documents_count':
      return cellText(row.documents_count ?? 0, { key: colId })
      return (
        <td key={colId} className="px-3 py-3">
          {yesNoChip(row.is_registration_fees_paid, 'Paid', 'Unpaid', 'bg-emerald-50 text-emerald-800')}
        </td>
      )
    case 'is_active':
      return (
        <td key={colId} className="px-3 py-3">
          {yesNoChip(row.is_active, 'Active', 'Inactive', 'bg-emerald-50 text-emerald-800')}
        </td>
      )
    case 'is_deleted':
      return (
        <td key={colId} className="px-3 py-3">
          {yesNoChip(row.is_deleted, 'Yes', 'No', 'bg-rose-50 text-rose-700')}
        </td>
      )
    case 'registration_date':
      return cellText(shortDate(row.registration_date), { key: colId })
    case 'updated_at':
      return cellText(shortDateTime(row.updated_at), { key: colId })
    case 'registered_by':
      return cellText(
        row.registered_by == null
          ? '—'
          : typeof row.registered_by === 'object'
            ? row.registered_by.name ||
              row.registered_by.email ||
              row.registered_by.id ||
              '—'
            : row.registered_by,
        { key: colId },
      )
    default:
      return cellText(row[colId], { key: colId })
  }
}

const formFromRow = (row = {}) => ({
  first_name: row.first_name || '',
  last_name: row.last_name || '',
  full_name: row.full_name || '',
  email: row.email || '',
  phone: row.phone || '',
  address: row.address || '',
  age: row.age != null ? String(row.age) : '',
  emergency_contact: row.emergency_contact || '',
  emergency_phone: row.emergency_phone || '',
  emergency_contact_2: row.emergency_contact_2 || '',
  emergency_phone_2: row.emergency_phone_2 || '',
  medical_conditions: row.medical_conditions || '',
  allergies: row.allergies || '',
  present_health_condition: row.present_health_condition || '',
  gender: row.gender || 'male',
  blood_group: row.blood_group || 'O+',
  preferred_language: row.preferred_language || 'English',
  education_qualifications: row.education_qualifications || '',
  earlier_occupation: row.earlier_occupation || '',
  year_of_retirement: row.year_of_retirement != null ? String(row.year_of_retirement) : '',
  affiliate: row.affiliate || '',
  source: row.source || '',
  referred_by: row.referred_by || '',
  is_probono: Boolean(row.is_probono),
  is_registration_fees_paid: Boolean(row.is_registration_fees_paid),
})

const PatientsPage = ({ canWrite: canWriteProp, eyebrow } = {}) => {
  const access = useAccess()
  const canWrite = canWriteProp ?? access.canWrite
  const tenantSlug =
    resolveCatalogTenantSlug(access.tenant) ||
    (!access.isSuperAdmin ? resolveRolesTenantSlug() : '')

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [genderFilter, setGenderFilter] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [probonoFilter, setProbonoFilter] = useState('')
  const [bloodFilter, setBloodFilter] = useState('')
  const [feesFilter, setFeesFilter] = useState('')
  const [locationTypeFilter, setLocationTypeFilter] = useState('')
  const [localityFilter, setLocalityFilter] = useState('')
  const [sortBy, setSortBy] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [count, setCount] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [hasPrevious, setHasPrevious] = useState(false)
  const [status, setStatus] = useState({ type: '', message: '' })

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const [docsPatient, setDocsPatient] = useState(null)
  const [docs, setDocs] = useState([])
  const [docsLoading, setDocsLoading] = useState(false)
  const [docForm, setDocForm] = useState(EMPTY_DOC)
  const [docSaving, setDocSaving] = useState(false)
  const [docDeleteTarget, setDocDeleteTarget] = useState(null)
  const [docDeleting, setDocDeleting] = useState(false)
  const [docPreview, setDocPreview] = useState(null)
  const docFileRef = useRef(null)

  const { columnOrder, moveColumn } = useColumnOrder(
    'sc_ops_customers_col_order_v3',
    PATIENT_COLUMN_IDS,
  )
  const { visibleIds, toggleColumn, showAll, showDefault } = useColumnVisibility(
    'sc_ops_customers_visible_cols_v3',
    PATIENT_COLUMN_IDS,
    DEFAULT_VISIBLE,
  )
  const [selectedIds, setSelectedIds] = useState([])
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [openHeaderFilter, setOpenHeaderFilter] = useState(null)
  const headerFilterRef = useRef(null)
  useHeaderFilterOutsideClose(openHeaderFilter, setOpenHeaderFilter, headerFilterRef)
  const visibleColumns = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleIds.includes(id))
        .map((id) => PATIENT_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleIds],
  )

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const totalPages = Math.max(1, Math.ceil((count || 0) / pageSize) || 1)

  const load = useCallback(async () => {
    if (!tenantSlug) {
      setRows([])
      setCount(0)
      setHasNext(false)
      setHasPrevious(false)
      setLoadError('')
      return
    }
    setLoading(true)
    setLoadError('')
    try {
      const data = await fetchPatients(tenantSlug, {
        search: search || undefined,
        gender: genderFilter || undefined,
        isActive: activeFilter === '' ? undefined : activeFilter,
        isProbono: probonoFilter === '' ? undefined : probonoFilter,
        bloodGroup: bloodFilter || undefined,
        isRegistrationFeesPaid: feesFilter === '' ? undefined : feesFilter,
        locationType: locationTypeFilter || undefined,
        locality: localityFilter || undefined,
        ordering: sortBy || undefined,
        page,
        pageSize,
      })
      setRows(data.results)
      setCount(Number(data.count) || data.results.length)
      setHasNext(Boolean(data.next))
      setHasPrevious(Boolean(data.previous) || page > 1)
    } catch (err) {
      setRows([])
      setCount(0)
      setHasNext(false)
      setHasPrevious(false)
      setLoadError(apiErrorMessage(err, 'Could not load patients.'))
    } finally {
      setLoading(false)
    }
  }, [
    tenantSlug,
    search,
    genderFilter,
    activeFilter,
    probonoFilter,
    bloodFilter,
    feesFilter,
    locationTypeFilter,
    localityFilter,
    sortBy,
    page,
    pageSize,
  ])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    setSelectedIds([])
  }, [page, search, genderFilter, activeFilter, locationTypeFilter, localityFilter, sortBy, pageSize])

  const localityOptions = useMemo(() => {
    const set = new Set([
      'Malleshwaram',
      'Hegde Nagar',
      ...rows.map((r) => String(r.locality || '').trim()).filter(Boolean),
    ])
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [rows])

  const filtering = Boolean(
    search ||
      genderFilter ||
      activeFilter ||
      probonoFilter ||
      bloodFilter ||
      feesFilter ||
      locationTypeFilter ||
      localityFilter,
  )

  const applySearch = () => {
    setPage(1)
    setSearch(searchInput.trim())
  }

  const clearFilters = () => {
    setSearchInput('')
    setSearch('')
    setGenderFilter('')
    setActiveFilter('')
    setProbonoFilter('')
    setBloodFilter('')
    setFeesFilter('')
    setLocationTypeFilter('')
    setLocalityFilter('')
    setSortBy('')
    setPage(1)
    setOpenHeaderFilter(null)
  }

  const toggleSelect = (id) => {
    const key = String(id)
    setSelectedIds((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]))
  }

  const toggleSelectAll = () => {
    if (selectedIds.length === rows.length) setSelectedIds([])
    else setSelectedIds(rows.map((r) => String(r.id)))
  }

  const clearSelection = () => setSelectedIds([])

  const handleBulkDelete = async () => {
    if (!tenantSlug || !selectedIds.length) return
    setBulkDeleting(true)
    try {
      for (const id of selectedIds) {
        await softDeletePatient(tenantSlug, id)
      }
      setStatus({
        type: 'success',
        message: `Removed ${selectedIds.length} patient${selectedIds.length === 1 ? '' : 's'}.`,
      })
      setBulkDeleteOpen(false)
      setSelectedIds([])
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not remove selected patients.') })
    } finally {
      setBulkDeleting(false)
    }
  }

  const exportValue = (colId, row) => {
    switch (colId) {
      case 'full_name':
        return patientFullName(row)
      case 'patient_id':
        return row.patient_id || row.id
      case 'location_type':
        return row.location_type ? String(row.location_type).replace(/_/g, ' ') : ''
      case 'is_probono':
      case 'is_registration_fees_paid':
      case 'is_active':
      case 'is_deleted':
        return row[colId] ? 'Yes' : 'No'
      case 'registration_date':
        return shortDate(row.registration_date)
      case 'updated_at':
        return shortDateTime(row.updated_at)
      default:
        return row[colId] ?? ''
    }
  }

  const downloadCsv = () => {
    const cols = visibleColumns
    const header = cols.map((c) => c.label)
    const lines = [
      header.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(','),
      ...rows.map((row) =>
        cols
          .map((c) => `"${String(exportValue(c.id, row) ?? '').replace(/"/g, '""')}"`)
          .join(','),
      ),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `customers-${tenantSlug || 'export'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const exportPdf = () => {
    const cols = visibleColumns
    const w = window.open('', '_blank', 'noopener,noreferrer,width=1024,height=768')
    if (!w) {
      setStatus({ type: 'error', message: 'Allow pop-ups to export PDF.' })
      return
    }
    const head = cols.map((c) => `<th>${c.label}</th>`).join('')
    const body = rows
      .map(
        (row) =>
          `<tr>${cols.map((c) => `<td>${String(exportValue(c.id, row) || '—')}</td>`).join('')}</tr>`,
      )
      .join('')
    w.document.write(`<!doctype html><html><head><title>Customer Master</title>
      <style>
        body{font-family:Segoe UI,system-ui,sans-serif;padding:24px;color:#1e1e2c}
        h1{font-size:18px;margin:0 0 12px}
        table{border-collapse:collapse;width:100%;font-size:11px}
        th,td{border:1px solid #e7e5e4;padding:6px 8px;text-align:left}
        th{background:#f5f5f4}
      </style></head><body>
      <h1>Customer Master${tenantSlug ? ` · ${tenantSlug}` : ''}</h1>
      <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
      </body></html>`)
    w.document.close()
    w.focus()
    w.print()
  }

  const loadDocs = useCallback(
    async (patientId) => {
      if (!tenantSlug || !patientId) {
        setDocs([])
        return
      }
      setDocsLoading(true)
      try {
        const { results } = await fetchPatientDocuments(tenantSlug, { patient: patientId })
        setDocs(results)
        setRows((prev) =>
          prev.map((r) =>
            String(r.id) === String(patientId)
              ? { ...r, documents_count: results.length }
              : r,
          ),
        )
      } catch {
        setDocs([])
      } finally {
        setDocsLoading(false)
      }
    },
    [tenantSlug],
  )

  const closeModal = () => {
    setModalOpen(false)
    setEditing(null)
  }

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY)
    setModalOpen(true)
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm(formFromRow(row))
    setModalOpen(true)
  }

  const openDocs = async (row) => {
    setDocsPatient(row)
    setDocForm(EMPTY_DOC)
    await loadDocs(row.id)
  }

  const closeDocs = () => {
    setDocsPatient(null)
    setDocs([])
    setDocForm(EMPTY_DOC)
  }

  const validate = () => {
    if (!form.first_name.trim()) return 'First name is required.'
    if (!form.last_name.trim()) return 'Last name is required.'
    if (!form.email.trim() || !isEmail(form.email)) return 'Valid email is required.'
    if (!form.phone.trim()) return 'Phone is required.'
    if (!form.address.trim()) return 'Address is required.'
    if (form.age === '' || Number(form.age) < 0 || Number.isNaN(Number(form.age))) {
      return 'Enter a valid age.'
    }
    if (!form.emergency_contact.trim()) return 'Emergency contact is required.'
    if (!form.emergency_phone.trim()) return 'Emergency phone is required.'
    if (!form.gender) return 'Gender is required.'
    if (!form.blood_group) return 'Blood group is required.'
    if (!form.preferred_language.trim()) return 'Preferred language is required.'
    if (
      form.year_of_retirement !== '' &&
      (Number.isNaN(Number(form.year_of_retirement)) ||
        Number(form.year_of_retirement) < 1900 ||
        Number(form.year_of_retirement) > 2100)
    ) {
      return 'Enter a valid year of retirement.'
    }
    return ''
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (!tenantSlug) return
    const message = validate()
    if (message) {
      setStatus({ type: 'error', message })
      return
    }
    setSaving(true)
    try {
      if (editing) await replacePatient(tenantSlug, editing.id, form)
      else await createPatient(tenantSlug, form)
      setStatus({
        type: 'success',
        message: editing ? 'Patient updated.' : 'Patient created.',
      })
      closeModal()
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not save patient.') })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!tenantSlug || !deleteTarget) return
    setDeleting(true)
    try {
      await softDeletePatient(tenantSlug, deleteTarget.id)
      setStatus({ type: 'success', message: 'Patient removed.' })
      setDeleteTarget(null)
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not remove patient.') })
    } finally {
      setDeleting(false)
    }
  }

  const handleUploadDoc = async (e) => {
    e.preventDefault()
    if (!tenantSlug || !docsPatient) return
    if (!docForm.title.trim() || !docForm.remarks.trim() || !docForm.files?.length) {
      setStatus({ type: 'error', message: 'Title, remarks, and at least one file are required.' })
      return
    }
    setDocSaving(true)
    try {
      await createPatientDocument(tenantSlug, {
        patient: docsPatient.id,
        title: docForm.title,
        remarks: docForm.remarks,
        files: docForm.files,
      })
      setDocForm(EMPTY_DOC)
      if (docFileRef.current) docFileRef.current.value = ''
      setStatus({ type: 'success', message: 'Document uploaded.' })
      await loadDocs(docsPatient.id)
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not upload document.') })
    } finally {
      setDocSaving(false)
    }
  }

  const handleDeleteDoc = async () => {
    if (!tenantSlug || !docDeleteTarget || !docsPatient) return
    setDocDeleting(true)
    try {
      await deletePatientDocument(tenantSlug, docDeleteTarget.id)
      setStatus({ type: 'success', message: 'Document deleted.' })
      setDocDeleteTarget(null)
      await loadDocs(docsPatient.id)
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete document.') })
    } finally {
      setDocDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={eyebrow || access.tenant?.name || 'Organization'}
        title="Customer Master"
        description="Patients from Billing APIs for this tenant."
        actions={
          canWrite ? (
            <button
              type="button"
              className={btnPrimary}
              onClick={openCreate}
              disabled={!tenantSlug}
            >
              <FiPlus className="h-4 w-4" aria-hidden />
              Add patient
            </button>
          ) : (
            <span className="rounded-lg bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600">
              Read only
            </span>
          )
        }
      />

      {!tenantSlug ? (
        <StatusBanner
          type="warning"
          message="Select or activate a tenant first."
        />
      ) : null}
      {status.message ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-3 shadow-sm md:p-4">
        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto">
          <input
            type="search"
            className={`${fieldClass} !w-[220px] shrink-0 sm:!w-[260px]`}
            placeholder="Name, email, phone, ID…"
            aria-label="Search patients"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applySearch()
            }}
          />
          <button
            type="button"
            className={`${btnPrimary} shrink-0`}
            onClick={applySearch}
            disabled={!tenantSlug}
          >
            Search
          </button>
          <button
            type="button"
            className={`${btnGhost} shrink-0`}
            onClick={clearFilters}
            disabled={!filtering && !searchInput}
          >
            Clear
          </button>
          <label className="inline-flex shrink-0 items-center gap-2 text-sm text-stone-600">
            <span className="whitespace-nowrap">Rows</span>
            <select
              className={`${fieldClass} !w-auto min-w-[72px]`}
              value={pageSize}
              onChange={(e) => {
                setPage(1)
                setPageSize(Number(e.target.value) || 20)
              }}
              aria-label="Rows per page"
            >
              {[20, 40, 60, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={`${btnPrimary} shrink-0`}
            onClick={exportPdf}
            disabled={!rows.length}
          >
            <FiFileText className="h-4 w-4" aria-hidden />
            Export PDF
          </button>
          <button
            type="button"
            className={`${btnSecondary} shrink-0`}
            onClick={downloadCsv}
            disabled={!rows.length}
          >
            <FiDownload className="h-4 w-4" aria-hidden />
            Export Excel
          </button>
          {canWrite && selectedIds.length > 0 ? (
            <>
              <button type="button" className={`${btnGhost} shrink-0`} onClick={clearSelection}>
                Clear selection
              </button>
              <button
                type="button"
                className={`${btnGhost} shrink-0 text-rose-600 hover:bg-rose-50`}
                onClick={() => setBulkDeleteOpen(true)}
              >
                <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                Delete ({selectedIds.length})
              </button>
            </>
          ) : null}
          <div className="ml-auto shrink-0">
            <ColumnChooser
              columns={PATIENT_COLUMNS}
              visibleIds={visibleIds}
              onToggle={(id) => toggleColumn(id, { minVisible: 2 })}
              onShowAll={showAll}
              onShowDefault={showDefault}
            />
          </div>
        </div>

        {!tenantSlug ? (
          <EmptyState bare title="No tenant selected" hint="Patients load once a tenant is selected." />
        ) : loading ? (
          <LoadingState label="Loading patients…" />
        ) : loadError ? (
          <ErrorState bare message={loadError} onRetry={load} />
        ) : rows.length === 0 ? (
          <EmptyState
            bare
            title={filtering ? 'No matching patients' : 'No patients'}
            hint={
              filtering
                ? 'Try another search or clear filters.'
                : canWrite
                  ? 'Add a patient to get started.'
                  : 'Nothing on file.'
            }
            actionLabel={!filtering && canWrite ? 'Add patient' : undefined}
            onAction={!filtering && canWrite ? openCreate : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className={tableHeadClass}>
                <tr>
                  <th className="px-3 py-3">
                    <input
                      type="checkbox"
                      className="rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                      checked={rows.length > 0 && selectedIds.length === rows.length}
                      onChange={toggleSelectAll}
                      aria-label="Select all patients"
                    />
                  </th>
                  {visibleColumns.map((col) => {
                    const thClass = 'whitespace-nowrap px-3 py-3'
                    if (col.id === 'location_type') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={Boolean(locationTypeFilter)}
                            open={openHeaderFilter === 'location_type'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) =>
                                v === 'location_type' ? null : 'location_type',
                              )
                            }
                            options={[
                              { value: '', label: 'All' },
                              ...LOCATION_TYPES.map((t) => ({ value: t.value, label: t.label })),
                            ]}
                            value={locationTypeFilter}
                            onChange={(next) => {
                              setPage(1)
                              setLocationTypeFilter(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    if (col.id === 'locality') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={Boolean(localityFilter)}
                            open={openHeaderFilter === 'locality'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'locality' ? null : 'locality'))
                            }
                            options={[
                              { value: '', label: 'All' },
                              ...localityOptions.map((loc) => ({ value: loc, label: loc })),
                            ]}
                            value={localityFilter}
                            onChange={(next) => {
                              setPage(1)
                              setLocalityFilter(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    if (col.id === 'gender') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={Boolean(genderFilter)}
                            open={openHeaderFilter === 'gender'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'gender' ? null : 'gender'))
                            }
                            options={[
                              { value: '', label: 'All' },
                              ...GENDERS.map((g) => ({ value: g.value, label: g.label })),
                            ]}
                            value={genderFilter}
                            onChange={(next) => {
                              setPage(1)
                              setGenderFilter(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    if (col.id === 'is_active') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={activeFilter !== ''}
                            open={openHeaderFilter === 'is_active'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'is_active' ? null : 'is_active'))
                            }
                            options={[
                              { value: '', label: 'All' },
                              { value: 'true', label: 'Active' },
                              { value: 'false', label: 'Inactive' },
                            ]}
                            value={activeFilter}
                            onChange={(next) => {
                              setPage(1)
                              setActiveFilter(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    if (col.id === 'full_name') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={sortBy === 'first_name' || sortBy === '-first_name'}
                            open={openHeaderFilter === 'full_name'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'full_name' ? null : 'full_name'))
                            }
                            options={NAME_SORT_OPTIONS}
                            value={
                              sortBy === 'first_name' || sortBy === '-first_name'
                                ? sortBy
                                : 'first_name'
                            }
                            onChange={(next) => {
                              setPage(1)
                              setSortBy(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    if (col.id === 'patient_id') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={sortBy === 'patient_id' || sortBy === '-patient_id'}
                            open={openHeaderFilter === 'patient_id'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) => (v === 'patient_id' ? null : 'patient_id'))
                            }
                            options={ID_SORT_OPTIONS}
                            value={
                              sortBy === 'patient_id' || sortBy === '-patient_id'
                                ? sortBy
                                : 'patient_id'
                            }
                            onChange={(next) => {
                              setPage(1)
                              setSortBy(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    if (col.id === 'registration_date') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={
                              sortBy === 'registration_date' || sortBy === '-registration_date'
                            }
                            open={openHeaderFilter === 'registration_date'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) =>
                                v === 'registration_date' ? null : 'registration_date',
                              )
                            }
                            options={REG_SORT_OPTIONS}
                            value={
                              sortBy === 'registration_date' || sortBy === '-registration_date'
                                ? sortBy
                                : '-registration_date'
                            }
                            onChange={(next) => {
                              setPage(1)
                              setSortBy(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    if (col.id === 'documents_count') {
                      return (
                        <DraggableTh
                          key={col.id}
                          id={col.id}
                          onReorder={moveColumn}
                          className={thClass}
                        >
                          <HeaderFilter
                            label={col.label}
                            active={
                              sortBy === 'documents_count' || sortBy === '-documents_count'
                            }
                            open={openHeaderFilter === 'documents_count'}
                            onToggle={() =>
                              setOpenHeaderFilter((v) =>
                                v === 'documents_count' ? null : 'documents_count',
                              )
                            }
                            options={DOCS_SORT_OPTIONS}
                            value={
                              sortBy === 'documents_count' || sortBy === '-documents_count'
                                ? sortBy
                                : 'documents_count'
                            }
                            onChange={(next) => {
                              setPage(1)
                              setSortBy(next)
                              setOpenHeaderFilter(null)
                            }}
                            menuRef={headerFilterRef}
                          />
                        </DraggableTh>
                      )
                    }
                    return (
                      <DraggableTh
                        key={col.id}
                        id={col.id}
                        onReorder={moveColumn}
                        className={thClass}
                      >
                        {col.label}
                      </DraggableTh>
                    )
                  })}
                  <th className="sticky right-0 bg-stone-50 px-3 py-3 text-right shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-stone-50">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        className="rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                        checked={selectedIds.includes(String(row.id))}
                        onChange={() => toggleSelect(row.id)}
                        aria-label={`Select ${patientFullName(row)}`}
                      />
                    </td>
                    {visibleColumns.map((col) => {
                      if (col.id === 'documents_count') {
                        const n = Number(row.documents_count) || 0
                        return (
                          <td key={col.id} className="px-3 py-3">
                            <button
                              type="button"
                              className="font-semibold text-brand-700 underline-offset-2 hover:underline"
                              onClick={() => openDocs(row)}
                              aria-label={`Documents for ${patientFullName(row)}`}
                            >
                              {n}
                            </button>
                          </td>
                        )
                      }
                      return renderPatientCell(col.id, row)
                    })}
                    <td className="sticky right-0 bg-white px-3 py-3 shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">
                      <div className="flex justify-end gap-1">
                        {canWrite ? (
                          <>
                            <button
                              type="button"
                              className={btnGhost}
                              onClick={() => openEdit(row)}
                              aria-label={`Edit ${patientFullName(row)}`}
                            >
                              <FiEdit2 className="h-3.5 w-3.5" aria-hidden />
                            </button>
                            <button
                              type="button"
                              className={`${btnGhost} text-rose-600 hover:bg-rose-50`}
                              onClick={() => setDeleteTarget(row)}
                              aria-label={`Remove ${patientFullName(row)}`}
                            >
                              <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 px-4 py-3 text-sm text-stone-600">
              <span>
                Page {page} of {totalPages} ({count} total)
                {selectedIds.length ? ` · ${selectedIds.length} selected` : ''}
                {` · ${visibleColumns.length} columns visible`}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={!hasPrevious || loading}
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
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit patient' : 'Add patient'}
        onClose={closeModal}
        wide
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={closeModal}>
              Cancel
            </button>
            <button type="submit" form="patient-form" className={btnPrimary} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add patient'}
            </button>
          </div>
        }
      >
        <form id="patient-form" className="space-y-4" onSubmit={handleSave}>
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-400">
              Identity
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="pat-fn">
                  First name <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-fn"
                  className={fieldClass}
                  value={form.first_name}
                  onChange={(e) => set('first_name', e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-ln">
                  Last name <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-ln"
                  className={fieldClass}
                  value={form.last_name}
                  onChange={(e) => set('last_name', e.target.value)}
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="pat-full">
                  Full name
                </label>
                <input
                  id="pat-full"
                  className={fieldClass}
                  placeholder="Auto from first + last if blank"
                  value={form.full_name}
                  onChange={(e) => set('full_name', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-email">
                  Email <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-email"
                  type="email"
                  className={fieldClass}
                  value={form.email}
                  onChange={(e) => set('email', e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-phone">
                  Phone <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-phone"
                  className={fieldClass}
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value)}
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="pat-address">
                  Address <span className="text-rose-600">*</span>
                </label>
                <textarea
                  id="pat-address"
                  rows={2}
                  className={fieldClass}
                  value={form.address}
                  onChange={(e) => set('address', e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-age">
                  Age <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-age"
                  type="number"
                  min={0}
                  className={fieldClass}
                  value={form.age}
                  onChange={(e) => set('age', e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-gender">
                  Gender <span className="text-rose-600">*</span>
                </label>
                <select
                  id="pat-gender"
                  className={fieldClass}
                  value={form.gender}
                  onChange={(e) => set('gender', e.target.value)}
                  required
                >
                  {GENDERS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-blood">
                  Blood group <span className="text-rose-600">*</span>
                </label>
                <select
                  id="pat-blood"
                  className={fieldClass}
                  value={form.blood_group}
                  onChange={(e) => set('blood_group', e.target.value)}
                  required
                >
                  {BLOOD_GROUPS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-lang">
                  Preferred language <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-lang"
                  className={fieldClass}
                  value={form.preferred_language}
                  onChange={(e) => set('preferred_language', e.target.value)}
                  required
                />
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-400">
              Emergency contacts
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="pat-ec">
                  Contact 1 <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-ec"
                  className={fieldClass}
                  value={form.emergency_contact}
                  onChange={(e) => set('emergency_contact', e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-ep">
                  Phone 1 <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pat-ep"
                  className={fieldClass}
                  value={form.emergency_phone}
                  onChange={(e) => set('emergency_phone', e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-ec2">
                  Contact 2
                </label>
                <input
                  id="pat-ec2"
                  className={fieldClass}
                  value={form.emergency_contact_2}
                  onChange={(e) => set('emergency_contact_2', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-ep2">
                  Phone 2
                </label>
                <input
                  id="pat-ep2"
                  className={fieldClass}
                  value={form.emergency_phone_2}
                  onChange={(e) => set('emergency_phone_2', e.target.value)}
                />
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-400">
              Medical
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="pat-med">
                  Medical conditions
                </label>
                <textarea
                  id="pat-med"
                  rows={2}
                  className={fieldClass}
                  value={form.medical_conditions}
                  onChange={(e) => set('medical_conditions', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-all">
                  Allergies
                </label>
                <textarea
                  id="pat-all"
                  rows={2}
                  className={fieldClass}
                  value={form.allergies}
                  onChange={(e) => set('allergies', e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="pat-health">
                  Present health condition
                </label>
                <textarea
                  id="pat-health"
                  rows={2}
                  className={fieldClass}
                  value={form.present_health_condition}
                  onChange={(e) => set('present_health_condition', e.target.value)}
                />
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-400">
              Background & source
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="pat-edu">
                  Education
                </label>
                <input
                  id="pat-edu"
                  className={fieldClass}
                  value={form.education_qualifications}
                  onChange={(e) => set('education_qualifications', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-occ">
                  Earlier occupation
                </label>
                <input
                  id="pat-occ"
                  className={fieldClass}
                  value={form.earlier_occupation}
                  onChange={(e) => set('earlier_occupation', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-retire">
                  Year of retirement
                </label>
                <input
                  id="pat-retire"
                  type="number"
                  min={1900}
                  max={2100}
                  className={fieldClass}
                  value={form.year_of_retirement}
                  onChange={(e) => set('year_of_retirement', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-aff">
                  Affiliate
                </label>
                <input
                  id="pat-aff"
                  className={fieldClass}
                  value={form.affiliate}
                  onChange={(e) => set('affiliate', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-src">
                  Source
                </label>
                <input
                  id="pat-src"
                  className={fieldClass}
                  value={form.source}
                  onChange={(e) => set('source', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pat-ref">
                  Referred by
                </label>
                <input
                  id="pat-ref"
                  className={fieldClass}
                  value={form.referred_by}
                  onChange={(e) => set('referred_by', e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 text-sm text-stone-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-stone-300 text-ink focus:ring-brand-500/30"
                checked={form.is_probono}
                onChange={(e) => set('is_probono', e.target.checked)}
              />
              Pro bono
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-stone-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-stone-300 text-ink focus:ring-brand-500/30"
                checked={form.is_registration_fees_paid}
                onChange={(e) => set('is_registration_fees_paid', e.target.checked)}
              />
              Registration fees paid
            </label>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(docsPatient)}
        title={`Documents · ${patientFullName(docsPatient || {})}`}
        onClose={closeDocs}
        wide
        footer={
          <div className="flex justify-end">
            <button type="button" className={btnSecondary} onClick={closeDocs}>
              Close
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {canWrite ? (
            <form className="space-y-3 rounded-xl border border-stone-200 p-3" onSubmit={handleUploadDoc}>
              <p className="text-sm font-semibold text-stone-900">Upload document</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelClass} htmlFor="pdoc-title">
                    Title <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="pdoc-title"
                    className={fieldClass}
                    placeholder="e.g. Discharge Summary"
                    value={docForm.title}
                    onChange={(e) => setDocForm((f) => ({ ...f, title: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="pdoc-files">
                    Files <span className="text-rose-600">*</span>
                  </label>
                  <input
                    ref={docFileRef}
                    id="pdoc-files"
                    type="file"
                    multiple
                    className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-stone-700`}
                    onChange={(e) =>
                      setDocForm((f) => ({ ...f, files: Array.from(e.target.files || []) }))
                    }
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor="pdoc-remarks">
                    Remarks <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    id="pdoc-remarks"
                    rows={2}
                    className={fieldClass}
                    placeholder="e.g. Initial report"
                    value={docForm.remarks}
                    onChange={(e) => setDocForm((f) => ({ ...f, remarks: e.target.value }))}
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" className={btnPrimary} disabled={docSaving}>
                  {docSaving ? 'Uploading…' : 'Upload document'}
                </button>
              </div>
            </form>
          ) : null}

          <div className={tableWrapClass}>
            {docsLoading ? (
              <LoadingState label="Loading documents…" />
            ) : docs.length === 0 ? (
              <EmptyState
                bare
                title="No documents yet"
                hint={canWrite ? 'Upload a document for this patient.' : 'Nothing on file.'}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className={tableHeadClass}>
                    <tr>
                      <th className="px-3 py-3">Title</th>
                      <th className="px-3 py-3">Remarks</th>
                      <th className="px-3 py-3">Files</th>
                      <th className="px-3 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {docs.map((d) => {
                      const file = primaryFile(d)
                      const url = fileUrl(file)
                      const image = Boolean(file && isImageFile(file))
                      const title = d.title || d.name || 'Document'
                      const fileCount = d.file_count || d.files?.length || 0
                      return (
                        <tr key={d.id} className="hover:bg-stone-50">
                          <td className="px-3 py-3 font-medium text-stone-900">{title}</td>
                          <td className="px-3 py-3 text-stone-600">
                            {d.remarks || d.document_type || '—'}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-50">
                                {url && image ? (
                                  <button
                                    type="button"
                                    className="h-full w-full"
                                    onClick={() =>
                                      setDocPreview({
                                        url,
                                        title,
                                        name: fileNameOf(file),
                                      })
                                    }
                                    aria-label={`Preview ${title}`}
                                  >
                                    <img
                                      src={url}
                                      alt=""
                                      className="h-full w-full object-cover"
                                    />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="flex h-full w-full items-center justify-center text-stone-300 disabled:cursor-default"
                                    disabled={!url}
                                    onClick={() => url && openUrl(url)}
                                    aria-label={url ? `Open ${title}` : undefined}
                                  >
                                    <FiFileText className="h-5 w-5" aria-hidden />
                                  </button>
                                )}
                              </div>
                              <span className="text-stone-600">{fileCount || '—'}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                              {url && image ? (
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 text-sm font-medium text-accent-blue hover:underline"
                                  onClick={() =>
                                    setDocPreview({
                                      url,
                                      title,
                                      name: fileNameOf(file),
                                    })
                                  }
                                >
                                  <FiZoomIn className="h-3.5 w-3.5" aria-hidden />
                                  View large
                                </button>
                              ) : null}
                              {url ? (
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 text-sm font-medium text-accent-blue hover:underline"
                                  onClick={() => downloadUrl(url, fileNameOf(file))}
                                >
                                  <FiDownload className="h-3.5 w-3.5" aria-hidden />
                                  Download
                                </button>
                              ) : null}
                              {url ? (
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 text-sm font-medium text-accent-blue hover:underline"
                                  onClick={() => openUrl(url)}
                                >
                                  <FiExternalLink className="h-3.5 w-3.5" aria-hidden />
                                  Open file
                                </button>
                              ) : null}
                              {!url ? (
                                <span className="text-xs text-stone-400">No file URL</span>
                              ) : null}
                              {canWrite ? (
                                <button
                                  type="button"
                                  className={`${btnGhost} text-rose-600 hover:bg-rose-50`}
                                  onClick={() => setDocDeleteTarget(d)}
                                  aria-label={`Delete ${title}`}
                                >
                                  <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(docPreview)}
        title={docPreview?.title || 'Preview'}
        onClose={() => setDocPreview(null)}
        wide
        footer={
          <div className="flex justify-end gap-2">
            {docPreview?.url ? (
              <button
                type="button"
                className={btnSecondary}
                onClick={() => downloadUrl(docPreview.url, docPreview.name)}
              >
                <FiDownload className="h-4 w-4" aria-hidden />
                Download
              </button>
            ) : null}
            <button type="button" className={btnPrimary} onClick={() => setDocPreview(null)}>
              Close
            </button>
          </div>
        }
      >
        {docPreview?.url ? (
          <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-50">
            <img
              src={docPreview.url}
              alt={docPreview.title || ''}
              className="mx-auto max-h-[70vh] w-auto object-contain"
            />
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove patient?"
        message={`${patientFullName(deleteTarget || {})} will be soft-deleted from this tenant.`}
        confirmLabel="Remove"
        loading={deleting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(docDeleteTarget)}
        title="Delete document?"
        message={`${docDeleteTarget?.title || 'This document'} will be permanently removed.`}
        confirmLabel="Delete"
        loading={docDeleting}
        onConfirm={handleDeleteDoc}
        onClose={() => setDocDeleteTarget(null)}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title="Remove selected patients?"
        message={`${selectedIds.length} patient${selectedIds.length === 1 ? '' : 's'} will be soft-deleted from this tenant.`}
        confirmLabel={`Delete (${selectedIds.length})`}
        loading={bulkDeleting}
        onConfirm={handleBulkDelete}
        onClose={() => setBulkDeleteOpen(false)}
      />
    </div>
  )
}

export default PatientsPage
