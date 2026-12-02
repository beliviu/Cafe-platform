/*
 * Layar absen: dibuka di tablet/HP kasir. QR berisi tautan /staff/attendance?t=KODE dan berganti tiap 30 detik
 * (kode dari server, file SQL 22). Staff cukup scan pakai kamera HP; kode 8 karakter jadi cadangan bila scan gagal.
 *
 * Hanya perangkat yang dipasangkan owner yang bisa menampilkan QR — supaya staff tidak bisa membuka layar ini
 * di HP sendiri dari rumah. Owner memasangkan sekali per perangkat; setelah itu staff yang login di perangkat itu bisa memakainya.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Maximize2, MonitorSmartphone, Trash2 } from 'lucide-react'
import { useAuth } from '../../auth/useAuth.js'
import { Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, PageHeader, SkeletonRows, TextField, useToast } from '../../components/ui/index.js'
import {
  ATTENDANCE_REQUIRED, attendanceLink, fetchDevices, fetchQrToken, forgetDeviceKey, getDeviceKey, pairThisDevice, revokeDevice,
} from '../../lib/attendance.js'
import { formatDateTime } from '../../lib/format.js'
import { useLoader } from '../../lib/inventory.js'
import { qrMatrix } from '../../lib/qr.js'

function useNow(intervalMs) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}

export function AttendanceScreenPage() {
  const context = useOutletContext()
  const enabled = Boolean(context.features?.attendance)
  const isOwner = context.profile?.role === 'owner' && !context.readOnly
  return (
    <div className="page">
      <PageHeader eyebrow={context.cafe.name} title="Layar absen" description="Buka di tablet atau HP kasir. Staff scan QR ini pakai kamera HP untuk absen masuk dan pulang." />
      {enabled ? <ScreenContent cafe={context.cafe} isOwner={isOwner} /> : <Card><EmptyState title="Belum tersedia" description={ATTENDANCE_REQUIRED} /></Card>}
    </div>
  )
}

function ScreenContent({ cafe, isOwner }) {
  const [deviceKey, setDeviceKey] = useState(() => getDeviceKey(cafe.id))
  const [devicesVersion, setDevicesVersion] = useState(0)
  const onUnpaired = useCallback(() => { forgetDeviceKey(cafe.id); setDeviceKey('') }, [cafe.id])
  return (
    <div className="att-stack">
      {deviceKey
        ? <QrPanel key={deviceKey} cafe={cafe} deviceKey={deviceKey} onUnpaired={onUnpaired} />
        : <PairPanel cafe={cafe} isOwner={isOwner} onPaired={(key) => { setDeviceKey(key); setDevicesVersion((value) => value + 1) }} />}
      {isOwner && <DevicesPanel key={devicesVersion} cafe={cafe} />}
    </div>
  )
}

function PairPanel({ cafe, isOwner, onPaired }) {
  const { supabase } = useAuth()
  const [name, setName] = useState('Tablet kasir')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!isOwner) {
    return (
      <Card>
        <EmptyState icon={MonitorSmartphone} title="Perangkat ini belum jadi layar absen"
          description="Minta owner login di perangkat ini sekali, buka Layar absen, lalu tekan “Jadikan layar absen”. Setelah itu kamu bisa membukanya dengan akun staff." />
      </Card>
    )
  }

  async function pair(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      onPaired(await pairThisDevice(supabase, cafe.id, name))
    } catch (caught) {
      setError(caught.message)
      setBusy(false)
    }
  }

  return (
    <Card as="form" onSubmit={pair} noValidate>
      <CardHeader title="Jadikan perangkat ini layar absen"
        description="Lakukan di tablet/HP yang selalu ada di kafe. QR hanya muncul di perangkat yang didaftarkan, jadi staff tidak bisa absen dari rumah." />
      <div className="att-pair">
        <TextField label="Nama perangkat" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} error={error} />
        <Button type="submit" icon={MonitorSmartphone} loading={busy}>Jadikan layar absen</Button>
      </div>
    </Card>
  )
}

function DevicesPanel({ cafe }) {
  const { supabase } = useAuth()
  const { toast } = useToast()
  const load = useCallback(() => fetchDevices(supabase, cafe.id), [supabase, cafe.id])
  const devices = useLoader(load)
  const [confirm, setConfirm] = useState(null)

  return (
    <Card>
      <CardHeader title="Perangkat layar absen" description="Cabut perangkat yang hilang atau tidak dipakai lagi — QR langsung berhenti muncul di sana." />
      {devices.error ? <ErrorState compact message={devices.error} onRetry={devices.reload} />
        : !devices.data ? <SkeletonRows rows={2} label="Memuat perangkat" />
          : !devices.data.length ? <p className="att-muted">Belum ada perangkat terdaftar.</p>
            : (
              <ul className="att-devices">
                {devices.data.map((device) => (
                  <li key={device.id}>
                    <div>
                      <strong>{device.name}</strong>
                      <span className="att-muted">{device.last_seen_at ? `Terakhir aktif ${formatDateTime(device.last_seen_at)}` : `Didaftarkan ${formatDateTime(device.created_at)}`}</span>
                    </div>
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirm(device)}>Cabut</Button>
                  </li>
                ))}
              </ul>
            )}
      {confirm && (
        <ConfirmDialog tone="danger" title={`Cabut ${confirm.name}?`} confirmLabel="Cabut"
          description="Perangkat ini tidak bisa lagi menampilkan QR absen sampai didaftarkan ulang."
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              await revokeDevice(supabase, confirm.id)
            } catch (error) {
              toast({ tone: 'error', title: 'Gagal mencabut perangkat', description: error.message })
              return false
            }
            toast({ tone: 'success', title: 'Perangkat dicabut' })
            setConfirm(null)
            devices.reload()
            // Bila yang dicabut perangkat ini sendiri, QrPanel mendeteksinya saat kode berikutnya diminta (≤ 30 detik)
            return true
          }} />
      )}
    </Card>
  )
}

function QrPanel({ cafe, deviceKey, onUnpaired }) {
  const { supabase } = useAuth()
  const [state, setState] = useState({ token: '', expiresAt: null, error: '' })
  const panelRef = useRef(null)
  const now = useNow(250)

  useEffect(() => {
    let active = true
    let timer = 0
    async function load() {
      try {
        const next = await fetchQrToken(supabase, cafe.id, deviceKey)
        if (!active) return
        setState({ token: next.token, expiresAt: next.expiresAt, error: '' })
        // Ambil kode baru saat kode ini berakhir menurut jam server (+ jeda kecil)
        timer = window.setTimeout(load, Math.max(1000, next.msLeft + 300))
      } catch (error) {
        if (!active) return
        if (error.deviceRequired) { onUnpaired(); return }
        setState((current) => ({ ...current, error: error.message || 'Gagal memuat kode' }))
        timer = window.setTimeout(load, 5000)
      }
    }
    load()
    return () => { active = false; window.clearTimeout(timer) }
  }, [supabase, cafe.id, deviceKey, onUnpaired])

  const remaining = state.expiresAt ? Math.max(0, state.expiresAt.getTime() - now) : 0
  const stale = Boolean(state.error) && remaining === 0
  const matrix = state.token ? qrMatrix(attendanceLink(state.token)) : null
  const clock = new Date(now).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

  return (
    <Card>
      <div className="att-screen" ref={panelRef}>
        <p className="att-screen-cafe">{cafe.name}</p>
        <p className="att-screen-clock" aria-live="off">{clock}</p>
        {matrix ? (
          <svg className={`att-screen-qr${stale ? ' is-stale' : ''}`} viewBox={`-4 -4 ${matrix.size + 8} ${matrix.size + 8}`} role="img" aria-label="Kode QR absen" shapeRendering="crispEdges">
            <rect x="-4" y="-4" width={matrix.size + 8} height={matrix.size + 8} fill="#fff" />
            <path d={matrix.path} fill="#000" />
          </svg>
        ) : (
          <div className="att-screen-qr is-loading" aria-label="Memuat kode QR" />
        )}
        <div className="att-screen-progress" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (remaining / 30000) * 100)}%` }} />
        </div>
        <p className="att-screen-hint">Kode cadangan (ketik di menu Absen bila scan gagal)</p>
        <p className="att-screen-code">{state.token || '········'}</p>
        {state.error && <p className="ui-field-error" role="alert">Koneksi terputus — QR belum diperbarui. {state.error}</p>}
        <Button variant="ghost" size="sm" icon={Maximize2} onClick={() => panelRef.current?.requestFullscreen?.()}>Layar penuh</Button>
      </div>
    </Card>
  )
}
