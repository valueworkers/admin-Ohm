import * as XLSX from 'xlsx'

/** Apidog Bug Report folder → 4 Excel sheets (headers = API attrs, first letter uppercase). */
const headerLabel = (key) => {
  const s = String(key || '')
  if (!s) return s
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const col = (key) => ({ key, label: headerLabel(key) })

export const BUG_REPORT_SHEETS = [
  {
    id: 'modules',
    name: 'Modules',
    columns: [
      col('module_no'),
      col('name'),
      col('phase'),
      col('complexity'),
      col('tech_stack'),
      col('is_new'),
    ],
    example: ['1', 'Auth', '1', 'Medium', 'React, Django', 'no'],
  },
  {
    id: 'features',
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
    example: [
      '1',
      'AUTH-01',
      'Login OTP',
      'Security',
      'P1',
      'Medium',
      'Planned',
      '0',
      '',
      '',
      '',
    ],
  },
  {
    id: 'integrations',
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
    example: ['Razorpay', 'Payment', 'Collect fees', 'Billing', 'REST', 'Planned', '0'],
  },
  {
    id: 'reports',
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
    example: [
      'Login button disabled',
      '1',
      '',
      'medium',
      '/login',
      'Cannot submit',
      '1. Open login 2. Enter OTP',
      'Submit enabled',
      'Submit stays disabled',
      '',
      '',
      '',
    ],
  },
]

const stamp = () => {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const downloadWorkbook = (workbook, filenameBase) => {
  const buf = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${filenameBase}-${stamp()}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

const sheetFromAoA = (aoa) => XLSX.utils.aoa_to_sheet(aoa)

/**
 * Blank template: 4 sheets matching Apidog Bug Report subfolders.
 * Row 1 = API attribute headers, row 2 = example (optional).
 */
export const downloadBugReportExcelTemplate = ({ includeExample = true } = {}) => {
  const wb = XLSX.utils.book_new()
  for (const def of BUG_REPORT_SHEETS) {
    const headers = def.columns.map((c) => c.label || headerLabel(c.key))
    const aoa = includeExample ? [headers, def.example] : [headers]
    const ws = sheetFromAoA(aoa)
    ws['!cols'] = headers.map((h) => ({ wch: Math.max(12, String(h).length + 2) }))
    XLSX.utils.book_append_sheet(wb, ws, def.name)
  }
  downloadWorkbook(wb, 'bug-report-template')
}

/**
 * Export current spreadsheet state (4 sheets) to .xlsx
 * @param {Array<{ name: string, headers?: string[], columns: {key,label}[], cells: string[][] }>} sheets
 */
export const downloadBugReportExcelWorkbook = (sheets = []) => {
  const wb = XLSX.utils.book_new()
  for (const def of BUG_REPORT_SHEETS) {
    const live = sheets.find((s) => s.id === def.id || s.name === def.name)
    const cols = live?.columns?.length ? live.columns : def.columns
    const headers =
      Array.isArray(live?.headers) && live.headers.length
        ? live.headers
        : cols.map((c) => c.label || headerLabel(c.key))
    const dataRows = (live?.cells || [])
      .filter((row) => (row || []).some((c) => String(c ?? '').trim()))
      .map((row) => cols.map((_, i) => String(row[i] ?? '')))
    const aoa = [headers, ...dataRows]
    const ws = sheetFromAoA(aoa)
    ws['!cols'] = headers.map((h) => ({ wch: Math.max(12, String(h).length + 2) }))
    XLSX.utils.book_append_sheet(wb, ws, def.name)
  }
  downloadWorkbook(wb, 'bug-report-workbook')
}

const normalizeHeader = (h) =>
  String(h || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

/**
 * Parse uploaded .xlsx / .xls into { modules, features, integrations, reports }
 * each = { headers, rows: string[][], records: object[] }
 */
export const parseBugReportExcelFile = async (file) => {
  const data = await file.arrayBuffer()
  const wb = XLSX.read(data, { type: 'array' })
  const out = {}

  for (const def of BUG_REPORT_SHEETS) {
    const sheetName =
      wb.SheetNames.find((n) => n.trim().toLowerCase() === def.name.toLowerCase()) ||
      wb.SheetNames.find((n) => n.trim().toLowerCase().includes(def.id)) ||
      null
    if (!sheetName) {
      out[def.id] = {
        headers: def.columns.map((c) => c.label || headerLabel(c.key)),
        rows: [],
        records: [],
      }
      continue
    }
    const ws = wb.Sheets[sheetName]
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false })
    if (!aoa.length) {
      out[def.id] = {
        headers: def.columns.map((c) => c.label || headerLabel(c.key)),
        rows: [],
        records: [],
      }
      continue
    }
    const fileHeaders = (aoa[0] || []).map((h) => String(h ?? ''))
    const body = aoa.slice(1).filter((row) =>
      (row || []).some((c) => String(c ?? '').trim()),
    )

    // Map file columns → API keys by attribute name / label or position.
    const keyByCol = fileHeaders.map((h, i) => {
      const needle = normalizeHeader(h)
      const byKey = def.columns.find((c) => normalizeHeader(c.key) === needle)
      if (byKey) return byKey.key
      const byLabel = def.columns.find((c) => normalizeHeader(c.label) === needle)
      if (byLabel) return byLabel.key
      return def.columns[i]?.key || (needle ? needle.replace(/\s+/g, '_') : null)
    })

    const orderedKeys = def.columns.map((c) => c.key)
    const extraKeys = keyByCol.filter((k) => k && !orderedKeys.includes(k))
    const allKeys = [...orderedKeys, ...extraKeys]

    const rows = body.map((row) =>
      allKeys.map((key) => {
        const idx = keyByCol.indexOf(key)
        if (idx >= 0) return String(row[idx] ?? '')
        return ''
      }),
    )

    const records = rows.map((cells) => {
      const rec = {}
      allKeys.forEach((key, i) => {
        rec[key] = cells[i] ?? ''
      })
      return rec
    })

    out[def.id] = {
      headers: allKeys.map((k) => headerLabel(k)),
      rows,
      records,
    }
  }

  return out
}
