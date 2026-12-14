// Uji murni registry Pengaturan (bagian, baris, cari, alihan rute lama). Jalankan: node scripts/settings-registry.test.mjs
import { SETTINGS_SECTIONS, filterSettings, legacySettingsPath, rowById } from '../src/pages/settings/settingsRegistry.js'

let failed = 0
const eq = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) console.log('ok  ', name)
  else { console.log('GAGAL', name, '→', JSON.stringify(actual), 'bukan', JSON.stringify(expected)); failed += 1 }
}
const ids = (query) => filterSettings(query).map((r) => r.rowId)

// --- Struktur ---
eq('5 bagian', SETTINGS_SECTIONS.map((s) => s.id), ['kafe', 'tampilan', 'pesanan', 'pembayaran', 'akun'])
eq('baris Kafe saya', SETTINGS_SECTIONS[0].rows.map((r) => r.id), ['info', 'jam-buka', 'brand', 'meja', 'app-pelanggan'])
eq('baris Tampilan', SETTINGS_SECTIONS[1].rows.map((r) => r.id), ['mode', 'warna', 'latar', 'sudut', 'animasi'])
eq('baris Pesanan', SETTINGS_SECTIONS[2].rows.map((r) => r.id), ['jeda', 'aturan', 'jenis'])
eq('baris Pembayaran', SETTINGS_SECTIONS[3].rows.map((r) => r.id), ['metode', 'qris-kafe', 'pajak', 'service', 'diskon', 'pembulatan', 'struk'])
eq('baris Akun', SETTINGS_SECTIONS[4].rows.map((r) => r.id), ['profil', 'langganan', 'referral', 'kontak', 'zona-berbahaya'])
const allRows = SETTINGS_SECTIONS.flatMap((s) => s.rows)
eq('id baris unik', new Set(allRows.map((r) => r.id)).size, allRows.length)
eq('setiap bagian punya label + ikon', SETTINGS_SECTIONS.every((s) => s.label && s.icon), true)
eq('setiap baris lengkap (label, keywords, summary)', allRows.every((r) => r.label && Array.isArray(r.keywords) && typeof r.summary === 'function'), true)
eq('rowById tak dikenal', rowById('xyz'), null)

// --- Cari ---
eq('cari "pajak"', ids('PAJAK'), ['pajak'])
eq('cari "ppn" (sinonim)', ids('ppn'), ['pajak'])
eq('cari "tax" (Inggris)', ids('tax'), ['pajak'])
eq('cari "qris" hanya QRIS kafe (QRIS online disembunyikan atas permintaan owner)', ids('qris').sort(), ['qris-kafe'])
eq('cari "wallpaper" → latar', ids('wallpaper'), ['latar'])
eq('cari "latar" → latar', ids('latar'), ['latar'])
eq('cari "struk" → satu baris', ids('struk'), ['struk'])
eq('cari tak peka aksen/huruf besar', ids('  Pembulatan '), ['pembulatan'])
eq('cari kosong → tidak ada hasil', filterSettings('   '), [])
eq('cari tak ada', filterSettings('zzzxqj'), [])
eq('cari dua kata (semua harus cocok)', ids('service charge'), ['service'])
eq('hasil memuat sectionId + label', filterSettings('pajak')[0], { sectionId: 'pembayaran', rowId: 'pajak', label: 'Pajak' })
eq('hasil cari menyebut bagiannya', filterSettings('qris').map((r) => r.sectionId), ['pembayaran'])

// --- Alihan rute lama ---
const legacy = { '': '/settings/kafe', operations: '/settings/kafe/jam-buka', charges: '/settings/pembayaran/pajak', ordering: '/settings/pesanan', app: '/settings/kafe/app-pelanggan', payments: '/settings/pembayaran', tables: '/settings/kafe/meja', receipt: '/settings/pembayaran/struk', appearance: '/settings/tampilan', subscription: '/settings/akun/langganan' }
for (const [segment, to] of Object.entries(legacy)) eq(`alihan "${segment}"`, legacySettingsPath(segment), to)
eq('alihan charges', legacySettingsPath('charges'), '/settings/pembayaran/pajak')
eq('alihan tak dikenal', legacySettingsPath('xyz'), null)
eq('alihan: bukan properti bawaan objek', legacySettingsPath('constructor'), null)
eq('alihan: garis miring tepi diabaikan', legacySettingsPath('/charges/'), '/settings/pembayaran/pajak')
eq('alihan: undefined = segmen kosong', legacySettingsPath(undefined), '/settings/kafe')
eq('semua tujuan alihan menunjuk baris/bagian yang ada', Object.values(legacy).every((to) => {
  const [, , section, row] = to.split('/')
  const s = SETTINGS_SECTIONS.find((x) => x.id === section)
  return Boolean(s) && (!row || s.rows.some((r) => r.id === row))
}), true)

// --- Ringkasan ---
const sum = (id, ctx) => rowById(id).summary(ctx)
eq('ringkasan pajak', sum('pajak', { settings: { tax_enabled: true, tax_name: 'PB1', tax_rate: 10 } }), 'PB1 10%')
eq('ringkasan pajak (angka dari Postgres numeric)', sum('pajak', { settings: { tax_enabled: true, tax_name: 'PPN', tax_rate: '11.00' } }), 'PPN 11%')
eq('ringkasan pajak desimal', sum('pajak', { settings: { tax_enabled: true, tax_name: 'PB1', tax_rate: 10.5 } }), 'PB1 10,5%')
eq('ringkasan pajak mati', sum('pajak', { settings: { tax_enabled: false } }), 'Mati')
eq('ringkasan tanpa data', sum('pajak', {}), '')
eq('ringkasan tanpa argumen', sum('pajak'), '')
eq('ringkasan service aktif', sum('service', { settings: { service_charge_enabled: true, service_charge_rate: 5 } }), '5%')
eq('ringkasan service mati', sum('service', { settings: { service_charge_enabled: false } }), 'Mati')
eq('ringkasan struk', sum('struk', { settings: { receipt_paper_mm: 58 } }), '58 mm')
eq('ringkasan diskon kasir', sum('diskon', { settings: { staff_max_discount_pct: 10 } }), 'Staff maks. 10%')
eq('ringkasan diskon kasir 0', sum('diskon', { settings: { staff_max_discount_pct: 0 } }), 'Staff tidak bisa memberi diskon')
eq('ringkasan pembulatan', sum('pembulatan', { settings: { rounding_unit: 500 } }), 'Rp 500')
eq('ringkasan pembulatan tanpa', sum('pembulatan', { settings: { rounding_unit: 0 } }), 'Tanpa')
eq('ringkasan jenis pesanan', sum('jenis', { settings: { order_types: ['dine_in', 'takeaway'] } }), 'Makan di tempat, Bawa pulang')
eq('ringkasan metode bayar', sum('metode', { cafe: { accepted_payment_methods: ['cash', 'qris'] } }), 'Tunai, QRIS')
eq('ringkasan metode bayar semua', sum('metode', { cafe: { accepted_payment_methods: ['cash', 'qris', 'bank_transfer', 'ewallet'] } }), 'Semua metode')
eq('ringkasan metode bayar kolom belum ada', sum('metode', { cafe: {} }), '')
eq('QRIS online tidak tampil', rowById('qris-online'), null)
eq('ringkasan qris kafe', sum('qris-kafe', { settings: { qris_image_url: 'https://x/q.png' } }), 'Sudah diunggah')
eq('ringkasan kode app', sum('app-pelanggan', { cafe: { app_code: 'kopi-senja' } }), 'kopi-senja')
eq('ringkasan kode app belum diatur', sum('app-pelanggan', { cafe: { app_code: null } }), 'Belum diatur')
eq('ringkasan jam buka seragam', sum('jam-buka', { cafe: { opening_hours: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, { closed: false, open: '08:00', close: '22:00' }])) } }), 'Setiap hari · 08.00–22.00')
eq('ringkasan jam buka belum diatur', sum('jam-buka', { cafe: { opening_hours: null } }), 'Belum diatur')
eq('ringkasan jeda pesanan', sum('jeda', { settings: { ordering_paused: true } }), 'Dijeda')
eq('ringkasan aturan pesanan', sum('aturan', { settings: { prep_minutes_base: 10, scheduled_orders_enabled: true } }), 'Siap ±10 menit · Terjadwal aktif')
eq('ringkasan latar default', sum('latar', { cafe: { id: 'c1' } }), 'Otomatis')
eq('ringkasan latar gambar + glass', sum('latar', { cafe: { id: 'c1' }, background: { type: 'image', glass: true } }), 'Gambar · Glass')
eq('ringkasan mode', sum('mode', { appearance: { theme: 'system' } }), 'Ikuti sistem')
eq('ringkasan sudut', sum('sudut', { appearance: { radius: 'sharp' } }), 'Tegas')
eq('ringkasan animasi', sum('animasi', { appearance: { motion: false } }), 'Mati')
eq('ringkasan langganan', sum('langganan', { subscription: { plan: { name: 'Pro' } } }), 'Paket Pro')

// --- Flag fitur mati ---
eq('flag mati → Belum tersedia', sum('pajak', { settings: { tax_enabled: true, tax_name: 'PB1', tax_rate: 10 }, features: { phase3: false } }), 'Belum tersedia')
eq('flag mati tanpa data tetap Belum tersedia', sum('pajak', { features: { phase3: false } }), 'Belum tersedia')
eq('flag aktif → ringkasan normal', sum('pajak', { settings: { tax_enabled: false }, features: { phase3: true } }), 'Mati')
eq('features ada tapi flag tidak terdeteksi → Belum tersedia', sum('struk', { settings: { receipt_paper_mm: 80 }, features: {} }), 'Belum tersedia')
eq('baris tanpa requires tak terpengaruh features', sum('qris-kafe', { settings: { qris_image_url: null }, features: {} }), 'Belum diunggah')
eq('requires baris pajak', rowById('pajak').requires, 'phase3')
eq('requires baris app-pelanggan', rowById('app-pelanggan').requires, 'appCode')

process.exit(failed ? 1 : 0)
