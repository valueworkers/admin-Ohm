import { useCallback, useEffect, useState } from 'react'
import { FiEdit2, FiPlus, FiRefreshCw, FiTrash2 } from 'react-icons/fi'
import {
  createBugFeature,
  createBugIntegration,
  createBugModule,
  createBugReport,
  deleteBugFeature,
  deleteBugIntegration,
  deleteBugModule,
  deleteBugReport,
  fetchBugFeatures,
  fetchBugIntegrations,
  fetchBugModules,
  fetchBugModulesSummary,
  fetchBugReports,
  fetchBugReportsSummary,
  updateBugFeature,
  updateBugIntegration,
  updateBugModule,
  updateBugReport,
} from '../api/bugReport'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import Modal from '../components/ui/Modal'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/PageState'
import { apiErrorMessage } from '../utils/errors'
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
  { id: 'modules', label: 'Modules' },
  { id: 'features', label: 'Features' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'reports', label: 'Bug reports' },
]

const COMPLEXITIES = ['Low', 'Medium', 'High']
const PRIORITIES = ['P0', 'P1', 'P2', 'P3']
const FEATURE_STATUSES = ['Planned', 'In Progress', 'Done', 'Blocked']
const INTEGRATION_STATUSES = ['Planned', 'In Progress', 'Live', 'Deprecated']
const SEVERITIES = ['low', 'medium', 'high', 'critical']

const emptyModule = () => ({
  module_no: '',
  name: '',
  phase: '1',
  complexity: 'Medium',
  tech_stack: '',
  is_new: false,
})

const emptyFeature = () => ({
  module_no: '',
  feature_id: '',
  name: '',
  group: '',
  notes: '',
  regulations: '',
  tech_integration: '',
  priority: 'P1',
  complexity: 'Medium',
  status: 'Planned',
  sort_order: '0',
})

const emptyIntegration = () => ({
  name: '',
  integration_type: '',
  purpose: '',
  used_in: '',
  protocol: '',
  status: 'Planned',
  sort_order: '0',
})

const emptyReport = () => ({
  title: '',
  description: '',
  steps_to_reproduce: '',
  expected_result: '',
  actual_result: '',
  module_no: '',
  feature: '',
  severity: 'medium',
  page_url: '',
})

const Field = ({ id, label, children, required }) => (
  <div>
    <label className={labelClass} htmlFor={id}>
      {label}
      {required ? ' *' : ''}
    </label>
    {children}
  </div>
)

const BugReportPage = ({ embedded = false } = {}) => {
  const [tab, setTab] = useState('modules')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(null)

  const [modal, setModal] = useState(null) // create | edit
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const [modulesForSelect, setModulesForSelect] = useState([])

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (tab === 'modules') {
        const [list, sum] = await Promise.all([
          fetchBugModules({ search: search || undefined, pageSize: 100 }),
          fetchBugModulesSummary().catch(() => null),
        ])
        setRows(list.results)
        setCount(list.count)
        setSummary(sum)
      } else if (tab === 'features') {
        const list = await fetchBugFeatures({ search: search || undefined, pageSize: 100 })
        setRows(list.results)
        setCount(list.count)
        setSummary(null)
      } else if (tab === 'integrations') {
        const list = await fetchBugIntegrations({ search: search || undefined, pageSize: 100 })
        setRows(list.results)
        setCount(list.count)
        setSummary(null)
      } else {
        const [list, sum] = await Promise.all([
          fetchBugReports({ search: search || undefined, pageSize: 100 }),
          fetchBugReportsSummary().catch(() => null),
        ])
        setRows(list.results)
        setCount(list.count)
        setSummary(sum)
      }
    } catch (err) {
      setRows([])
      setCount(0)
      setError(apiErrorMessage(err, 'Could not load bug report data.'))
    } finally {
      setLoading(false)
    }
  }, [tab, search])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    fetchBugModules({ pageSize: 100 })
      .then((r) => setModulesForSelect(r.results))
      .catch(() => setModulesForSelect([]))
  }, [])

  const openCreate = () => {
    setEditing(null)
    if (tab === 'modules') setForm(emptyModule())
    else if (tab === 'features') setForm(emptyFeature())
    else if (tab === 'integrations') setForm(emptyIntegration())
    else setForm(emptyReport())
    setModal('create')
  }

  const openEdit = (row) => {
    setEditing(row)
    if (tab === 'modules') {
      setForm({
        module_no: String(row.module_no ?? ''),
        name: row.name || '',
        phase: String(row.phase ?? '1'),
        complexity: row.complexity || 'Medium',
        tech_stack: row.tech_stack || '',
        is_new: Boolean(row.is_new),
      })
    } else if (tab === 'features') {
      setForm({
        module_no: String(row.module_no ?? ''),
        feature_id: row.feature_id || '',
        name: row.name || '',
        group: row.group || '',
        notes: row.notes || '',
        regulations: row.regulations || '',
        tech_integration: row.tech_integration || '',
        priority: row.priority || 'P1',
        complexity: row.complexity || 'Medium',
        status: row.status || 'Planned',
        sort_order: String(row.sort_order ?? 0),
      })
    } else if (tab === 'integrations') {
      setForm({
        name: row.name || '',
        integration_type: row.integration_type || '',
        purpose: row.purpose || '',
        used_in: row.used_in || '',
        protocol: row.protocol || '',
        status: row.status || 'Planned',
        sort_order: String(row.sort_order ?? 0),
      })
    } else {
      setForm({
        title: row.title || '',
        description: row.description || '',
        steps_to_reproduce: row.steps_to_reproduce || '',
        expected_result: row.expected_result || '',
        actual_result: row.actual_result || '',
        module_no: String(row.module_no ?? ''),
        feature: row.feature != null ? String(row.feature) : '',
        severity: row.severity || 'medium',
        page_url: row.page_url || '',
      })
    }
    setModal('edit')
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (tab === 'modules') {
        if (modal === 'edit' && editing) await updateBugModule(editing.id, form)
        else await createBugModule(form)
      } else if (tab === 'features') {
        if (modal === 'edit' && editing) await updateBugFeature(editing.id, form)
        else await createBugFeature(form)
      } else if (tab === 'integrations') {
        if (modal === 'edit' && editing) await updateBugIntegration(editing.id, form)
        else await createBugIntegration(form)
      } else if (modal === 'edit' && editing) {
        await updateBugReport(editing.id, {
          ...form,
          feature: form.feature ? form.feature : null,
        })
      } else {
        await createBugReport({
          ...form,
          feature: form.feature ? form.feature : null,
        })
      }
      setStatus({ type: 'success', message: modal === 'edit' ? 'Updated.' : 'Created.' })
      setModal(null)
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not save.') })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      if (tab === 'modules') await deleteBugModule(deleteTarget.id)
      else if (tab === 'features') await deleteBugFeature(deleteTarget.id)
      else if (tab === 'integrations') await deleteBugIntegration(deleteTarget.id)
      else await deleteBugReport(deleteTarget.id)
      setStatus({ type: 'success', message: 'Deleted.' })
      setDeleteTarget(null)
      await load()
    } catch (err) {
      setStatus({ type: 'error', message: apiErrorMessage(err, 'Could not delete.') })
    } finally {
      setDeleting(false)
    }
  }

  const summaryCards = () => {
    if (!summary || typeof summary !== 'object') return null
    const entries = Object.entries(summary)
      .filter(([, v]) => typeof v === 'number' || typeof v === 'string')
      .slice(0, 6)
    if (!entries.length) return null
    return (
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {entries.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-stone-200 bg-white px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wide text-stone-400">
              {k.replace(/_/g, ' ')}
            </p>
            <p className="text-sm font-bold text-stone-900">{String(v)}</p>
          </div>
        ))}
      </div>
    )
  }

  const renderTable = () => {
    if (tab === 'modules') {
      return (
        <table className="min-w-full text-left text-sm">
          <thead className={tableHeadClass}>
            <tr>
              <th className="px-3 py-2">No</th>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Phase</th>
              <th className="px-3 py-2">Complexity</th>
              <th className="px-3 py-2">Tech stack</th>
              <th className="px-3 py-2">New</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50/80">
                <td className="px-3 py-2 tabular-nums">{r.module_no}</td>
                <td className="px-3 py-2 font-medium">{r.name}</td>
                <td className="px-3 py-2">{r.phase}</td>
                <td className="px-3 py-2">{r.complexity}</td>
                <td className="px-3 py-2">{r.tech_stack || '—'}</td>
                <td className="px-3 py-2">{r.is_new ? 'Yes' : 'No'}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className={`${btnGhost} !p-1.5`} aria-label="Edit" onClick={() => openEdit(r)}>
                    <FiEdit2 className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className={`${btnGhost} !p-1.5 text-rose-600`} aria-label="Delete" onClick={() => setDeleteTarget(r)}>
                    <FiTrash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )
    }
    if (tab === 'features') {
      return (
        <table className="min-w-full text-left text-sm">
          <thead className={tableHeadClass}>
            <tr>
              <th className="px-3 py-2">Feature ID</th>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Module</th>
              <th className="px-3 py-2">Group</th>
              <th className="px-3 py-2">Priority</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50/80">
                <td className="px-3 py-2 font-mono text-xs">{r.feature_id}</td>
                <td className="px-3 py-2 font-medium">{r.name}</td>
                <td className="px-3 py-2">{r.module_no}</td>
                <td className="px-3 py-2">{r.group || '—'}</td>
                <td className="px-3 py-2">{r.priority}</td>
                <td className="px-3 py-2">{r.status}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className={`${btnGhost} !p-1.5`} aria-label="Edit" onClick={() => openEdit(r)}>
                    <FiEdit2 className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className={`${btnGhost} !p-1.5 text-rose-600`} aria-label="Delete" onClick={() => setDeleteTarget(r)}>
                    <FiTrash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )
    }
    if (tab === 'integrations') {
      return (
        <table className="min-w-full text-left text-sm">
          <thead className={tableHeadClass}>
            <tr>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Protocol</th>
              <th className="px-3 py-2">Used in</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50/80">
                <td className="px-3 py-2 font-medium">{r.name}</td>
                <td className="px-3 py-2">{r.integration_type}</td>
                <td className="px-3 py-2">{r.protocol}</td>
                <td className="px-3 py-2">{r.used_in}</td>
                <td className="px-3 py-2">{r.status}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className={`${btnGhost} !p-1.5`} aria-label="Edit" onClick={() => openEdit(r)}>
                    <FiEdit2 className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className={`${btnGhost} !p-1.5 text-rose-600`} aria-label="Delete" onClick={() => setDeleteTarget(r)}>
                    <FiTrash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )
    }
    return (
      <table className="min-w-full text-left text-sm">
        <thead className={tableHeadClass}>
          <tr>
            <th className="px-3 py-2">Title</th>
            <th className="px-3 py-2">Module</th>
            <th className="px-3 py-2">Severity</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Page</th>
            <th className="px-3 py-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50/80">
              <td className="px-3 py-2 font-medium">{r.title}</td>
              <td className="px-3 py-2">{r.module_no}</td>
              <td className="px-3 py-2 capitalize">{r.severity}</td>
              <td className="px-3 py-2">{r.status || '—'}</td>
              <td className="px-3 py-2 max-w-[180px] truncate text-xs text-stone-500">{r.page_url || '—'}</td>
              <td className="px-3 py-2 text-right">
                <button type="button" className={`${btnGhost} !p-1.5`} aria-label="Edit" onClick={() => openEdit(r)}>
                  <FiEdit2 className="h-3.5 w-3.5" />
                </button>
                <button type="button" className={`${btnGhost} !p-1.5 text-rose-600`} aria-label="Delete" onClick={() => setDeleteTarget(r)}>
                  <FiTrash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  const renderForm = () => {
    if (tab === 'modules') {
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="m-no" label="Module no" required>
            <input id="m-no" type="number" className={fieldClass} value={form.module_no} onChange={(e) => set('module_no', e.target.value)} required />
          </Field>
          <Field id="m-name" label="Name" required>
            <input id="m-name" className={fieldClass} value={form.name} onChange={(e) => set('name', e.target.value)} required />
          </Field>
          <Field id="m-phase" label="Phase" required>
            <input id="m-phase" type="number" className={fieldClass} value={form.phase} onChange={(e) => set('phase', e.target.value)} required />
          </Field>
          <Field id="m-complexity" label="Complexity" required>
            <select id="m-complexity" className={fieldClass} value={form.complexity} onChange={(e) => set('complexity', e.target.value)}>
              {COMPLEXITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field id="m-stack" label="Tech stack" required>
            <input id="m-stack" className={fieldClass} value={form.tech_stack} onChange={(e) => set('tech_stack', e.target.value)} required />
          </Field>
          <Field id="m-new" label="Is new">
            <select id="m-new" className={fieldClass} value={form.is_new ? 'yes' : 'no'} onChange={(e) => set('is_new', e.target.value === 'yes')}>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </Field>
        </div>
      )
    }
    if (tab === 'features') {
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="f-mod" label="Module no" required>
            <select id="f-mod" className={fieldClass} value={form.module_no} onChange={(e) => set('module_no', e.target.value)} required>
              <option value="">Select module…</option>
              {modulesForSelect.map((m) => (
                <option key={m.id} value={m.module_no}>{m.module_no} — {m.name}</option>
              ))}
            </select>
          </Field>
          <Field id="f-fid" label="Feature ID" required>
            <input id="f-fid" className={fieldClass} value={form.feature_id} onChange={(e) => set('feature_id', e.target.value)} required />
          </Field>
          <Field id="f-name" label="Name" required>
            <input id="f-name" className={fieldClass} value={form.name} onChange={(e) => set('name', e.target.value)} required />
          </Field>
          <Field id="f-group" label="Group" required>
            <input id="f-group" className={fieldClass} value={form.group} onChange={(e) => set('group', e.target.value)} required />
          </Field>
          <Field id="f-pri" label="Priority" required>
            <select id="f-pri" className={fieldClass} value={form.priority} onChange={(e) => set('priority', e.target.value)}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field id="f-cx" label="Complexity" required>
            <select id="f-cx" className={fieldClass} value={form.complexity} onChange={(e) => set('complexity', e.target.value)}>
              {COMPLEXITIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field id="f-st" label="Status" required>
            <select id="f-st" className={fieldClass} value={form.status} onChange={(e) => set('status', e.target.value)}>
              {FEATURE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field id="f-sort" label="Sort order">
            <input id="f-sort" type="number" className={fieldClass} value={form.sort_order} onChange={(e) => set('sort_order', e.target.value)} />
          </Field>
          <Field id="f-notes" label="Notes">
            <input id="f-notes" className={fieldClass} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
          <Field id="f-reg" label="Regulations">
            <input id="f-reg" className={fieldClass} value={form.regulations} onChange={(e) => set('regulations', e.target.value)} />
          </Field>
          <Field id="f-tech" label="Tech integration">
            <input id="f-tech" className={fieldClass} value={form.tech_integration} onChange={(e) => set('tech_integration', e.target.value)} />
          </Field>
        </div>
      )
    }
    if (tab === 'integrations') {
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="i-name" label="Name" required>
            <input id="i-name" className={fieldClass} value={form.name} onChange={(e) => set('name', e.target.value)} required />
          </Field>
          <Field id="i-type" label="Type" required>
            <input id="i-type" className={fieldClass} value={form.integration_type} onChange={(e) => set('integration_type', e.target.value)} required />
          </Field>
          <Field id="i-purpose" label="Purpose" required>
            <input id="i-purpose" className={fieldClass} value={form.purpose} onChange={(e) => set('purpose', e.target.value)} required />
          </Field>
          <Field id="i-used" label="Used in" required>
            <input id="i-used" className={fieldClass} value={form.used_in} onChange={(e) => set('used_in', e.target.value)} required />
          </Field>
          <Field id="i-proto" label="Protocol" required>
            <input id="i-proto" className={fieldClass} value={form.protocol} onChange={(e) => set('protocol', e.target.value)} required />
          </Field>
          <Field id="i-st" label="Status" required>
            <select id="i-st" className={fieldClass} value={form.status} onChange={(e) => set('status', e.target.value)}>
              {INTEGRATION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field id="i-sort" label="Sort order">
            <input id="i-sort" type="number" className={fieldClass} value={form.sort_order} onChange={(e) => set('sort_order', e.target.value)} />
          </Field>
        </div>
      )
    }
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="b-title" label="Title" required>
          <input id="b-title" className={fieldClass} value={form.title} onChange={(e) => set('title', e.target.value)} required />
        </Field>
        <Field id="b-sev" label="Severity" required>
          <select id="b-sev" className={fieldClass} value={form.severity} onChange={(e) => set('severity', e.target.value)}>
            {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field id="b-mod" label="Module no" required>
          <select id="b-mod" className={fieldClass} value={form.module_no} onChange={(e) => set('module_no', e.target.value)} required>
            <option value="">Select module…</option>
            {modulesForSelect.map((m) => (
              <option key={m.id} value={m.module_no}>{m.module_no} — {m.name}</option>
            ))}
          </select>
        </Field>
        <Field id="b-feat" label="Feature id (optional)">
          <input id="b-feat" className={fieldClass} value={form.feature} onChange={(e) => set('feature', e.target.value)} placeholder="Leave blank if none" />
        </Field>
        <div className="sm:col-span-2">
          <Field id="b-desc" label="Description" required>
            <textarea id="b-desc" className={fieldClass} rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} required />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field id="b-steps" label="Steps to reproduce" required>
            <textarea id="b-steps" className={fieldClass} rows={2} value={form.steps_to_reproduce} onChange={(e) => set('steps_to_reproduce', e.target.value)} required />
          </Field>
        </div>
        <Field id="b-exp" label="Expected result" required>
          <textarea id="b-exp" className={fieldClass} rows={2} value={form.expected_result} onChange={(e) => set('expected_result', e.target.value)} required />
        </Field>
        <Field id="b-act" label="Actual result" required>
          <textarea id="b-act" className={fieldClass} rows={2} value={form.actual_result} onChange={(e) => set('actual_result', e.target.value)} required />
        </Field>
        <div className="sm:col-span-2">
          <Field id="b-url" label="Page URL" required>
            <input id="b-url" className={fieldClass} value={form.page_url} onChange={(e) => set('page_url', e.target.value)} required />
          </Field>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {embedded ? null : (
        <PageHeader
          eyebrow="Platform"
          title="Bug Report"
          description="Modules, features, integrations, and bug reports from Apidog Bug Report APIs."
        />
      )}

      {status ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-white p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              tab === t.id ? 'bg-brand-500 text-white' : 'text-stone-600 hover:bg-stone-50'
            }`}
            onClick={() => {
              setTab(t.id)
              setSearch('')
              setStatus(null)
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {summaryCards()}

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <label className={labelClass} htmlFor="br-search">Search</label>
          <input
            id="br-search"
            className={fieldClass}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
          />
        </div>
        <button type="button" className={btnSecondary} onClick={load} disabled={loading}>
          <FiRefreshCw className="h-4 w-4" />
          Refresh
        </button>
        <button type="button" className={btnPrimary} onClick={openCreate}>
          <FiPlus className="h-4 w-4" />
          Add
        </button>
        <span className="text-xs text-stone-500">{count} records</span>
      </div>

      {error ? <ErrorState message={error} onRetry={load} /> : null}
      {loading ? <LoadingState label="Loading…" /> : null}
      {!loading && !error ? (
        rows.length === 0 ? (
          <EmptyState title="No records" hint="Add one or adjust search." />
        ) : (
          <div className={tableWrapClass}>
            <div className="overflow-x-auto">{renderTable()}</div>
          </div>
        )
      ) : null}

      <Modal
        open={Boolean(modal)}
        title={`${modal === 'edit' ? 'Edit' : 'Add'} ${TABS.find((t) => t.id === tab)?.label.slice(0, -1) || 'item'}`}
        onClose={() => setModal(null)}
        wide
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" form="bug-report-form" className={btnPrimary} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        }
      >
        <form id="bug-report-form" onSubmit={handleSave}>{renderForm()}</form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete record?"
        message="This cannot be undone."
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}

export default BugReportPage
