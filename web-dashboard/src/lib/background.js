/*
 * Latar halaman per kafe: validasi + kecilkan gambar, simpan, dan muat.
 *
 * Disimpan di cafes.background (jsonb, SQL 24, kunci snake_case `image_path`) bila kolomnya ada (features.background).
 * Sebelum SQL 24 dijalankan, pilihan disimpan lokal di perangkat ini (localStorage) dan ditandai `localOnly`.
 * Gambar: bucket publik 'cafe-assets' di <cafe_id>/background-<uuid>.jpg (sama seperti logo, URL publik).
 * Hanya owner yang boleh menulis (RLS cafes + policy storage); staff hanya membaca.
 */
import { useEffect, useMemo, useState } from 'react'
import { normalizeBackground } from '@dailybrew/ui'
import { BUCKET, uploadCafeAsset } from './branding.js'
import { saveCafe } from './cafe.js'
import { validateBackgroundFile } from './backgroundFile.js'

export { validateBackgroundFile }

const MAX_SIDE = 2400
const LOCAL_MAX_SIDE = 1600
const JPEG_QUALITY = 0.8
const LUMA_SIZE = 32
const CHANGE_EVENT = 'dailybrew:background'
const localKey = (cafeId) => `dailybrew.background.${cafeId}`
const UNREADABLE = 'Gambar ini tidak bisa dibuka. Coba gambar lain.'

/* ---------- Gambar: kecilkan + ukur kecerahan ---------- */

async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' })
    } catch {
      // jatuh ke <img> di bawah
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error(UNREADABLE))
      image.src = url
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function canvasOf(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** Kecerahan rata-rata 0–1 (bobot Rec. 709 pada nilai sRGB, sama dengan model abu-abu di minOverlay). */
function averageLuma(source) {
  const canvas = canvasOf(LUMA_SIZE, LUMA_SIZE)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  let total = 0
  for (let index = 0; index < data.length; index += 4) {
    total += 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2]
  }
  return Math.round((total / (data.length / 4) / 255) * 1000) / 1000
}

async function shrink(blob, maxSide) {
  let source
  try {
    source = await decode(blob)
  } catch {
    throw new Error(UNREADABLE)
  }
  const width = source.width || source.naturalWidth
  const height = source.height || source.naturalHeight
  if (!width || !height) throw new Error(UNREADABLE)
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const canvas = canvasOf(width * scale, height * scale)
  const context = canvas.getContext('2d')
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const luma = averageLuma(source)
  source.close?.()
  const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
  if (!out) throw new Error('Gambar gagal diproses. Coba gambar lain.')
  return { blob: out, luma }
}

/** Kecilkan ke sisi terpanjang 2400px, JPEG 0,8, dan hitung luma rata-rata (kanvas 32×32). */
export function prepareBackgroundImage(file) {
  const problem = validateBackgroundFile(file)
  return problem ? Promise.reject(new Error(problem)) : shrink(file, MAX_SIDE)
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error(UNREADABLE))
    reader.readAsDataURL(blob)
  })
}

/* ---------- Bentuk data ---------- */

/** Background (camelCase) → isi kolom jsonb (snake_case), tanpa penanda lokal. */
export function backgroundToRow(bg) {
  const b = normalizeBackground(bg)
  return {
    type: b.type,
    color: b.color,
    color2: b.color2,
    angle: b.angle,
    image_path: b.imagePath,
    overlay: b.overlay,
    blur: b.blur,
    luma: b.luma,
    glass: b.glass,
  }
}

function publicUrl(supabase, path) {
  if (!path) return null
  if (supabase?.storage) return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
  const base = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '')
  return base ? `${base}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}` : null
}

function readLocal(cafeId) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(localKey(cafeId)) || 'null')
    if (!parsed || typeof parsed !== 'object') return null
    return { background: parsed.background || null, image: typeof parsed.image === 'string' ? parsed.image : null }
  } catch {
    return null
  }
}

function announce(cafeId, raw) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { cafeId, raw } }))
}

/* ---------- Simpan ---------- */

/**
 * Simpan latar. `bg` = Background (camelCase atau data mentah). `imageFile` (opsional) = gambar baru, boleh berupa
 * File/Blob mentah (dikecilkan di sini) atau hasil prepareBackgroundImage ({ blob, luma }).
 * Mengembalikan Background yang tersimpan; bila disimpan lokal (SQL 24 belum ada), ditambah `localOnly: true`.
 * Melempar Error berpesan ramah; tidak ada yang tersimpan bila gagal.
 */
export async function saveBackground(supabase, cafe, features, bg, imageFile) {
  if (!cafe?.id) throw new Error('Data kafe belum siap. Coba lagi sebentar lagi.')
  const next = normalizeBackground(bg)
  const databaseMode = Boolean(features?.background)

  if (!databaseMode) return saveLocal(cafe.id, next, imageFile)

  let uploadedPath = null
  if (imageFile) {
    const prepared = imageFile.blob ? imageFile : await prepareBackgroundImage(imageFile)
    const uploaded = await uploadCafeAsset(supabase, cafe.id, prepared.blob, 'background')
    uploadedPath = uploaded.path
    next.imagePath = uploaded.path
    next.luma = prepared.luma
  }
  if (next.type === 'image' && !next.imagePath) throw new Error('Pilih gambarnya dulu sebelum menyimpan.')

  const oldPath = normalizeBackground(cafe.background).imagePath
  let row
  try {
    row = await saveCafe(supabase, cafe, features, { background: backgroundToRow(next) })
  } catch (error) {
    if (uploadedPath) await supabase.storage.from(BUCKET).remove([uploadedPath]).catch(() => {})
    throw error
  }
  if (uploadedPath && oldPath && oldPath !== uploadedPath) {
    await supabase.storage.from(BUCKET).remove([oldPath]).catch(() => {}) // gambar lama yatim; gagal hapus tidak apa-apa
  }
  announce(cafe.id, row.background)
  return normalizeBackground(row.background)
}

async function saveLocal(cafeId, next, imageFile) {
  const previous = readLocal(cafeId)
  let image = previous?.image || null
  if (imageFile) {
    const source = imageFile.blob || imageFile
    if (!imageFile.blob) {
      const problem = validateBackgroundFile(imageFile)
      if (problem) throw new Error(problem)
    }
    const small = await shrink(source, LOCAL_MAX_SIDE)
    image = await toDataUrl(small.blob)
    next.luma = imageFile.luma ?? small.luma
  }
  if (next.type === 'image' && !image) throw new Error('Pilih gambarnya dulu sebelum menyimpan.')
  next.imagePath = image ? 'local' : null
  try {
    window.localStorage.setItem(localKey(cafeId), JSON.stringify({ background: backgroundToRow(next), image }))
  } catch {
    throw new Error('Perangkat ini tidak bisa menyimpan latar (penyimpanan penuh atau diblokir). Coba gambar yang lebih kecil.')
  }
  announce(cafeId, null)
  return { ...next, localOnly: true }
}

/* ---------- Muat ---------- */

/**
 * Latar kafe untuk dipasang di shell. `supabase` (opsional) dipakai untuk membentuk URL gambar; tanpa itu dipakai
 * VITE_SUPABASE_URL. Mengikuti perubahan dari saveBackground di tab ini.
 */
export function useCafeBackground(cafe, features, supabase) {
  const cafeId = cafe?.id
  const databaseMode = Boolean(features?.background)
  const databaseRaw = databaseMode ? cafe?.background : undefined
  const [override, setOverride] = useState(null) // { cafeId, base, raw } — hasil simpan terbaru sebelum `cafe` ikut diperbarui
  // Salinan localStorage di state (bukan penanda `tick`): nilai yang dipakai di render harus benar-benar dibaca di sini
  const [localSnap, setLocalSnap] = useState(() => ({ cafeId, data: cafeId ? readLocal(cafeId) : null }))

  useEffect(() => {
    if (!cafeId) return undefined
    const onChange = (event) => {
      if (event.detail?.cafeId !== cafeId) return
      if (databaseMode) setOverride({ cafeId, base: databaseRaw, raw: event.detail.raw })
      else setLocalSnap({ cafeId, data: readLocal(cafeId) })
    }
    const onStorage = (event) => { if (event.key === localKey(cafeId)) setLocalSnap({ cafeId, data: readLocal(cafeId) }) }
    window.addEventListener(CHANGE_EVENT, onChange)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [cafeId, databaseMode, databaseRaw])

  return useMemo(() => {
    if (!cafeId) return { background: normalizeBackground(null), imageUrl: null, localOnly: false }
    if (databaseMode) {
      const raw = override && override.cafeId === cafeId && override.base === databaseRaw ? override.raw : databaseRaw
      const background = normalizeBackground(raw)
      return { background, imageUrl: publicUrl(supabase, background.imagePath), localOnly: false }
    }
    const local = localSnap.cafeId === cafeId ? localSnap.data : readLocal(cafeId)
    const background = normalizeBackground(local?.background)
    return { background, imageUrl: local?.image || null, localOnly: true }
  }, [cafeId, databaseMode, databaseRaw, localSnap, override, supabase])
}
