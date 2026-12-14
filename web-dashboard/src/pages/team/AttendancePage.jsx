/*
 * Tim → Kehadiran (owner): status per shift hari terpilih (tepat waktu / telat / belum datang / tidak hadir ...)
 * dan rekap bulanan per staff. Data: owner_attendance_report (SQL 22). Selfie dibuka lewat signed URL.
 * Saat dibuka, selfie > 60 hari dibersihkan (file + catatannya).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, QrCode } from 'lucide-react'
import { useAuth } from '../../auth/useAuth.js'
import {
  Badge, Button, Card, CardHeader, Dialog, EmptyState, ErrorState, IconButton, Select, SkeletonRows, StatCard, Table, Tabs, useToast,
} from '../../components/ui/index.js'
import {
  ATTENDANCE_REQUIRED, exportSummaryXlsx, fetchAttendanceReport, OUT_META, purgeExpiredSelfies, selfieUrl, STATUS_META, statusText, summarizeByMember,
} from '../../lib/attendance.js'
import { addDaysToKey, formatTime, jakartaDateKey, startOfJakartaDay } from '../../lib/format.js'
import { useLoader, useOwnerBase } from '../../lib/inventory.js'
import { AttendanceGraceSection } from '../../components/settings/AttendanceGraceSection.jsx'

const VIEWS = [{ value: 'day', label: 'Harian' }, { value: 'month', label: 'Rekap bulan' }]

const dayLabel = (key) => new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(`${key}T00:00:00Z`))
const monthLabel = (key) => new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`))
function addMonths(key, delta) {
  const date = new Date(`${key}-01T12:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + delta)
  return date.toISOString().slice(0, 7)
}

export function AttendancePage() {
  const { cafe, features } = useOutletContext()
  if (!features?.attendance) return <Card><EmptyState title="Belum tersedia" description={ATTENDANCE_REQUIRED} /></Card>
  return <AttendanceContent cafe={cafe} features={features} />
}

function AttendanceContent({ cafe, features }) {
  const { supabase } = useAuth()
  const base = useOwnerBase()
  const [view, setView] = useState('day')

  // Bersihkan selfie lama sekali saat halaman dibuka (tidak ditunggu, tidak memblokir)
  useEffect(() => { purgeExpiredSelfies(supabase, cafe.id) }, [supabase, cafe.id])

  return (
    <div className="att-stack">
      <div className="att-toolbar">
        <Tabs label="Tampilan kehadiran" options={VIEWS} value={view} onChange={setView} />
        <Link to={`${base}/attendance-screen`} target="_blank" rel="noopener" className="ui-btn ui-btn-secondary ui-btn-sm">
          <QrCode size={16} aria-hidden="true" /> Buka layar absen
        </Link>
      </div>
      {view === 'day' ? <DailyView cafe={cafe} /> : <MonthlyView cafe={cafe} />}
      <AttendanceGraceSection cafeId={cafe.id} features={features} />
    </div>
  )
}

function StatusBadges({ row }) {
  const meta = STATUS_META[row.status]
  const out = OUT_META[row.out_status]
  return (
    <span className="att-badges">
      {meta && <Badge tone={meta.tone} size="sm">{statusText(row)}</Badge>}
      {out && <Badge tone={out.tone} size="sm">{out.label}</Badge>}
    </span>
  )
}

function Thumb({ path, label, onOpen }) {
  const { supabase } = useAuth()
  const [url, setUrl] = useState('')
  useEffect(() => {
    let active = true
    selfieUrl(supabase, path).then((value) => { if (active) setUrl(value) }, () => {})
    return () => { active = false }
  }, [supabase, path])
  return (
    <button type="button" className="att-thumb" aria-label={label} onClick={() => url && onOpen({ url, label })}>
      {url && <img src={url} alt="" loading="lazy" />}
    </button>
  )
}

function DailyView({ cafe }) {
  const { supabase } = useAuth()
  const todayKey = jakartaDateKey()
  const [dayKey, setDayKey] = useState(todayKey)
  const [member, setMember] = useState('')
  const [photo, setPhoto] = useState(null)

  const load = useCallback(
    () => fetchAttendanceReport(supabase, cafe.id, startOfJakartaDay(dayKey), startOfJakartaDay(addDaysToKey(dayKey, 1))),
    [supabase, cafe.id, dayKey],
  )
  const report = useLoader(load)
  const rows = useMemo(() => report.data || [], [report.data])
  const members = useMemo(() => [...new Map(rows.map((row) => [row.user_id, row.full_name || 'Tanpa nama'])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], 'id')), [rows])
  const visible = member ? rows.filter((row) => row.user_id === member) : rows
  const count = (status) => rows.filter((row) => row.status === status).length

  const columns = [
    { key: 'name', header: 'Nama', render: (row) => row.full_name || 'Tanpa nama' },
    { key: 'shift', header: 'Jadwal', render: (row) => (row.shift_starts_at ? `${formatTime(row.shift_starts_at)}–${formatTime(row.shift_ends_at)}` : <span className="att-muted">—</span>) },
    { key: 'in', header: 'Masuk', render: (row) => (row.clock_in_at ? formatTime(row.clock_in_at) : <span className="att-muted">—</span>) },
    { key: 'out', header: 'Pulang', render: (row) => (row.clock_out_at ? formatTime(row.clock_out_at) : <span className="att-muted">—</span>) },
    { key: 'status', header: 'Status', render: (row) => <StatusBadges row={row} /> },
    {
      key: 'photo', header: 'Foto', render: (row) => (row.selfie_in_path || row.selfie_out_path ? (
        <span className="att-thumbs">
          {row.selfie_in_path && <Thumb path={row.selfie_in_path} label={`Selfie masuk ${row.full_name} ${formatTime(row.clock_in_at)}`} onOpen={setPhoto} />}
          {row.selfie_out_path && <Thumb path={row.selfie_out_path} label={`Selfie pulang ${row.full_name} ${formatTime(row.clock_out_at)}`} onOpen={setPhoto} />}
        </span>
      ) : <span className="att-muted">—</span>),
    },
  ]

  return (
    <>
      <div className="att-summary">
        <StatCard label="Tepat waktu" value={report.data ? count('on_time') : '–'} />
        <StatCard label="Telat" value={report.data ? count('late') : '–'} />
        <StatCard label="Belum datang" value={report.data ? count('not_arrived') : '–'} />
        <StatCard label="Tidak hadir" value={report.data ? count('absent') : '–'} />
      </div>
      <Card padding="none">
        <div className="table-card-head">
          <CardHeader
            title={dayKey === todayKey ? 'Hari ini' : 'Kehadiran'}
            description={dayLabel(dayKey)}
            actions={(
              <div className="week-nav">
                <IconButton icon={ChevronLeft} label="Hari sebelumnya" size="sm" variant="secondary" onClick={() => setDayKey((key) => addDaysToKey(key, -1))} />
                <Button size="sm" variant="secondary" onClick={() => setDayKey(todayKey)} disabled={dayKey === todayKey}>Hari ini</Button>
                <IconButton icon={ChevronRight} label="Hari berikutnya" size="sm" variant="secondary" onClick={() => setDayKey((key) => addDaysToKey(key, 1))} />
                <Select label="Staff" hideLabel value={member} onChange={(event) => setMember(event.target.value)}
                  options={[['', 'Semua staff'], ...members]} />
              </div>
            )}
          />
        </div>
        {report.error ? <div className="table-card-body"><ErrorState compact message={report.error} onRetry={report.reload} /></div>
          : !report.data ? <div className="table-card-body"><SkeletonRows rows={4} label="Memuat kehadiran" /></div>
            : !visible.length ? <div className="table-card-body"><EmptyState compact title="Belum ada data" description="Belum ada jadwal atau absen di tanggal ini." /></div>
              : <Table caption="Kehadiran staff" columns={columns} rows={visible} rowKey={(row) => row.shift_id || row.attendance_id} minWidth={720} />}
      </Card>
      {photo && (
        <Dialog size="sm" title="Foto absen" onClose={() => setPhoto(null)} footer={<Button variant="ghost" onClick={() => setPhoto(null)}>Tutup</Button>}>
          <div className="att-photo">
            <img src={photo.url} alt={photo.label} />
            <p>{photo.label}</p>
          </div>
        </Dialog>
      )}
    </>
  )
}

function MonthlyView({ cafe }) {
  const { supabase } = useAuth()
  const { toast } = useToast()
  const thisMonth = jakartaDateKey().slice(0, 7)
  const [monthKey, setMonthKey] = useState(thisMonth)

  const load = useCallback(
    () => fetchAttendanceReport(supabase, cafe.id, startOfJakartaDay(`${monthKey}-01`), startOfJakartaDay(`${addMonths(monthKey, 1)}-01`)),
    [supabase, cafe.id, monthKey],
  )
  const report = useLoader(load)
  const summary = useMemo(() => summarizeByMember(report.data || []), [report.data])

  const columns = [
    { key: 'full_name', header: 'Nama' },
    { key: 'on_time', header: 'Tepat waktu', numeric: true },
    { key: 'late', header: 'Telat', numeric: true, render: (row) => (row.late ? `${row.late}× (${row.late_minutes} mnt)` : 0) },
    { key: 'absent', header: 'Tidak hadir', numeric: true },
    { key: 'early_leave', header: 'Pulang cepat', numeric: true },
    { key: 'missed_clock_out', header: 'Lupa pulang', numeric: true },
    { key: 'unscheduled', header: 'Di luar jadwal', numeric: true },
  ]

  async function download() {
    try {
      await exportSummaryXlsx(summary, `kehadiran-${monthKey}`)
    } catch (error) {
      toast({ tone: 'error', title: 'Ekspor gagal', description: error.message })
    }
  }

  return (
    <Card padding="none">
      <div className="table-card-head">
        <CardHeader
          title="Rekap bulan"
          description={`${monthLabel(monthKey)} · dihitung per shift`}
          actions={(
            <div className="week-nav">
              <IconButton icon={ChevronLeft} label="Bulan sebelumnya" size="sm" variant="secondary" onClick={() => setMonthKey((key) => addMonths(key, -1))} />
              <Button size="sm" variant="secondary" onClick={() => setMonthKey(thisMonth)} disabled={monthKey === thisMonth}>Bulan ini</Button>
              <IconButton icon={ChevronRight} label="Bulan berikutnya" size="sm" variant="secondary" onClick={() => setMonthKey((key) => addMonths(key, 1))} />
              <Button size="sm" icon={Download} onClick={download} disabled={!summary.length}>Unduh Excel</Button>
            </div>
          )}
        />
      </div>
      {report.error ? <div className="table-card-body"><ErrorState compact message={report.error} onRetry={report.reload} /></div>
        : !report.data ? <div className="table-card-body"><SkeletonRows rows={4} label="Memuat rekap" /></div>
          : !summary.length ? <div className="table-card-body"><EmptyState compact title="Belum ada data" description="Belum ada jadwal atau absen di bulan ini." /></div>
            : <Table caption="Rekap kehadiran bulanan" columns={columns} rows={summary} rowKey={(row) => row.user_id} minWidth={720} />}
    </Card>
  )
}
