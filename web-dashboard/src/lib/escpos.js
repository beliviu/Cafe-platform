/*
 * Penyusun perintah ESC/POS (printer thermal 58/80 mm) — murni, tanpa akses browser/database.
 * Hanya ASCII: teks lain disederhanakan (× → x, − → -, aksen dibuang) supaya aman di semua printer.
 * Lebar karakter Font A: 58 mm = 32 kolom, 80 mm = 48 kolom.
 */

const ESC = 0x1b
const GS = 0x1d
const LF = 0x0a

export const columnsForPaper = (paperMm) => (Number(paperMm) === 80 ? 48 : 32)
/** Lebar cetak dalam dot (203 dpi): 58 mm ≈ 384, 80 mm ≈ 576. */
export const dotsForPaper = (paperMm) => (Number(paperMm) === 80 ? 576 : 384)

const REPLACEMENTS = {
  '\u00d7': 'x', '\u2212': '-', '\u2013': '-', '\u2014': '-', '\u00b7': '-', '\u2022': '*', '\u2026': '...',
  '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u00a0': ' ', '\t': ' ',
}

/** Ubah teks bebas jadi ASCII cetak (32–126). */
export function sanitize(value) {
  const text = String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  let out = ''
  for (const char of text) {
    if (REPLACEMENTS[char] !== undefined) out += REPLACEMENTS[char]
    else if (char === '\n') out += '\n'
    else {
      const code = char.codePointAt(0)
      out += code >= 32 && code <= 126 ? char : (code < 32 ? '' : '?')
    }
  }
  return out
}

/** Pecah teks per kata menjadi baris sepanjang `width`; kata yang kepanjangan dipotong. */
export function wrap(value, width) {
  const lines = []
  for (const paragraph of sanitize(value).split('\n')) {
    let current = ''
    for (let word of paragraph.split(/ +/).filter(Boolean)) {
      while (word.length > width) {
        if (current) { lines.push(current); current = '' }
        lines.push(word.slice(0, width))
        word = word.slice(width)
      }
      if (!current) current = word
      else if (current.length + 1 + word.length <= width) current += ` ${word}`
      else { lines.push(current); current = word }
    }
    lines.push(current)
  }
  return lines
}

export class EscposBuilder {
  /** @param {number} columns jumlah kolom Font A (32 untuk 58 mm, 48 untuk 80 mm) */
  constructor(columns = 32) {
    this.columns = columns
    this.parts = []
    this.scale = 1
    this.raw(ESC, 0x40) // reset
    this.raw(ESC, 0x74, 0) // code page PC437
  }

  raw(...bytes) { this.parts.push(Uint8Array.from(bytes)); return this }
  align(mode) { return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[mode] ?? 0) }
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0) }
  /** Ukuran 1–4× (lebar & tinggi sekaligus). */
  size(multiplier = 1) {
    const m = Math.min(4, Math.max(1, Math.round(multiplier))) - 1
    this.scale = m + 1
    return this.raw(GS, 0x21, (m << 4) | m)
  }
  get width() { return Math.max(1, Math.floor(this.columns / this.scale)) }

  text(value) {
    const bytes = Uint8Array.from(sanitize(value), (char) => char.charCodeAt(0))
    this.parts.push(bytes)
    return this
  }
  line(value = '') { return this.text(value).raw(LF) }
  /** Teks rata kiri/kanan/tengah, otomatis dibungkus. */
  para(value, align = 'left') {
    this.align(align)
    for (const row of wrap(value, this.width)) this.line(row)
    return this.align('left')
  }
  /** Kiri … kanan dalam satu baris; bila tak muat, teks kiri dibungkus dan kanan di baris terakhir. */
  row(left, right = '') {
    const l = sanitize(left)
    const r = sanitize(right)
    const width = this.width
    if (l.length + r.length + 1 <= width) return this.line(l + ' '.repeat(width - l.length - r.length) + r)
    const rows = wrap(l, Math.max(8, width - r.length - 1))
    const last = rows.pop() ?? ''
    for (const row of rows) this.line(row)
    if (last.length + r.length + 1 <= width) return this.line(last + ' '.repeat(width - last.length - r.length) + r)
    this.line(last)
    return this.line(' '.repeat(Math.max(0, width - r.length)) + r)
  }
  sep(char = '-') { return this.line(char.repeat(this.width)) }
  feed(lines = 1) { return this.raw(ESC, 0x64, Math.min(255, Math.max(0, lines))) }
  cut() { return this.feed(3).raw(GS, 0x56, 0x42, 0x00) } // potong parsial (printer tanpa pemotong mengabaikan)
  /** Bitmap 1-bit dari rasterize(). */
  raster({ widthBytes, height, data }) {
    // GS v 0: mode normal, lalu lebar (byte) & tinggi (dot), little-endian
    this.raw(GS, 0x76, 0x30, 0x00, widthBytes & 0xff, widthBytes >> 8, height & 0xff, height >> 8)
    this.parts.push(data)
    return this
  }

  bytes() {
    const total = this.parts.reduce((sum, part) => sum + part.length, 0)
    const out = new Uint8Array(total)
    let offset = 0
    for (const part of this.parts) { out.set(part, offset); offset += part.length }
    return out
  }
}

/**
 * Gambar keabuan (0 gelap … 255 terang) → bitmap 1-bit untuk GS v 0, dengan dithering Floyd–Steinberg.
 * gray: array/Uint8Array panjang width*height. Bit 1 = titik tercetak (hitam).
 */
export function rasterize(gray, width, height) {
  const widthBytes = Math.ceil(width / 8)
  const work = Float32Array.from(gray)
  const data = new Uint8Array(widthBytes * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x
      const old = work[index]
      const next = old < 128 ? 0 : 255
      const error = old - next
      if (next === 0) data[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7)
      if (x + 1 < width) work[index + 1] += (error * 7) / 16
      if (y + 1 < height) {
        if (x > 0) work[index + width - 1] += (error * 3) / 16
        work[index + width] += (error * 5) / 16
        if (x + 1 < width) work[index + width + 1] += error / 16
      }
    }
  }
  return { widthBytes, height, data }
}
