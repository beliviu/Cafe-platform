// Uji file usulan/22: absensi staff (QR berputar + selfie) dan laporan status per shift. PGlite — tidak menyentuh live.
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'

const usulan = (name) => fs.readFileSync(new URL(`../usulan/${name}`, import.meta.url), 'utf8')
let passed = 0
const failures = []
const check = (name, ok, detail = '') => { if (ok) passed += 1; else failures.push(`${name} → ${detail}`) }
const J = (value) => JSON.stringify(value)
const db = new PGlite()
const q = async (sql, params = []) => (await db.query(sql, params)).rows
const one = async (sql, params = []) => (await q(sql, params))[0]
async function as(id) {
  await db.exec('reset role')
  await q("select set_config('request.jwt.claim.sub', $1, false)", [id || ''])
  await q("select set_config('request.jwt.claims', $1, false)", [id ? J({ sub: id }) : ''])
  await db.exec(id ? 'set role authenticated' : 'set role anon')
}
const su = async () => { await db.exec('reset role') }
async function fails(name, sql, params, pattern) {
  try {
    await db.query(sql, params)
    failures.push(`${name} → seharusnya gagal`)
  } catch (error) {
    if (pattern && !pattern.test(error.message)) failures.push(`${name} → pesan: ${error.message}`)
    else passed += 1
  }
}
async function works(name, sql, params = []) {
  try {
    const rows = (await db.query(sql, params)).rows
    passed += 1
    return rows
  } catch (error) {
    failures.push(`${name} → ${error.message}`)
    return []
  }
}

// ---------- Skema ----------
await db.exec(fs.readFileSync(new URL('./base-schema.sql', import.meta.url), 'utf8'))
await db.exec("set timezone to 'Asia/Jakarta'; create role service_role nologin bypassrls; grant usage on schema public, auth to service_role;")
await db.exec(`create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant execute on function auth.jwt() to anon, authenticated, service_role;
  grant execute on function auth.uid() to service_role;`)
for (const file of ['04-owner-dashboard.sql', '05-inventori-supplier.sql', '06-pesanan-v2-pos.sql', '07-akuntansi.sql', '08-pelanggan-qr.sql',
  '09-payment-gateway.sql', '10-izin-langganan-keamanan.sql', '12-qris-statis.sql', '13-tamu-qr-meja.sql', '14-platform-admin.sql',
  '15-notifikasi-platform.sql', '16-kesehatan-analitik-tiket.sql', '17-penagihan-otomatis.sql', '18-skala-platform.sql']) await db.exec(usulan(file))

const result = await db.exec(usulan('22-absensi.sql'))
const verify = result.at(-1).rows
check('verifikasi: 3 tabel & tanpa tabel tanpa RLS', verify.filter((row) => row.kind === 'table').length === 3 && !verify.some((row) => row.kind === 'tanpa_rls'), J(verify))
try { await db.exec(usulan('22-absensi.sql')); passed += 1 } catch (error) { failures.push(`dijalankan ulang → ${error.message}`) }

const U = {
  ownerA: '00000000-0000-0000-0000-0000000000a1', staffA: '00000000-0000-0000-0000-0000000000a2', staffA2: '00000000-0000-0000-0000-0000000000a3',
  ownerB: '00000000-0000-0000-0000-0000000000b1', staffB: '00000000-0000-0000-0000-0000000000b2', staffA3: '00000000-0000-0000-0000-0000000000a4', staffB2: '00000000-0000-0000-0000-0000000000b3', cust: '00000000-0000-0000-0000-0000000000c1',
}
for (const id of Object.values(U)) await q('insert into auth.users (id) values ($1)', [id])
const A = (await one("insert into cafes (name) values ('Kopi A') returning id")).id
const B = (await one("insert into cafes (name) values ('Kopi B') returning id")).id
await q(`insert into profiles (id, cafe_id, full_name, role) values ($1,$2,'Owner A','owner'),($3,$2,'Staff A','staff'),($4,$2,'Staff A2','staff'),
  ($5,$6,'Owner B','owner'),($7,$6,'Staff B','staff'),($8,null,'Rani','customer'),
  ($9,$2,'Staff A3','staff'),($10,$6,'Staff B2','staff')`, [U.ownerA, A, U.staffA, U.staffA2, U.ownerB, B, U.staffB, U.cust, U.staffA3, U.staffB2])
for (const id of [A, B]) await q('insert into cafe_settings (cafe_id) values ($1) on conflict (cafe_id) do nothing', [id])
const shiftA = (await one("insert into staff_shifts (cafe_id, user_id, starts_at, ends_at) values ($1,$2, now() - interval '10 minutes', now() + interval '470 minutes') returning id", [A, U.staffA])).id
const path = (cafe, user, name = 'x') => `${cafe}/${user}/${name}.jpg`
const tokenOf = async (user, cafe, key) => { await as(user); const row = await one('select attendance_qr_token($1, $2) t', [cafe, key]); await su(); return row.t }

// ---------- Perangkat layar absen (dipasangkan owner) ----------
await as(U.staffA)
await fails('staff tak bisa mendaftarkan perangkat', "select owner_attendance_pair_device($1, 'HP saya')", [A], /Hanya owner/)
await as(U.ownerA)
const keyA = (await one("select owner_attendance_pair_device($1, 'Tablet kasir') k", [A])).k
check('kunci perangkat panjang & acak', typeof keyA === 'string' && keyA.length >= 32, J(keyA))
await as(U.ownerB)
const keyB = (await one("select owner_attendance_pair_device($1, 'Tablet B') k", [B])).k
await su()
check('kunci disimpan sebagai hash, bukan teks asli', Number((await one('select count(*) c from attendance_devices where key_hash = $1', [keyA])).c) === 0)
await as(U.staffA)
check('staff tak bisa melihat daftar perangkat', (await q('select id from attendance_devices')).length === 0)
await as(U.ownerA)
check('owner melihat perangkat kafenya', (await q('select name from attendance_devices')).map((row) => row.name).join() === 'Tablet kasir')

// ---------- Token ----------
const tokA = await tokenOf(U.staffA, A, keyA)
check('token 8 karakter hex + sisa detik dari server', /^[0-9A-F]{8}$/.test(tokA.token) && Boolean(tokA.expires_at) && tokA.seconds_left > 0 && tokA.seconds_left <= 30, J(tokA))
await as(U.staffA)
await fails('staff tanpa kunci perangkat tak bisa minta token (absen dari rumah)', 'select attendance_qr_token($1, $2)', [A, null], /perangkat/i)
await fails('kunci palsu ditolak', 'select attendance_qr_token($1, $2)', [A, 'x'.repeat(40)], /perangkat/i)
await fails('fungsi token lama (tanpa kunci) sudah tidak ada', 'select attendance_qr_token($1)', [A])
await as(U.staffB)
await fails('kafe lain tak bisa minta token', 'select attendance_qr_token($1, $2)', [A, keyA])
await fails('kunci kafe A tak berlaku untuk kafe B', 'select attendance_qr_token($1, $2)', [B, keyA], /perangkat/i)
await as(U.cust)
await fails('pelanggan tak bisa minta token', 'select attendance_qr_token($1, $2)', [A, keyA])
await as(U.ownerA)
await works('owner bisa minta token (layar absen)', 'select attendance_qr_token($1, $2)', [A, keyA])
const spare = (await one("select owner_attendance_pair_device($1, 'Cadangan') k", [A])).k
const spareId = (await one("select id from attendance_devices where name = 'Cadangan'")).id
await as(U.ownerB)
await fails('owner kafe lain tak bisa mencabut perangkat', 'select owner_attendance_revoke_device($1)', [spareId], /Hanya owner/)
await as(U.ownerA)
await works('owner mencabut perangkat', 'select owner_attendance_revoke_device($1)', [spareId])
await fails('perangkat dicabut tak bisa minta token', 'select attendance_qr_token($1, $2)', [A, spare], /perangkat/i)

// ---------- Absen masuk ----------
await as(U.staffA)
const inA = (await works('clock-in staff A', 'select * from attendance_clock_in($1, $2)', [tokA.token, path(A, U.staffA)]))[0]
check('clock-in sukses & shift tercocok', inA?.shift_id === shiftA && inA?.clock_out_at === null, J(inA))
await as(U.staffA2)
await works('token huruf kecil + spasi diterima', 'select attendance_clock_in($1, $2)', [` ${tokA.token.toLowerCase()} `, path(A, U.staffA2)])
await su()
const win = Number((await one("select floor(extract(epoch from now()) / 30)::bigint w")).w)
const oldToken = (await one('select _attendance_token($1, $2) t', [A, win - 3])).t
const prevToken = (await one('select _attendance_token($1, $2) t', [A, win - 2])).t
const tokB = await tokenOf(U.staffB, B, keyB)
await as(U.staffA2)
await works('token jendela -2 (≤ 90 detik) masih diterima', 'select attendance_clock_out($1, $2)', [prevToken, path(A, U.staffA2, 'out')])
await fails('token jendela -3 (> 90 detik) ditolak', 'select attendance_clock_in($1, $2)', [oldToken, path(A, U.staffA2)], /kedaluwarsa/)
await fails('token kafe B ditolak untuk staff A', 'select attendance_clock_in($1, $2)', [tokB.token, path(A, U.staffA2)], /kedaluwarsa/)
await fails('selfie orang lain ditolak', 'select attendance_clock_in($1, $2)', [tokA.token, path(A, U.staffA)], /tidak valid/)
await fails('selfie kafe lain ditolak', 'select attendance_clock_in($1, $2)', [tokA.token, path(B, U.staffA2)], /tidak valid/)
await fails('selfie kosong ditolak', 'select attendance_clock_in($1, $2)', [tokA.token, ''], /wajib/)
await as(U.ownerA)
await fails('owner tak bisa absen', 'select attendance_clock_in($1, $2)', [tokA.token, path(A, U.ownerA)], /Hanya staff/)
await as(U.staffA)
await fails('absen masuk dua kali ditolak', 'select attendance_clock_in($1, $2)', [tokA.token, path(A, U.staffA, 'x3')], /sudah absen masuk/)

// ---------- Absen pulang ----------
const outA = (await works('clock-out sukses', 'select * from attendance_clock_out($1, $2)', [tokA.token, path(A, U.staffA, 'out')]))[0]
check('clock-out mengisi jam & foto pulang', Boolean(outA?.clock_out_at) && outA?.selfie_out_path === path(A, U.staffA, 'out'), J(outA))
await fails('clock-out kedua ditolak', 'select attendance_clock_out($1, $2)', [tokA.token, path(A, U.staffA, 'out2')], /belum absen masuk/)
await fails('selfie bekas dipakai ulang ditolak', 'select attendance_clock_in($1, $2)', [tokA.token, path(A, U.staffA)], /sudah dipakai/)

// ---------- Baris basi (lupa absen pulang kemarin) ----------
await su()
const stale = (await one("insert into staff_attendance (cafe_id, user_id, clock_in_at, selfie_in_path) values ($1,$2, now() - interval '20 hours', $3) returning id", [A, U.staffA2, path(A, U.staffA2, 'old')])).id
await as(U.staffA2)
await works('clock-in setelah baris basi', 'select attendance_clock_in($1, $2)', [tokA.token, path(A, U.staffA2, 'x2')])
await su()
check('baris basi tetap terbuka', (await one('select clock_out_at from staff_attendance where id = $1', [stale])).clock_out_at === null)

// Lupa absen pulang < 16 jam lalu, tapi shift-nya sudah lama selesai → tidak memblokir shift berikutnya
const lateShift = (await one("insert into staff_shifts (cafe_id, user_id, starts_at, ends_at) values ($1,$2, now() - interval '15 hours', now() - interval '8 hours') returning id", [A, U.staffA3])).id
const forgot = (await one("insert into staff_attendance (cafe_id, user_id, shift_id, clock_in_at, selfie_in_path) values ($1,$2,$3, now() - interval '905 minutes', $4) returning id", [A, U.staffA3, lateShift, path(A, U.staffA3, 'night')])).id
await as(U.staffA3)
check('baris shift selesai > 4 jam bukan absen terbuka', (await q('select id from attendance_my_open()')).length === 0)
const nextIn = (await works('lupa pulang < 16 jam tidak memblokir absen masuk', 'select * from attendance_clock_in($1, $2)', [tokA.token, path(A, U.staffA3, 'morning')]))[0]
check('absen terbuka sekarang = baris baru', (await q('select id from attendance_my_open()')).map((row) => row.id).join() === (nextIn?.id || '?'))
await su()
check('baris kemarin tidak ikut ditutup', (await one('select clock_out_at from staff_attendance where id = $1', [forgot])).clock_out_at === null)

// Selfie wajib benar-benar baru diunggah (bila schema storage ada — di Supabase selalu ada)
await db.exec('create schema if not exists storage; create table storage.objects (bucket_id text, name text, created_at timestamptz not null default now())')
await as(U.staffA3)
await fails('selfie belum diunggah ditolak', 'select attendance_clock_out($1, $2)', [tokA.token, path(A, U.staffA3, 'ghost')], /belum terunggah/)
await su()
await q("insert into storage.objects (bucket_id, name, created_at) values ('attendance-selfies', $1, now() - interval '20 minutes'), ('cafe-assets', $2, now())",
  [path(A, U.staffA3, 'lama'), path(A, U.staffA3, 'bucket-lain')])
await as(U.staffA3)
await fails('selfie lama (20 menit) ditolak', 'select attendance_clock_out($1, $2)', [tokA.token, path(A, U.staffA3, 'lama')], /belum terunggah/)
await fails('selfie di bucket lain ditolak', 'select attendance_clock_out($1, $2)', [tokA.token, path(A, U.staffA3, 'bucket-lain')], /belum terunggah/)
await su()
await q("insert into storage.objects (bucket_id, name) values ('attendance-selfies', $1)", [path(A, U.staffA3, 'pulang')])
await as(U.staffA3)
await works('selfie baru terunggah diterima', 'select attendance_clock_out($1, $2)', [tokA.token, path(A, U.staffA3, 'pulang')])
await su()
await db.exec('drop table storage.objects')

// ---------- RLS ----------
await as(U.staffA)
const mine = await q('select user_id from staff_attendance')
check('staff hanya melihat absensi sendiri', mine.length > 0 && mine.every((row) => row.user_id === U.staffA), J(mine))
await fails('tidak bisa insert langsung', 'insert into staff_attendance (cafe_id, user_id) values ($1, $2)', [A, U.staffA])
await fails('tidak bisa update langsung', "update staff_attendance set clock_in_at = now() - interval '1 hour' where user_id = $1 returning id", [U.staffA], /./)
await fails('tidak bisa baca rahasia QR', 'select * from attendance_secrets', [])
await fails('tidak bisa panggil _attendance_token', 'select _attendance_token($1, 1)', [A])
await as(U.ownerA)
check('owner melihat semua absensi kafenya', Number((await one('select count(*) c from staff_attendance')).c) === 6)
await as(U.ownerB)
check('owner kafe lain melihat 0 baris', Number((await one('select count(*) c from staff_attendance')).c) === 0)

// ---------- Toleransi ----------
await su()
check('toleransi default 5', Number((await one('select attendance_grace_minutes g from cafe_settings where cafe_id = $1', [A])).g) === 5)
await as(U.ownerA)
await fails('toleransi 61 ditolak', 'update cafe_settings set attendance_grace_minutes = 61 where cafe_id = $1', [A])
await works('owner ubah toleransi', 'update cafe_settings set attendance_grace_minutes = 5 where cafe_id = $1', [A])
await su()

// ---------- Laporan status (kafe B) ----------
const shift = async (start, end) => (await one(`insert into staff_shifts (cafe_id, user_id, starts_at, ends_at) values ($1,$2, now() + $3::interval, now() + $4::interval) returning id`, [B, U.staffB, start, end])).id
const attend = (shiftId, inAt, outAt = null) => q(`insert into staff_attendance (cafe_id, user_id, shift_id, clock_in_at, clock_out_at) values ($1,$2,$3, now() + $4::interval, now() + $5::interval)`,
  [B, U.staffB, shiftId, inAt, outAt])
const sOnTime = await shift('-3 hours', '5 hours'); await attend(sOnTime, '-175 minutes')
const sLate = await shift('-1 day', '-16 hours'); await attend(sLate, '-1428 minutes', '-16 hours')
const sAbsent = await shift('-26 hours', '-20 hours')
const sNotArrived = await shift('-10 minutes', '6 hours')
const sScheduled = await shift('2 hours', '10 hours')
const sEarly = await shift('-2 days', '-40 hours'); await attend(sEarly, '-2 days', '-41 hours')
const sMissed = await shift('-50 hours', '-42 hours'); await attend(sMissed, '-50 hours')
await attend(null, '-30 hours')
const sSplit = await shift('-6 hours', '-1 hours'); await attend(sSplit, '-6 hours', '-4 hours'); await attend(sSplit, '-210 minutes', '-1 hours')
const sEarlyGrace = await shift('-30 hours', '-22 hours'); await attend(sEarlyGrace, '-30 hours', '-1323 minutes')
const sOvertime = await shift('-9 hours', '-1 hours'); await attend(sOvertime, '-9 hours')
const sReassigned = await shift('-5 hours', '3 hours')
await q("insert into staff_attendance (cafe_id, user_id, shift_id, clock_in_at) values ($1,$2,$3, now() - interval '5 hours')", [B, U.staffB2, sReassigned])
const report = async () => { await as(U.ownerB); const rows = await q("select * from owner_attendance_report($1, now() - interval '3 days', now() + interval '1 day')", [B]); await su(); return rows }
let rows = await report()
const byShift = (id) => rows.find((row) => row.shift_id === id) || {}
check('tepat waktu batas toleransi', byShift(sOnTime).status === 'on_time' && byShift(sOnTime).late_minutes === 0, J(byShift(sOnTime)))
check('telat 12 menit', byShift(sLate).status === 'late' && byShift(sLate).late_minutes === 12 && byShift(sLate).out_status === null, J(byShift(sLate)))
check('tidak hadir', byShift(sAbsent).status === 'absent' && byShift(sAbsent).attendance_id === null, J(byShift(sAbsent)))
check('belum datang', byShift(sNotArrived).status === 'not_arrived', J(byShift(sNotArrived)))
check('terjadwal', byShift(sScheduled).status === 'scheduled', J(byShift(sScheduled)))
check('pulang cepat', byShift(sEarly).status === 'on_time' && byShift(sEarly).out_status === 'early_leave', J(byShift(sEarly)))
check('lupa absen pulang', byShift(sMissed).out_status === 'missed_clock_out', J(byShift(sMissed)))
const unscheduled = rows.find((row) => row.shift_id === null) || {}
check('di luar jadwal + lupa pulang', unscheduled.status === 'unscheduled' && unscheduled.out_status === 'missed_clock_out' && unscheduled.full_name === 'Staff B', J(unscheduled))
check('jumlah baris laporan = 11 shift + 2 tanpa jadwal', rows.length === 13, J(rows.map((row) => row.status)))
const split = byShift(sSplit)
check('2 absen dalam 1 shift digabung: masuk pertama, pulang terakhir', split.status === 'on_time' && split.out_status === null
  && new Date(split.clock_out_at) - new Date(split.clock_in_at) > 4.5 * 3600000, J(split))
check('pulang 3 menit lebih awal masih dalam toleransi', byShift(sEarlyGrace).out_status === null, J(byShift(sEarlyGrace)))
check('lembur 1 jam belum ditandai lupa pulang', byShift(sOvertime).out_status === null, J(byShift(sOvertime)))
check('shift dipindah ke staff lain: absen staff lama tidak menempel', byShift(sReassigned).attendance_id === null && byShift(sReassigned).status === 'not_arrived', J(byShift(sReassigned)))
check('absen staff lama tampil di luar jadwal', rows.some((row) => row.user_id === U.staffB2 && row.status === 'unscheduled'), J(rows.filter((row) => row.user_id === U.staffB2)))
await q('update cafe_settings set attendance_grace_minutes = 0 where cafe_id = $1', [B])
rows = await report()
check('toleransi 0 → masuk +5 menit telat', byShift(sOnTime).status === 'late' && byShift(sOnTime).late_minutes === 5, J(byShift(sOnTime)))
await q('update cafe_settings set attendance_grace_minutes = 5 where cafe_id = $1', [B])
await as(U.staffB)
await fails('staff tak bisa buka laporan', "select * from owner_attendance_report($1, now() - interval '1 day', now())", [B], /Hanya owner/)
await as(U.ownerA)
await fails('owner kafe lain tak bisa buka laporan', "select * from owner_attendance_report($1, now() - interval '1 day', now())", [B], /Hanya owner/)
await as(U.ownerB)
await fails('rentang 63 hari ditolak', "select * from owner_attendance_report($1, now() - interval '63 days', now())", [B], /62 hari/)

// ---------- Selfie kedaluwarsa ----------
await su()
await q(`insert into staff_attendance (cafe_id, user_id, clock_in_at, clock_out_at, selfie_in_path, selfie_out_path) values
  ($1,$2, now() - interval '61 days', now() - interval '61 days' + interval '8 hours', $3, $4),
  ($1,$2, now() - interval '59 days', null, $5, null)`, [B, U.staffB, path(B, U.staffB, 'old-in'), path(B, U.staffB, 'old-out'), path(B, U.staffB, 'recent')])
// File yatim (absen gagal setelah unggah) juga harus ikut terhapus setelah 60 hari
await db.exec('create table storage.objects (bucket_id text, name text, created_at timestamptz not null default now())')
await q(`insert into storage.objects (bucket_id, name, created_at) values ('attendance-selfies', $1, now() - interval '70 days'),
  ('attendance-selfies', $2, now() - interval '70 days'), ('cafe-assets', $3, now() - interval '70 days'), ('attendance-selfies', $4, now() - interval '10 days')`,
[path(B, U.staffB, 'orphan'), path(A, U.staffA, 'orphan-a'), path(B, U.staffB, 'other-bucket'), path(B, U.staffB, 'orphan-new')])
await as(U.ownerB)
const expired = (await q('select p from owner_attendance_expired_selfies($1) p', [B])).map((row) => row.p).sort()
check('selfie > 60 hari terdaftar (+ file yatim di storage)', J(expired) === J([path(B, U.staffB, 'old-in'), path(B, U.staffB, 'old-out'), path(B, U.staffB, 'orphan')].sort()), J(expired))
const all3 = [path(B, U.staffB, 'old-in'), path(B, U.staffB, 'old-out'), path(B, U.staffB, 'recent')]
check('forget mengosongkan 2 path', Number((await one('select owner_attendance_forget_selfies($1, $2) n', [B, all3])).n) === 2)
check('forget kedua → 0', Number((await one('select owner_attendance_forget_selfies($1, $2) n', [B, all3])).n) === 0)
check('selfie 59 hari tidak tersentuh', (await one("select selfie_in_path p from staff_attendance where selfie_in_path = $1", [path(B, U.staffB, 'recent')]))?.p === path(B, U.staffB, 'recent'))
await as(U.staffB)
await fails('staff tak bisa daftar selfie kedaluwarsa', 'select owner_attendance_expired_selfies($1)', [B], /Hanya owner/)
await fails('staff tak bisa hapus selfie', 'select owner_attendance_forget_selfies($1, $2)', [B, all3], /Hanya owner/)
await su()

console.log(`file 22: ${passed} lulus, ${failures.length} gagal`)
for (const failure of failures) console.log('  ✗ ' + failure)
process.exit(failures.length ? 1 : 0)
