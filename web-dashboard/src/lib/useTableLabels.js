/*
 * Di HP, tabel daftar (.data-table) tampil sebagai kartu: tiap sel menampilkan nama kolomnya.
 * Hook ini menyalin teks judul kolom (thead) ke atribut data-label tiap sel, sekali pasang di shell,
 * jadi halaman tidak perlu menulis label sendiri. Gaya ada di styles/owner.css (@media max-width 640px).
 * Judul yang hanya untuk pembaca layar (mis. kolom Aksi) dan sel gabungan (colSpan) diberi label kosong.
 */
import { useEffect } from 'react'

const TABLE_SELECTOR = 'table.data-table'

function headerLabels(table) {
  const row = table.tHead?.rows[table.tHead.rows.length - 1]
  if (!row) return null
  const labels = []
  for (const cell of row.cells) {
    const text = cell.textContent.trim()
    const hidden = cell.querySelector('.sr-only')
    const label = hidden && hidden.textContent.trim() === text ? '' : text
    for (let i = 0; i < (cell.colSpan || 1); i += 1) labels.push(label)
  }
  return labels
}

export function labelTable(table) {
  const labels = headerLabels(table)
  if (!labels) return
  const bodies = [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])]
  for (const body of bodies) {
    for (const row of body.rows) {
      let index = 0
      for (const cell of row.cells) {
        const span = cell.colSpan || 1
        const label = span > 1 ? '' : labels[index] ?? ''
        if (cell.getAttribute('data-label') !== label) cell.setAttribute('data-label', label)
        index += span
      }
    }
  }
}

export function useTableLabels(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof MutationObserver === 'undefined') return undefined
    let frame = 0
    const run = () => {
      frame = 0
      document.querySelectorAll(TABLE_SELECTOR).forEach(labelTable)
    }
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(run) }
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    schedule()
    return () => {
      observer.disconnect()
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [enabled])
}
