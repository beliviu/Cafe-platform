/* Potong gambar (foto produk, logo) di browser sebelum diunggah. */
export const PRODUCT_IMAGE_SIZE = 800
export const LOGO_IMAGE_SIZE = 512

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    // Foto lama dari storage harus boleh dibaca canvas.
    if (/^https?:/.test(src)) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'))
    image.src = src
  })
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** Buram tanpa ctx.filter (belum ada di Safari): perkecil jadi sangat kecil lalu perbesar lagi. */
function drawBlurred(context, image, size) {
  const small = document.createElement('canvas')
  small.width = 24
  small.height = 24
  const cover = Math.max(24 / image.width, 24 / image.height)
  small.getContext('2d').drawImage(image, (24 - image.width * cover) / 2, (24 - image.height * cover) / 2, image.width * cover, image.height * cover)
  context.drawImage(small, 0, 0, size, size)
  context.fillStyle = 'rgba(0, 0, 0, 0.12)'
  context.fillRect(0, 0, size, size)
}

/**
 * Potong area terpilih jadi persegi `size`×`size` (WebP, fallback JPEG/PNG).
 * transparent = true mempertahankan latar transparan (logo); fallback-nya PNG, bukan JPEG.
 * Foto yang diperkecil menyisakan ruang: diisi `background` (warna CSS) atau 'blur' (foto yang sama, buram).
 */
export async function cropToFile(src, area, { size = PRODUCT_IMAGE_SIZE, baseName = 'produk', transparent = false, background = '#ffffff' } = {}) {
  const image = await loadImage(src)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  if (!transparent) {
    context.fillStyle = background === 'blur' ? '#ffffff' : background
    context.fillRect(0, 0, size, size)
    if (background === 'blur') drawBlurred(context, image, size)
  }
  // Area boleh melewati tepi foto (diperkecil), jadi gambar seluruh foto pada posisinya.
  const scale = size / area.width
  context.drawImage(image, -area.x * scale, -area.y * scale, image.width * scale, image.height * scale)
  let blob = await canvasToBlob(canvas, 'image/webp', 0.88)
  let type = 'image/webp'
  if (!blob || blob.type !== 'image/webp') {
    type = transparent ? 'image/png' : 'image/jpeg'
    blob = await canvasToBlob(canvas, type, 0.88)
  }
  if (!blob) throw new Error('Gambar gagal diproses.')
  const extension = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' }[type]
  return new File([blob], `${baseName}.${extension}`, { type })
}
