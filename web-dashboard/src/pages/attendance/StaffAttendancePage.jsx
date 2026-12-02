/*
 * Absen staff: scan QR di layar absen kafe (tautan /staff/attendance?t=KODE) atau ketik kodenya,
 * lalu selfie langsung dari kamera depan → absen masuk / pulang. Tanpa foto tidak bisa absen,
 * dan foto tidak bisa diambil dari galeri.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { Camera, LogIn, LogOut, RotateCcw } from 'lucide-react'
import { useAuth } from '../../auth/useAuth.js'
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, PageHeader, SkeletonRows, TextField, useToast } from '../../components/ui/index.js'
import {
  ATTENDANCE_REQUIRED, captureSelfie, clockIn, clockOut, fetchMyOpenAttendance, uploadSelfie,
} from '../../lib/attendance.js'
import { formatTime } from '../../lib/format.js'
import { useLoader } from '../../lib/inventory.js'

const CODE_PATTERN = /^[0-9A-F]{8}$/

export function StaffAttendancePage() {
  const context = useOutletContext()
  return (
    <div className="page">
      <PageHeader eyebrow={context.cafe.name} title="Absen" description="Scan QR di layar absen kafe pakai kamera HP, lalu selfie." />
      {context.features?.attendance
        ? <AttendanceContent cafe={context.cafe} profile={context.profile} />
        : <Card><EmptyState title="Belum tersedia" description={ATTENDANCE_REQUIRED} /></Card>}
    </div>
  )
}

function AttendanceContent({ cafe, profile }) {
  const { supabase } = useAuth()
  const { toast } = useToast()
  const [params, setParams] = useSearchParams()
  const [code, setCode] = useState(() => (params.get('t') || '').trim().toUpperCase())
  const [action, setAction] = useState(null) // 'in' | 'out' | null

  // Kode dari QR dipakai sekali lalu dihapus dari alamat (tidak tersimpan di riwayat / tidak ikut dibagikan)
  useEffect(() => {
    if (params.has('t')) setParams({}, { replace: true })
  }, [params, setParams])

  const load = useCallback(() => fetchMyOpenAttendance(supabase), [supabase])
  const open = useLoader(load)

  const cleanCode = code.trim().toUpperCase()
  const codeValid = CODE_PATTERN.test(cleanCode)

  if (open.data === undefined && !open.error) return <Card><SkeletonRows rows={3} /></Card>
  if (open.error) return <Card><ErrorState title="Status absen tidak bisa dimuat" message={open.error} onRetry={open.reload} /></Card>

  const isIn = Boolean(open.data)
  return (
    <div className="att-staff">
      <Card>
        <div className="att-staff-status">
          <div>
            <strong>{isIn ? `Masuk sejak ${formatTime(open.data.clock_in_at)}` : 'Belum absen masuk'}</strong>
            <p>{isIn ? 'Jangan lupa absen pulang sebelum meninggalkan kafe.' : 'Absen masuk saat tiba di kafe.'}</p>
          </div>
          <Badge tone={isIn ? 'green' : 'neutral'}>{isIn ? 'Sedang bertugas' : 'Belum masuk'}</Badge>
        </div>
      </Card>
      <Card>
        <div className="att-staff">
          <div className="att-code-row">
            <TextField
              className="att-code-input"
              label="Kode dari layar absen"
              hint={codeValid ? 'Kode terisi. Kode berlaku sekitar 1 menit.' : 'Scan QR di layar absen kafe pakai kamera HP, atau ketik 8 karakter di bawah QR.'}
              value={code}
              maxLength={8}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(event) => setCode(event.target.value.replace(/[^0-9a-f]/gi, '').toUpperCase())}
            />
          </div>
          <Button size="lg" icon={isIn ? LogOut : LogIn} disabled={!codeValid} onClick={() => setAction(isIn ? 'out' : 'in')}>
            {isIn ? 'Absen pulang' : 'Absen masuk'}
          </Button>
        </div>
      </Card>
      {action && (
        <SelfieDialog
          title={action === 'in' ? 'Selfie absen masuk' : 'Selfie absen pulang'}
          onClose={() => setAction(null)}
          onSubmit={async (blob) => {
            const path = await uploadSelfie(supabase, cafe.id, profile.id, blob)
            const row = await (action === 'in' ? clockIn : clockOut)(supabase, cleanCode, path)
            const at = formatTime(action === 'in' ? row.clock_in_at : row.clock_out_at)
            toast({ tone: 'success', title: action === 'in' ? `Absen masuk tercatat ${at}` : `Absen pulang tercatat ${at}` })
            setAction(null)
            setCode('')
            open.reload()
          }}
          onExpired={() => setCode('')}
        />
      )}
    </div>
  )
}

function SelfieDialog({ title, onClose, onSubmit, onExpired }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const supported = Boolean(navigator.mediaDevices?.getUserMedia)
  const [attempt, setAttempt] = useState(0) // naik setiap "Ulangi" → kamera dibuka lagi
  const [camera, setCamera] = useState({ attempt: -1, ready: false, error: '' })
  const [photo, setPhoto] = useState(null) // { blob, url }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }, [])

  useEffect(() => {
    if (!supported) return undefined
    let cancelled = false
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 } }, audio: false })
      .then((stream) => {
        // Dialog sudah ditutup sebelum izin kamera dijawab → langsung matikan, jangan biarkan kamera menyala
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return }
        streamRef.current = stream
        setCamera({ attempt, ready: true, error: '' })
      })
      .catch(() => {
        if (!cancelled) setCamera({ attempt, ready: false, error: 'Izinkan akses kamera di browser untuk absen. Absen wajib pakai selfie.' })
      })
    return () => { cancelled = true; stopCamera() }
  }, [attempt, supported, stopCamera])

  // Pasang stream ke elemen video setelah video tampil
  useEffect(() => {
    const video = videoRef.current
    if (!camera.ready || photo || !video || !streamRef.current) return
    video.srcObject = streamRef.current
    video.play().catch(() => {})
  }, [camera, photo])

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  const current = camera.attempt === attempt
  const cameraReady = current && camera.ready
  const cameraError = !supported
    ? 'Browser ini tidak mendukung kamera. Buka lewat Chrome atau Safari terbaru.'
    : (current ? camera.error : '')

  async function take() {
    setError('')
    try {
      const blob = await captureSelfie(videoRef.current)
      setPhoto({ blob, url: URL.createObjectURL(blob) })
      stopCamera()
    } catch (caught) {
      setError(caught.message)
    }
  }

  function retake() {
    setPhoto(null)
    setError('')
    setAttempt((value) => value + 1)
  }

  async function send() {
    setBusy(true)
    setError('')
    try {
      await onSubmit(photo.blob)
    } catch (caught) {
      const message = caught.message || 'Absen gagal. Coba lagi.'
      setError(message)
      if (/kedaluwarsa/i.test(message)) onExpired()
      setBusy(false)
    }
  }

  const expired = /kedaluwarsa/i.test(error)
  return (
    <Dialog size="sm" title={title} description="Pastikan wajah terlihat jelas." onClose={busy ? undefined : onClose} dismissible={!busy}
      footer={photo ? (
        <>
          <Button variant="ghost" icon={RotateCcw} onClick={retake} disabled={busy}>Ulangi</Button>
          {expired
            ? <Button onClick={onClose}>Scan ulang QR</Button>
            : <Button loading={busy} onClick={send}>Kirim</Button>}
        </>
      ) : (
        <>
          <Button variant="ghost" onClick={onClose}>Batal</Button>
          <Button icon={Camera} onClick={take} disabled={!cameraReady}>Ambil foto</Button>
        </>
      )}>
      <div className="att-camera">
        {photo ? <img src={photo.url} alt="Pratinjau selfie" /> : (
          <>
            <video ref={videoRef} playsInline muted autoPlay hidden={!cameraReady} />
            {!cameraReady && <div className="att-camera-msg" role={cameraError ? 'alert' : undefined}>{cameraError || 'Membuka kamera…'}</div>}
          </>
        )}
      </div>
      {error && <p className="ui-field-error" role="alert">{error}</p>}
    </Dialog>
  )
}
