const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN = 40
const VOID_STATUSES = new Set(['VOID', 'VOIDED', 'CANCELLED', 'CANCELED'])

export const isVoidInvoiceStatus = (status) =>
  VOID_STATUSES.has(String(status || '').trim().toUpperCase())

export const normalizeIndianMobile = (value) => {
  let digits = String(value || '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return digits
}

export const isIndianMobile = (value) => /^[6-9]\d{9}$/.test(normalizeIndianMobile(value))

export const pickPhone = (...candidates) => {
  for (const c of candidates) {
    const v = String(c || '').trim()
    if (v) return v
  }
  return ''
}

const clean = (value) =>
  String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')

const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

const money = (v) =>
  `INR ${num(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const shortDate = (v) => {
  const s = String(v || '').trim()
  return s ? s.slice(0, 10) : '-'
}

const wrap = (text, font, size, width) => {
  const out = []
  for (const para of clean(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean)
    if (!words.length) {
      out.push('')
      continue
    }
    let line = ''
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next
        continue
      }
      if (line) out.push(line)
      if (font.widthOfTextAtSize(word, size) <= width) {
        line = word
        continue
      }
      let chunk = ''
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > width) {
          out.push(chunk)
          chunk = ch
        } else {
          chunk += ch
        }
      }
      line = chunk
    }
    if (line) out.push(line)
  }
  return out
}

const dataUrlBytes = (dataUrl) => {
  const m = /^data:(image\/(?:png|jpeg|jpg));base64,(.+)$/i.exec(String(dataUrl || ''))
  if (!m) return null
  try {
    const bin = atob(m[2])
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
    return { kind: /png/i.test(m[1]) ? 'png' : 'jpg', bytes }
  } catch {
    return null
  }
}

const loadLogo = async (pdf, logoUrl) => {
  const src = String(logoUrl || '').trim()
  if (!src) return null
  try {
    let parsed = dataUrlBytes(src)
    if (!parsed && (/^https?:/i.test(src) || src.startsWith('/'))) {
      const res = await fetch(src)
      if (!res.ok) return null
      const type = res.headers.get('content-type') || ''
      if (!/png|jpe?g/i.test(type)) return null
      parsed = {
        kind: /png/i.test(type) ? 'png' : 'jpg',
        bytes: new Uint8Array(await res.arrayBuffer()),
      }
    }
    if (!parsed) return null
    return parsed.kind === 'png' ? await pdf.embedPng(parsed.bytes) : await pdf.embedJpg(parsed.bytes)
  } catch {
    return null
  }
}

/**
 * Build an invoice PDF in the browser.
 * doc: { organization, email, phone, gstin, logoUrl, invoiceNumber, patient, patientAddress,
 *        date, dueDate, status, lines: [{ date, item, hsn, qty, uom, rate, gst, taxable, amount }],
 *        subtotal, tax, total, notes, terms }
 */
export const buildInvoicePdf = async (doc = {}) => {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const INK = rgb(0.118, 0.118, 0.173)
  const MUTED = rgb(0.42, 0.4, 0.38)
  const LINE = rgb(0.85, 0.83, 0.81)
  const HEAD_BG = rgb(0.96, 0.95, 0.94)
  const BRAND = rgb(0.95, 0.62, 0.4)
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const logo = await loadLogo(pdf, doc.logoUrl)

  let page = pdf.addPage([PAGE_W, PAGE_H])
  let y = PAGE_H - MARGIN

  const text = (value, x, yy, { size = 9, weight = font, color = INK, align = 'left', width } = {}) => {
    const s = clean(value)
    let xx = x
    if (align === 'right') xx = x + (width || 0) - weight.widthOfTextAtSize(s, size)
    page.drawText(s, { x: xx, y: yy, size, font: weight, color })
  }

  const newPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H])
    y = PAGE_H - MARGIN
  }

  page.drawRectangle({ x: 0, y: PAGE_H - 8, width: PAGE_W, height: 8, color: BRAND })

  let headerX = MARGIN
  if (logo) {
    const scale = Math.min(90 / logo.width, 42 / logo.height, 1)
    const w = logo.width * scale
    const h = logo.height * scale
    page.drawImage(logo, { x: MARGIN, y: y - h + 6, width: w, height: h })
    headerX = MARGIN + w + 12
  }

  text(doc.organization || 'Organization', headerX, y - 4, { size: 14, weight: bold })
  let orgY = y - 18
  for (const line of [doc.address, doc.email, doc.phone, doc.gstin ? `GSTIN ${doc.gstin}` : '']
    .filter(Boolean)
    .flatMap((v) => wrap(v, font, 8, 260))) {
    text(line, headerX, orgY, { size: 8, color: MUTED })
    orgY -= 11
  }

  text(doc.title || 'INVOICE', PAGE_W - MARGIN - 180, y - 4, {
    size: 14,
    weight: bold,
    align: 'right',
    width: 180,
  })
  text(doc.invoiceNumber || 'Draft', PAGE_W - MARGIN - 180, y - 18, {
    size: 10,
    weight: bold,
    align: 'right',
    width: 180,
  })
  text(`Status: ${doc.status || '-'}`, PAGE_W - MARGIN - 180, y - 31, {
    size: 8,
    color: MUTED,
    align: 'right',
    width: 180,
  })

  y = Math.min(orgY, y - 46) - 10
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.8, color: LINE })
  y -= 18

  text('BILL TO', MARGIN, y, { size: 8, weight: bold, color: MUTED })
  text('INVOICE DETAILS', PAGE_W / 2 + 10, y, { size: 8, weight: bold, color: MUTED })
  y -= 13
  text(doc.patient || '-', MARGIN, y, { size: 10, weight: bold })
  text(`Invoice no: ${doc.invoiceNumber || '-'}`, PAGE_W / 2 + 10, y, { size: 9 })
  y -= 12
  const addrLines = doc.patientAddress ? wrap(doc.patientAddress, font, 8, 230) : []
  const rightMeta = [
    `Date: ${shortDate(doc.date)}`,
    doc.dueDate ? `Due: ${shortDate(doc.dueDate)}` : '',
    doc.reference ? `Ref: ${doc.reference}` : '',
    `Status: ${doc.status || '-'}`,
  ].filter(Boolean)
  const metaRows = Math.max(addrLines.length, rightMeta.length)
  for (let i = 0; i < metaRows; i += 1) {
    if (addrLines[i]) text(addrLines[i], MARGIN, y, { size: 8, color: MUTED })
    if (rightMeta[i]) text(rightMeta[i], PAGE_W / 2 + 10, y, { size: 9 })
    y -= 12
  }
  y -= 10

  const cols = [
    { key: 'date', label: 'Date', w: 52 },
    { key: 'item', label: 'Item', w: 128 },
    { key: 'hsn', label: 'HSN', w: 36 },
    { key: 'qty', label: 'Qty', w: 30, right: true },
    { key: 'uom', label: 'UOM', w: 30 },
    { key: 'rate', label: 'Rate', w: 58, right: true },
    { key: 'gst', label: 'GST%', w: 32, right: true },
    { key: 'taxable', label: 'Taxable', w: 70, right: true },
    { key: 'amount', label: 'Amount', w: 79, right: true },
  ]
  const tableW = PAGE_W - MARGIN * 2

  const drawHead = () => {
    page.drawRectangle({ x: MARGIN, y: y - 6, width: tableW, height: 18, color: HEAD_BG })
    let x = MARGIN
    for (const c of cols) {
      text(c.label, x + 3, y, {
        size: 7.5,
        weight: bold,
        color: MUTED,
        align: c.right ? 'right' : 'left',
        width: c.w - 6,
      })
      x += c.w
    }
    y -= 20
  }

  drawHead()
  const lines = Array.isArray(doc.lines) ? doc.lines : []
  if (!lines.length) {
    text('No line items', MARGIN + 3, y, { size: 8, color: MUTED })
    y -= 16
  }
  for (const line of lines) {
    const itemLines = wrap(line.item || '-', font, 8, cols[1].w - 6)
    const rowH = Math.max(14, itemLines.length * 10 + 4)
    if (y - rowH < MARGIN + 90) {
      newPage()
      drawHead()
    }
    const values = {
      date: shortDate(line.date),
      item: itemLines,
      hsn: line.hsn || '-',
      qty: String(line.qty ?? ''),
      uom: line.uom || '',
      rate: money(line.rate),
      gst: `${num(line.gst)}`,
      taxable: money(line.taxable),
      amount: money(line.amount),
    }
    let x = MARGIN
    for (const c of cols) {
      const v = values[c.key]
      if (Array.isArray(v)) {
        v.forEach((part, i) => text(part, x + 3, y - i * 10, { size: 8 }))
      } else {
        const clipped = wrap(v, font, 7.5, c.w - 6)[0] || ''
        text(clipped, x + 3, y, {
          size: 7.5,
          align: c.right ? 'right' : 'left',
          width: c.w - 6,
        })
      }
      x += c.w
    }
    y -= rowH
    page.drawLine({
      start: { x: MARGIN, y: y + 9 },
      end: { x: PAGE_W - MARGIN, y: y + 9 },
      thickness: 0.4,
      color: LINE,
    })
  }

  y -= 8
  const totals = [
    doc.subtotal != null ? ['Taxable', money(doc.subtotal)] : null,
    doc.tax != null ? ['Tax', money(doc.tax)] : null,
    ['Total', money(doc.total)],
  ].filter(Boolean)
  if (y - totals.length * 14 < MARGIN + 20) newPage()
  totals.forEach(([label, value], i) => {
    const last = i === totals.length - 1
    text(label, PAGE_W - MARGIN - 190, y, { size: last ? 10 : 8.5, weight: last ? bold : font })
    text(value, PAGE_W - MARGIN - 110, y, {
      size: last ? 10 : 8.5,
      weight: last ? bold : font,
      align: 'right',
      width: 110,
    })
    y -= last ? 16 : 13
  })

  const notes = [
    doc.notes ? ['Notes', doc.notes] : null,
    doc.terms ? ['Terms', doc.terms] : null,
  ].filter(Boolean)
  for (const [label, body] of notes) {
    y -= 8
    if (y < MARGIN + 30) newPage()
    text(label, MARGIN, y, { size: 8, weight: bold, color: MUTED })
    y -= 11
    for (const part of wrap(body, font, 8, tableW)) {
      if (y < MARGIN) newPage()
      text(part, MARGIN, y, { size: 8, color: MUTED })
      y -= 10
    }
  }

  const bytes = await pdf.save()
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const safeName = String(doc.invoiceNumber || 'invoice').replace(/[^\w.-]+/g, '_')
  const file = new File([blob], `${safeName || 'invoice'}.pdf`, { type: 'application/pdf' })
  return { blob, file }
}

const lineFromResourceItem = (it = {}) => ({
  date: it.date || '',
  item: [it.resourceName || it.resource_name || it.item, it.variantLabel || it.resource_variant_label]
    .filter(Boolean)
    .join(' - '),
  hsn: it.hsn || it.hsn_sac || '',
  qty: it.qty ?? it.quantity ?? '',
  uom: it.uom || '',
  rate: it.unitPrice ?? it.unit_price ?? 0,
  gst: it.gstRate ?? it.gst_rate ?? 0,
  taxable: it.taxable ?? it.taxable_amount ?? 0,
  amount: it.amount ?? it.total ?? 0,
})

export const resourceInvoicePdfDoc = (invoice = {}, seller = {}, extras = {}) => {
  const items = Array.isArray(invoice.items) ? invoice.items : []
  const lines = items.map(lineFromResourceItem)
  const taxable = lines.reduce((s, l) => s + num(l.taxable), 0)
  const total = invoice.total != null && invoice.total !== '' ? num(invoice.total) : lines.reduce((s, l) => s + num(l.amount), 0)
  return {
    title: 'INVOICE',
    organization: seller.sellerName || extras.organization || '',
    address: seller.sellerAddress || '',
    email: seller.sellerEmail || '',
    phone: seller.sellerPhone || '',
    gstin: seller.sellerGstin || '',
    logoUrl: extras.logoUrl ?? seller.logoUrl ?? '',
    invoiceNumber: extras.invoiceNumber || invoice.invoiceNumber || '',
    patient: invoice.patientName || '',
    patientAddress: invoice.patientAddress || '',
    date: invoice.issueDate || invoice.periodEnd || invoice.billingMonth || '',
    dueDate: extras.dueDate ?? invoice.dueDate ?? '',
    reference: extras.reference || '',
    status: invoice.status || '',
    lines,
    subtotal: invoice.subtotal != null ? num(invoice.subtotal) : taxable,
    tax: num(invoice.cgst) + num(invoice.sgst) + num(invoice.igst),
    total,
    notes: extras.notes ?? invoice.notes ?? '',
    terms: extras.terms ?? invoice.terms ?? '',
  }
}

export const mappingPdfDoc = (row = {}, seller = {}) => {
  const line = lineFromResourceItem({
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
  })
  return {
    title: 'RESOURCE MAPPING',
    organization: seller.sellerName || '',
    address: seller.sellerAddress || '',
    email: seller.sellerEmail || '',
    phone: seller.sellerPhone || '',
    gstin: seller.sellerGstin || '',
    logoUrl: seller.logoUrl || '',
    invoiceNumber: row.invoiceNumber || 'Not issued',
    patient: row.patientName || '',
    date: row.date || '',
    status: row.invoiceStatus || 'Not invoiced',
    lines: [line],
    subtotal: num(row.taxable),
    tax: num(row.cgst) + num(row.sgst) + num(row.igst),
    total: num(row.amount),
  }
}

export const billingInvoicePdfDoc = (invoice = {}, seller = {}) => {
  const items = Array.isArray(invoice.items) ? invoice.items : []
  const lines = items.map((it) => {
    const qty = num(it.quantity ?? 1)
    const rate = num(it.unit_price)
    const disc = num(it.discount_percent)
    const taxable =
      it.taxable_amount !== '' && it.taxable_amount != null
        ? num(it.taxable_amount)
        : qty * rate * (1 - disc / 100)
    const gst = num(it.gst_rate)
    const amount =
      it.amount !== '' && it.amount != null ? num(it.amount) : taxable * (1 + gst / 100)
    return {
      date: it.date || invoice.issue_date || '',
      item: it.description || it.line_type || 'Item',
      hsn: it.hsn_sac || '',
      qty: it.quantity ?? '1',
      uom: it.uom || '',
      rate,
      gst,
      taxable,
      amount,
    }
  })
  const subtotal = invoice.subtotal != null ? num(invoice.subtotal) : lines.reduce((s, l) => s + l.taxable, 0)
  const total = invoice.total != null ? num(invoice.total) : lines.reduce((s, l) => s + l.amount, 0)
  return {
    title: 'INVOICE',
    organization: seller.sellerName || '',
    address: seller.sellerAddress || '',
    email: seller.sellerEmail || '',
    phone: seller.sellerPhone || '',
    gstin: seller.sellerGstin || '',
    logoUrl: seller.logoUrl || '',
    invoiceNumber: invoice.invoice_number || invoice.number || '',
    patient: invoice.patient_name || invoice.customer_name || '',
    patientAddress: invoice.address || '',
    date: invoice.issue_date || invoice.created_at || '',
    dueDate: invoice.due_date || '',
    status: invoice.status || '',
    lines,
    subtotal,
    tax: invoice.tax != null ? num(invoice.tax) : Math.max(0, total - subtotal),
    total,
    notes: invoice.notes || '',
    terms: invoice.terms || '',
  }
}
