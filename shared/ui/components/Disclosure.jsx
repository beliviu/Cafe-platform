/*
 * Lipatan untuk bagian sekunder halaman ("Detail lainnya"). Pola halaman: yang utama tampil, sisanya dilipat.
 * Memakai <details>/<summary>, jadi keyboard & pembaca layar bawaan browser.
 * id → status buka/tutup diingat per perangkat (localStorage 'dailybrew.disclosure.<id>').
 */
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

const KEY = (id) => `dailybrew.disclosure.${id}`

function readOpen(id, fallback) {
  if (!id) return fallback
  try {
    const stored = window.localStorage.getItem(KEY(id))
    return stored === null ? fallback : stored === '1'
  } catch {
    return fallback
  }
}

export function Disclosure({ id, title, summary, defaultOpen = false, className = '', children }) {
  const [open, setOpen] = useState(() => readOpen(id, defaultOpen))

  function handleToggle(event) {
    const next = event.currentTarget.open
    setOpen(next)
    if (!id) return
    try {
      window.localStorage.setItem(KEY(id), next ? '1' : '0')
    } catch {
      // Penyimpanan diblokir: pilihan tetap berlaku selama halaman terbuka.
    }
  }

  return (
    <details className={`ui-disclosure ${className}`.trim()} open={open} onToggle={handleToggle}>
      <summary className="ui-disclosure-summary">
        <span className="ui-disclosure-title">{title}</span>
        {summary && <span className="ui-disclosure-hint">{summary}</span>}
        <ChevronDown className="ui-disclosure-chevron" size={18} aria-hidden="true" />
      </summary>
      <div className="ui-disclosure-body">{open && children}</div>
    </details>
  )
}
