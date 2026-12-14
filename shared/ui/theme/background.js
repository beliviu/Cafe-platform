/*
 * Model latar halaman + glass (murni, tanpa React/DOM) — dipakai web owner (dan staff, tanpa glass).
 *
 *   normalizeBackground(raw)            data mentah (cafes.background / localStorage) → Background yang aman
 *   backgroundVars(bg, mode, imageUrl)  token CSS --app-bg-image / --app-bg-overlay / --app-bg-blur
 *   effectiveOverlay(bg, mode)          lapisan gelap/terang yang benar-benar dipakai (pilihan owner, tapi tidak di bawah minimum)
 *   minOverlay(luma, mode)              overlay terkecil agar --text-3 di panel glass tetap ≥ 4,5:1
 *   glassVars(mode, panel?)             token --glass-panel / --glass-line / --glass-blur
 *
 * Semua perhitungan warna memakai helper theme.js (mix, alpha, contrast, deriveBase, oklch).
 * Hex hanya boleh di folder shared/ui/theme.
 */
import { BASE, DEFAULT_ACCENT, alpha, contrast, deriveBase, hexToOklch, isHex, mix, oklch } from './theme.js'

export const BACKGROUND_TYPES = ['auto', 'solid', 'gradient', 'image']

/** Pilihan cepat di Pengaturan → Latar. Warnanya digeser otomatis ke kecerahan mode (gelap/terang), jadi aman dua-duanya. */
export const BACKGROUND_SWATCHES = [
  { color: '#C8734A', label: 'Terakota' },
  { color: '#C9963B', label: 'Emas' },
  { color: '#7F9A5E', label: 'Matcha' },
  { color: '#4F9A8A', label: 'Hijau senja' },
  { color: '#4F86C6', label: 'Samudra' },
  { color: '#7A78C4', label: 'Lavender' },
  { color: '#B0708C', label: 'Mawar' },
  { color: '#8C939C', label: 'Grafit' },
]
export const BACKGROUND_GRADIENTS = [
  { color: '#C8734A', color2: '#7A78C4', label: 'Senja' },
  { color: '#4F86C6', color2: '#4F9A8A', label: 'Laut' },
  { color: '#7F9A5E', color2: '#C9963B', label: 'Kebun teh' },
  { color: '#B0708C', color2: '#C8734A', label: 'Mawar hangat' },
  { color: '#7A78C4', color2: '#4F86C6', label: 'Malam' },
  { color: '#8C939C', color2: '#C9963B', label: 'Kabut emas' },
]
export const OVERLAY_MAX = 0.8
export const BLUR_MAX = 20
const OVERLAY_STEP = 0.05
const GLASS_ALPHA = 0.72
const MIN_TEXT_CONTRAST = 4.5

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const modeKey = (mode) => (mode === 'light' ? 'light' : 'dark')

/** Angka dari number atau string angka; selain itu fallback. Hasil dijepit ke min–max. */
function num(value, fallback, min, max) {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
  return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback
}

const hexOrNull = (value) => (isHex(value) ? value.toUpperCase() : null)

/**
 * Data latar apa pun → Background yang valid. Tidak pernah melempar.
 * Tipe solid/gradient tanpa warna yang valid kembali ke 'auto'.
 */
export function normalizeBackground(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const color = hexOrNull(src.color)
  const color2 = hexOrNull(src.color2)
  let type = BACKGROUND_TYPES.includes(src.type) ? src.type : 'auto'
  if (type === 'solid' && !color) type = 'auto'
  if (type === 'gradient' && !(color && color2)) type = 'auto'
  const pathRaw = src.imagePath ?? src.image_path
  return {
    type,
    color,
    color2,
    angle: num(src.angle, 135, 0, 360),
    imagePath: typeof pathRaw === 'string' && pathRaw ? pathRaw : null,
    overlay: num(src.overlay, 0.35, 0, OVERLAY_MAX),
    blur: num(src.blur, 0, 0, BLUR_MAX),
    luma: num(src.luma, null, 0, 1),
    glass: src.glass === true,
  }
}

/* ---------- Kontras overlay ---------- */

const modelCache = {}
function glassModel(mode) {
  const key = modeKey(mode)
  if (!modelCache[key]) {
    const base = deriveBase(DEFAULT_ACCENT, key)
    modelCache[key] = { panel: base.panel, text3: base.text3, tint: BASE[key].bg }
  }
  return modelCache[key]
}

/** Luma terburuk untuk satu mode: gambar paling terang di mode gelap, paling gelap di mode terang. */
const worstLuma = (mode) => (modeKey(mode) === 'dark' ? 1 : 0)

/** Abu-abu dengan kecerahan `luma` (0–1): perkiraan warna rata-rata gambar. */
function grayOf(luma) {
  const channel = Math.round(clamp(luma, 0, 1) * 255).toString(16).padStart(2, '0')
  return `#${channel}${channel}${channel}`
}

/** Warna panel glass di atas gambar dengan kecerahan rata-rata `luma` dan lapisan `overlay`. */
function glassPanelOver(luma, overlay, mode) {
  const { panel, tint } = glassModel(mode)
  const effective = mix(grayOf(luma), tint, overlay)
  return mix(effective, panel, GLASS_ALPHA)
}

/**
 * Overlay terkecil (langkah 0,05; 0–0,8) yang membuat --text-3 di atas panel glass ≥ 4,5:1.
 * luma tidak valid → perkiraan terburuk untuk mode itu. Bila 0,8 pun belum cukup, kembalikan 0,8.
 */
export function minOverlay(luma, mode = 'dark') {
  const l = Number.isFinite(luma) ? clamp(luma, 0, 1) : worstLuma(mode)
  const { text3 } = glassModel(mode)
  const steps = Math.round(OVERLAY_MAX / OVERLAY_STEP)
  for (let i = 0; i <= steps; i += 1) {
    const overlay = i * OVERLAY_STEP
    if (contrast(text3, glassPanelOver(l, overlay, mode)) >= MIN_TEXT_CONTRAST) return Math.round(overlay * 100) / 100
  }
  return OVERLAY_MAX
}

/** Overlay yang dipakai: pilihan owner, tapi tidak di bawah minimum kontras. Hanya berarti untuk tipe gambar. */
export function effectiveOverlay(bg, mode = 'dark') {
  const b = normalizeBackground(bg)
  return Math.max(b.overlay, minOverlay(b.luma ?? worstLuma(mode), mode))
}

/* ---------- Token latar ---------- */

/** Warna pilihan → warna latar yang lightness-nya sama dengan --bg mode itu (hue & sebagian chroma dipertahankan). */
function shiftToBg(color, mode) {
  const key = modeKey(mode)
  const { l: bgLightness } = hexToOklch(BASE[key].bg)
  const { c, h } = hexToOklch(color)
  return oklch(bgLightness, Math.min(c, key === 'dark' ? 0.09 : 0.05), h)
}

const cssUrl = (url) => `url("${String(url).replace(/["\\\s]/g, (char) => encodeURIComponent(char))}")`

/**
 * Token CSS latar. imageUrl dipakai hanya untuk tipe 'image' (tanpa itu jatuh ke gradasi otomatis).
 * Lapisan overlay hanya untuk gambar; tipe lain sudah dijaga lewat lightness-nya.
 */
export function backgroundVars(bg, mode = 'dark', imageUrl) {
  const b = normalizeBackground(bg)
  const key = modeKey(mode)
  let image = 'var(--page-gradient)'
  let overlay = 'transparent'
  if (b.type === 'solid') {
    const c = shiftToBg(b.color, key)
    image = `linear-gradient(${c}, ${c})`
  } else if (b.type === 'gradient') {
    image = `linear-gradient(${b.angle}deg, ${shiftToBg(b.color, key)}, ${shiftToBg(b.color2, key)})`
  } else if (b.type === 'image' && imageUrl) {
    image = cssUrl(imageUrl)
    overlay = alpha(BASE[key].bg, effectiveOverlay(b, key))
  }
  return {
    '--app-bg-image': image,
    '--app-bg-overlay': overlay,
    '--app-bg-blur': `${b.type === 'image' && imageUrl ? b.blur : 0}px`,
  }
}

/**
 * Token glass. `panel` (opsional) = warna --panel tema yang sedang aktif; tanpa itu dipakai panel aksen bawaan.
 * Garis: putih di mode gelap, hitam di mode terang (12%).
 */
export function glassVars(mode = 'dark', panel) {
  const key = modeKey(mode)
  const panelColor = isHex(panel) ? panel : glassModel(key).panel
  return {
    '--glass-panel': alpha(panelColor, GLASS_ALPHA),
    '--glass-line': alpha(key === 'dark' ? '#FFFFFF' : '#000000', 0.12),
    '--glass-blur': '18px',
  }
}
