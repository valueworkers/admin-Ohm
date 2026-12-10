import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiChevronDown } from 'react-icons/fi'

/**
 * Column-header filter with chevron + fixed portal menu.
 * options: [{ value, label }]
 */
const HeaderFilter = ({
  label,
  active = false,
  open = false,
  onToggle,
  options = [],
  value,
  onChange,
  menuRef,
}) => {
  const btnRef = useRef(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return
    const rect = btnRef.current.getBoundingClientRect()
    setPos({ top: rect.bottom + 4, left: rect.left })
  }, [open])

  return (
    <div className="inline-flex items-center">
      <button
        ref={btnRef}
        type="button"
        data-header-filter=""
        className={`inline-flex items-center gap-0.5 rounded px-0.5 py-0.5 text-left text-xs font-semibold uppercase tracking-wide transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 ${
          active ? 'text-brand-700' : 'text-stone-500'
        }`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={(e) => {
          e.stopPropagation()
          onToggle?.()
        }}
      >
        <span>{label}</span>
        <FiChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''} ${
            active ? 'text-brand-600' : 'text-stone-400'
          }`}
          aria-hidden
        />
      </button>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              className="fixed z-[120] max-h-56 min-w-[160px] overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 shadow-lg"
              style={{ top: pos.top, left: pos.left }}
              role="listbox"
            >
              {options.map((opt) => {
                const selected = String(value) === String(opt.value)
                return (
                  <button
                    key={opt.value === '' ? '__all__' : String(opt.value)}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`flex w-full px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-brand-50 text-brand-800'
                        : 'text-stone-700 hover:bg-stone-50'
                    }`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onChange?.(opt.value)
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}

/** Click-outside closer for HeaderFilter menus (ignore header-filter buttons). */
export const useHeaderFilterOutsideClose = (openKey, setOpenKey, menuRef) => {
  useEffect(() => {
    if (!openKey) return undefined
    const onDoc = (e) => {
      const t = e.target
      if (menuRef?.current?.contains(t)) return
      if (t?.closest?.('[data-header-filter]')) return
      setOpenKey(null)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [openKey, setOpenKey, menuRef])
}

export default HeaderFilter
