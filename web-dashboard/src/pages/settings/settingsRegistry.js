/*
 * Registry Pengaturan: 5 bagian, tiap bagian berisi baris (form lama dipakai ulang).
 * Murni data + fungsi (tanpa JSX) supaya bisa diuji dengan `node scripts/settings-registry.test.mjs`.
 *
 * ctx untuk summary = { cafe, settings, features, ... }. Kunci tambahan (semuanya opsional):
 *   appearance   { theme: 'dark'|'light'|'system', radius: 'soft'|'sharp', motion: boolean }  (per perangkat)
 *   background   latar kafe yang sudah dinormalkan (jika tak ada, dibaca dari cafe.background)
 *   subscription { plan: { name } }     profile { full_name }     referral { code }     tableCount number
 * Data yang belum dimuat (undefined) → summary mengembalikan ''. Baris dengan `requires` yang
 * flag-nya mati (features ada, flag tidak aktif) → 'Belum tersedia'.
 */
import { Palette, ShoppingBag, Store, UserRound, Wallet } from 'lucide-react'
import { formatHourRange, normalizeOpeningHours, DAY_KEYS } from '../../lib/cafeHours.js'
import { formatRupiah } from '../../lib/format.js'

const NOT_AVAILABLE = 'Belum tersedia'
const UNSET = 'Belum diatur'

const isSet = (value) => value !== undefined
const percent = (value) => `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(value) || 0)}%`

const PAYMENT_LABELS = { cash: 'Tunai', qris: 'QRIS', bank_transfer: 'Transfer', ewallet: 'E-wallet' }
const ORDER_TYPE_LABELS = { dine_in: 'Makan di tempat', takeaway: 'Bawa pulang' }
const THEME_LABELS = { dark: 'Gelap', light: 'Terang', system: 'Ikuti sistem' }
const RADIUS_LABELS = { soft: 'Lembut', sharp: 'Tegas' }
const BACKGROUND_LABELS = { auto: 'Otomatis', solid: 'Satu warna', gradient: 'Gradasi', image: 'Gambar' }

function hoursSummary(ctx) {
  const raw = ctx.cafe?.opening_hours
  if (!isSet(raw)) return ''
  const hours = normalizeOpeningHours(raw)
  if (!hours) return UNSET
  const open = DAY_KEYS.filter((key) => !hours[key].closed)
  if (!open.length) return 'Tutup setiap hari'
  const ranges = new Set(open.map((key) => formatHourRange(hours[key])))
  const days = open.length === DAY_KEYS.length ? 'Setiap hari' : `${open.length} hari buka`
  return ranges.size === 1 ? `${days} · ${[...ranges][0]}` : days
}

function paymentMethodsSummary(ctx) {
  const list = ctx.cafe?.accepted_payment_methods
  if (!isSet(list)) return ''
  const valid = Array.isArray(list) ? list.filter((method) => PAYMENT_LABELS[method]) : []
  if (!valid.length || valid.length === Object.keys(PAYMENT_LABELS).length) return 'Semua metode'
  return valid.map((method) => PAYMENT_LABELS[method]).join(', ')
}

function backgroundSummary(ctx) {
  const bg = ctx.background ?? ctx.cafe?.background
  if (!bg && !ctx.cafe) return ''
  const label = BACKGROUND_LABELS[bg?.type] || BACKGROUND_LABELS.auto
  return bg?.glass ? `${label} · Glass` : label
}

function orderRulesSummary(ctx) {
  const s = ctx.settings
  if (!s) return ''
  const parts = []
  if (isSet(s.prep_minutes_base)) parts.push(`Siap ±${s.prep_minutes_base} menit`)
  if (isSet(s.scheduled_orders_enabled)) parts.push(s.scheduled_orders_enabled ? 'Terjadwal aktif' : 'Terjadwal mati')
  return parts.join(' · ')
}

function toggleCharge(enabledKey, summaryOn) {
  return (ctx) => {
    const s = ctx.settings
    if (!s || !isSet(s[enabledKey])) return ''
    return s[enabledKey] ? summaryOn(s) : 'Mati'
  }
}

/** Baris: { id, label, keywords, summary, requires? }. Kata kunci: sinonim Indonesia + Inggris. */
const row = (id, label, keywords, summary, requires) => ({ id, label, keywords, summary, ...(requires ? { requires } : {}) })

export const SETTINGS_SECTIONS = [
  {
    id: 'kafe',
    label: 'Kafe saya',
    icon: Store,
    rows: [
      row('info', 'Info kafe', ['nama kafe', 'alamat', 'telepon', 'nomor hp', 'whatsapp', 'deskripsi', 'cafe', 'profil kafe', 'address', 'phone'],
        (ctx) => ctx.cafe?.name || ''),
      row('jam-buka', 'Jam buka', ['jadwal', 'buka', 'tutup', 'hari libur', 'operasional', 'jam operasional', 'opening hours', 'hours', 'schedule'],
        hoursSummary, 'operations'),
      row('brand', 'Brand', ['logo', 'nama app', 'nama aplikasi', 'tagline', 'slogan', 'identitas', 'merek', 'branding', 'brand'],
        (ctx) => {
          if (!ctx.cafe) return ''
          const name = ctx.cafe.app_name || ctx.cafe.tagline
          return isSet(ctx.cafe.app_name) || isSet(ctx.cafe.tagline) ? name || UNSET : ''
        }, 'branding'),
      row('meja', 'Meja & QR', ['meja', 'qr meja', 'barcode', 'kode qr', 'cetak qr', 'denah', 'area', 'table', 'qr code', 'dine in'],
        (ctx) => (isSet(ctx.tableCount) ? `${ctx.tableCount} meja` : '')),
      row('app-pelanggan', 'App pelanggan', ['kode kafe', 'tautan', 'link', 'url', 'qr app', 'aplikasi pelanggan', 'customer app', 'bagikan', 'share', 'app code'],
        (ctx) => (ctx.cafe && isSet(ctx.cafe.app_code) ? ctx.cafe.app_code || UNSET : ''), 'appCode'),
    ],
  },
  {
    id: 'tampilan',
    label: 'Tampilan',
    icon: Palette,
    rows: [
      row('mode', 'Mode gelap/terang', ['gelap', 'terang', 'dark', 'light', 'tema', 'theme', 'ikuti sistem', 'mode malam'],
        (ctx) => THEME_LABELS[ctx.appearance?.theme] || ''),
      row('warna', 'Warna brand', ['aksen', 'warna', 'color', 'accent', 'tema warna', 'warna utama', 'brand color', 'warna kedua'],
        (ctx) => (isSet(ctx.cafe?.brand_color) ? String(ctx.cafe.brand_color || '').toUpperCase() || UNSET : ''), 'branding'),
      row('latar', 'Latar & glass', ['wallpaper', 'background', 'gambar', 'foto', 'gradasi', 'gradient', 'satu warna', 'kaca', 'transparan', 'blur', 'overlay', 'glassmorphism', 'glass'],
        backgroundSummary),
      row('sudut', 'Sudut kartu', ['radius', 'sudut', 'lengkung', 'bulat', 'tegas', 'lembut', 'rounded', 'corner', 'sharp', 'soft'],
        (ctx) => RADIUS_LABELS[ctx.appearance?.radius] || ''),
      row('animasi', 'Animasi', ['gerak', 'motion', 'transisi', 'efek', 'reduce motion', 'animation', 'transition'],
        (ctx) => (typeof ctx.appearance?.motion === 'boolean' ? (ctx.appearance.motion ? 'Aktif' : 'Mati') : '')),
    ],
  },
  {
    id: 'pesanan',
    label: 'Pesanan',
    icon: ShoppingBag,
    rows: [
      row('jeda', 'Terima pesanan dari app', ['jeda', 'pause', 'tutup sementara', 'berhenti', 'antrean penuh', 'pesan untuk pelanggan', 'pesanan online', 'ordering', 'buka lagi'],
        (ctx) => (isSet(ctx.settings?.ordering_paused) ? (ctx.settings.ordering_paused ? 'Dijeda' : 'Menerima pesanan') : ''), 'customer'),
      row('aturan', 'Aturan pesanan', ['terjadwal', 'jadwal', 'estimasi', 'waktu siap', 'prep time', 'scheduled', 'qr meja', 'pesan lewat qr', 'menit', 'antre', 'preorder', 'pre-order'],
        orderRulesSummary, 'customer'),
      row('jenis', 'Jenis pesanan', ['dine in', 'takeaway', 'makan di tempat', 'bawa pulang', 'take away', 'order type', 'bungkus'],
        (ctx) => {
          const list = ctx.settings?.order_types
          if (!Array.isArray(list) || !list.length) return ''
          return list.map((type) => ORDER_TYPE_LABELS[type] || type).join(', ')
        }, 'phase3'),
    ],
  },
  {
    id: 'pembayaran',
    label: 'Pembayaran',
    icon: Wallet,
    rows: [
      row('metode', 'Metode bayar', ['tunai', 'cash', 'transfer', 'ewallet', 'e-wallet', 'dompet digital', 'cara bayar', 'payment method', 'bank', 'pembayaran'],
        paymentMethodsSummary, 'operations'),
      row('qris-kafe', 'QRIS kafe', ['qris', 'gambar qris', 'qr statis', 'qr bayar', 'static qris', 'unggah qris', 'scan bayar'],
        (ctx) => {
          const url = ctx.settings?.qris_image_url
          if (!isSet(url)) return ''
          return url ? 'Sudah diunggah' : 'Belum diunggah'
        }),
      // QRIS online (Midtrans) sengaja tidak ditampilkan atas permintaan owner: kafe memakai QRIS kafe.
      // Komponennya tetap ada (PaymentSettings.jsx → GatewaySettings) bila suatu saat diaktifkan lagi.
      row('pajak', 'Pajak', ['ppn', 'pb1', 'tax', 'vat', 'persen pajak', 'harga termasuk pajak', 'inklusif', 'tax inclusive', 'pajak restoran'],
        (ctx) => {
          const s = ctx.settings
          if (!s || !isSet(s.tax_enabled)) return ''
          if (!s.tax_enabled) return 'Mati'
          return `${s.tax_name || 'Pajak'} ${percent(s.tax_rate)}${s.tax_inclusive === true ? ' · termasuk harga' : ''}`
        }, 'phase3'),
      row('service', 'Service charge', ['biaya layanan', 'servis', 'layanan', 'service', 'tip', 'charge', 'biaya servis'],
        toggleCharge('service_charge_enabled', (s) => percent(s.service_charge_rate)), 'phase3'),
      row('diskon', 'Diskon kasir', ['batas diskon', 'potongan', 'staff diskon', 'discount', 'maksimal diskon', 'limit diskon', 'kasir', 'cashier'],
        (ctx) => {
          const pct = ctx.settings?.staff_max_discount_pct
          if (!isSet(pct)) return ''
          return Number(pct) > 0 ? `Staff maks. ${percent(pct)}` : 'Staff tidak bisa memberi diskon'
        }, 'phase3'),
      row('pembulatan', 'Pembulatan', ['bulatkan', 'rounding', 'round', 'receh', 'kembalian', 'pembulatan total', 'recehan'],
        (ctx) => {
          const unit = ctx.settings?.rounding_unit
          if (!isSet(unit)) return ''
          return Number(unit) > 0 ? formatRupiah(unit) : 'Tanpa'
        }, 'phase3'),
      row('struk', 'Struk', ['receipt', 'nota', 'kertas', 'printer', '58 mm', '80 mm', 'cetak', 'header struk', 'footer struk', 'logo struk', 'print', 'thermal'],
        (ctx) => (isSet(ctx.settings?.receipt_paper_mm) ? `${ctx.settings.receipt_paper_mm} mm` : ''), 'phase3'),
    ],
  },
  {
    id: 'akun',
    label: 'Akun & paket',
    icon: UserRound,
    rows: [
      row('profil', 'Profil', ['nama saya', 'nama lengkap', 'nomor telepon', 'akun', 'profile', 'account', 'owner', 'pemilik'],
        (ctx) => ctx.profile?.full_name || ''),
      row('langganan', 'Langganan & tagihan', ['paket', 'plan', 'bayar paket', 'tagihan', 'invoice', 'billing', 'subscription', 'upgrade', 'berlangganan', 'harga paket', 'batas paket'],
        (ctx) => (ctx.subscription?.plan?.name ? `Paket ${ctx.subscription.plan.name}` : '')),
      row('referral', 'Referral', ['ajak kafe', 'kode referral', 'kredit', 'bonus', 'undang', 'invite', 'referral code', 'saldo kredit'],
        (ctx) => ctx.referral?.code || ''),
      row('kontak', 'Kontak Dailybrew', ['bantuan', 'hubungi', 'whatsapp dailybrew', 'email dailybrew', 'support', 'kontak', 'customer service', 'help', 'tanya'],
        () => ''),
      row('zona-berbahaya', 'Zona berbahaya', ['reset', 'hapus transaksi', 'hapus data', 'kosongkan', 'danger', 'bersihkan', 'reset transaksi', 'delete', 'mulai dari nol'],
        () => ''),
    ],
  },
]

// Bungkus summary: data belum ada → '' (di dalam), flag fitur mati → 'Belum tersedia'.
for (const section of SETTINGS_SECTIONS) {
  for (const item of section.rows) {
    const compute = item.summary
    item.summary = (ctx) => {
      const safe = ctx || {}
      if (item.requires && safe.features && !safe.features[item.requires]) return NOT_AVAILABLE
      return compute(safe) || ''
    }
  }
}

const ROWS = SETTINGS_SECTIONS.flatMap((section) => section.rows.map((item) => ({ section, item })))

export function rowById(id) {
  return ROWS.find((entry) => entry.item.id === id)?.item ?? null
}

const normalize = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Cari baris berdasarkan label + kata kunci. Semua kata dalam query harus cocok. Query kosong → []. */
export function filterSettings(query) {
  const tokens = normalize(query).split(/\s+/).filter(Boolean)
  if (!tokens.length) return []
  return ROWS
    .filter(({ item }) => {
      const haystack = normalize([item.label, ...item.keywords].join(' '))
      return tokens.every((token) => haystack.includes(token))
    })
    .map(({ section, item }) => ({ sectionId: section.id, rowId: item.id, label: item.label }))
}

const LEGACY_PATHS = {
  '': '/settings/kafe',
  operations: '/settings/kafe/jam-buka',
  charges: '/settings/pembayaran/pajak',
  ordering: '/settings/pesanan',
  app: '/settings/kafe/app-pelanggan',
  payments: '/settings/pembayaran',
  tables: '/settings/kafe/meja',
  receipt: '/settings/pembayaran/struk',
  appearance: '/settings/tampilan',
  subscription: '/settings/akun/langganan',
}

/** Segmen route lama (`/settings/<segmen>`) → alamat baru, atau null jika tidak dikenal. */
export function legacySettingsPath(segment) {
  const key = String(segment ?? '').replace(/^\/+|\/+$/g, '').toLowerCase()
  return Object.hasOwn(LEGACY_PATHS, key) ? LEGACY_PATHS[key] : null
}
