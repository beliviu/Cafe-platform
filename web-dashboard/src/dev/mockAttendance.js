/*
 * KHUSUS DEV: tiruan fungsi absensi (SQL usulan 22) untuk pratinjau /preview/staff & /preview/owner.
 * Aturan status sama dengan owner_attendance_report (toleransi dari cafe_settings, bawaan 5 menit).
 */
const MIN = 60000
const iso = (ms) => new Date(ms).toISOString()

/** Absen contoh untuk shift yang sudah lewat: variasi tepat waktu, telat, tidak hadir, pulang cepat, lupa pulang. */
export function seedAttendance(shifts, cafeId) {
  const now = Date.now()
  const rows = []
  const past = shifts.filter((shift) => new Date(shift.starts_at).getTime() < now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  past.forEach((shift, index) => {
    const start = new Date(shift.starts_at).getTime()
    const end = new Date(shift.ends_at).getTime()
    const kind = index % 5
    if (kind === 2) return // tidak hadir
    const inAt = start + [-8, 12, 0, 3, 27][kind] * MIN
    if (inAt > now) return
    let outAt = end <= now ? end + 4 * MIN : null
    if (kind === 3 && outAt) outAt = end - 55 * MIN // pulang cepat
    if (kind === 4 && end <= now) outAt = null // lupa absen pulang
    rows.push({
      id: `att-${shift.id}`, cafe_id: cafeId, user_id: shift.user_id, shift_id: shift.id,
      clock_in_at: iso(inAt), clock_out_at: outAt ? iso(outAt) : null,
      selfie_in_path: `${cafeId}/${shift.user_id}/${shift.id}-in.jpg`, selfie_out_path: outAt ? `${cafeId}/${shift.user_id}/${shift.id}-out.jpg` : null,
      created_at: iso(inAt),
    })
  })
  rows.push({
    id: 'att-extra', cafe_id: cafeId, user_id: 'staff-2', shift_id: null, clock_in_at: iso(now - 26 * 60 * MIN),
    clock_out_at: iso(now - 22 * 60 * MIN), selfie_in_path: `${cafeId}/staff-2/extra-in.jpg`, selfie_out_path: `${cafeId}/staff-2/extra-out.jpg`, created_at: iso(now - 26 * 60 * MIN),
  })
  return rows
}

function report(store, team, from, to) {
  const now = Date.now()
  const grace = store.cafe_settings[0]?.attendance_grace_minutes ?? 5
  const name = (id) => team.find((member) => member.id === id)?.full_name || 'Tanpa nama'
  const rows = []
  for (const shift of store.staff_shifts) {
    const start = new Date(shift.starts_at).getTime()
    if (start < from || start >= to) continue
    const end = new Date(shift.ends_at).getTime()
    const att = store.staff_attendance.find((row) => row.shift_id === shift.id)
    const minutes = att ? Math.floor((new Date(att.clock_in_at).getTime() - start) / MIN) : 0
    let status
    if (!att) status = now >= end ? 'absent' : now >= start + grace * MIN ? 'not_arrived' : 'scheduled'
    else status = minutes > grace ? 'late' : 'on_time'
    let outStatus = null
    if (att?.clock_out_at && new Date(att.clock_out_at).getTime() < end - grace * MIN) outStatus = 'early_leave'
    else if (att && !att.clock_out_at && now >= end + 4 * 60 * MIN) outStatus = 'missed_clock_out'
    rows.push({
      user_id: shift.user_id, full_name: name(shift.user_id), shift_id: shift.id, shift_starts_at: shift.starts_at, shift_ends_at: shift.ends_at,
      attendance_id: att?.id || null, clock_in_at: att?.clock_in_at || null, clock_out_at: att?.clock_out_at || null,
      selfie_in_path: att?.selfie_in_path || null, selfie_out_path: att?.selfie_out_path || null,
      status, late_minutes: status === 'late' ? minutes : 0, out_status: outStatus,
    })
  }
  for (const att of store.staff_attendance) {
    const inAt = new Date(att.clock_in_at).getTime()
    if (att.shift_id || inAt < from || inAt >= to) continue
    rows.push({
      user_id: att.user_id, full_name: name(att.user_id), shift_id: null, shift_starts_at: null, shift_ends_at: null,
      attendance_id: att.id, clock_in_at: att.clock_in_at, clock_out_at: att.clock_out_at,
      selfie_in_path: att.selfie_in_path, selfie_out_path: att.selfie_out_path, status: 'unscheduled', late_minutes: 0,
      out_status: !att.clock_out_at && inAt < now - 16 * 60 * MIN ? 'missed_clock_out' : null,
    })
  }
  return rows.sort((a, b) => (a.shift_starts_at || a.clock_in_at).localeCompare(b.shift_starts_at || b.clock_in_at))
}

function openRow(store, userId) {
  return store.staff_attendance.filter((row) => {
    if (row.user_id !== userId || row.clock_out_at || new Date(row.clock_in_at).getTime() <= Date.now() - 16 * 60 * MIN) return false
    const shift = store.staff_shifts.find((item) => item.id === row.shift_id)
    return !shift || new Date(shift.ends_at).getTime() + 4 * 60 * MIN > Date.now()
  }).sort((a, b) => b.clock_in_at.localeCompare(a.clock_in_at))[0] || null
}

let qrWindow = -1
let qrToken = ''

export function attendanceRpc(store, team, name, args, userId) {
  const cafeId = store.cafe_settings[0]?.cafe_id
  store.attendance_devices ||= []
  switch (name) {
    case 'owner_attendance_pair_device': {
      const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('')
      store.attendance_devices.push({ id: `dev-${Date.now()}`, cafe_id: args.p_cafe_id, name: args.p_name || 'Perangkat kafe', key, created_at: iso(Date.now()), last_seen_at: null, revoked_at: null })
      return { data: key, error: null }
    }
    case 'owner_attendance_revoke_device': {
      const device = store.attendance_devices.find((row) => row.id === args.p_device_id)
      if (device) device.revoked_at = iso(Date.now())
      return { data: null, error: null }
    }
    case 'attendance_qr_token': {
      const device = store.attendance_devices.find((row) => row.key === args.p_device_key && !row.revoked_at)
      if (!device) return { data: null, error: { message: 'Perangkat ini belum didaftarkan owner sebagai layar absen', code: '42501', hint: 'attendance_device_required' } }
      device.last_seen_at = iso(Date.now())
      const window = Math.floor(Date.now() / 30000)
      if (window !== qrWindow) {
        qrWindow = window
        qrToken = Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
      }
      return { data: { token: qrToken, expires_at: iso((window + 1) * 30000), seconds_left: Math.ceil(((window + 1) * 30000 - Date.now()) / 1000) }, error: null }
    }
    case 'attendance_my_open': {
      const open = openRow(store, userId)
      return { data: open ? [open] : [], error: null }
    }
    case 'attendance_clock_in':
    case 'attendance_clock_out': {
      if (!String(args.p_token || '').trim()) return { data: null, error: { message: 'Kode absen salah atau sudah kedaluwarsa. Scan ulang QR di kafe.' } }
      if (!args.p_selfie_path) return { data: null, error: { message: 'Foto selfie wajib' } }
      const open = openRow(store, userId)
      if (name === 'attendance_clock_out') {
        if (!open) return { data: null, error: { message: 'Kamu belum absen masuk.' } }
        Object.assign(open, { clock_out_at: iso(Date.now()), selfie_out_path: args.p_selfie_path })
        return { data: open, error: null }
      }
      if (open) return { data: null, error: { message: 'Kamu sudah absen masuk. Absen pulang dulu.' } }
      const now = Date.now()
      const shift = store.staff_shifts.find((row) => row.user_id === userId
        && now >= new Date(row.starts_at).getTime() - 120 * MIN && now <= new Date(row.ends_at).getTime())
      const row = {
        id: `att-${now}`, cafe_id: cafeId, user_id: userId, shift_id: shift?.id || null, clock_in_at: iso(now), clock_out_at: null,
        selfie_in_path: args.p_selfie_path, selfie_out_path: null, created_at: iso(now),
      }
      store.staff_attendance.push(row)
      return { data: row, error: null }
    }
    case 'owner_attendance_report':
      return { data: report(store, team, new Date(args.p_from).getTime(), new Date(args.p_to).getTime()), error: null }
    case 'owner_attendance_expired_selfies':
      return { data: [], error: null }
    case 'owner_attendance_forget_selfies':
      return { data: 0, error: null }
    default:
      return null
  }
}

/** Gambar selfie tiruan (SVG) untuk path yang belum pernah diunggah di sesi pratinjau. */
export function mockSelfieDataUrl(path) {
  const initial = (path.split('/')[1] || 'S').replace('staff-', 'S').slice(0, 2).toUpperCase()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="320"><rect width="240" height="320" fill="#d9c3a5"/><circle cx="120" cy="130" r="56" fill="#8a6a4a"/><rect x="50" y="200" width="140" height="120" rx="60" fill="#8a6a4a"/><text x="120" y="142" font-size="34" text-anchor="middle" fill="#fff" font-family="sans-serif">${initial}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
