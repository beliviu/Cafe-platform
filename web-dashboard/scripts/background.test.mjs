// Uji murni shared/ui/theme/background.js (model latar + kontras overlay). Jalankan: node scripts/background.test.mjs
import { DEFAULT_ACCENT, contrast, deriveBase, mix } from '../../shared/ui/theme/theme.js'
import { BACKGROUND_HEIC_MESSAGE, validateBackgroundFile } from '../src/lib/backgroundFile.js'
import { backgroundVars, effectiveOverlay, glassVars, minOverlay, normalizeBackground } from '../../shared/ui/theme/background.js'

let failed = 0
const eq = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) console.log('ok  ', name)
  else { console.log('GAGAL', name, '→', JSON.stringify(actual), 'bukan', JSON.stringify(expected)); failed += 1 }
}
const ok = (name, cond, detail = '') => eq(name + (detail ? ` (${detail})` : ''), Boolean(cond), true)

// ---- normalizeBackground ----
eq('default', normalizeBackground(null), { type: 'auto', color: null, color2: null, angle: 135, imagePath: null, overlay: 0.35, blur: 0, luma: null, glass: false })
eq('undefined → default', normalizeBackground(undefined).type, 'auto')
eq('bukan objek → default', normalizeBackground('merah').type, 'auto')
eq('array → default', normalizeBackground([1, 2]).type, 'auto')
eq('objek kosong → default', normalizeBackground({}).overlay, 0.35)
eq('overlay dijepit atas', normalizeBackground({ type: 'image', overlay: 5 }).overlay, 0.8)
eq('overlay dijepit bawah', normalizeBackground({ type: 'image', overlay: -1 }).overlay, 0)
eq('overlay bukan angka → default', normalizeBackground({ type: 'image', overlay: 'abc' }).overlay, 0.35)
eq('overlay NaN → default', normalizeBackground({ overlay: NaN }).overlay, 0.35)
eq('blur dijepit', normalizeBackground({ blur: 99 }).blur, 20)
eq('blur negatif', normalizeBackground({ blur: -3 }).blur, 0)
eq('angle dijepit', normalizeBackground({ angle: 720 }).angle, 360)
eq('angle negatif', normalizeBackground({ angle: -10 }).angle, 0)
eq('angle aneh → default', normalizeBackground({ angle: null }).angle, 135)
eq('tipe aneh → auto', normalizeBackground({ type: 'video' }).type, 'auto')
eq('solid tanpa warna → auto', normalizeBackground({ type: 'solid' }).type, 'auto')
eq('solid warna salah → auto', normalizeBackground({ type: 'solid', color: 'merah' }).type, 'auto')
eq('solid warna ok (huruf besar)', normalizeBackground({ type: 'solid', color: '#4f86c6' }).color, '#4F86C6')
eq('gradasi tanpa warna kedua → auto', normalizeBackground({ type: 'gradient', color: '#4F86C6' }).type, 'auto')
eq('gradasi lengkap', normalizeBackground({ type: 'gradient', color: '#4F86C6', color2: '#9A6BB5' }).type, 'gradient')
eq('image_path (kolom DB) dibaca', normalizeBackground({ type: 'image', image_path: 'x/y.jpg' }).imagePath, 'x/y.jpg')
eq('imagePath dibaca', normalizeBackground({ type: 'image', imagePath: 'a.jpg' }).imagePath, 'a.jpg')
eq('luma dijepit', normalizeBackground({ luma: 4 }).luma, 1)
eq('luma kosong → null', normalizeBackground({}).luma, null)
eq('glass hanya true sungguhan', normalizeBackground({ glass: 'ya' }).glass, false)
eq('glass true', normalizeBackground({ glass: true }).glass, true)
eq('idempoten', normalizeBackground(normalizeBackground({ type: 'image', overlay: 0.5, luma: 0.4, imagePath: 'a' })), normalizeBackground({ type: 'image', overlay: 0.5, luma: 0.4, imagePath: 'a' }))

// ---- minOverlay ----
eq('gambar putih di mode gelap butuh overlay', minOverlay(1, 'dark') >= 0.4, true)
eq('gambar gelap di mode gelap', minOverlay(0.05, 'dark'), 0)
eq('gambar terang di mode terang', minOverlay(1, 'light'), 0)
ok('gambar gelap di mode terang butuh overlay', minOverlay(0, 'light') > 0)
ok('kelipatan 0,05', [0, 0.3, 0.7, 1].every((l) => ['dark', 'light'].every((m) => Math.abs(minOverlay(l, m) / 0.05 - Math.round(minOverlay(l, m) / 0.05)) < 1e-9)))
ok('luma di luar rentang dijepit', minOverlay(5, 'dark') === minOverlay(1, 'dark') && minOverlay(-5, 'dark') === minOverlay(0, 'dark'))
ok('luma NaN tidak merusak (0–0,8)', (() => { const v = minOverlay(Number.NaN, 'dark'); return v >= 0 && v <= 0.8 })())

// ---- kontras nyata: model panel glass dihitung ulang di sini (terpisah dari implementasi) ----
const table = { dark: [], light: [] }
const capped = []
for (const mode of ['dark', 'light']) {
  const base = deriveBase(DEFAULT_ACCENT, mode)
  for (let i = 0; i <= 10; i += 1) {
    const luma = i / 10
    const o = minOverlay(luma, mode)
    table[mode].push([luma, o])
    const channel = Math.round(luma * 255).toString(16).padStart(2, '0')
    const gray = `#${channel}${channel}${channel}`
    const tint = mode === 'dark' ? '#120E0B' : '#F5EFE6' // BASE[mode].bg
    const effective = mix(gray, tint, o)
    const panel = mix(effective, base.panel, 0.72)
    const ratio = contrast(base.text3, panel)
    if (o >= 0.8) capped.push(`${mode} luma ${luma}: ${ratio.toFixed(2)}`)
    if (o >= 0.8) ok(`${mode} luma ${luma} (tutup 0,8)`, ratio > 0, `kontras ${ratio.toFixed(2)}`)
    else ok(`${mode} luma ${luma}: text-3 di panel glass ≥ 4,5`, ratio >= 4.5, `overlay ${o}, kontras ${ratio.toFixed(2)}`)
    // minimal: satu langkah lebih kecil harus gagal (kecuali sudah 0)
    if (o > 0 && o < 0.8) {
      const lower = mix(mix(gray, tint, o - 0.05), base.panel, 0.72)
      ok(`${mode} luma ${luma}: tidak berlebihan (langkah lebih kecil gagal)`, contrast(base.text3, lower) < 4.5)
    }
  }
}
console.log('tabel minOverlay (luma → overlay)')
for (const mode of ['dark', 'light']) console.log(`  ${mode}:`, table[mode].map(([l, o]) => `${l.toFixed(1)}→${o.toFixed(2)}`).join('  '))
console.log('kena batas 0,8:', capped.length ? capped.join('; ') : 'tidak pernah')

// ---- backgroundVars ----
const auto = backgroundVars(normalizeBackground({}), 'dark')
eq('auto memakai page-gradient', auto['--app-bg-image'], 'var(--page-gradient)')
eq('auto: tanpa lapisan overlay', auto['--app-bg-overlay'], 'transparent')
eq('auto: blur 0px', auto['--app-bg-blur'], '0px')
eq('auto mode terang sama', backgroundVars(normalizeBackground({}), 'light')['--app-bg-image'], 'var(--page-gradient)')
const solid = backgroundVars(normalizeBackground({ type: 'solid', color: '#4F86C6' }), 'dark')
ok('solid = linear-gradient satu warna', /^linear-gradient\(#[0-9A-F]{6}, #[0-9A-F]{6}\)$/.test(solid['--app-bg-image']), solid['--app-bg-image'])
const solidColor = solid['--app-bg-image'].match(/#[0-9A-F]{6}/)[0]
ok('solid mode gelap digeser ke lightness --bg (kontras teks ≥ 12)', contrast(deriveBase('#4F86C6', 'dark').text, solidColor) >= 12, solidColor)
const solidLight = backgroundVars(normalizeBackground({ type: 'solid', color: '#4F86C6' }), 'light')['--app-bg-image'].match(/#[0-9A-F]{6}/)[0]
ok('solid mode terang jadi terang', contrast(solidLight, '#000000') > 15, solidLight)
ok('solid kuning sangat terang di mode gelap tetap gelap', contrast('#F4ECE1', backgroundVars(normalizeBackground({ type: 'solid', color: '#FFF200' }), 'dark')['--app-bg-image'].match(/#[0-9A-F]{6}/)[0]) >= 12)
const grad = backgroundVars(normalizeBackground({ type: 'gradient', color: '#C8734A', color2: '#4F86C6', angle: 90 }), 'dark')
ok('gradasi memakai sudut & dua warna', /^linear-gradient\(90deg, #[0-9A-F]{6}, #[0-9A-F]{6}\)$/.test(grad['--app-bg-image']), grad['--app-bg-image'])
const img = backgroundVars(normalizeBackground({ type: 'image', overlay: 0.6, blur: 8, luma: 0.5 }), 'dark', 'https://x.test/a b.jpg')
eq('image memakai url', img['--app-bg-image'], 'url("https://x.test/a%20b.jpg")')
eq('image blur', img['--app-bg-blur'], '8px')
ok('image overlay berupa warna', /^rgb\(\d+ \d+ \d+ \/ \d+%\)$/.test(img['--app-bg-overlay']), img['--app-bg-overlay'])
eq('image tanpa url → page-gradient', backgroundVars(normalizeBackground({ type: 'image' }), 'dark')['--app-bg-image'], 'var(--page-gradient)')
ok('url berisi tanda kutip tidak bisa lolos', !backgroundVars(normalizeBackground({ type: 'image' }), 'dark', 'x") ; evil("')['--app-bg-image'].includes('") ; '))
eq('overlay efektif = max(pilihan, minimum)', effectiveOverlay(normalizeBackground({ type: 'image', overlay: 0, luma: 1 }), 'dark'), minOverlay(1, 'dark'))
eq('overlay efektif: pilihan lebih besar menang', effectiveOverlay(normalizeBackground({ type: 'image', overlay: 0.8, luma: 0.9 }), 'dark'), 0.8)
eq('luma tak diketahui → perkiraan terburuk (gelap)', effectiveOverlay(normalizeBackground({ type: 'image', overlay: 0 }), 'dark'), minOverlay(1, 'dark'))
eq('luma tak diketahui → perkiraan terburuk (terang)', effectiveOverlay(normalizeBackground({ type: 'image', overlay: 0 }), 'light'), minOverlay(0, 'light'))
const imgDark = backgroundVars(normalizeBackground({ type: 'image', overlay: 0, luma: 1 }), 'dark', 'u.jpg')['--app-bg-overlay']
const imgLight = backgroundVars(normalizeBackground({ type: 'image', overlay: 0, luma: 0 }), 'light', 'u.jpg')['--app-bg-overlay']
ok('overlay mode gelap = hampir hitam', /^rgb\(18 14 11 \/ \d+%\)$/.test(imgDark), imgDark)
ok('overlay mode terang = hampir putih', /^rgb\(245 239 230 \/ \d+%\)$/.test(imgLight) || imgLight === 'transparent', imgLight)

// ---- glassVars ----
const gd = glassVars('dark')
eq('glass kunci', Object.keys(gd).sort(), ['--glass-blur', '--glass-line', '--glass-panel'])
eq('glass blur', gd['--glass-blur'], '18px')
eq('glass line gelap = putih 12%', gd['--glass-line'], 'rgb(255 255 255 / 12%)')
eq('glass line terang = hitam 12%', glassVars('light')['--glass-line'], 'rgb(0 0 0 / 12%)')
ok('glass panel alpha 72%', /\/ 72%\)$/.test(gd['--glass-panel']), gd['--glass-panel'])
ok('glass panel boleh memakai panel tema', /\/ 72%\)$/.test(glassVars('light', '#FFFFFF')['--glass-panel']))

// ---- validateBackgroundFile (lib/backgroundFile.js) ----
const MB = 1024 * 1024
eq('jpg ok', validateBackgroundFile({ type: 'image/jpeg', size: 2 * MB, name: 'foto.jpg' }), '')
eq('png ok', validateBackgroundFile({ type: 'image/png', size: 1 * MB, name: 'a.png' }), '')
eq('webp ok', validateBackgroundFile({ type: 'image/webp', size: 1 * MB, name: 'a.webp' }), '')
eq('tepat 15 MB masih ok', validateBackgroundFile({ type: 'image/jpeg', size: 15 * MB, name: 'a.jpg' }), '')
eq('heic (tipe) → pesan HEIC', validateBackgroundFile({ type: 'image/heic', size: 3 * MB, name: 'IMG_1.heic' }), 'Format HEIC belum didukung. Simpan sebagai JPG dulu, lalu unggah lagi.')
eq('heif (tipe) → pesan HEIC', validateBackgroundFile({ type: 'image/heif', size: 3 * MB, name: 'a.heif' }), BACKGROUND_HEIC_MESSAGE)
eq('heic tanpa tipe (dari ekstensi) → pesan HEIC', validateBackgroundFile({ type: '', size: 3 * MB, name: 'IMG_2.HEIC' }), BACKGROUND_HEIC_MESSAGE)
eq('heic besar → HEIC dulu', validateBackgroundFile({ type: 'image/heic', size: 20 * MB, name: 'a.heic' }), BACKGROUND_HEIC_MESSAGE)
eq('16 MB → terlalu besar', validateBackgroundFile({ type: 'image/jpeg', size: 16 * MB, name: 'a.jpg' }), 'Gambar terlalu besar. Maksimal 15 MB.')
eq('pdf → bukan gambar', validateBackgroundFile({ type: 'application/pdf', size: 1 * MB, name: 'a.pdf' }), 'File ini bukan gambar yang didukung. Pakai JPG, PNG, atau WebP.')
eq('gif tidak didukung', validateBackgroundFile({ type: 'image/gif', size: 1 * MB, name: 'a.gif' }).length > 0, true)
eq('tanpa tipe → ditolak', validateBackgroundFile({ type: '', size: 1 * MB, name: 'a' }).length > 0, true)
eq('file kosong', validateBackgroundFile({ type: 'image/jpeg', size: 0, name: 'a.jpg' }), 'File ini kosong. Pilih gambar lain.')
eq('tanpa file', validateBackgroundFile(null), 'Pilih gambarnya dulu.')

process.exit(failed ? 1 : 0)
