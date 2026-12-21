// Uji murni src/lib/escpos.js + thermalLayout.js (byte ESC/POS). Jalankan: node scripts/escpos.test.mjs
import { EscposBuilder, rasterize, sanitize, wrap } from '../src/lib/escpos.js'
import { kitchenBytes, receiptBytes } from '../src/lib/thermalLayout.js'

let failed = 0
const eq = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) console.log('ok  ', name)
  else { console.log('GAGAL', name, '→', JSON.stringify(actual), 'bukan', JSON.stringify(expected)); failed += 1 }
}
const ok = (name, cond) => eq(name, Boolean(cond), true)
/* oxlint-disable no-control-regex */
// buang perintah kontrol (ESC @/t/a/E/d, GS !/V) supaya yang tersisa hanya teks cetak
const ascii = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('')
  .replace(/\x1b@|\x1b[taEd][\s\S]|\x1d![\s\S]|\x1dVB\x00/g, '').replace(/[^\n\x20-\x7e]/g, '')

// sanitize
eq('rupiah nbsp & minus', sanitize('Rp\u00a012.000 \u2212Rp\u00a0500'), 'Rp 12.000 -Rp 500')
eq('kali & titik tengah', sanitize('2\u00d7 Kopi \u00b7 Meja 4'), '2x Kopi - Meja 4')
eq('aksen dibuang', sanitize('Caf\u00e9 cr\u00e8me'), 'Cafe creme')
eq('emoji jadi ?', sanitize('Kopi \u2615'), 'Kopi ?')
eq('null aman', sanitize(null), '')

// wrap
eq('wrap kata', wrap('es kopi susu gula aren', 10), ['es kopi', 'susu gula', 'aren'])
eq('wrap kata panjang dipotong', wrap('abcdefghij', 4), ['abcd', 'efgh', 'ij'])
eq('wrap baris baru', wrap('a\nb', 10), ['a', 'b'])

// builder
const b = new EscposBuilder(32)
eq('awal: reset + codepage', Array.from(b.bytes()), [0x1b, 0x40, 0x1b, 0x74, 0])
eq('row 32 kolom', ascii(new EscposBuilder(32).row('2x Es Kopi', '36.000').bytes()), `2x Es Kopi${' '.repeat(16)}36.000\n`)
eq('row panjang dibungkus', ascii(new EscposBuilder(32).row('1x Es Kopi Susu Gula Aren Premium Large', '36.000').bytes()).split('\n').every((l) => l.length <= 32), true)
eq('size 2 = lebar setengah', new EscposBuilder(32).size(2).width, 16)
eq('cut ada GS V', Array.from(new EscposBuilder(32).cut().bytes()).slice(-4), [0x1d, 0x56, 0x42, 0x00])

// raster: 8x2 — baris 1 hitam semua, baris 2 putih
const r = rasterize(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255]), 8, 2)
eq('raster byte', Array.from(r.data), [0xff, 0x00])
eq('raster lebar', r.widthBytes, 1)
const wide = rasterize(new Uint8Array(10).fill(0), 10, 1)
eq('raster lebar tak kelipatan 8', [wide.widthBytes, Array.from(wide.data)], [2, [0xff, 0xc0]])

// struk
const model = {
  name: 'Kopi Senja', address: 'Jl. Mawar 1 \u00b7 0812', header: '', footer: 'Terima kasih!', queue: 'A-012', dateTime: '21 Des 10.15',
  meta: 'Budi - Makan di tempat - Meja 4',
  items: [{ qty: 2, name: 'Es Kopi Susu', price: 'Rp\u00a036.000' }, { qty: 1, name: 'Croissant', price: 'Rp\u00a018.000', notes: 'dipanaskan' }],
  lines: [{ label: 'Subtotal', value: 'Rp\u00a054.000' }, { label: 'TOTAL', value: 'Rp\u00a054.000', strong: true }], status: 'LUNAS',
}
for (const paper of [58, 80]) {
  const text = ascii(receiptBytes(model, { paperMm: paper }))
  const cols = paper === 80 ? 48 : 32
  ok(`struk ${paper}: berisi nama, item, total`, /Kopi Senja/.test(text) && /2x Es Kopi Susu/.test(text) && /TOTAL/.test(text) && /LUNAS/.test(text) && /Terima kasih/.test(text))
  ok(`struk ${paper}: tak ada baris > ${cols} kolom (selain nama besar)`, text.split('\n').filter((l) => !/Kopi Senja/.test(l)).every((l) => l.length <= cols))
  ok(`struk ${paper}: catatan item`, /- dipanaskan/.test(text))
}
const kitchen = ascii(kitchenBytes({ queue: 'A-012', meta: 'Takeaway', dateTime: '10.15', items: [{ qty: 2, name: 'Es Kopi Susu', notes: 'less sugar' }], notes: 'cepat ya' }))
ok('tiket dapur: tanpa harga', !/Rp/.test(kitchen) && /2x Es Kopi/.test(kitchen) && /less sugar/.test(kitchen) && /Catatan: cepat ya/.test(kitchen))

console.log(failed ? `\n${failed} uji GAGAL` : '\nsemua uji lolos')
process.exit(failed ? 1 : 0)
