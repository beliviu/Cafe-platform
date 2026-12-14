/*
 * Pemeriksaan file gambar latar (murni, tanpa DOM/React) — dipisah dari background.js supaya bisa diuji dengan `node`.
 */

export const BACKGROUND_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const BACKGROUND_MAX_BYTES = 15 * 1024 * 1024
export const BACKGROUND_HEIC_MESSAGE = 'Format HEIC belum didukung. Simpan sebagai JPG dulu, lalu unggah lagi.'

/** Pesan error ramah untuk file yang tidak bisa dipakai sebagai latar, atau '' bila aman. `file` = { type, size, name }. */
export function validateBackgroundFile(file) {
  if (!file) return 'Pilih gambarnya dulu.'
  const type = String(file.type || '').toLowerCase()
  const name = String(file.name || '')
  if (type === 'image/heic' || type === 'image/heif' || /\.(heic|heif)$/i.test(name)) return BACKGROUND_HEIC_MESSAGE
  if (!BACKGROUND_FILE_TYPES.includes(type)) return 'File ini bukan gambar yang didukung. Pakai JPG, PNG, atau WebP.'
  if (!(file.size > 0)) return 'File ini kosong. Pilih gambar lain.'
  if (file.size > BACKGROUND_MAX_BYTES) return 'Gambar terlalu besar. Maksimal 15 MB.'
  return ''
}
