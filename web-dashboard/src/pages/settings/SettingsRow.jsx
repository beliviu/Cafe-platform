import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'

/** Daftar baris Pengaturan: label di kiri, ringkasan nilai di kanan, tanda ›. */
export function SettingsRowList({ children, label }) {
  return <ul className="settings-rows" aria-label={label}>{children}</ul>
}

export function SettingsRow({ to, label, value, onClick }) {
  return (
    <li>
      <Link className="settings-row" to={to} onClick={onClick}>
        <span className="settings-row-label">{label}</span>
        <span className="settings-row-value">{value}</span>
        <ChevronRight className="settings-row-chevron" size={18} aria-hidden="true" />
      </Link>
    </li>
  )
}
