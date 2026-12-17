/**
 * Dedicated print window for resource month-end invoices.
 * Do not call window.print() on the editor modal.
 */

export const RESOURCE_INVOICE_PRINT_COLUMNS = [
  { id: 'date', label: 'Date' },
  { id: 'item', label: 'Item' },
  { id: 'hsn', label: 'HSN' },
  { id: 'qty', label: 'Qty' },
  { id: 'uom', label: 'UOM' },
  { id: 'rate', label: 'Rate' },
  { id: 'gst', label: 'GST%' },
  { id: 'taxable', label: 'Taxable' },
  { id: 'amount', label: 'Amount' },
]

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const money = (v) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return '0.00'
  return n.toFixed(2)
}

const fmtDate = (iso) => {
  const s = String(iso || '').trim()
  if (!s) return '—'
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return s
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

const moneyInr = (v) =>
  Number(v || 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

/**
 * @param {object} opts
 * @param {object} opts.invoice
 * @param {object} [opts.seller]
 * @param {string} [opts.logoDataUrl]
 * @param {string} [opts.notes]
 * @param {string} [opts.terms]
 */
export const openResourceInvoicePrint = ({
  invoice,
  seller = {},
  logoDataUrl = '',
  notes = '',
  terms = '',
} = {}) => {
  if (!invoice) return

  const lines = Array.isArray(invoice.items) ? invoice.items : []
  const logo = String(logoDataUrl || seller.logoUrl || '').trim()
  const noteText = String(notes || invoice.notes || '').trim()
  const termsText = String(terms || invoice.terms || '').trim()

  const rowsHtml = lines.length
    ? lines
        .map((line) => {
          const name = esc(line.resourceName || '—')
          const variant = String(line.variantLabel || '').trim()
          const itemHtml = variant
            ? `${name}<div class="sub">${esc(variant)}</div>`
            : name
          return `<tr>
            <td>${esc(fmtDate(line.date))}</td>
            <td>${itemHtml}</td>
            <td class="c">${esc(line.hsn || '9993')}</td>
            <td class="n">${esc(money(line.qty))}</td>
            <td class="c">${esc(line.uom || 'PCS')}</td>
            <td class="n">${esc(money(line.unitPrice))}</td>
            <td class="n">${esc(money(line.gstRate))}%</td>
            <td class="n">${esc(money(line.taxable))}</td>
            <td class="n">${esc(money(line.amount))}</td>
          </tr>`
        })
        .join('')
    : `<tr><td colspan="9" class="c muted">No line items</td></tr>`

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(invoice.invoiceNumber || 'Resource invoice')}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px 20px;
      font-family: "Segoe UI", system-ui, sans-serif;
      font-size: 11px;
      color: #1e1e2c;
      background: #fff;
    }
    h1 { font-size: 16px; margin: 0 0 4px; }
    .muted { color: #78716c; }
    .sub { color: #78716c; font-size: 10px; margin-top: 1px; }
    .top { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
    .logo { max-height: 48px; max-width: 140px; object-fit: contain; }
    .meta td { padding: 1px 0; vertical-align: top; }
    .meta .k { color: #78716c; padding-right: 8px; white-space: nowrap; }
    table.lines {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-top: 12px;
    }
    table.lines th, table.lines td {
      border: 1px solid #e7e5e4;
      padding: 4px 6px;
      vertical-align: top;
    }
    table.lines th {
      background: #fafaf9;
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.02em;
      color: #57534e;
      font-weight: 600;
    }
    .c { text-align: center; }
    .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .totals {
      margin-top: 12px;
      margin-left: auto;
      width: 240px;
    }
    .totals td { padding: 2px 0; }
    .totals .sum { font-weight: 700; border-top: 1px solid #d6d3d1; padding-top: 4px; }
    .block { margin-top: 14px; max-width: 480px; }
    .block h2 {
      font-size: 11px;
      margin: 0 0 4px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #78716c;
    }
    .block p { margin: 0; white-space: pre-wrap; line-height: 1.45; }
    @page { size: A4 portrait; margin: 12mm; }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="top">
    <div>
      ${logo ? `<img id="print-logo" class="logo" src="${esc(logo)}" alt="" />` : ''}
      <h1>${esc(seller.name || 'Tax Invoice')}</h1>
      <div class="muted">${esc(seller.address || '')}</div>
      <div class="muted">
        ${[seller.phone, seller.email, seller.gstin ? `GSTIN ${seller.gstin}` : '']
          .filter(Boolean)
          .map(esc)
          .join(' · ')}
      </div>
    </div>
    <div>
      <h1>TAX INVOICE</h1>
      <table class="meta">
        <tr><td class="k">Invoice</td><td>${esc(invoice.invoiceNumber || '—')}</td></tr>
        <tr><td class="k">Status</td><td>${esc(invoice.status || '—')}</td></tr>
        <tr><td class="k">Issue</td><td>${esc(fmtDate(invoice.issueDate))}</td></tr>
        <tr><td class="k">Due</td><td>${esc(fmtDate(invoice.dueDate))}</td></tr>
        <tr><td class="k">Period</td><td>${esc(
          invoice.periodStart && invoice.periodEnd
            ? `${fmtDate(invoice.periodStart)} – ${fmtDate(invoice.periodEnd)}`
            : invoice.billingMonth || '—',
        )}</td></tr>
      </table>
    </div>
  </div>

  <div class="top">
    <div>
      <div class="muted" style="text-transform:uppercase;font-size:10px;letter-spacing:0.04em;">Billed to</div>
      <div style="font-weight:600">${esc(invoice.patientName || '—')}</div>
      <div class="muted">${esc(invoice.patientAddress || '')}</div>
      <div class="muted">${esc(invoice.patientEmail || '')}</div>
      ${invoice.patientState ? `<div class="muted">State: ${esc(invoice.patientState)}</div>` : ''}
    </div>
  </div>

  <table class="lines">
    <thead>
      <tr>
        <th>Date</th>
        <th>Item</th>
        <th class="c">HSN</th>
        <th class="n">Qty</th>
        <th class="c">UOM</th>
        <th class="n">Rate</th>
        <th class="n">GST%</th>
        <th class="n">Taxable</th>
        <th class="n">Amount</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <table class="totals">
    <tr><td class="muted">Subtotal</td><td class="n">${esc(moneyInr(invoice.subtotal))}</td></tr>
    <tr><td class="muted">CGST</td><td class="n">${esc(moneyInr(invoice.cgst))}</td></tr>
    <tr><td class="muted">SGST</td><td class="n">${esc(moneyInr(invoice.sgst))}</td></tr>
    <tr><td class="muted">IGST</td><td class="n">${esc(moneyInr(invoice.igst))}</td></tr>
    <tr class="sum"><td>Total</td><td class="n">${esc(moneyInr(invoice.total))}</td></tr>
    <tr><td class="muted">Paid</td><td class="n">${esc(moneyInr(invoice.paid))}</td></tr>
    <tr><td class="muted">Balance</td><td class="n">${esc(moneyInr(invoice.remaining))}</td></tr>
  </table>

  ${
    noteText
      ? `<div class="block"><h2>Notes</h2><p>${esc(noteText)}</p></div>`
      : ''
  }
  ${
    termsText
      ? `<div class="block"><h2>Terms</h2><p>${esc(termsText)}</p></div>`
      : ''
  }

  <script>
    (function () {
      function goPrint() {
        window.focus();
        window.print();
      }
      var logo = document.getElementById('print-logo');
      if (!logo) {
        setTimeout(goPrint, 200);
        return;
      }
      if (logo.complete) {
        setTimeout(goPrint, 150);
        return;
      }
      logo.onload = function () { setTimeout(goPrint, 100); };
      logo.onerror = function () { setTimeout(goPrint, 100); };
      setTimeout(goPrint, 2500);
    })();
  </script>
</body>
</html>`

  const win = window.open('', '_blank', 'noopener,noreferrer,width=900,height=700')
  if (!win) {
    throw new Error('Pop-up blocked. Allow pop-ups to print the invoice.')
  }
  win.document.open()
  win.document.write(html)
  win.document.close()
  return win
}
