import { useCallback, useEffect, useMemo, useState } from 'react'
import { FiLink, FiRefreshCw, FiSearch } from 'react-icons/fi'
import {
  bulkMapBillingPayments,
  fetchBillingInvoicesDropdown,
  fetchUnmappedPayments,
} from '../api/tenantBilling'
import { fetchPatientsDropdown } from '../api/patients'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import { apiErrorMessage } from '../utils/errors'
import { resolveCatalogTenantSlug } from '../utils/tenantHeader'
import {
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../utils/ui'

const MONTHS = [
  { value: '', label: 'All months' },
  { value: '1', label: 'January' },
  { value: '2', label: 'February' },
  { value: '3', label: 'March' },
  { value: '4', label: 'April' },
  { value: '5', label: 'May' },
  { value: '6', label: 'June' },
  { value: '7', label: 'July' },
  { value: '8', label: 'August' },
  { value: '9', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
]

const money = (v) => {
  if (v == null || v === '') return '—'
  const n = Number(v)
  if (!Number.isFinite(n)) return '—'
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

const shortDate = (v) => {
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

const UnmappedPaymentsPage = () => {
  const access = useAccess()
  const tenantSlug = resolveCatalogTenantSlug(access.tenant)
  const canWrite = Boolean(access.canWrite)

  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(40)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(null)

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [month, setMonth] = useState('')
  const [year, setYear] = useState(String(new Date().getFullYear()))

  const [patients, setPatients] = useState([])
  const [patientSearch, setPatientSearch] = useState('')
  const [invoiceOptions, setInvoiceOptions] = useState({})
  const [invoiceLoadingId, setInvoiceLoadingId] = useState('')

  const [selected, setSelected] = useState(() => new Set())
  const [patientById, setPatientById] = useState({})
  const [invoiceById, setInvoiceById] = useState({})
  const [deductById, setDeductById] = useState({})
  const [linking, setLinking] = useState(false)

  const yearOptions = useMemo(() => {
    const y = new Date().getFullYear()
    return Array.from({ length: 7 }, (_, i) => String(y - i))
  }, [])

  const totalPages = Math.max(1, Math.ceil((count || 0) / (pageSize || 40)) || 1)

  const loadPatients = useCallback(
    async (q = '') => {
      if (!tenantSlug) return
      try {
        const list = await fetchPatientsDropdown(tenantSlug, {
          search: q || undefined,
        })
        setPatients(
          list.map((p) => {
            const id = String(p.id ?? p.patient_id ?? '')
            const name =
              p.name ||
              p.full_name ||
              p.patient_name ||
              [p.first_name, p.last_name].filter(Boolean).join(' ').trim() ||
              (id ? `Patient #${id}` : 'Patient')
            const uid = p.user_id || p.customer_id
            return {
              id,
              label: uid ? `${name} (Customer ID: ${uid})` : name,
            }
          }),
        )
      } catch {
        setPatients([])
      }
    },
    [tenantSlug],
  )

  const load = useCallback(async () => {
    if (!tenantSlug) {
      setRows([])
      setCount(0)
      return
    }
    setLoading(true)
    setError('')
    try {
      const { results, count: total } = await fetchUnmappedPayments(tenantSlug, {
        search: search || undefined,
        page,
        pageSize,
        month: month || undefined,
        year: year || undefined,
      })
      setRows(results)
      setCount(total)
      setDeductById((prev) => {
        const next = { ...prev }
        for (const r of results) {
          const id = String(r.id)
          if (!(id in next)) next[id] = ''
        }
        return next
      })
    } catch (err) {
      setRows([])
      setCount(0)
      setError(apiErrorMessage(err, 'Could not load unmapped payments.'))
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, search, page, pageSize, month, year])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    loadPatients()
  }, [loadPatients])

  useEffect(() => {
    setPage(1)
  }, [tenantSlug, search, pageSize, month, year])

  const loadInvoicesFor = async (paymentId, patientId, q = '') => {
    if (!tenantSlug || !patientId) return
    const key = String(paymentId)
    setInvoiceLoadingId(key)
    try {
      const opts = await fetchBillingInvoicesDropdown(tenantSlug, {
        patient: patientId,
        search: q || undefined,
      })
      setInvoiceOptions((prev) => ({ ...prev, [key]: opts }))
    } catch {
      setInvoiceOptions((prev) => ({ ...prev, [key]: [] }))
    } finally {
      setInvoiceLoadingId((cur) => (cur === key ? '' : cur))
    }
  }

  const onPatientChange = (paymentId, patientId) => {
    const key = String(paymentId)
    setPatientById((prev) => ({ ...prev, [key]: patientId }))
    setInvoiceById((prev) => ({ ...prev, [key]: '' }))
    setInvoiceOptions((prev) => ({ ...prev, [key]: [] }))
    if (patientId) loadInvoicesFor(key, patientId)
  }

  const toggleRow = (id) => {
    const key = String(id)
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleAll = () => {
    setSelected((prev) => {
      const allSelected = rows.length > 0 && rows.every((r) => prev.has(String(r.id)))
      if (allSelected) return new Set()
      return new Set(rows.map((r) => String(r.id)))
    })
  }

  const handleBulkMap = async () => {
    const ids = [...selected]
    if (!ids.length) {
      setStatus({ type: 'error', message: 'Select at least one payment.' })
      return
    }
    const mappings = []
    for (const id of ids) {
      const patient = patientById[id]
      const invoice = invoiceById[id]
      if (!patient || !invoice) {
        setStatus({
          type: 'error',
          message: 'Choose patient and invoice for every selected payment.',
        })
        return
      }
      mappings.push({
        id,
        patient,
        invoice,
        amount: deductById[id],
      })
    }
    setLinking(true)
    try {
      await bulkMapBillingPayments(tenantSlug, mappings)
      setSelected(new Set())
      setStatus({ type: 'success', message: `Mapped ${mappings.length} payment(s).` })
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not map payments.') })
    } finally {
      setLinking(false)
    }
  }

  if (!tenantSlug) {
    return (
      <div className="space-y-4">
        <PageHeader
          eyebrow="Analytics"
          title="Unmapped Payments"
          description="Payments created without an invoice — map them to a patient and invoice."
        />
        <EmptyState title="Select a tenant" hint="Pick a tenant in the header to load payments." />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Analytics"
        title="Unmapped Payments"
        description="Payments from Collections → Add Payment that still need a patient + invoice mapping."
      />

      {status ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-white p-3">
        <div className="min-w-[180px] flex-1">
          <label className={labelClass} htmlFor="ump-search">
            Search
          </label>
          <div className="flex gap-2">
            <input
              id="ump-search"
              className={fieldClass}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  setSearch(searchInput.trim())
                }
              }}
              placeholder="Reference, amount…"
            />
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setSearch(searchInput.trim())}
              aria-label="Search"
            >
              <FiSearch className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="ump-month">
            Month
          </label>
          <select
            id="ump-month"
            className={fieldClass}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          >
            {MONTHS.map((m) => (
              <option key={m.value || 'all'} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="ump-year">
            Year
          </label>
          <select
            id="ump-year"
            className={fieldClass}
            value={year}
            onChange={(e) => setYear(e.target.value)}
          >
            <option value="">All years</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="ump-size">
            Page size
          </label>
          <select
            id="ump-size"
            className={fieldClass}
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value) || 40)}
          >
            {[20, 40, 60, 80, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className={btnSecondary} onClick={load} disabled={loading}>
          <FiRefreshCw className="h-4 w-4" />
          Refresh
        </button>
        {canWrite ? (
          <button
            type="button"
            className={btnPrimary}
            onClick={handleBulkMap}
            disabled={linking || selected.size === 0}
          >
            <FiLink className="h-4 w-4" />
            {linking ? 'Mapping…' : `Map selected (${selected.size})`}
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[220px]">
          <label className={labelClass} htmlFor="ump-patient-search">
            Patient search (dropdown)
          </label>
          <input
            id="ump-patient-search"
            className={fieldClass}
            value={patientSearch}
            onChange={(e) => {
              const v = e.target.value
              setPatientSearch(v)
              loadPatients(v)
            }}
            placeholder="Filter patient list…"
          />
        </div>
        <p className="pb-2 text-xs text-stone-500">{count} unmapped payment(s)</p>
      </div>

      {error ? <ErrorState message={error} onRetry={load} /> : null}
      {loading ? <LoadingState label="Loading unmapped payments…" /> : null}

      {!loading && !error ? (
        rows.length === 0 ? (
          <EmptyState
            title="No unmapped payments"
            hint="Use Collections → Add Payment to create one, then map it here."
          />
        ) : (
          <div className={tableWrapClass}>
            <div className="overflow-x-auto">
              <table className="min-w-[1100px] w-full text-left text-sm">
                <thead className={tableHeadClass}>
                  <tr>
                    <th className="px-2 py-2 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all"
                        checked={
                          rows.length > 0 && rows.every((r) => selected.has(String(r.id)))
                        }
                        onChange={toggleAll}
                      />
                    </th>
                    <th className="px-2 py-2">Amount</th>
                    <th className="px-2 py-2">Deduct</th>
                    <th className="px-2 py-2">Method</th>
                    <th className="px-2 py-2">Reference</th>
                    <th className="px-2 py-2">Paid date</th>
                    <th className="px-2 py-2 min-w-[180px]">Map patient</th>
                    <th className="px-2 py-2 min-w-[220px]">Map invoice</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const id = String(r.id)
                    const invOpts = invoiceOptions[id] || []
                    return (
                      <tr key={id} className="border-t border-stone-100 hover:bg-stone-50/80">
                        <td className="px-2 py-1.5">
                          <input
                            type="checkbox"
                            aria-label={`Select payment ${id}`}
                            checked={selected.has(id)}
                            onChange={() => toggleRow(id)}
                          />
                        </td>
                        <td className="px-2 py-1.5 font-medium tabular-nums">
                          {money(r.amount)}
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className={`${fieldClass} !py-1.5`}
                            value={deductById[id] ?? ''}
                            onChange={(e) =>
                              setDeductById((prev) => ({ ...prev, [id]: e.target.value }))
                            }
                            placeholder="optional"
                            disabled={!canWrite}
                          />
                        </td>
                        <td className="px-2 py-1.5">{r.method || '—'}</td>
                        <td className="px-2 py-1.5 max-w-[160px] truncate">
                          {r.reference || '—'}
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          {shortDate(r.paid_at || r.paid_date)}
                        </td>
                        <td className="px-2 py-1.5">
                          <select
                            className={fieldClass}
                            value={patientById[id] || ''}
                            disabled={!canWrite}
                            onChange={(e) => onPatientChange(id, e.target.value)}
                          >
                            <option value="">Select patient…</option>
                            {patients.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5">
                          <select
                            className={fieldClass}
                            value={invoiceById[id] || ''}
                            disabled={!canWrite || !patientById[id] || invoiceLoadingId === id}
                            onChange={(e) =>
                              setInvoiceById((prev) => ({ ...prev, [id]: e.target.value }))
                            }
                          >
                            <option value="">
                              {invoiceLoadingId === id
                                ? 'Loading…'
                                : patientById[id]
                                  ? 'Select invoice…'
                                  : 'Pick patient first'}
                            </option>
                            {invOpts.map((inv) => (
                              <option key={inv.id} value={inv.id}>
                                {inv.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {count > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-stone-500">
            Page {page} of {totalPages} · {count} payments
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
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default UnmappedPaymentsPage
