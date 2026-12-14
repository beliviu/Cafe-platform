// Uji murni lib/appCode.js (validasi kode kafe & tautan app). Jalankan: node scripts/appcode.test.mjs
import { appLink, validateAppCode } from '../src/lib/appCode.js'

let failed = 0
const eq = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) console.log('ok  ', name)
  else { console.log('GAGAL', name, '→', JSON.stringify(actual), 'bukan', JSON.stringify(expected)); failed += 1 }
}
const FORMAT = 'Kode kafe 3–30 karakter: huruf kecil, angka, dan tanda minus'

eq('terlalu pendek', validateAppCode('ab'), FORMAT)
eq('ada spasi di tengah', validateAppCode('Kopi Senja'), FORMAT)
eq('huruf besar + spasi tepi dinormalkan', validateAppCode(' KopiSenja '), '')
eq('minus di tengah boleh', validateAppCode('kopi-senja'), '')
eq('diawali minus', validateAppCode('-kopi'), FORMAT)
eq('diakhiri minus', validateAppCode('kopi-'), FORMAT)
eq('31 karakter', validateAppCode('a'.repeat(31)), FORMAT)
eq('30 karakter', validateAppCode('a'.repeat(30)), '')
eq('simbol', validateAppCode('kopi_senja!'), FORMAT)
eq('kosong', validateAppCode(''), FORMAT)
eq('terlarang: admin', validateAppCode('admin'), 'Kode ini tidak boleh dipakai')
eq('terlarang: MEJA (huruf besar)', validateAppCode('MEJA'), 'Kode ini tidak boleh dipakai')
eq('link dasar', appLink('kopi-senja', 'https://app.contoh.id'), 'https://app.contoh.id/k/kopi-senja')
eq('link dasar berakhir /', appLink('kopi-senja', 'https://app.contoh.id/'), 'https://app.contoh.id/k/kopi-senja')
eq('tanpa alamat app → null', appLink('kopi-senja', null), null)
eq('tanpa kode → null', appLink('', 'https://app.contoh.id'), null)
eq('alamat app salah: masih placeholder (ATUR-...) → null', appLink('kopi-senja', 'https://ATUR-VITE_CUSTOMER_APP_URL'), null)
eq('alamat app salah: berisi /meja/<token> (alamat QR meja) → null', appLink('kopi-senja', 'https://app.contoh.id/meja/b049c17491d545a5'), null)
eq('alamat app di subpath tetap boleh', appLink('kopi-senja', 'https://contoh.id/app'), 'https://contoh.id/app/k/kopi-senja')
process.exit(failed ? 1 : 0)
