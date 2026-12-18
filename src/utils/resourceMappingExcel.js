import * as XLSX from 'xlsx'

export const RESOURCE_MAPPING_TEMPLATE_HEADERS = [
  'Patient ID*',
  'Date* (YYYY-MM-DD)',
  'Resource ID*',
  'Variant ID',
  'Qty*',
  'UOM',
  'Unit price*',
  'Disc %',
  'GST %',
  'CGST %',
  'SGST %',
  'IGST %',
  'HSN/SAC',
  'Specification',
  'Description',
]

const stamp = () => {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const headerKey = (h) =>
  String(h || '')
    .trim()
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/\(yyyy-mm-dd\)/g, '')
    .replace(/[%/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const HEADER_MAP = {
  'patient id': 'patientId',
  date: 'date',
  'resource id': 'resourceId',
  'variant id': 'variantId',
  qty: 'qty',
  quantity: 'qty',
  uom: 'uom',
  'unit price': 'unitPrice',
  'disc': 'disc',
  'disc %': 'disc',
  gst: 'gst',
  'gst %': 'gst',
  cgst: 'cgst',
  'cgst %': 'cgst',
  sgst: 'sgst',
  'sgst %': 'sgst',
  igst: 'igst',
  'igst %': 'igst',
  'hsn sac': 'hsn',
  hsn: 'hsn',
  specification: 'specification',
  description: 'description',
}

const isIntegerPk = (value) => {
  const s = String(value ?? '').trim()
  if (!s || s.includes('-')) return false
  const n = Number(s)
  return Number.isInteger(n) && n > 0
}

const excelDateToIso = (value) => {
  if (value == null || value === '') return ''
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = (n) => String(n).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (!parsed) return String(value)
    const pad = (n) => String(n).padStart(2, '0')
    return `${parsed.y}-${pad(parsed.m)}-${pad(parsed.d)}`
  }
  const s = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  return s
}

export const downloadResourceMappingTemplate = () => {
  const example = [
    '2381',
    '2026-12-17',
    '1',
    '1',
    '1.00',
    'PCS',
    '35.00',
    '0.00',
    '5.00',
    '2.50',
    '2.50',
    '0.00',
    '9993',
    'Wix · Large',
    '[Wix] Mask',
  ]
  const aoa = [RESOURCE_MAPPING_TEMPLATE_HEADERS, example]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = RESOURCE_MAPPING_TEMPLATE_HEADERS.map((h) => ({
    wch: Math.max(14, h.length + 2),
  }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Mappings')
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `resource-mapping-template-${stamp()}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

const cell = (row, key) => String(row?.[key] ?? '').trim()

export const parseResourceMappingExcel = async (file) => {
  const name = String(file?.name || '').toLowerCase()
  if (!name.endsWith('.xlsx') && !name.endsWith('.xls')) {
    throw new Error('Choose an .xlsx or .xls file.')
  }
  const data = await file.arrayBuffer()
  const wb = XLSX.read(data, { type: 'array', cellDates: true })
  const sheetName = wb.SheetNames[0]
  if (!sheetName) throw new Error('The workbook has no sheets.')
  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
    header: 1,
    defval: '',
    raw: true,
  })
  if (!rawRows.length) throw new Error('The sheet is empty.')

  const headers = (rawRows[0] || []).map(headerKey)
  const colIndex = {}
  headers.forEach((h, i) => {
    const key = HEADER_MAP[h]
    if (key && colIndex[key] == null) colIndex[key] = i
  })

  const missing = []
  if (colIndex.patientId == null) missing.push('Patient ID*')
  if (colIndex.date == null) missing.push('Date* (YYYY-MM-DD)')
  if (colIndex.resourceId == null) missing.push('Resource ID*')
  if (colIndex.qty == null) missing.push('Qty*')
  if (colIndex.unitPrice == null) missing.push('Unit price*')
  if (missing.length) {
    throw new Error(`Missing required columns: ${missing.join(', ')}`)
  }

  const rows = []
  const errors = []
  for (let i = 1; i < rawRows.length; i += 1) {
    const raw = rawRows[i] || []
    const empty = raw.every((c) => String(c ?? '').trim() === '')
    if (empty) continue
    const rec = {
      patientId: cell({ patientId: raw[colIndex.patientId] }, 'patientId'),
      date: excelDateToIso(raw[colIndex.date]),
      resourceId: cell({ resourceId: raw[colIndex.resourceId] }, 'resourceId'),
      variantId:
        colIndex.variantId == null
          ? ''
          : cell({ variantId: raw[colIndex.variantId] }, 'variantId'),
      qty: cell({ qty: raw[colIndex.qty] }, 'qty'),
      unitPrice: cell({ unitPrice: raw[colIndex.unitPrice] }, 'unitPrice'),
    }
    const line = i + 1
    if (!rec.patientId) errors.push(`Row ${line}: Patient ID is required.`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date)) {
      errors.push(`Row ${line}: Date must be YYYY-MM-DD.`)
    }
    if (!isIntegerPk(rec.resourceId)) {
      errors.push(`Row ${line}: Resource ID must be an integer catalog PK (not a Wix UUID).`)
    }
    if (rec.variantId && !isIntegerPk(rec.variantId)) {
      errors.push(`Row ${line}: Variant ID must be an integer catalog PK (not a Wix UUID).`)
    }
    if (!rec.qty || Number.isNaN(Number(rec.qty))) {
      errors.push(`Row ${line}: Qty is required.`)
    }
    if (!rec.unitPrice || Number.isNaN(Number(rec.unitPrice))) {
      errors.push(`Row ${line}: Unit price is required.`)
    }
    rows.push(rec)
  }

  if (!rows.length) throw new Error('No mapping rows found under the header.')
  return { rows, errors }
}
