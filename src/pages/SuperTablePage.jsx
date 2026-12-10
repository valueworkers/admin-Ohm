import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FiDownload,
  FiLoader,
  FiMinus,
  FiPlus,
  FiRefreshCw,
  FiSave,
  FiUpload,
} from 'react-icons/fi'
import {
  createBugFeature,
  createBugIntegration,
  createBugModule,
  createBugReport,
  fetchBugFeatures,
  fetchBugIntegrations,
  fetchBugModules,
  fetchBugReports,
  updateBugFeature,
  updateBugIntegration,
  updateBugModule,
  updateBugReport,
} from '../api/bugReport'
import PageHeader from '../components/ui/PageHeader'
import StatusBanner from '../components/ui/StatusBanner'
import { apiErrorMessage } from '../utils/errors'
import {
  downloadBugReportExcelTemplate,
  downloadBugReportExcelWorkbook,
  parseBugReportExcelFile,
} from '../utils/bugReportExcel'
import { btnGhost, btnPrimary, btnSecondary } from '../utils/ui'

const MIN_COL_W = 72
const DEF_COL_W = 140
const MAX_COL_W = 480
const MIN_ROW_H = 28
const DEF_ROW_H = 32
const MAX_ROW_H = 120
const GUTTER_W = 48
const EMPTY_PAD = 8

/** Column keys = GET/POST body attributes; headers = attribute with first letter uppercase. */
const SKIP_HEADER_KEYS = new Set(['id', 'pk', 'features', 'module', 'created_at', 'updated_at'])

const headerLabel = (key) => {
  const s = String(key || '')
  if (!s) return s
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const col = (key) => ({ key, label: headerLabel(key) })

const SHEET_DEFS = [
  {
    id: 'modules',
    kind: 'modules',
    name: 'Modules',
    columns: [
      col('module_no'),
      col('name'),
      col('phase'),
      col('complexity'),
      col('tech_stack'),
      col('is_new'),
    ],
  },
  {
    id: 'features',
    kind: 'features',
    name: 'Features',
    columns: [
      col('module_no'),
      col('feature_id'),
      col('name'),
      col('group'),
      col('priority'),
      col('complexity'),
      col('status'),
      col('sort_order'),
      col('notes'),
      col('regulations'),
      col('tech_integration'),
    ],
  },
  {
    id: 'integrations',
    kind: 'integrations',
    name: 'Integrations',
    columns: [
      col('name'),
      col('integration_type'),
      col('purpose'),
      col('used_in'),
      col('protocol'),
      col('status'),
      col('sort_order'),
    ],
  },
  {
    id: 'reports',
    kind: 'reports',
    name: 'Bug reports',
    columns: [
      col('title'),
      col('module_no'),
      col('feature'),
      col('severity'),
      col('page_url'),
      col('description'),
      col('steps_to_reproduce'),
      col('expected_result'),
      col('actual_result'),
      col('status'),
      col('assignee'),
      col('reporter'),
    ],
  },
]

const isScalarAttr = (v) =>
  v == null || ['string', 'number', 'boolean'].includes(typeof v)

/** Prefer known columns, then append any extra scalar attrs from GET rows. */
const columnsFromApiRows = (baseColumns, rows = []) => {
  const byKey = new Map(baseColumns.map((c) => [c.key, c]))
  const extra = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    for (const [key, val] of Object.entries(row)) {
      if (SKIP_HEADER_KEYS.has(key) || byKey.has(key) || extra.some((c) => c.key === key)) continue
      if (!isScalarAttr(val)) continue
      extra.push(col(key))
    }
  }
  return [...baseColumns, ...extra]
}

const padArray = (arr, len, fill) => {
  const next = Array.isArray(arr) ? [...arr] : []
  while (next.length < len) next.push(typeof fill === 'function' ? fill() : fill)
  return next.slice(0, Math.max(len, next.length))
}

const fitWidths = (colCount, existing = []) =>
  padArray(existing, colCount, DEF_COL_W).map((w) =>
    Math.min(MAX_COL_W, Math.max(MIN_COL_W, Number(w) || DEF_COL_W)),
  )

const fitHeights = (rowCount, existing = []) =>
  padArray(existing, rowCount, DEF_ROW_H).map((h) =>
    Math.min(MAX_ROW_H, Math.max(MIN_ROW_H, Number(h) || DEF_ROW_H)),
  )

const blankRows = (cols, count) =>
  Array.from({ length: count }, () => Array.from({ length: cols }, () => ''))

const asYesNo = (v) => {
  if (v === true || v === 'true' || v === 1 || v === '1') return 'yes'
  if (typeof v === 'string' && v.toLowerCase() === 'yes') return 'yes'
  return 'no'
}

const parseYesNo = (v) => {
  const s = String(v || '')
    .trim()
    .toLowerCase()
  return s === 'yes' || s === 'y' || s === 'true' || s === '1'
}

const rowToCells = (def, row) =>
  def.columns.map((col) => {
    const v = row[col.key]
    if (col.key === 'is_new') return asYesNo(v)
    if (v == null) return ''
    return String(v)
  })

const cellsToForm = (def, cells, id) => {
  const form = { id: id || '' }
  def.columns.forEach((col, i) => {
    const raw = String(cells[i] ?? '').trim()
    if (col.key === 'is_new') form.is_new = parseYesNo(raw)
    else if (
      ['module_no', 'phase', 'sort_order'].includes(col.key) ||
      (col.key === 'feature' && raw && /^\d+$/.test(raw))
    ) {
      if (raw === '') form[col.key] = ''
      else {
        const n = Number(raw)
        form[col.key] = Number.isFinite(n) ? n : raw
      }
    } else form[col.key] = raw
  })
  if (form.feature === '' || form.feature == null) form.feature = null
  return form
}

const isRowEmpty = (cells) => !(cells || []).some((c) => String(c || '').trim())

const missingFieldsForRow = (def, form) => {
  const missing = []
  const needNum = (key, label) => {
    const v = form[key]
    if (v === '' || v == null || !Number.isFinite(Number(v))) missing.push(label)
  }
  const needText = (key, label) => {
    if (!String(form[key] || '').trim()) missing.push(label)
  }
  // Required = what create APIs need; other fields get defaults in createBug*.
  if (def.kind === 'modules') {
    needNum('module_no', 'Module no (number, e.g. 1)')
    needText('name', 'Name')
  } else if (def.kind === 'features') {
    needNum('module_no', 'Module no (number)')
    needText('feature_id', 'Feature ID')
    needText('name', 'Name')
  } else if (def.kind === 'integrations') {
    needText('name', 'Name')
  } else if (def.kind === 'reports') {
    needText('title', 'Title')
    needNum('module_no', 'Module no (number)')
  }
  return missing
}

const isRowSavable = (def, form) => missingFieldsForRow(def, form).length === 0

const buildSheetFromRows = (def, rows = [], prevSheet = null) => {
  // Headers = GET attribute names (same keys as API body).
  const columns = columnsFromApiRows(def.columns, rows)
  const sheetDef = { ...def, columns }
  const cols = columns.length
  const dataCells = rows.map((r) => rowToCells(sheetDef, r))
  const ids = rows.map((r) => String(r.id || ''))
  const cells = [...dataCells, ...blankRows(cols, Math.max(EMPTY_PAD, 4))]
  const nextIds = padArray(ids, cells.length, '')
  const headers = columns.map((c) => c.label || headerLabel(c.key))
  return {
    id: def.id,
    kind: def.kind,
    name: def.name,
    columns,
    headers,
    locked: true,
    cells,
    ids: nextIds,
    colWidths: fitWidths(cols, prevSheet?.colWidths),
    rowHeights: fitHeights(cells.length, prevSheet?.rowHeights),
  }
}

const emptyWorkbook = () => {
  const sheets = SHEET_DEFS.map((d) => buildSheetFromRows(d, []))
  return { sheets, activeId: sheets[0].id }
}

const SuperTablePage = () => {
  const boot = useMemo(() => emptyWorkbook(), [])
  const [sheets, setSheets] = useState(boot.sheets)
  const [activeId, setActiveId] = useState(boot.activeId)
  const [status, setStatus] = useState(null)
  const [active, setActive] = useState({ r: 0, c: 0 })
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const dragRef = useRef(null)
  const inputRefs = useRef(new Map())
  const fileInputRef = useRef(null)

  const activeSheet = sheets.find((s) => s.id === activeId) || sheets[0]
  const baseDef = SHEET_DEFS.find((d) => d.id === activeSheet?.id) || SHEET_DEFS[0]
  const columns = activeSheet?.columns?.length ? activeSheet.columns : baseDef.columns
  const def = useMemo(
    () => ({ ...baseDef, columns }),
    [baseDef, columns],
  )
  const cells = activeSheet?.cells || blankRows(columns.length, EMPTY_PAD)
  const colWidths = activeSheet?.colWidths || fitWidths(columns.length)
  const rowHeights = activeSheet?.rowHeights || fitHeights(cells.length)
  const colCount = columns.length
  const rowCount = cells.length
  // Header row = API attributes with first letter uppercase (Module_no, Name, …)
  const headers = useMemo(() => {
    const custom = activeSheet?.headers
    return columns.map((c, i) => {
      const h = custom?.[i]
      return h != null && String(h).trim() ? String(h) : c.label || headerLabel(c.key)
    })
  }, [activeSheet?.headers, columns])

  const loadAll = useCallback(async () => {
    setLoading(true)
    setStatus(null)
    try {
      const [modules, features, integrations, reports] = await Promise.all([
        fetchBugModules({ pageSize: 100 }),
        fetchBugFeatures({ pageSize: 100 }),
        fetchBugIntegrations({ pageSize: 100 }),
        fetchBugReports({ pageSize: 100 }),
      ])
      let nextSheets = []
      setSheets((prev) => {
        const byId = Object.fromEntries(prev.map((s) => [s.id, s]))
        nextSheets = [
          buildSheetFromRows(SHEET_DEFS[0], modules.results, byId.modules),
          buildSheetFromRows(SHEET_DEFS[1], features.results, byId.features),
          buildSheetFromRows(SHEET_DEFS[2], integrations.results, byId.integrations),
          buildSheetFromRows(SHEET_DEFS[3], reports.results, byId.reports),
        ]
        return nextSheets
      })
      setActiveId((prev) => nextSheets.find((s) => s.id === prev)?.id || nextSheets[0].id)
      setStatus({
        type: 'success',
        message: `Loaded Modules ${modules.count}, Features ${features.count}, Integrations ${integrations.count}, Bug reports ${reports.count}.`,
      })
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not load bug report sheets.'),
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  useEffect(() => {
    const onMove = (e) => {
      const drag = dragRef.current
      if (!drag) return
      if (drag.type === 'col') {
        const next = Math.min(
          MAX_COL_W,
          Math.max(MIN_COL_W, drag.startSize + (e.clientX - drag.startPos)),
        )
        setSheets((prev) =>
          prev.map((s) => {
            if (s.id !== activeId) return s
            const widths = [...(s.colWidths || [])]
            widths[drag.index] = next
            return { ...s, colWidths: widths }
          }),
        )
      } else if (drag.type === 'row') {
        const next = Math.min(
          MAX_ROW_H,
          Math.max(MIN_ROW_H, drag.startSize + (e.clientY - drag.startPos)),
        )
        setSheets((prev) =>
          prev.map((s) => {
            if (s.id !== activeId) return s
            const heights = [...(s.rowHeights || [])]
            heights[drag.index] = next
            return { ...s, rowHeights: heights }
          }),
        )
      }
    }
    const onUp = () => {
      dragRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [activeId])

  const patchActiveSheet = useCallback(
    (patcher) => {
      setSheets((prev) => prev.map((s) => (s.id === activeId ? patcher(s) : s)))
    },
    [activeId],
  )

  const setHeader = useCallback(
    (index, value) => {
      patchActiveSheet((s) => {
        const cols = s.columns?.length ? s.columns : columns
        const next = padArray(
          s.headers || cols.map((c) => c.label || headerLabel(c.key)),
          colCount,
          '',
        )
        next[index] = value
        return { ...s, headers: next }
      })
    },
    [colCount, columns, patchActiveSheet],
  )

  const updateActiveCells = useCallback(
    (updater) => {
      patchActiveSheet((s) => {
        const nextCells = typeof updater === 'function' ? updater(s.cells) : updater
        const ids = padArray(s.ids || [], nextCells.length, '')
        return {
          ...s,
          cells: nextCells,
          ids,
          colWidths: fitWidths(nextCells[0]?.length || s.columns.length, s.colWidths),
          rowHeights: fitHeights(nextCells.length, s.rowHeights),
        }
      })
    },
    [patchActiveSheet],
  )

  const setCell = useCallback(
    (r, c, value) => {
      updateActiveCells((prev) =>
        prev.map((row, ri) =>
          ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row,
        ),
      )
    },
    [updateActiveCells],
  )

  const focusCell = (r, c) => {
    setActive({ r, c })
    requestAnimationFrame(() => {
      inputRefs.current.get(`${r}:${c}`)?.focus()
    })
  }

  const startColResize = (index, e) => {
    e.preventDefault()
    e.stopPropagation()
    dragRef.current = {
      type: 'col',
      index,
      startPos: e.clientX,
      startSize: colWidths[index] || DEF_COL_W,
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const startRowResize = (index, e) => {
    e.preventDefault()
    e.stopPropagation()
    dragRef.current = {
      type: 'row',
      index,
      startPos: e.clientY,
      startSize: rowHeights[index] || DEF_ROW_H,
    }
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
  }

  const addRow = () => {
    updateActiveCells((prev) => [
      ...prev,
      Array.from({ length: prev[0]?.length || colCount }, () => ''),
    ])
  }

  const insertRowAt = (at) => {
    patchActiveSheet((s) => {
      const nextCells = [...s.cells]
      const nextIds = [...(s.ids || [])]
      nextCells.splice(at, 0, Array.from({ length: colCount }, () => ''))
      nextIds.splice(at, 0, '')
      return {
        ...s,
        cells: nextCells,
        ids: padArray(nextIds, nextCells.length, ''),
        rowHeights: fitHeights(nextCells.length, s.rowHeights),
      }
    })
    focusCell(at, active.c)
  }

  const deleteRowAt = (at) => {
    if (rowCount <= 1) {
      setStatus({ type: 'error', message: 'Keep at least one row.' })
      return
    }
    patchActiveSheet((s) => {
      const nextCells = s.cells.filter((_, i) => i !== at)
      const nextIds = (s.ids || []).filter((_, i) => i !== at)
      return {
        ...s,
        cells: nextCells,
        ids: nextIds,
        rowHeights: fitHeights(nextCells.length, s.rowHeights),
      }
    })
    focusCell(Math.min(at, rowCount - 2), active.c)
  }

  const postRow = async (kind, form) => {
    if (kind === 'modules') return createBugModule(form)
    if (kind === 'features') return createBugFeature(form)
    if (kind === 'integrations') return createBugIntegration(form)
    return createBugReport(form)
  }

  const putRow = async (kind, id, form) => {
    if (kind === 'modules') return updateBugModule(id, form)
    if (kind === 'features') return updateBugFeature(id, form)
    if (kind === 'integrations') return updateBugIntegration(id, form)
    return updateBugReport(id, form)
  }

  /**
   * Save sheet rows against Bug Report APIs:
   * - new row (no id) → POST …/modules|features|integrations|bug-reports/
   * - existing row (has id) → PUT …/{id}/
   * Empty rows drop stale ids so a later fill uses POST.
   */
  const saveSheet = async (sheet) => {
    const base = SHEET_DEFS.find((d) => d.id === sheet.id)
    if (!base) return { created: 0, updated: 0, skipped: 0, problems: [] }
    const sheetDef = {
      ...base,
      columns: sheet.columns?.length ? sheet.columns : base.columns,
    }

    let created = 0
    let updated = 0
    let skipped = 0
    const problems = []
    const nextIds = padArray(sheet.ids || [], sheet.cells.length, '')

    for (let i = 0; i < sheet.cells.length; i += 1) {
      const rowCells = sheet.cells[i]
      if (isRowEmpty(rowCells)) {
        nextIds[i] = ''
        continue
      }
      const existingId = String(nextIds[i] || '').trim()
      const form = cellsToForm(sheetDef, rowCells, existingId)
      const missing = missingFieldsForRow(sheetDef, form)
      if (missing.length) {
        skipped += 1
        problems.push(`Row ${i + 1}: need ${missing.join(', ')}`)
        continue
      }

      if (existingId) {
        await putRow(sheetDef.kind, existingId, form)
        nextIds[i] = existingId
        updated += 1
      } else {
        // POST create — Modules / Features / Integrations / Bug reports
        const saved = await postRow(sheetDef.kind, form)
        nextIds[i] = String(saved?.id || '')
        created += 1
      }
    }

    setSheets((prev) =>
      prev.map((s) =>
        s.id === sheet.id ? { ...s, ids: padArray(nextIds, s.cells.length, '') } : s,
      ),
    )
    return { created, updated, skipped, problems }
  }

  const handleSave = async () => {
    setSaving(true)
    setStatus(null)
    try {
      const sheet = sheets.find((s) => s.id === activeId) || activeSheet
      const result = await saveSheet(sheet)
      if (!result.created && !result.updated) {
        const why =
          result.problems?.length > 0
            ? result.problems.slice(0, 3).join(' · ')
            : 'Fill a complete row, then Save.'
        setStatus({
          type: 'error',
          message: `Nothing to POST on ${sheet.name}. ${why}`,
        })
      } else {
        setStatus({
          type: 'success',
          message: `${sheet.name}: POST ${result.created} new · PUT ${result.updated} existing${
            result.skipped ? ` · skipped ${result.skipped} incomplete` : ''
          }.`,
        })
        await loadAll()
      }
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, `Could not save ${activeSheet?.name || 'sheet'}.`),
      })
    } finally {
      setSaving(false)
    }
  }

  const handleSaveAll = async () => {
    setSaving(true)
    setStatus(null)
    try {
      let created = 0
      let updated = 0
      let skipped = 0
      for (const sheet of sheets) {
        const r = await saveSheet(sheet)
        created += r.created
        updated += r.updated
        skipped += r.skipped
      }
      if (!created && !updated) {
        setStatus({
          type: 'error',
          message:
            'Nothing to POST. Add data on empty rows (footer shows “new row”), then Save.',
        })
      } else {
        setStatus({
          type: 'success',
          message: `All sheets: POST ${created} new · PUT ${updated} existing${
            skipped ? ` · skipped ${skipped} incomplete` : ''
          }.`,
        })
        await loadAll()
      }
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not save sheets.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const downloadTemplate = () => {
    try {
      downloadBugReportExcelTemplate({ includeExample: true })
      setStatus({
        type: 'success',
        message:
          'Downloaded bug-report-template.xlsx — 4 sheets: Modules, Features, Integrations, Bug reports.',
      })
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Could not download template.' })
    }
  }

  const exportWorkbook = () => {
    try {
      downloadBugReportExcelWorkbook(sheets)
      setStatus({
        type: 'success',
        message: 'Downloaded bug-report-workbook.xlsx with all 4 sheets.',
      })
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Could not export workbook.' })
    }
  }

  const onImportFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLoading(true)
    setStatus(null)
    try {
      const parsed = await parseBugReportExcelFile(file)
      setSheets((prev) => {
        const byId = Object.fromEntries(prev.map((s) => [s.id, s]))
        return SHEET_DEFS.map((def) => {
          const block = parsed[def.id] || {
            rows: [],
            headers: def.columns.map((c) => c.label || headerLabel(c.key)),
          }
          const rawHeaders = (block.headers || []).map((h) => String(h || '').trim())
          const headerKeys = rawHeaders.map((h) => {
            const lower = h.charAt(0).toLowerCase() + h.slice(1)
            const known = def.columns.find(
              (c) => c.key === h || c.key === lower || c.label === h,
            )
            return known?.key || lower || h
          })
          const importCols =
            headerKeys.length && headerKeys.every((h) => h)
              ? headerKeys.map((key) => col(key))
              : def.columns
          const fakeRows = (block.rows || []).map((cells) => {
            const obj = { id: '' }
            importCols.forEach((c, i) => {
              obj[c.key] = cells[i] ?? ''
            })
            if (def.kind === 'modules') obj.is_new = parseYesNo(obj.is_new)
            return obj
          })
          const sheet = buildSheetFromRows({ ...def, columns: importCols }, fakeRows, byId[def.id])
          sheet.headers = importCols.map((c) => c.label || headerLabel(c.key))
          // Imported rows are always "new" so Save hits POST create.
          sheet.ids = padArray([], sheet.cells.length, '')
          return sheet
        })
      })
      const counts = SHEET_DEFS.map((d) => `${d.name} ${(parsed[d.id]?.rows || []).length}`).join(
        ' · ',
      )
      setStatus({
        type: 'success',
        message: `Imported ${file.name} (${counts}). Review grids, then Save sheet (POST).`,
      })
    } catch (err) {
      setStatus({
        type: 'error',
        message: apiErrorMessage(err, 'Could not import Excel file.'),
      })
    } finally {
      setLoading(false)
    }
  }

  const onPaste = (e, r, c) => {
    const text = e.clipboardData?.getData('text/plain')
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return
    e.preventDefault()
    const pasted = text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter((line, i, arr) => !(i === arr.length - 1 && line === ''))
      .map((line) => line.split('\t'))
    updateActiveCells((prev) => {
      const next = prev.map((row) => [...row])
      let maxR = next.length
      const maxC = colCount
      pasted.forEach((prow, di) => {
        const tr = r + di
        while (tr >= maxR) {
          next.push(Array.from({ length: maxC }, () => ''))
          maxR += 1
        }
        prow.forEach((val, dj) => {
          const tc = c + dj
          if (tc < maxC) next[tr][tc] = val
        })
      })
      return next
    })
  }

  const onCellKeyDown = (e, r, c) => {
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault()
      if (r + 1 < rowCount) focusCell(r + 1, c)
      else {
        addRow()
        focusCell(r + 1, c)
      }
    } else if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) {
      e.preventDefault()
      if (r > 0) focusCell(r - 1, c)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (e.shiftKey) {
        if (c > 0) focusCell(r, c - 1)
        else if (r > 0) focusCell(r - 1, colCount - 1)
      } else if (c + 1 < colCount) focusCell(r, c + 1)
      else if (r + 1 < rowCount) focusCell(r + 1, 0)
      else {
        addRow()
        focusCell(r + 1, 0)
      }
    }
  }

  const tableWidth =
    GUTTER_W + colWidths.slice(0, colCount).reduce((s, w) => s + (w || DEF_COL_W), 0)

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform"
        title="Table"
        description="Apidog Bug Report → 4 sheets. Headers = API attributes (Module_no, Name, …). Save → POST/PUT."
      />

      {status ? <StatusBanner type={status.type} message={status.message} /> : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnSecondary} onClick={loadAll} disabled={loading || saving}>
          {loading ? <FiLoader className="h-4 w-4 animate-spin" /> : <FiRefreshCw className="h-4 w-4" />}
          Reload from API
        </button>
        <button type="button" className={btnPrimary} onClick={handleSave} disabled={loading || saving}>
          {saving ? <FiLoader className="h-4 w-4 animate-spin" /> : <FiSave className="h-4 w-4" />}
          Save sheet (POST)
        </button>
        <button type="button" className={btnSecondary} onClick={handleSaveAll} disabled={loading || saving}>
          <FiSave className="h-4 w-4" />
          Save all (POST)
        </button>
        <button type="button" className={btnSecondary} onClick={addRow} disabled={loading}>
          <FiPlus className="h-4 w-4" />
          Add row
        </button>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => insertRowAt(active.r)}
          disabled={loading}
        >
          Insert row
        </button>
        <button
          type="button"
          className={btnGhost}
          onClick={() => deleteRowAt(active.r)}
          disabled={loading}
        >
          <FiMinus className="h-4 w-4" />
          Delete row
        </button>
        <button type="button" className={btnSecondary} onClick={downloadTemplate} disabled={loading}>
          <FiDownload className="h-4 w-4" />
          Excel template
        </button>
        <button type="button" className={btnSecondary} onClick={exportWorkbook} disabled={loading}>
          <FiDownload className="h-4 w-4" />
          Export .xlsx
        </button>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => fileInputRef.current?.click()}
          disabled={loading || saving}
        >
          <FiUpload className="h-4 w-4" />
          Import .xlsx
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={onImportFile}
        />
        <span className="text-xs text-stone-500">
          {activeSheet?.name}
          {activeSheet?.ids?.[active.r]
            ? ` · id ${activeSheet.ids[active.r]} (Save → PUT)`
            : ' · new row (Save → POST)'}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center gap-2 px-4 py-10 text-sm text-stone-500">
            <FiLoader className="h-4 w-4 animate-spin" />
            Loading sheets from Bug Report APIs…
          </div>
        ) : (
          <div className="overflow-auto max-h-[min(70vh,720px)]">
            <table
              className="border-collapse text-sm table-fixed"
              style={{ width: tableWidth, minWidth: tableWidth }}
            >
              <colgroup>
                <col style={{ width: GUTTER_W }} />
                {headers.map((_, i) => (
                  <col key={i} style={{ width: colWidths[i] || DEF_COL_W }} />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-20">
                <tr>
                  <th
                    className="sticky left-0 z-30 border-b border-r border-stone-200 bg-stone-100 px-1 py-1.5 text-[10px] font-bold uppercase tracking-wide text-stone-400"
                    style={{ width: GUTTER_W }}
                  >
                    #
                  </th>
                  {headers.map((h, i) => (
                    <th
                      key={def.columns[i]?.key || i}
                      className="relative border-b border-r border-stone-200 bg-stone-100 p-0 text-left text-[11px] font-semibold text-stone-600"
                      style={{ width: colWidths[i] || DEF_COL_W }}
                    >
                      <input
                        className="box-border w-full bg-transparent px-2 py-1.5 text-[11px] font-semibold text-stone-700 outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-brand-500"
                        value={h}
                        aria-label={`Column header ${i + 1}`}
                        title="Edit column header (API field stays the same)"
                        onChange={(e) => setHeader(i, e.target.value)}
                      />
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={`Resize ${h}`}
                        className="absolute right-0 top-0 z-10 h-full w-1.5 cursor-col-resize hover:bg-brand-400/70 active:bg-brand-500"
                        onMouseDown={(e) => startColResize(i, e)}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cells.map((row, ri) => (
                  <tr key={ri} className="hover:bg-stone-50/80">
                    <td
                      className="sticky left-0 z-10 relative border-b border-r border-stone-100 bg-stone-50 px-1 text-center text-[11px] font-medium tabular-nums text-stone-400 select-none"
                      style={{ height: rowHeights[ri] || DEF_ROW_H, width: GUTTER_W }}
                    >
                      {ri + 1}
                      <span
                        role="separator"
                        aria-orientation="horizontal"
                        aria-label={`Resize row ${ri + 1}`}
                        className="absolute bottom-0 left-0 z-10 h-1.5 w-full cursor-row-resize hover:bg-brand-400/70 active:bg-brand-500"
                        onMouseDown={(e) => startRowResize(ri, e)}
                      />
                    </td>
                    {row.map((value, ci) => {
                      const isActive = active.r === ri && active.c === ci
                      return (
                        <td
                          key={`${ri}-${ci}`}
                          className={`relative border-b border-r border-stone-100 p-0 ${
                            isActive ? 'ring-2 ring-inset ring-brand-500' : ''
                          }`}
                          style={{
                            width: colWidths[ci] || DEF_COL_W,
                            height: rowHeights[ri] || DEF_ROW_H,
                          }}
                        >
                          <input
                            ref={(el) => {
                              const key = `${ri}:${ci}`
                              if (el) inputRefs.current.set(key, el)
                              else inputRefs.current.delete(key)
                            }}
                            className="box-border w-full bg-transparent px-2 text-sm text-stone-800 outline-none"
                            style={{ height: (rowHeights[ri] || DEF_ROW_H) - 1 }}
                            value={value}
                            aria-label={`${headers[ci] || 'cell'} row ${ri + 1}`}
                            onFocus={() => setActive({ r: ri, c: ci })}
                            onChange={(e) => setCell(ri, ci, e.target.value)}
                            onPaste={(e) => onPaste(e, ri, ci)}
                            onKeyDown={(e) => onCellKeyDown(e, ri, ci)}
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center gap-1 border-t border-stone-200 bg-stone-50 px-2 py-1.5 overflow-x-auto">
          {sheets.map((s) => {
            const isOn = s.id === activeId
            return (
              <button
                key={s.id}
                type="button"
                className={`shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  isOn
                    ? 'border-brand-300 bg-white text-stone-900 shadow-sm'
                    : 'border-transparent text-stone-600 hover:bg-white/80'
                }`}
                onClick={() => {
                  setActiveId(s.id)
                  setActive({ r: 0, c: 0 })
                }}
              >
                {s.name}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default SuperTablePage
