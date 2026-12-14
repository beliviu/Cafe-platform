/*
 * Isi halaman Pengaturan: daftar baris per bagian, form per baris, dan alihan route lama.
 * Konteks (cafe, features, settingsState, summaryCtx, settingsBase, query/hasil cari) datang dari SettingsLayout.
 */
import { Link, Navigate, useOutletContext, useParams } from 'react-router-dom'
import { BackgroundSection } from '../../components/settings/BackgroundSection.jsx'
import { BrandingSection } from '../../components/settings/BrandingSection.jsx'
import { DailybrewContactCard } from '../../components/settings/DailybrewContactCard.jsx'
import { ResetTransactionsCard } from '../../components/settings/ResetTransactionsCard.jsx'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import { useOwnerBase } from '../../lib/inventory.js'
import { AppCustomerSettings } from './AppCustomerSettings.jsx'
import { AppearanceSettings } from './AppearanceSettings.jsx'
import { OrderingPauseSettings, OrderingRulesSettings } from './OrderingSettings.jsx'
import { StaticQrisSettings } from './PaymentSettings.jsx'
import { SettingsRow, SettingsRowList } from './SettingsRow.jsx'
import {
  CafeInfoSettings, DiscountSettings, OpeningHoursSettings, OrderTypesSettings, PaymentMethodsSettings, ProfileSettings,
  ReceiptSettings, RoundingSettings, ServiceChargeSettings, TaxSettings,
} from './SettingsPages.jsx'
import { ReferralSettings, SubscriptionSettings } from './SubscriptionSettings.jsx'
import { TablesSettings } from './TablesSettings.jsx'
import { SETTINGS_SECTIONS, legacySettingsPath } from './settingsRegistry.js'

function BrandSettings() {
  const { cafe, features, updateCafe } = useOutletContext()
  return (
    <BrandingSection
      key={`brand-${cafe.app_name}-${cafe.logo_url}-${cafe.tagline}-${cafe.brand_color}-${cafe.brand_color_2}`}
      cafe={cafe}
      features={features}
      onSaved={updateCafe}
    />
  )
}

function DangerSettings() {
  const { cafe, readOnly } = useOutletContext()
  return <ResetTransactionsCard cafe={cafe} readOnly={readOnly} />
}

function ContactSettings() {
  const { cafe } = useOutletContext()
  return <DailybrewContactCard cafe={cafe} />
}

// oxlint-disable-next-line react/only-export-components -- peta baris → form, dipakai juga untuk uji
export const SETTINGS_ROW_COMPONENTS = {
  info: CafeInfoSettings,
  'jam-buka': OpeningHoursSettings,
  brand: BrandSettings,
  meja: TablesSettings,
  'app-pelanggan': AppCustomerSettings,
  mode: AppearanceSettings,
  warna: AppearanceSettings,
  latar: BackgroundSection,
  sudut: AppearanceSettings,
  animasi: AppearanceSettings,
  jeda: OrderingPauseSettings,
  aturan: OrderingRulesSettings,
  jenis: OrderTypesSettings,
  metode: PaymentMethodsSettings,
  'qris-kafe': StaticQrisSettings,
  pajak: TaxSettings,
  service: ServiceChargeSettings,
  diskon: DiscountSettings,
  pembulatan: RoundingSettings,
  struk: ReceiptSettings,
  profil: ProfileSettings,
  langganan: SubscriptionSettings,
  referral: ReferralSettings,
  kontak: ContactSettings,
  'zona-berbahaya': DangerSettings,
}

/** /settings: desktop → bagian pertama; HP → daftar bagian (kolom kiri layout) tanpa isi tambahan. */
export function SettingsIndex() {
  const desktop = useMediaQuery('(min-width: 1024px)')
  const { settingsBase } = useOutletContext()
  return desktop ? <Navigate replace to={`${settingsBase}/${SETTINGS_SECTIONS[0].id}`} /> : null
}

/** Segmen route lama (/settings/charges, ...) → alamat baru; tak dikenal → /settings. */
export function LegacySettingsRedirect({ segment }) {
  const base = useOwnerBase()
  const target = legacySettingsPath(segment)
  return <Navigate replace to={`${base}${target ?? '/settings'}`} />
}

/** /settings/:section → daftar baris (atau alihan bila :section adalah segmen lama). */
export function SettingsSection() {
  const { section: sectionId } = useParams()
  const { summaryCtx, settingsBase } = useOutletContext()
  const section = SETTINGS_SECTIONS.find((item) => item.id === sectionId)
  if (!section) return <LegacySettingsRedirect segment={sectionId} />
  return (
    <>
      <Link className="settings-back is-root" to={settingsBase}>← Pengaturan</Link>
      <h2 className="settings-section-title">{section.label}</h2>
      <SettingsRowList label={section.label}>
        {section.rows.map((row) => (
          <SettingsRow key={row.id} to={`${settingsBase}/${section.id}/${row.id}`} label={row.label} value={row.summary(summaryCtx)} />
        ))}
      </SettingsRowList>
    </>
  )
}

/** /settings/:section/:row → form baris tersebut dengan tombol kembali. */
export function SettingsDetail() {
  const { section: sectionId, row: rowId } = useParams()
  const { settingsBase } = useOutletContext()
  const section = SETTINGS_SECTIONS.find((item) => item.id === sectionId)
  const row = section?.rows.find((item) => item.id === rowId)
  const Form = row ? SETTINGS_ROW_COMPONENTS[row.id] : null
  if (!section || !row || !Form) return <Navigate replace to={section ? `${settingsBase}/${section.id}` : settingsBase} />
  return (
    <section className="settings-detail" aria-label={row.label}>
      <Link className="settings-back" to={`${settingsBase}/${section.id}`}>← {section.label}</Link>
      <h2 className="settings-detail-title">{row.label}</h2>
      <Form />
    </section>
  )
}
