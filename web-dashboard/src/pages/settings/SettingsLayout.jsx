import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { NavLink, Outlet, useLocation, useOutletContext, useResolvedPath } from 'react-router-dom'
import { useAppearance, useThemeMode } from '@dailybrew/ui'
import { useAuth } from '../../auth/useAuth.js'
import { EmptyState, PageHeader, SearchInput } from '../../components/ui/index.js'
import { useCafeSettings } from '../../lib/cafeSettings.js'
import { useCafeBackground } from '../../lib/background.js'
import { SettingsRow, SettingsRowList } from './SettingsRow.jsx'
import { SETTINGS_SECTIONS, filterSettings } from './settingsRegistry.js'

const sectionLabel = (id) => SETTINGS_SECTIONS.find((section) => section.id === id)?.label ?? ''

/**
 * Kerangka Pengaturan: judul, kolom bagian + cari (kiri), isi (kanan).
 * cafe_settings dimuat sekali dan dibagikan ke semua baris lewat outlet context.
 * Route: /settings (indeks) · /settings/:section (daftar baris) · /settings/:section/:row (form).
 */
export function SettingsLayout() {
  const context = useOutletContext()
  const { supabase } = useAuth()
  const { pathname } = useLocation()
  const settingsBase = useResolvedPath('.').pathname.replace(/\/$/, '')
  const settingsState = useCafeSettings(supabase, context.cafe.id, Boolean(context.features?.phase3))
  const { preference } = useThemeMode()
  const { radius, motion } = useAppearance()
  const [query, setQuery] = useState('')
  const { background } = useCafeBackground(context.cafe, context.features, supabase)

  const summaryCtx = useMemo(() => ({
    cafe: context.cafe,
    settings: settingsState.settings ?? undefined,
    features: context.features,
    profile: context.profile,
    appearance: { theme: preference, radius, motion },
    background,
  }), [background, context.cafe, context.features, context.profile, settingsState.settings, preference, radius, motion])

  const results = filterSettings(query)
  const searching = query.trim() !== ''
  const isIndex = pathname.replace(/\/$/, '') === settingsBase
  const shellClass = `settings-shell${isIndex ? ' is-index' : ''}${searching ? ' is-searching' : ''}`

  return (
    <div className="page">
      <PageHeader eyebrow="Pengaturan" title="Pengaturan kafe" description="Kafe, tampilan, pesanan, pembayaran, dan akun dalam satu tempat." />
      <div className={shellClass}>
        <div className="settings-nav">
          <SearchInput value={query} onChange={setQuery} placeholder="Cari pengaturan…" label="Cari pengaturan" />
          <nav className="settings-nav-links" aria-label="Bagian pengaturan">
            {SETTINGS_SECTIONS.map((section) => (
              <NavLink key={section.id} to={`${settingsBase}/${section.id}`} className={({ isActive }) => `settings-nav-link${isActive ? ' is-active' : ''}`}>
                <section.icon size={18} aria-hidden="true" />
                {section.label}
                <ChevronRight className="settings-nav-chevron" size={18} aria-hidden="true" />
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="settings-main">
          {searching ? (
            results.length ? (
              <SettingsRowList label="Hasil pencarian">
                {results.map((result) => (
                  <SettingsRow
                    key={`${result.sectionId}/${result.rowId}`}
                    to={`${settingsBase}/${result.sectionId}/${result.rowId}`}
                    label={result.label}
                    onClick={() => setQuery('')}
                    value={sectionLabel(result.sectionId)}
                  />
                ))}
              </SettingsRowList>
            ) : (
              <EmptyState compact title="Tidak ada hasil" description="Coba kata lain, mis. pajak, struk, atau logo." />
            )
          ) : (
            <Outlet context={{ ...context, settingsState, settingsBase, summaryCtx }} />
          )}
        </div>
      </div>
    </div>
  )
}
