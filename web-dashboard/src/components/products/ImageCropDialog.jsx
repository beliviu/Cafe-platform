import { useState } from 'react'
import Cropper from 'react-easy-crop'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { Button, Dialog } from '../ui/index.js'
import { cropToFile } from '../../lib/imageCrop.js'

/**
 * Crop rasio 1:1 tetap — sama dengan kartu produk di aplikasi customer.
 * Dipakai juga untuk logo kafe (title/description/cropOptions berbeda).
 */
export function ImageCropDialog({
  src,
  onCancel,
  onDone,
  title = 'Atur foto produk',
  description = 'Geser dan perbesar foto. Hasilnya persegi, sama seperti di menu customer.',
  doneLabel = 'Pakai foto ini',
  cropOptions,
  shape = 'rect',
  allowPadding = false,
  backgrounds = false,
}) {
  // allowPadding: gambar boleh diperkecil di dalam kotak (sisa area diisi latar), tidak harus terpotong.
  // fitZoom = skala saat seluruh foto masuk kotak (sisi pendek ÷ sisi panjang).
  const [fitZoom, setFitZoom] = useState(1)
  const minZoom = allowPadding ? Math.min(0.4, fitZoom) : 1
  const [background, setBackground] = useState('blur')
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [area, setArea] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handleDone() {
    if (!area) return
    setBusy(true)
    setError('')
    try {
      onDone(await cropToFile(src, area, backgrounds ? { ...cropOptions, background } : cropOptions))
    } catch (caught) {
      setError(caught.message)
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={title}
      description={description}
      size="md"
      onClose={busy ? undefined : onCancel}
      dismissible={!busy}
      footer={(
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Batal</Button>
          <Button onClick={handleDone} loading={busy} disabled={!area}>{doneLabel}</Button>
        </>
      )}
    >
      <div className="crop-area" style={backgrounds && background !== 'blur' ? { background } : undefined}>
        {backgrounds && background === 'blur' && <img className="crop-blur" src={src} alt="" />}
        <Cropper
          image={src}
          mediaProps={/^https?:/.test(src) ? { crossOrigin: 'anonymous' } : undefined}
          style={backgrounds ? { containerStyle: { background: 'transparent' } } : undefined}
          crop={crop}
          zoom={zoom}
          aspect={1}
          minZoom={minZoom}
          maxZoom={4}
          restrictPosition={!allowPadding}
          objectFit={allowPadding ? 'contain' : 'cover'}
          cropShape={shape}
          showGrid={shape === 'rect'}
          onMediaLoaded={({ naturalWidth, naturalHeight }) => setFitZoom(Math.min(naturalWidth, naturalHeight) / Math.max(naturalWidth, naturalHeight))}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_, pixels) => setArea(pixels)}
        />
      </div>
      <div className="crop-zoom">
        <ZoomOut size={16} aria-hidden="true" />
        <input
          type="range"
          min={minZoom}
          max={4}
          step={0.01}
          value={zoom}
          aria-label="Perbesar gambar"
          onChange={(event) => setZoom(Number(event.target.value))}
        />
        <ZoomIn size={16} aria-hidden="true" />
      </div>
      {backgrounds && (
        <div className="crop-options">
          <Button size="sm" variant="ghost" onClick={() => { setZoom(fitZoom); setCrop({ x: 0, y: 0 }) }}>Tampilkan utuh</Button>
          <span>Latar sisa:</span>
          {[['blur', 'Buram'], ['#ffffff', 'Putih'], ['#111111', 'Hitam']].map(([value, label]) => (
            <Button key={value} size="sm" variant={background === value ? 'primary' : 'secondary'} aria-pressed={background === value} onClick={() => setBackground(value)}>{label}</Button>
          ))}
        </div>
      )}
      {error && <p className="ui-field-error" role="alert">{error}</p>}
    </Dialog>
  )
}
