// Uji menu owner (6 grup + bagian bawah). Jalankan dari web-dashboard: node scripts/navigation.test.mjs
import { OWNER_FOOTER_NAVIGATION, OWNER_NAVIGATION, prefixNavigation } from '../src/config/ownerNavigation.js'

let failed = 0
const eq = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) console.log('ok  ', name)
  else { console.log('GAGAL', name, '→', JSON.stringify(actual), 'bukan', JSON.stringify(expected)); failed += 1 }
}

const groups = [...OWNER_NAVIGATION, ...OWNER_FOOTER_NAVIGATION]
const all = groups.flatMap((g) => g.items.map((i) => i.to))
const labelOf = (to) => groups.flatMap((g) => g.items).find((i) => i.to === to)?.label
const itemsOf = (label) => OWNER_NAVIGATION.find((g) => g.label === label)?.items.map((i) => i.to)

eq('jumlah grup utama', OWNER_NAVIGATION.map((g) => g.label), ['Beranda', 'Penjualan', 'Menu', 'Stok', 'Keuangan', 'Pelanggan'])
eq('semua route lama masih ada', ['/', '/orders', '/cashier', '/products', '/categories', '/inventory', '/recipes', '/purchases', '/suppliers', '/loyalty', '/promotions', '/reviews', '/support', '/finance', '/expenses', '/advisor', '/sales-forecast', '/customer-analytics', '/team', '/settings', '/bantuan'].filter((to) => !all.includes(to)), [])
eq('tidak ada duplikat', all.length, new Set(all).size)
eq('isi grup Menu', itemsOf('Menu'), ['/products', '/categories', '/recipes'])
eq('isi grup Stok', itemsOf('Stok'), ['/inventory', '/purchases', '/suppliers'])
eq('isi grup Keuangan', itemsOf('Keuangan'), ['/finance', '/expenses'])
eq('isi grup Pelanggan', itemsOf('Pelanggan'), ['/loyalty', '/promotions', '/reviews', '/support'])
eq('label /support jadi Pesan pelanggan', labelOf('/support'), 'Pesan pelanggan')
eq('label /finance jadi Ringkasan keuangan', labelOf('/finance'), 'Ringkasan keuangan')
eq('bagian bawah: dua blok', OWNER_FOOTER_NAVIGATION.map((g) => g.label || null), ['Lanjutan', null])
eq('Lanjutan berisi tiga analitik', OWNER_FOOTER_NAVIGATION[0].items.map((i) => i.to), ['/advisor', '/sales-forecast', '/customer-analytics'])
eq('blok bawah: Tim, Pengaturan, Bantuan Dailybrew', OWNER_FOOTER_NAVIGATION[1].items.map((i) => i.to), ['/team', '/settings', '/bantuan'])
eq('Lanjutan punya ikon (untuk rail)', typeof OWNER_FOOTER_NAVIGATION[0].icon !== 'undefined', true)
eq('semua item punya ikon dan label', groups.flatMap((g) => g.items).filter((i) => !i.icon || !i.label), [])

const prefixed = prefixNavigation(OWNER_FOOTER_NAVIGATION, '/preview/owner')
eq('prefix: route bawah diberi awalan', prefixed[1].items.map((i) => i.to), ['/preview/owner/team', '/preview/owner/settings', '/preview/owner/bantuan'])
eq('prefix: label grup tetap', prefixed.map((g) => g.label || null), ['Lanjutan', null])
eq('prefix: "/" menjadi awalan saja', prefixNavigation(OWNER_NAVIGATION, '/preview/owner')[0].items[0].to, '/preview/owner')

process.exit(failed ? 1 : 0)
