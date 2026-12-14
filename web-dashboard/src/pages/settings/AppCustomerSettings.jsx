/*
 * Pengaturan → App pelanggan: kode kafe, tautan, dan QR untuk membuka kafe ini di app pelanggan (SQL usulan 23).
 * Pelanggan masuk lewat QR meja, tautan <app>/k/<kode>, atau mengetik kode — kafe tidak tampil di daftar publik.
 */
import { useCallback, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Copy, Download } from 'lucide-react'
import { useAuth } from '../../auth/useAuth.js'
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, TextField, useToast } from '../../components/ui/index.js'
import { CUSTOMER_APP_URL } from '../../config/platform.js'
import { APP_CODE_REQUIRED, appLink, isBadAppUrl, normalizeAppCode, setAppCode, validateAppCode } from '../../lib/appCode.js'
import { friendlyError } from '../../lib/db.js'
import { useLoader } from '../../lib/inventory.js'
import { qrMatrix, qrPngDataUrl } from '../../lib/qr.js'

const STATUS = {
  ok: { tone: 'green', label: 'Aktif', note: 'Pelanggan bisa membuka kafe ini dan memesan lewat app.' },
  unavailable: { tone: 'red', label: 'Belum tersedia', note: 'Kafe ini belum bisa dibuka di app: langganan tidak aktif, paket belum termasuk app, atau kafe sedang ditangguhkan. Cek Pengaturan → Akun & paket → Langganan.' },
  not_found: { tone: 'neutral', label: 'Belum diatur', note: 'Kode kafe belum tersedia.' },
}

export function AppCustomerSettings() {
  const { features } = useOutletContext()
  if (!features?.appCode) return <Card><EmptyState title="Belum tersedia" description={APP_CODE_REQUIRED} /></Card>
  return <AppContent />
}

function AppContent() {
  const { cafe, updateCafe, readOnly } = useOutletContext()
  const { supabase } = useAuth()
  const { toast } = useToast()
  const saved = cafe.app_code || ''
  const [draft, setDraft] = useState(saved)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)

  const loadStatus = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc('app_cafe_resolve', { p_cafe_id: cafe.id })
    if (rpcError) throw new Error(friendlyError(rpcError))
    return data?.status || 'not_found'
  }, [supabase, cafe.id])
  const status = useLoader(loadStatus)

  const link = appLink(saved, CUSTOMER_APP_URL)
  const dirty = normalizeAppCode(draft) !== saved

  function submit(event) {
    event.preventDefault()
    const problem = validateAppCode(draft)
    setError(problem)
    if (problem) return
    if (saved) setConfirm(true)
    else persist()
  }

  async function persist() {
    try {
      const code = await setAppCode(supabase, cafe.id, draft)
      updateCafe({ app_code: code })
      setDraft(code)
      status.reload()
      toast({ tone: 'success', title: 'Kode kafe disimpan', description: 'Cetak ulang QR bila sudah ditempel di kafe.' })
      setConfirm(false)
      return true
    } catch (caught) {
      setError(caught.message)
      setConfirm(false)
      return false
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      toast({ tone: 'success', title: 'Tautan disalin' })
    } catch {
      toast({ tone: 'error', title: 'Tidak bisa menyalin', description: link })
    }
  }

  function download() {
    const anchor = document.createElement('a')
    anchor.href = qrPngDataUrl(link)
    anchor.download = `qr-app-${saved}.png`
    anchor.click()
  }

  const meta = STATUS[status.data] || STATUS.not_found
  const matrix = link ? qrMatrix(link) : null

  return (
    <div className="settings-grid">
      <Card as="form" onSubmit={submit} noValidate className="settings-card">
        <CardHeader title="Kode kafe" description="Pelanggan memakai kode ini untuk membuka kafemu di app. Pakai nama yang mudah diketik."
          actions={!status.loading && status.data ? <Badge tone={meta.tone}>{meta.label}</Badge> : null} />
        <TextField label="Kode" value={draft} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={(event) => { setDraft(event.target.value); setError('') }} error={error}
          hint="3–30 karakter: huruf kecil, angka, dan tanda minus." disabled={readOnly} />
        <div className="settings-actions">
          <Button type="submit" disabled={!dirty || readOnly}>Simpan kode</Button>
        </div>
        {status.data && <p className="settings-note">{meta.note}</p>}
        {status.error && <p className="ui-field-error" role="alert">Status app belum bisa dicek: {status.error}</p>}
      </Card>
      <Card className="settings-card">
        <CardHeader title="Tautan & QR" description="Tempel QR ini di kasir atau media sosial. Pelanggan yang memindainya langsung masuk ke kafemu." />
        {link ? (
          <div className="app-qr">
            <svg viewBox={`-4 -4 ${matrix.size + 8} ${matrix.size + 8}`} role="img" aria-label="QR tautan app kafe" shapeRendering="crispEdges">
              <rect x="-4" y="-4" width={matrix.size + 8} height={matrix.size + 8} fill="#fff" />
              <path d={matrix.path} fill="#000" />
            </svg>
            <code className="qr-url">{link}</code>
            <div className="qr-actions">
              <Button variant="secondary" size="sm" icon={Copy} onClick={copy}>Salin tautan</Button>
              <Button variant="secondary" size="sm" icon={Download} onClick={download}>Unduh PNG</Button>
            </div>
          </div>
        ) : (
          <p className="settings-note">
            {!saved ? 'Simpan kode kafe dulu untuk membuat tautan dan QR.'
              : isBadAppUrl(CUSTOMER_APP_URL) ? 'VITE_CUSTOMER_APP_URL salah isi: masih placeholder atau berisi alamat meja. Isi dengan alamat app pelanggan versi web, misalnya https://app.namakafe.id (tanpa /meja/...).'
                : 'Isi VITE_CUSTOMER_APP_URL (alamat app pelanggan versi web) agar tautan dan QR bisa dibuat.'}
          </p>
        )}
      </Card>
      {confirm && (
        <ConfirmDialog tone="danger" title="Ganti kode kafe?" confirmLabel="Ganti kode"
          description="Tautan dan QR dengan kode lama langsung berhenti berlaku. Cetak ulang QR yang sudah ditempel. QR meja tidak terpengaruh."
          onClose={() => setConfirm(false)} onConfirm={persist} />
      )}
    </div>
  )
}
