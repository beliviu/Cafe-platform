/*
 * Pengaturan → Tampilan → Latar & glass.
 * Jenis latar: Otomatis (dari warna tema) · Satu warna · Gradasi · Gambar sendiri, plus efek kaca untuk panel.
 * Pratinjau memakai token yang sama dengan aplikasi (backgroundVars), jadi yang terlihat = hasil setelah disimpan.
 * Disimpan per kafe (cafes.background, SQL 24); bila kolom belum ada, disimpan di perangkat ini saja.
 */
import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, Check, ImageUp, RotateCcw } from 'lucide-react'
import {
  BACKGROUND_GRADIENTS, BACKGROUND_SWATCHES, BLUR_MAX, OVERLAY_MAX,
  backgroundVars, effectiveOverlay, minOverlay, normalizeBackground, useThemeMode,
} from '@dailybrew/ui'
import { useAuth } from '../../auth/useAuth.js'
import { Button, Card, CardHeader, SegmentedControl, Switch, useToast } from '../ui/index.js'
import { backgroundToRow, prepareBackgroundImage, saveBackground, useCafeBackground } from '../../lib/background.js'
import { validateBackgroundFile } from '../../lib/backgroundFile.js'
import { SectionFooter } from './SettingsShared.jsx'

const TYPE_OPTIONS = [
  { value: 'auto', label: 'Otomatis' },
  { value: 'solid', label: 'Satu warna' },
  { value: 'gradient', label: 'Gradasi' },
  { value: 'image', label: 'Gambar' },
]
const ANGLE_OPTIONS = [
  { value: 180, icon: ArrowDown, name: 'Atas ke bawah' },
  { value: 135, icon: ArrowDownRight, name: 'Miring turun' },
  { value: 90, icon: ArrowRight, name: 'Kiri ke kanan' },
  { value: 45, icon: ArrowUpRight, name: 'Miring naik' },
]
const pct = (value) => `${Math.round(value * 100)}%`
const sameBackground = (a, b) => JSON.stringify(backgroundToRow(a)) === JSON.stringify(backgroundToRow(b))

export function BackgroundSection() {
  const { cafe, features, readOnly, updateCafe } = useOutletContext()
  const { supabase } = useAuth()
  const { toast } = useToast()
  const { mode } = useThemeMode()
  const current = useCafeBackground(cafe, features, supabase)
  const [draft, setDraft] = useState(current.background)
  const [pending, setPending] = useState(null) // { blob, luma, url } gambar baru yang belum disimpan
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const fileRef = useRef(null)

  // Ikuti nilai tersimpan saat berubah dari luar (tab lain / setelah simpan)
  const savedKey = JSON.stringify(backgroundToRow(current.background))
  const [syncedKey, setSyncedKey] = useState(savedKey)
  if (syncedKey !== savedKey) {
    setSyncedKey(savedKey)
    setDraft(normalizeBackground(JSON.parse(savedKey)))
  }
  useEffect(() => () => { if (pending?.url) URL.revokeObjectURL(pending.url) }, [pending])

  const previewUrl = pending?.url || current.imageUrl
  const previewBg = pending ? { ...draft, luma: pending.luma, imagePath: 'baru' } : draft
  const vars = backgroundVars(previewBg, mode, previewUrl || undefined)
  const floor = minOverlay(previewBg.luma, mode)
  const dirty = Boolean(pending) || !sameBackground(draft, current.background)
  const set = (patch) => { setError(''); setDraft((value) => ({ ...value, ...patch })) }

  function chooseType(type) {
    if (type === 'solid' && !draft.color) return set({ type, color: BACKGROUND_SWATCHES[0].color })
    if (type === 'gradient' && !(draft.color && draft.color2)) return set({ type, color: BACKGROUND_GRADIENTS[0].color, color2: BACKGROUND_GRADIENTS[0].color2 })
    if (type === 'image' && !draft.imagePath && !pending) window.setTimeout(() => fileRef.current?.click(), 0)
    set({ type })
  }

  async function pickFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const problem = validateBackgroundFile(file)
    if (problem) { setError(problem); return }
    setPreparing(true)
    setError('')
    try {
      const prepared = await prepareBackgroundImage(file)
      setPending({ ...prepared, url: URL.createObjectURL(prepared.blob) })
      // Gambar terang di mode gelap butuh lapisan lebih pekat: mulai dari minimum yang aman
      setDraft((value) => ({ ...value, type: 'image', overlay: Math.max(value.overlay, minOverlay(prepared.luma, mode)) }))
    } catch (err) {
      setError(err?.message || 'Gambar tidak bisa dibaca. Coba file JPG atau PNG lain.')
    } finally {
      setPreparing(false)
    }
  }

  function reset() {
    setPending(null)
    setError('')
    setDraft(current.background)
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      const saved = await saveBackground(supabase, cafe, features, draft, pending ? { blob: pending.blob, luma: pending.luma } : undefined)
      if (!saved.localOnly) updateCafe?.({ background: backgroundToRow(saved) })
      setPending(null)
      toast({ title: 'Latar disimpan', description: saved.localOnly ? 'Berlaku di perangkat ini.' : 'Berlaku untuk semua perangkat owner kafe ini.' })
    } catch (err) {
      setError(err?.message || 'Latar gagal disimpan. Coba lagi.')
    } finally {
      setSaving(false)
    }
  }

  const disabled = readOnly || saving

  return (
    <Card className="settings-card bg-section">
      <CardHeader title="Latar & glass" description="Pilih latar halaman owner. Teks selalu dijaga tetap terbaca." />

      <div className="bg-layout">
        <div className="bg-controls">
          <SegmentedControl className="bg-types" label="Jenis latar" options={TYPE_OPTIONS} value={draft.type} onChange={chooseType} />

          {draft.type === 'auto' && (
            <p className="bg-hint">Gradasi lembut dari warna tema kafe. Ganti warna tema di <strong>Tampilan → Warna</strong>.</p>
          )}

          {draft.type === 'solid' && (
            <fieldset className="bg-field" disabled={disabled}>
              <legend>Warna</legend>
              <div className="bg-swatches">
                {BACKGROUND_SWATCHES.map((swatch) => (
                  <button key={swatch.color} type="button" className={`bg-swatch${draft.color === swatch.color ? ' is-selected' : ''}`}
                    style={{ '--swatch': swatch.color }} aria-label={swatch.label} aria-pressed={draft.color === swatch.color} onClick={() => set({ color: swatch.color })}>
                    {draft.color === swatch.color && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
                <label className="bg-swatch bg-swatch-custom" title="Warna lain">
                  <input type="color" value={(draft.color || BACKGROUND_SWATCHES[0].color).toLowerCase()} onChange={(event) => set({ color: event.target.value.toUpperCase() })} aria-label="Warna lain" />
                </label>
              </div>
            </fieldset>
          )}

          {draft.type === 'gradient' && (
            <>
              <fieldset className="bg-field" disabled={disabled}>
                <legend>Pasangan warna</legend>
                <div className="bg-swatches">
                  {BACKGROUND_GRADIENTS.map((pair) => {
                    const selected = draft.color === pair.color && draft.color2 === pair.color2
                    return (
                      <button key={pair.label} type="button" className={`bg-swatch${selected ? ' is-selected' : ''}`}
                        style={{ '--swatch': `linear-gradient(135deg, ${pair.color}, ${pair.color2})` }} aria-label={pair.label} aria-pressed={selected} onClick={() => set({ color: pair.color, color2: pair.color2 })}>
                        {selected && <Check size={16} aria-hidden="true" />}
                      </button>
                    )
                  })}
                </div>
                <div className="bg-pair">
                  <label className="bg-color-field">
                    <input type="color" value={(draft.color || BACKGROUND_GRADIENTS[0].color).toLowerCase()} onChange={(event) => set({ color: event.target.value.toUpperCase() })} />
                    Warna 1
                  </label>
                  <label className="bg-color-field">
                    <input type="color" value={(draft.color2 || BACKGROUND_GRADIENTS[0].color2).toLowerCase()} onChange={(event) => set({ color2: event.target.value.toUpperCase() })} />
                    Warna 2
                  </label>
                </div>
              </fieldset>
              <div className="bg-field">
                <span className="bg-legend">Arah</span>
                <SegmentedControl label="Arah gradasi" size="sm"
                  className="bg-angle" options={ANGLE_OPTIONS.map((option) => ({ value: option.value, icon: option.icon, ariaLabel: option.name }))}
                  value={ANGLE_OPTIONS.some((option) => option.value === draft.angle) ? draft.angle : 135} onChange={(angle) => set({ angle })} />
              </div>
            </>
          )}

          {draft.type === 'image' && (
            <>
              <div className="bg-field">
                <span className="bg-legend">Gambar</span>
                <div className="bg-upload-row">
                  <Button variant="secondary" icon={ImageUp} onClick={() => fileRef.current?.click()} disabled={disabled || preparing}>
                    {preparing ? 'Menyiapkan…' : previewUrl ? 'Ganti gambar' : 'Pilih gambar'}
                  </Button>
                  <span className="bg-hint">JPG, PNG, atau WebP, maks. 15 MB. Dikecilkan otomatis.</span>
                </div>
              </div>
              <label className="bg-field bg-range-field">
                <span className="bg-legend">Lapisan peneduh <strong className="tabular">{pct(effectiveOverlay(previewBg, mode))}</strong></span>
                <input className="bg-range" type="range" min={0} max={Math.round(OVERLAY_MAX * 100)} step={5} disabled={disabled}
                  value={Math.round(Math.max(draft.overlay, floor) * 100)} onChange={(event) => set({ overlay: Math.max(Number(event.target.value) / 100, floor) })} />
                <span className="bg-hint">{floor > 0 ? `Minimal ${pct(floor)} di mode ${mode === 'light' ? 'terang' : 'gelap'} supaya teks tetap terbaca.` : 'Gambar ini sudah cukup kontras di mode ini.'}</span>
              </label>
              <label className="bg-field bg-range-field">
                <span className="bg-legend">Buram <strong className="tabular">{draft.blur}px</strong></span>
                <input className="bg-range" type="range" min={0} max={BLUR_MAX} step={1} disabled={disabled} value={draft.blur} onChange={(event) => set({ blur: Number(event.target.value) })} />
              </label>
            </>
          )}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickFile} />

          <div className="bg-glass-row">
            <div>
              <strong>Efek kaca</strong>
              <span className="bg-hint">Kartu dan menu jadi tembus pandang tipis. Web staff tetap solid.</span>
            </div>
            <Switch checked={draft.glass} onChange={(glass) => set({ glass })} label="Efek kaca" onLabel="Aktif" offLabel="Mati" disabled={disabled} />
          </div>

          {error && <p className="bg-error" role="alert">{error}</p>}
          {current.localOnly && <p className="bg-hint bg-local">Berlaku di perangkat ini sampai pembaruan database (SQL 24) diterapkan.</p>}
        </div>

        <div className={`bg-preview${draft.glass ? ' is-glass' : ''}`} style={vars} role="img" aria-label="Pratinjau latar">
          <div className="bg-preview-layer" />
          <div className="bg-preview-side" />
          <div className="bg-preview-body">
            <div className="bg-preview-card">
              <span>Pendapatan hari ini</span>
              <strong className="tabular">Rp 1.484.000</strong>
              <small>33 pesanan · naik 22%</small>
            </div>
            <div className="bg-preview-card bg-preview-card-row">
              <span>Pesanan A-012</span>
              <small>2× Es Kopi Susu</small>
            </div>
          </div>
        </div>
      </div>

      <SectionFooter dirty={dirty} saving={saving} onReset={reset}>
        {draft.type !== 'auto' && !dirty && (
          <Button variant="ghost" icon={RotateCcw} onClick={() => set({ type: 'auto', glass: false })} disabled={disabled}>Kembali ke otomatis</Button>
        )}
        <Button onClick={save} disabled={!dirty || disabled || preparing} loading={saving}>Simpan latar</Button>
      </SectionFooter>
    </Card>
  )
}
