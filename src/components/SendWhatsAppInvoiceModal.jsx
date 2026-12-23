import { useEffect, useRef, useState } from 'react'
import { FaWhatsapp } from 'react-icons/fa'
import { FiExternalLink, FiLoader } from 'react-icons/fi'
import { fetchPatient } from '../api/patients'
import { friendlyError } from '../utils/errors'
import { isIndianMobile, normalizeIndianMobile, pickPhone } from '../utils/invoicePdfLib'
import { btnPrimary, btnSecondary, fieldClass, labelClass } from '../utils/ui'
import Modal from './ui/Modal'

const MAX_PDF_BYTES = 15 * 1024 * 1024

const displayPhone = (value) => {
  const normalized = normalizeIndianMobile(value)
  return normalized.length === 10 ? normalized : String(value || '').trim()
}

/**
 * prepare() => Promise<{ file: File, phone?: string, patientId?: string, label?: string }>
 * send({ phone, file }) => Promise<response>
 */
const SendWhatsAppInvoiceModal = ({
  open,
  tenantSlug,
  invoiceLabel,
  initialPhone = '',
  patientId = '',
  prepare,
  send,
  onClose,
  onSent,
}) => {
  const [phone, setPhone] = useState('')
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const prepareRef = useRef(prepare)

  useEffect(() => {
    prepareRef.current = prepare
  }, [prepare])

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    let url = ''

    ;(async () => {
      setError('')
      setFile(null)
      setPreviewUrl('')
      setPhone(displayPhone(initialPhone))
      setLoading(true)
      try {
        const prepared = await prepareRef.current()
        if (cancelled) return
        const pdf = prepared?.file
        if (!pdf) throw new Error('Could not build the invoice PDF.')
        if (pdf.size > MAX_PDF_BYTES) {
          throw new Error('The invoice PDF is larger than 15 MB.')
        }
        url = URL.createObjectURL(pdf)
        setFile(pdf)
        setPreviewUrl(url)

        let nextPhone = pickPhone(prepared?.phone, initialPhone)
        const pid = prepared?.patientId || patientId
        if (!nextPhone && pid) {
          try {
            const patient = await fetchPatient(tenantSlug, pid)
            nextPhone = pickPhone(patient?.phone, patient?.mobile_number)
          } catch (err) {
            if (!cancelled) {
              setError(friendlyError(err, 'Could not load the patient phone. Enter the mobile number.'))
            }
          }
        }
        if (!cancelled) setPhone((current) => current || displayPhone(nextPhone))
      } catch (err) {
        if (!cancelled) setError(friendlyError(err, 'Could not prepare the invoice PDF.'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [open, tenantSlug, initialPhone, patientId])

  const close = () => {
    if (sending) return
    onClose?.()
  }

  const submit = async (e) => {
    e?.preventDefault?.()
    if (sending || loading) return
    if (!file) {
      setError('The invoice PDF is not ready yet.')
      return
    }
    if (!isIndianMobile(phone)) {
      setError('Enter a valid 10-digit Indian mobile number.')
      return
    }
    if (file.size > MAX_PDF_BYTES) {
      setError('The invoice PDF is larger than 15 MB.')
      return
    }
    setSending(true)
    setError('')
    try {
      const result = await send({ phone: normalizeIndianMobile(phone), file })
      onSent?.(result, normalizeIndianMobile(phone))
    } catch (err) {
      setError(friendlyError(err, 'Could not send the invoice on WhatsApp.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Send invoice on WhatsApp"
      onClose={close}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={btnSecondary} disabled={sending} onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={sending || loading || !file || !isIndianMobile(phone)}
            onClick={submit}
          >
            {sending ? (
              <FiLoader className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <FaWhatsapp className="h-4 w-4" aria-hidden />
            )}
            {sending ? 'Sending…' : 'Send on WhatsApp'}
          </button>
        </div>
      }
    >
      <form className="space-y-4" onSubmit={submit}>
        {invoiceLabel ? (
          <p className="text-sm text-stone-600">
            Confirm the mobile number for <span className="font-semibold text-ink">{invoiceLabel}</span>.
          </p>
        ) : null}
        <div>
          <label className={labelClass} htmlFor="wa-invoice-phone">
            Mobile number
          </label>
          <input
            id="wa-invoice-phone"
            className={fieldClass}
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            disabled={sending}
            placeholder="9876543210"
            onChange={(e) => {
              setPhone(e.target.value)
              if (error) setError('')
            }}
            aria-describedby="wa-invoice-phone-hint"
          />
          <p id="wa-invoice-phone-hint" className="mt-1 text-xs text-stone-500">
            10-digit Indian mobile. 91 or +91 is accepted.
          </p>
        </div>
        <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-600">
          {loading ? (
            <p className="flex items-center gap-2">
              <FiLoader className="h-4 w-4 animate-spin" aria-hidden />
              Preparing invoice PDF…
            </p>
          ) : file ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Attached PDF: <span className="font-medium text-ink">{file.name}</span>
              </span>
              {previewUrl ? (
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-ink underline-offset-2 hover:underline"
                >
                  <FiExternalLink className="h-3.5 w-3.5" aria-hidden />
                  Preview PDF
                </a>
              ) : null}
            </div>
          ) : (
            <p>No PDF is attached.</p>
          )}
        </div>
        {error ? (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {error}
          </div>
        ) : null}
      </form>
    </Modal>
  )
}

export default SendWhatsAppInvoiceModal
