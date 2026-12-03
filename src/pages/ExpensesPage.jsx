import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FiCamera,
  FiDownload,
  FiExternalLink,
  FiFileText,
  FiPaperclip,
  FiPlus,
  FiSearch,
  FiTrash2,
  FiUpload,
  FiX,
  FiZoomIn,
  FiZoomOut,
} from 'react-icons/fi'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, Panel } from '../components/ui/PageState'
import { useAccess } from '../hooks/useAccess'
import {
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSecondary,
  fieldClass,
  labelClass,
  tableHeadClass,
  tableWrapClass,
} from '../utils/ui'

const MODES = ['Cash', 'Credit Card', 'Debit Card', 'UPI', 'Net Banking', 'Company Card']
const CATEGORIES = [
  'Travel',
  'Meals',
  'Lodging',
  'Fuel',
  'Office Supplies',
  'Software',
  'Client Entertainment',
  'Other',
]
const MAX_FILE = 3 * 1024 * 1024
const ACCEPT = 'image/*,application/pdf'
const storageKey = (tenantId) => `sc_expenses_v1_${tenantId || 'none'}`

const uid = () => Math.random().toString(36).slice(2, 10)
const today = () => new Date().toISOString().slice(0, 10)

const makeEmpty = () => ({
  id: uid(),
  vendor: '',
  amount: '',
  date: today(),
  mode: '',
  category: '',
  notes: '',
  receipt: null,
})

const moneyFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })

const kb = (n) =>
  n > 1048576
    ? `${(n / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`

const formatDate = (value) => {
  if (!value) return '—'
  try {
    return new Date(`${value}T00:00`).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return value
  }
}

const readFile = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () =>
      resolve({ name: file.name, type: file.type, size: file.size, dataUrl: r.result })
    r.onerror = reject
    r.readAsDataURL(file)
  })

const dataUrlToBlobUrl = (dataUrl) => {
  const [head, b64] = String(dataUrl || '').split(',')
  const mime = /data:(.*?);base64/.exec(head)?.[1] || 'application/octet-stream'
  const bin = atob(b64 || '')
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: mime }))
}

const downloadReceipt = (receipt) => {
  if (!receipt?.dataUrl) return
  const a = document.createElement('a')
  a.href = receipt.dataUrl
  a.download = receipt.name || 'receipt'
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

const ExpensesPage = () => {
  const { tenant, tenantId, canWrite, isSuperAdmin } = useAccess()
  const tenantKey = tenantId || tenant?.id || 'none'

  const [expenses, setExpenses] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey(tenantKey))) || []
    } catch {
      return []
    }
  })
  const [draft, setDraft] = useState(null)
  const [isNew, setIsNew] = useState(false)
  const [errors, setErrors] = useState({})
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [deleteOpen, setDeleteOpen] = useState(false)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(tenantKey))
      setExpenses(raw ? JSON.parse(raw) : [])
    } catch {
      setExpenses([])
    }
    setDraft(null)
    setQuery('')
  }, [tenantKey])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(tenantKey), JSON.stringify(expenses))
    } catch {
      setStatus({
        type: 'error',
        message: 'Storage is full — remove some receipts or connect a backend.',
      })
    }
  }, [expenses, tenantKey])

  const vendors = useMemo(
    () => [...new Set(expenses.map((e) => e.vendor).filter(Boolean))].sort(),
    [expenses],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...expenses]
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .filter(
        (e) =>
          !q ||
          [e.vendor, e.mode, e.category, e.notes].some((v) =>
            String(v || '')
              .toLowerCase()
              .includes(q),
          ),
      )
  }, [expenses, query])

  const total = filtered.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0)
  const missing = expenses.filter((e) => !e.receipt).length

  const openNew = () => {
    if (!canWrite) return
    setDraft(makeEmpty())
    setIsNew(true)
    setErrors({})
    setStatus({ type: '', message: '' })
  }

  const openEdit = (row) => {
    setDraft({ ...row })
    setIsNew(false)
    setErrors({})
    setStatus({ type: '', message: '' })
  }

  const close = () => {
    setDraft(null)
    setDeleteOpen(false)
    setErrors({})
  }

  const validate = (d) => {
    const er = {}
    if (!String(d.vendor || '').trim()) er.vendor = 'Vendor is required'
    const amt = parseFloat(d.amount)
    if (!(amt > 0)) er.amount = 'Enter an amount greater than 0'
    if (!d.date) er.date = 'Date is required'
    else if (d.date > today()) er.date = "Date can't be in the future"
    if (!d.mode) er.mode = 'Select a payment mode'
    return er
  }

  const save = (andNew = false) => {
    if (!canWrite || !draft) return
    const er = validate(draft)
    setErrors(er)
    if (Object.keys(er).length) return
    const clean = {
      ...draft,
      vendor: String(draft.vendor).trim(),
      amount: parseFloat(draft.amount).toFixed(2),
    }
    setExpenses((list) => (isNew ? [clean, ...list] : list.map((x) => (x.id === clean.id ? clean : x))))
    setStatus({ type: 'success', message: isNew ? 'Expense added.' : 'Expense updated.' })
    if (andNew) openNew()
    else close()
  }

  const confirmDelete = () => {
    if (!draft) return
    setExpenses((list) => list.filter((x) => x.id !== draft.id))
    setStatus({ type: 'success', message: 'Expense deleted.' })
    setDeleteOpen(false)
    close()
  }

  return (
    <div className="sc-page-enter space-y-4">
      <PageHeader
        eyebrow={isSuperAdmin ? 'Operations' : tenant?.name || 'Operations'}
        title="Expenses"
        description="Identify the vendor, record the payment, and attach a receipt you can preview or download."
        actions={
          canWrite ? (
            <button type="button" className={btnPrimary} onClick={openNew}>
              <FiPlus className="h-4 w-4" aria-hidden />
              New expense
            </button>
          ) : null
        }
      />

      <StatusBanner type={status.type} message={status.message} />

      {!tenantId && isSuperAdmin ? (
        <StatusBanner
          type="warning"
          message="Select a tenant in the header to keep expenses scoped to that organization."
        />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Total" value={moneyFmt.format(total)} />
        <Kpi label="Expenses" value={String(filtered.length)} />
        <Kpi
          label="Missing receipts"
          value={String(missing)}
          warn={missing > 0}
        />
      </div>

      <div
        className={`grid gap-4 ${
          draft ? 'xl:grid-cols-[minmax(0,1fr)_minmax(420px,1.15fr)]' : ''
        }`}
      >
        <Panel className="min-w-0 !p-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-4 py-3">
            <div className="relative min-w-0 flex-1">
              <FiSearch
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden
              />
              <input
                className={`${fieldClass} pl-9`}
                placeholder="Search vendor, mode, category…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search expenses"
              />
            </div>
            {canWrite ? (
              <button type="button" className={btnSecondary} onClick={openNew}>
                <FiPlus className="h-4 w-4" aria-hidden />
                New
              </button>
            ) : null}
          </div>

          {filtered.length === 0 ? (
            <div className="p-4">
              <EmptyState
                bare
                title={expenses.length ? 'No expenses match your search' : 'No expenses yet'}
                hint={
                  canWrite
                    ? 'Start with the vendor, then amount, date, and payment mode. Attach a receipt to preview or download later.'
                    : 'Nothing on file for this tenant.'
                }
                actionLabel={canWrite && !expenses.length ? 'Add your first expense' : undefined}
                onAction={canWrite && !expenses.length ? openNew : undefined}
              />
            </div>
          ) : (
            <div className={`${tableWrapClass} border-0 rounded-none`}>
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className={tableHeadClass}>
                    <tr>
                      <th className="px-3 py-3">Date</th>
                      <th className="px-3 py-3">Vendor</th>
                      <th className="hidden px-3 py-3 sm:table-cell">Payment</th>
                      <th className="hidden px-3 py-3 md:table-cell">Category</th>
                      <th className="px-3 py-3">Receipt</th>
                      <th className="px-3 py-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filtered.map((row) => {
                      const active = draft?.id === row.id
                      return (
                        <tr
                          key={row.id}
                          className={`cursor-pointer transition-colors hover:bg-stone-50 ${
                            active ? 'bg-brand-50/60' : ''
                          }`}
                          onClick={() => openEdit(row)}
                          onKeyDown={(e) => e.key === 'Enter' && openEdit(row)}
                          tabIndex={0}
                        >
                          <td className="px-3 py-3 text-stone-600">{formatDate(row.date)}</td>
                          <td className="px-3 py-3 font-medium text-stone-900">{row.vendor}</td>
                          <td className="hidden px-3 py-3 text-stone-600 sm:table-cell">
                            {row.mode || '—'}
                          </td>
                          <td className="hidden px-3 py-3 text-stone-600 md:table-cell">
                            {row.category || '—'}
                          </td>
                          <td className="px-3 py-3">
                            {row.receipt ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-100">
                                <FiPaperclip className="h-3 w-3" aria-hidden />
                                Attached
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-100">
                                Missing
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-medium tabular-nums text-stone-900">
                            {moneyFmt.format(parseFloat(row.amount) || 0)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-stone-200 bg-stone-50/80">
                      <td colSpan={5} className="px-3 py-3 text-sm font-semibold text-stone-700">
                        Total
                      </td>
                      <td className="px-3 py-3 text-right text-sm font-semibold tabular-nums text-stone-900">
                        {moneyFmt.format(total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </Panel>

        {draft ? (
          <aside
            className="flex max-h-[calc(100vh-7rem)] flex-col overflow-hidden rounded-xl border border-stone-200/90 bg-white shadow-sm xl:sticky xl:top-4"
            aria-label="Expense details"
          >
            <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-4 py-3">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  {isNew ? 'New expense' : 'Expense details'}
                </h2>
                <p className="text-xs text-stone-500">Vendor first, then payment details and receipt.</p>
              </div>
              <button type="button" className={btnGhost} onClick={close} aria-label="Close">
                <FiX className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <ExpenseForm
                draft={draft}
                setDraft={setDraft}
                errors={errors}
                vendors={vendors}
                disabled={!canWrite}
              />
              <ReceiptPane
                receipt={draft.receipt}
                disabled={!canWrite}
                onFile={(r) => setDraft((d) => ({ ...d, receipt: r }))}
                onError={(message) => setStatus({ type: 'error', message })}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 bg-stone-50/80 px-4 py-3">
              {!isNew && canWrite ? (
                <button
                  type="button"
                  className={btnDanger}
                  onClick={() => setDeleteOpen(true)}
                >
                  <FiTrash2 className="h-4 w-4" aria-hidden />
                  Delete
                </button>
              ) : null}
              <span className="flex-1" />
              <button type="button" className={btnSecondary} onClick={close}>
                Cancel
              </button>
              {isNew && canWrite ? (
                <button type="button" className={btnSecondary} onClick={() => save(true)}>
                  Save & add another
                </button>
              ) : null}
              {canWrite ? (
                <button type="button" className={btnPrimary} onClick={() => save(false)}>
                  Save
                </button>
              ) : null}
            </div>
          </aside>
        ) : null}
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete expense?"
        message={`${draft?.vendor || 'This expense'} will be removed from this list.`}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  )
}

const Kpi = ({ label, value, warn }) => (
  <div className="rounded-xl border border-stone-200/90 bg-white px-4 py-3 shadow-sm">
    <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</p>
    <p
      className={`mt-1 text-lg font-semibold tracking-tight tabular-nums ${
        warn ? 'text-amber-700' : 'text-stone-900'
      }`}
    >
      {value}
    </p>
  </div>
)

const ExpenseForm = ({ draft, setDraft, errors, vendors, disabled }) => {
  const vendorRef = useRef(null)
  useEffect(() => {
    if (!disabled) vendorRef.current?.focus()
  }, [draft.id, disabled])

  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }))

  return (
    <div className="space-y-3">
      <div>
        <label className={labelClass} htmlFor="xp-vendor">
          Vendor <span className="text-rose-600">*</span>
        </label>
        <input
          id="xp-vendor"
          ref={vendorRef}
          list="xp-vendors"
          className={`${fieldClass} ${errors.vendor ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
          value={draft.vendor}
          onChange={set('vendor')}
          placeholder="e.g. Uber, Taj Hotels, Amazon"
          disabled={disabled}
          required
        />
        <datalist id="xp-vendors">
          {vendors.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        {errors.vendor ? <p className="mt-1 text-xs text-rose-600">{errors.vendor}</p> : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="xp-amount">
            Amount (INR) <span className="text-rose-600">*</span>
          </label>
          <input
            id="xp-amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            className={`${fieldClass} ${errors.amount ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
            value={draft.amount}
            onChange={set('amount')}
            placeholder="0.00"
            disabled={disabled}
          />
          {errors.amount ? <p className="mt-1 text-xs text-rose-600">{errors.amount}</p> : null}
        </div>
        <div>
          <label className={labelClass} htmlFor="xp-date">
            Transaction date <span className="text-rose-600">*</span>
          </label>
          <input
            id="xp-date"
            type="date"
            max={today()}
            className={`${fieldClass} ${errors.date ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
            value={draft.date}
            onChange={set('date')}
            disabled={disabled}
          />
          {errors.date ? <p className="mt-1 text-xs text-rose-600">{errors.date}</p> : null}
        </div>
      </div>

      <div>
        <p className={labelClass}>
          Payment mode <span className="text-rose-600">*</span>
        </p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Payment mode">
          {MODES.map((m) => {
            const on = draft.mode === m
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 ${
                  on
                    ? 'border-ink bg-ink text-white'
                    : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                }`}
                onClick={() => setDraft((d) => ({ ...d, mode: m }))}
              >
                {m}
              </button>
            )
          })}
        </div>
        {errors.mode ? <p className="mt-1 text-xs text-rose-600">{errors.mode}</p> : null}
      </div>

      <div>
        <label className={labelClass} htmlFor="xp-category">
          Category
        </label>
        <select
          id="xp-category"
          className={fieldClass}
          value={draft.category}
          onChange={set('category')}
          disabled={disabled}
        >
          <option value="">Select (optional)</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={labelClass} htmlFor="xp-notes">
          Business purpose / notes
        </label>
        <textarea
          id="xp-notes"
          rows={3}
          className={fieldClass}
          value={draft.notes}
          onChange={set('notes')}
          placeholder="Optional"
          disabled={disabled}
        />
      </div>
    </div>
  )
}

const ReceiptPane = ({ receipt, onFile, onError, disabled }) => {
  const inputRef = useRef(null)
  const [drag, setDrag] = useState(false)
  const [zoom, setZoom] = useState(1)

  const isPdf = receipt?.type === 'application/pdf'
  const isImg = Boolean(receipt?.type?.startsWith('image/'))

  const blobUrl = useMemo(
    () => (receipt && isPdf ? dataUrlToBlobUrl(receipt.dataUrl) : null),
    [receipt, isPdf],
  )

  useEffect(() => () => blobUrl && URL.revokeObjectURL(blobUrl), [blobUrl])
  useEffect(() => setZoom(1), [receipt])

  const handle = async (file) => {
    if (!file || disabled) return
    if (!(file.type === 'application/pdf' || file.type.startsWith('image/'))) {
      onError('Only PDF or image files are supported.')
      return
    }
    if (file.size > MAX_FILE) {
      onError(`File is too large (${kb(file.size)}). Max ${kb(MAX_FILE)}.`)
      return
    }
    try {
      onFile(await readFile(file))
    } catch {
      onError("Couldn't read that file.")
    }
  }

  const openFull = () => {
    const url = isPdf ? blobUrl : receipt?.dataUrl
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Receipt</p>
        {receipt ? (
          <div className="flex flex-wrap items-center gap-1">
            {isImg ? (
              <>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                  aria-label="Zoom out"
                >
                  <FiZoomOut className="h-3.5 w-3.5" aria-hidden />
                </button>
                <span className="px-1 text-xs tabular-nums text-stone-500">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                  aria-label="Zoom in"
                >
                  <FiZoomIn className="h-3.5 w-3.5" aria-hidden />
                </button>
              </>
            ) : null}
            <button type="button" className={btnGhost} onClick={openFull}>
              <FiExternalLink className="h-3.5 w-3.5" aria-hidden />
              Preview
            </button>
            <button type="button" className={btnGhost} onClick={() => downloadReceipt(receipt)}>
              <FiDownload className="h-3.5 w-3.5" aria-hidden />
              Download
            </button>
            {!disabled ? (
              <>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => inputRef.current?.click()}
                >
                  Replace
                </button>
                <button type="button" className={btnGhost} onClick={() => onFile(null)}>
                  Remove
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      <div
        className={`relative flex min-h-[220px] overflow-hidden rounded-lg border-2 border-dashed ${
          drag ? 'border-brand-400 bg-brand-50' : 'border-stone-300 bg-white'
        } ${receipt ? 'border-solid border-stone-200 bg-stone-700' : ''}`}
        onDragOver={(e) => {
          if (disabled) return
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          if (disabled) return
          e.preventDefault()
          setDrag(false)
          handle(e.dataTransfer.files?.[0])
        }}
      >
        {!receipt ? (
          <div className="m-auto space-y-2 p-5 text-center text-stone-500">
            <FiUpload className="mx-auto h-7 w-7 text-brand-600" aria-hidden />
            <p className="text-sm">
              <span className="font-semibold text-stone-800">Drag & drop</span> a receipt here
            </p>
            <p className="text-xs">PDF, JPG or PNG · up to 3 MB</p>
            {!disabled ? (
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() => inputRef.current?.click()}
                >
                  Browse files
                </button>
                <button
                  type="button"
                  className={`${btnSecondary} sm:hidden`}
                  onClick={() => {
                    inputRef.current?.setAttribute('capture', 'environment')
                    inputRef.current?.click()
                    inputRef.current?.removeAttribute('capture')
                  }}
                >
                  <FiCamera className="h-4 w-4" aria-hidden />
                  Take photo
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {isImg ? (
          <div className="flex flex-1 overflow-auto">
            <img
              src={receipt.dataUrl}
              alt={receipt.name || 'Receipt'}
              className="m-auto h-auto bg-white"
              style={{ width: `${zoom * 100}%` }}
            />
          </div>
        ) : null}

        {isPdf ? (
          <iframe title="Receipt preview" src={blobUrl} className="h-[280px] w-full border-0 bg-white" />
        ) : null}
      </div>

      {receipt ? (
        <p className="truncate text-xs text-stone-500">
          {isPdf ? (
            <FiFileText className="mr-1 inline h-3.5 w-3.5" aria-hidden />
          ) : (
            <FiPaperclip className="mr-1 inline h-3.5 w-3.5" aria-hidden />
          )}
          {receipt.name} · {kb(receipt.size)}
        </p>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        hidden
        disabled={disabled}
        onChange={(e) => {
          handle(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}

export default ExpensesPage
