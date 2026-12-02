/*
 * Absensi staff (SQL usulan 22): QR berputar di perangkat kafe + selfie.
 * RPC: attendance_qr_token, attendance_clock_in/out, owner_attendance_report,
 * owner_attendance_expired_selfies, owner_attendance_forget_selfies. Bucket privat attendance-selfies.
 */
import { friendlyError } from './db.js'

export const SELFIE_BUCKET = 'attendance-selfies'

export const ATTENDANCE_REQUIRED = 'Fitur absensi belum aktif — jalankan SQL 22 (absensi) di Supabase.'

/** Isi QR layar absen: tautan halaman Absen staff dengan kode terisi. */
export function attendanceLink(token) {
  return `${window.location.origin}/staff/attendance?t=${encodeURIComponent(token)}`
}

export const STATUS_META = {
  scheduled: { label: 'Terjadwal', tone: 'neutral' },
  not_arrived: { label: 'Belum datang', tone: 'amber' },
  absent: { label: 'Tidak hadir', tone: 'red' },
  on_time: { label: 'Tepat waktu', tone: 'green' },
  late: { label: 'Telat', tone: 'amber' },
  unscheduled: { label: 'Di luar jadwal', tone: 'blue' },
}

export const OUT_META = {
  early_leave: { label: 'Pulang cepat', tone: 'amber' },
  missed_clock_out: { label: 'Lupa absen pulang', tone: 'neutral' },
}

export function statusText(row) {
  const meta = STATUS_META[row?.status]
  if (!meta) return '—'
  if (row.status === 'late' && row.late_minutes > 0) return `Telat ${row.late_minutes} menit`
  return meta.label
}

/* ---------- Perangkat layar absen ----------
 * Hanya perangkat yang dipasangkan owner yang bisa menampilkan QR (agar staff tidak bisa membuat kode dari rumah).
 * Kunci perangkat disimpan di browser perangkat itu saja. */
const deviceStorageKey = (cafeId) => `dailybrew.attendanceDevice.${cafeId}`

export function getDeviceKey(cafeId) {
  try { return window.localStorage.getItem(deviceStorageKey(cafeId)) || '' } catch { return '' }
}

export function forgetDeviceKey(cafeId) {
  try { window.localStorage.removeItem(deviceStorageKey(cafeId)) } catch { /* diblokir browser */ }
}

/** Owner: jadikan browser ini layar absen. Kunci disimpan di localStorage perangkat ini. */
export async function pairThisDevice(supabase, cafeId, name) {
  const { data, error } = await supabase.rpc('owner_attendance_pair_device', { p_cafe_id: cafeId, p_name: name })
  if (error) throw new Error(friendlyError(error))
  try {
    window.localStorage.setItem(deviceStorageKey(cafeId), data)
  } catch {
    throw new Error('Browser ini memblokir penyimpanan lokal. Matikan mode penyamaran lalu coba lagi.')
  }
  return data
}

export async function fetchDevices(supabase, cafeId) {
  const { data, error } = await supabase.from('attendance_devices')
    .select('id, name, created_at, last_seen_at, revoked_at')
    .eq('cafe_id', cafeId)
    .is('revoked_at', null)
    .order('created_at')
  if (error) throw new Error(friendlyError(error))
  return data || []
}

export async function revokeDevice(supabase, deviceId) {
  const { error } = await supabase.rpc('owner_attendance_revoke_device', { p_device_id: deviceId })
  if (error) throw new Error(friendlyError(error))
}

/** Kode QR untuk layar absen: { token, expiresAt, msLeft }. Error dengan deviceRequired=true bila perangkat belum/tidak lagi terdaftar. */
export async function fetchQrToken(supabase, cafeId, deviceKey) {
  const { data, error } = await supabase.rpc('attendance_qr_token', { p_cafe_id: cafeId, p_device_key: deviceKey || null })
  if (error) {
    const wrapped = new Error(error.hint === 'attendance_device_required' || /perangkat/i.test(error.message || '')
      ? 'Perangkat ini belum didaftarkan owner sebagai layar absen.'
      : friendlyError(error))
    wrapped.deviceRequired = error.hint === 'attendance_device_required' || /perangkat/i.test(error.message || '')
    throw wrapped
  }
  // Waktu tersisa dari jam server, bukan jam perangkat (jam tablet bisa meleset)
  const msLeft = Math.max(1, Number(data.seconds_left) || 30) * 1000
  return { token: data.token, expiresAt: new Date(Date.now() + msLeft), msLeft }
}

/** Ambil satu frame dari video kamera depan (dicerminkan seperti pratinjau), lebar 480 px, JPEG 0.7. */
export function captureSelfie(video) {
  const width = 480
  const height = Math.round((video.videoHeight / video.videoWidth) * width) || 640
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  context.translate(width, 0)
  context.scale(-1, 1)
  context.drawImage(video, 0, 0, width, height)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Foto gagal diambil. Coba lagi.'))), 'image/jpeg', 0.7)
  })
}

export async function uploadSelfie(supabase, cafeId, userId, blob) {
  const path = `${cafeId}/${userId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(SELFIE_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw new Error(friendlyError(error, 'Foto selfie gagal diunggah. Coba lagi.'))
  return path
}

async function clock(supabase, fn, token, path) {
  const { data, error } = await supabase.rpc(fn, { p_token: token, p_selfie_path: path })
  if (error) throw new Error(friendlyError(error))
  return Array.isArray(data) ? data[0] : data
}

export const clockIn = (supabase, token, path) => clock(supabase, 'attendance_clock_in', token, path)
export const clockOut = (supabase, token, path) => clock(supabase, 'attendance_clock_out', token, path)

/** Absen masuk yang belum ditutup dalam 16 jam terakhir (baris lebih lama = lupa absen pulang). */
/** Absen masuk yang masih terbuka (aturan server: < 16 jam & shift belum lewat 4 jam). */
export async function fetchMyOpenAttendance(supabase) {
  const { data, error } = await supabase.rpc('attendance_my_open')
  if (error) throw new Error(friendlyError(error))
  return (Array.isArray(data) ? data[0] : data) || null
}

export async function fetchAttendanceReport(supabase, cafeId, from, to) {
  const { data, error } = await supabase.rpc('owner_attendance_report', {
    p_cafe_id: cafeId, p_from: from.toISOString(), p_to: to.toISOString(),
  })
  if (error) throw new Error(friendlyError(error))
  return data || []
}

/** Rekap per staff dari baris laporan, urut nama. */
export function summarizeByMember(rows) {
  const members = new Map()
  for (const row of rows) {
    const entry = members.get(row.user_id) || {
      user_id: row.user_id, full_name: row.full_name || 'Tanpa nama',
      on_time: 0, late: 0, late_minutes: 0, absent: 0, unscheduled: 0, early_leave: 0, missed_clock_out: 0,
    }
    if (row.status === 'on_time') entry.on_time += 1
    if (row.status === 'late') { entry.late += 1; entry.late_minutes += row.late_minutes || 0 }
    if (row.status === 'absent') entry.absent += 1
    if (row.status === 'unscheduled') entry.unscheduled += 1
    if (row.out_status === 'early_leave') entry.early_leave += 1
    if (row.out_status === 'missed_clock_out') entry.missed_clock_out += 1
    members.set(row.user_id, entry)
  }
  return [...members.values()].sort((a, b) => a.full_name.localeCompare(b.full_name, 'id'))
}

export async function selfieUrl(supabase, path) {
  const { data, error } = await supabase.storage.from(SELFIE_BUCKET).createSignedUrl(path, 300)
  if (error) throw new Error(friendlyError(error, 'Foto tidak bisa dibuka.'))
  return data.signedUrl
}

/** Hapus selfie > 60 hari (file lalu catatannya). Tidak pernah melempar — kegagalan hanya dicatat di console. */
export async function purgeExpiredSelfies(supabase, cafeId) {
  try {
    const { data: paths, error } = await supabase.rpc('owner_attendance_expired_selfies', { p_cafe_id: cafeId })
    if (error) throw error
    const list = [...new Set((paths || []).map((item) => (typeof item === 'string' ? item : Object.values(item)[0])).filter(Boolean))]
    if (!list.length) return 0
    const { error: removeError } = await supabase.storage.from(SELFIE_BUCKET).remove(list)
    if (removeError) throw removeError
    const { data: count, error: forgetError } = await supabase.rpc('owner_attendance_forget_selfies', { p_cafe_id: cafeId, p_paths: list })
    if (forgetError) throw forgetError
    return count || 0
  } catch (error) {
    console.warn('Pembersihan foto absen lama gagal:', error?.message || error)
    return 0
  }
}

/** Rekap bulanan → .xlsx (kolom sama dengan tabel Rekap bulan). */
export async function exportSummaryXlsx(summary, fileName) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const columns = [
    ['Nama', 'full_name', 26], ['Tepat waktu', 'on_time', 12], ['Telat', 'late', 8], ['Total menit telat', 'late_minutes', 16],
    ['Tidak hadir', 'absent', 12], ['Pulang cepat', 'early_leave', 13], ['Lupa absen pulang', 'missed_clock_out', 17], ['Di luar jadwal', 'unscheduled', 14],
  ]
  const header = columns.map(([label]) => ({ value: label, fontWeight: 'bold' }))
  const body = summary.map((row) => columns.map(([, key]) => (key === 'full_name'
    ? { value: String(row[key] ?? ''), type: String }
    : { value: Number(row[key] || 0), type: Number })))
  const blob = await writeXlsxFile([header, ...body], {
    columns: columns.map(([, , width]) => ({ width })), stickyRowsCount: 1, sheet: 'Kehadiran',
  }).toBlob()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `${fileName}.xlsx`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
