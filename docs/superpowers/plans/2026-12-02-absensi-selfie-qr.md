# Absensi Staff (Selfie + QR Berputar) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff absen masuk/pulang dengan scan QR berputar di perangkat kafe + selfie; owner melihat status tepat waktu / telat / tidak hadir per shift dari dashboard.

**Architecture:** Semua aturan di Postgres (SQL usulan 22): tabel `staff_attendance`, token QR 8 karakter dari rahasia per kafe + jendela 30 detik, RPC absen dan laporan status. Frontend React: Layar Absen (QR), halaman Absen staff (kamera selfie), tab Tim → Kehadiran untuk owner. QR berisi URL `/staff/attendance?t=TOKEN` sehingga staff cukup scan pakai kamera HP biasa — tanpa library pemindai.

**Tech Stack:** Supabase Postgres + Storage, PGlite untuk uji SQL, React 19 + react-router 7, `qrcode-generator` (sudah ada), `getUserMedia` + canvas untuk selfie, `@dailybrew/ui`.

**Spec:** `docs/superpowers/specs/2026-12-02-absensi-selfie-qr-design.md`

## Global Constraints

- Claude TIDAK menjalankan SQL ke Supabase live. SQL hanya ditulis ke `supabase/usulan/22-absensi.sql`; pemilik yang menjalankan.
- **Jangan commit / push** kecuali pemilik meminta (aturan pemilik). Langkah "Commit" di plan ini diganti "berhenti, laporkan".
- UI pakai komponen & token `@dailybrew/ui`; tidak boleh warna hardcode (`npm run lint` memeriksa ini).
- Teks UI & pesan error dalam Bahasa Indonesia.
- Toleransi telat default **5 menit** (`cafe_settings.attendance_grace_minutes`, 0–60).
- Jendela QR **30 detik**; token diterima untuk jendela sekarang dan **satu** sebelumnya.
- Selfie disimpan di bucket privat `attendance-selfies`, path `{cafe_id}/{user_id}/{uuid}.jpg`; foto > **60 hari** dihapus.
- Shift cocok bila jam masuk ∈ [`starts_at − 2 jam`, `ends_at`]; bila banyak, ambil `starts_at` terdekat.
- Fungsi SQL: `security definer`, `set search_path = ''`, `revoke all ... from public, anon`, file dibungkus `begin; ... commit;` dan aman dijalankan ulang (pola file 16/21).

## Review Focus

1. **Lupa absen pulang kemarin** → staff tetap bisa absen masuk hari ini (baris terbuka > 16 jam diabaikan dan dilaporkan "lupa absen pulang"). Uji: Task 1 `clock-in setelah baris basi`.
2. **Staff belum login saat scan QR** → setelah login kembali ke `/staff/attendance?t=...` (query string tidak hilang). Bila token sudah kedaluwarsa, halaman meminta scan ulang / ketik kode. Dicek: Task 5 langkah redirect.
3. **Token dari kafe lain / token lama (> 60 dtk)** → ditolak dengan pesan jelas. Uji: Task 1.
4. **Selfie path milik orang lain** (`cafeB/...` atau user lain) → ditolak RPC. Uji: Task 1.
5. **Shift yang sedang berjalan tanpa absen** → tampil "Belum datang", bukan "Tidak hadir"; baru "Tidak hadir" setelah shift selesai. Uji: Task 2.

---

### Task 1: SQL 22 — tabel, token QR, absen masuk/pulang

**Files:**
- Create: `supabase/usulan/22-absensi.sql`
- Create: `supabase/tests/test-22-absensi.mjs` (salin kerangka helper dari `test-10-keamanan.mjs`: `as()`, `q`, `one`, `fails`, `works`, `check`)
- Modify: `supabase/tests/package.json` (tambah `&& node test-22-absensi.mjs` di akhir script `test`)

**Interfaces:**
- Produces (SQL):
  - `alter table public.cafe_settings add column if not exists attendance_grace_minutes smallint not null default 5 check (attendance_grace_minutes between 0 and 60)`; tambah ke `grant update (...)` untuk authenticated.
  - Tabel `public.staff_attendance (id uuid pk default gen_random_uuid(), cafe_id uuid not null → cafes, user_id uuid not null → profiles, shift_id uuid null → staff_shifts on delete set null, clock_in_at timestamptz not null default now(), clock_out_at timestamptz, selfie_in_path text, selfie_out_path text, created_at timestamptz default now(), check (clock_out_at is null or clock_out_at > clock_in_at))`. Index `(cafe_id, clock_in_at)`, `(user_id, clock_in_at)`. RLS: select bila `user_id = auth.uid()` atau `is_cafe_member(cafe_id, array['owner'])`. Tidak ada grant insert/update/delete ke authenticated.
  - Tabel `public.attendance_secrets (cafe_id uuid pk → cafes on delete cascade, secret text not null default gen_random_uuid()::text)`; RLS aktif, `revoke all from anon, authenticated`, tanpa policy.
  - `public._attendance_token(p_cafe_id uuid, p_window bigint) returns text` — `upper(left(encode(sha256(convert_to(secret || ':' || p_window, 'UTF8')), 'hex'), 8))`; insert rahasia bila belum ada. Revoke dari public/anon/authenticated.
  - `public.attendance_qr_token(p_cafe_id uuid) returns jsonb` → `{ "token": text, "expires_at": timestamptz }`. Hanya `is_cafe_member(p_cafe_id)` (owner/staff). Jendela = `floor(extract(epoch from now()) / 30)`; `expires_at` = akhir jendela.
  - `public.attendance_clock_in(p_token text, p_selfie_path text) returns public.staff_attendance`
  - `public.attendance_clock_out(p_token text, p_selfie_path text) returns public.staff_attendance`
  - Storage (dalam blok `do $$ if to_regclass('storage.buckets') is null then return; ...` seperti file 16 bagian M): bucket `attendance-selfies` privat, 2 MB, `image/jpeg`; policy staff insert & select folder `{cafe}/{auth.uid()}`; owner select & delete folder `{cafe}`.

Aturan RPC absen (pesan error persis):
- Pemanggil harus `role = 'staff'`, aktif, punya `cafe_id` → selain itu `'Hanya staff kafe yang bisa absen'` (errcode 42501).
- Token dibandingkan `upper(btrim(p_token))` dengan token jendela sekarang dan sebelumnya untuk kafe si staff → gagal: `'Kode absen salah atau sudah kedaluwarsa. Scan ulang QR di kafe.'`
- `p_selfie_path` wajib dan harus diawali `{cafe_id}/{auth.uid()}/` → gagal: `'Foto selfie wajib'` / `'Foto selfie tidak valid'`.
- Clock-in: bila ada baris terbuka dengan `clock_in_at > now() - interval '16 hours'` → `'Kamu sudah absen masuk. Absen pulang dulu.'`. Baris terbuka yang lebih lama dibiarkan. Isi `shift_id` sesuai Global Constraints.
- Clock-out: tutup baris terbuka terbaru dalam 16 jam; tidak ada → `'Kamu belum absen masuk.'`.

- [ ] **Step 1: Tulis uji yang gagal** — `test-22-absensi.mjs` memuat base-schema + file 04, 06, 10, 18 (urutan seperti test-18) lalu 22 (dua kali, uji idempoten). Data: kafe A & B, ownerA, staffA, staffA2, staffB; shift staffA mulai `now() - 10 menit`, 8 jam. Assersi (nama uji = string `check`):
  - `token 8 karakter hex`: `attendance_qr_token(cafeA)` sebagai staffA → `/^[0-9A-F]{8}$/`.
  - `pelanggan/kafe lain tak bisa minta token`: sebagai staffB untuk cafeA → gagal.
  - `clock-in sukses & shift tercocok`: token + path `${cafeA}/${staffA}/x.jpg` → baris dengan `shift_id` = shift tadi.
  - `token huruf kecil + spasi diterima` (staffA2, ` ${token.toLowerCase()} `).
  - `token jendela -2 ditolak`: superuser hitung `_attendance_token(cafeA, window-2)` → clock-in staffA2 gagal `/kedaluwarsa/`.
  - `token kafe B ditolak untuk staff A` → `/kedaluwarsa/`.
  - `selfie orang lain ditolak`: path `${cafeA}/${staffA2}/x.jpg` oleh staffA → `/tidak valid/`; path kosong → `/wajib/`.
  - `owner tak bisa absen` → `/Hanya staff/`.
  - `absen masuk dua kali ditolak` → `/sudah absen masuk/`.
  - `clock-out sukses` lalu `clock-out kedua ditolak` → `/belum absen masuk/`.
  - `clock-in setelah baris basi`: superuser sisipkan baris terbuka staffA2 `clock_in_at = now() - 20 jam`; clock-in staffA2 berhasil; baris lama tetap `clock_out_at is null`.
  - `RLS`: staffA select `staff_attendance` hanya baris miliknya; ownerA melihat semua baris kafe A; ownerB 0 baris.
  - `tidak bisa insert langsung`: staffA `insert into staff_attendance` → gagal.
  - `toleransi default 5` dan `toleransi 61 ditolak` (update sebagai ownerA).

- [ ] **Step 2: Jalankan, pastikan gagal** — `cd supabase/tests && node test-22-absensi.mjs` → error file 22 tidak ada.
- [ ] **Step 3: Tulis `22-absensi.sql`** sesuai Interfaces (header komentar gaya file 21; ditutup query verifikasi: 2 tabel + baris `tanpa_rls` tidak boleh muncul, seperti file 16).
- [ ] **Step 4: Jalankan uji** → semua lolos, `failures` kosong. Lalu `npm test` di `supabase/tests` → semua file lolos.
- [ ] **Step 5: Berhenti & laporkan** (jangan commit).

### Task 2: SQL 22 — laporan status & pembersihan selfie

**Files:**
- Modify: `supabase/usulan/22-absensi.sql`
- Modify: `supabase/tests/test-22-absensi.mjs`

**Interfaces:**
- Consumes: tabel Task 1, `staff_shifts` (file 04), `cafe_settings.attendance_grace_minutes`.
- Produces:
  - `public.owner_attendance_report(p_cafe_id uuid, p_from timestamptz, p_to timestamptz) returns table (user_id uuid, full_name text, shift_id uuid, shift_starts_at timestamptz, shift_ends_at timestamptz, attendance_id uuid, clock_in_at timestamptz, clock_out_at timestamptz, selfie_in_path text, selfie_out_path text, status text, late_minutes integer, out_status text)` — owner saja (`'Hanya owner kafe ini'`, 42501); rentang maks 62 hari (`'Rentang laporan maksimal 62 hari'`). Isi: setiap shift dengan `starts_at` ∈ [from, to) (left join absensi via `shift_id`) + absensi tanpa shift dengan `clock_in_at` ∈ [from, to). Urut `coalesce(shift_starts_at, clock_in_at)`.
  - `status` ∈ `'scheduled'` (belum absen, now < mulai+toleransi), `'not_arrived'` (belum absen, mulai+toleransi ≤ now < selesai), `'absent'` (belum absen, now ≥ selesai), `'on_time'` (masuk ≤ mulai+toleransi), `'late'`, `'unscheduled'` (tanpa shift).
  - `late_minutes` = `floor(extract(epoch from clock_in_at - shift_starts_at)/60)` bila `late`, selain itu 0.
  - `out_status` ∈ `'early_leave'` (pulang < selesai shift), `'missed_clock_out'` (belum pulang dan now ≥ selesai shift, atau baris tanpa shift terbuka > 16 jam), atau null.
  - `public.owner_attendance_expired_selfies(p_cafe_id uuid) returns setof text` — path selfie (masuk & pulang) pada baris `clock_in_at < now() - interval '60 days'`, owner saja, maks 500.
  - `public.owner_attendance_forget_selfies(p_cafe_id uuid, p_paths text[]) returns integer` — set null path yang cocok, hanya pada baris > 60 hari kafe itu; kembalikan jumlah path yang dikosongkan.

- [ ] **Step 1: Tambah uji yang gagal** — superuser sisipkan shift & absensi relatif `now()` lalu panggil report sebagai ownerA untuk rentang `now()-3 hari .. now()+1 hari`:
  - `tepat waktu batas toleransi`: masuk mulai+5 mnt → `on_time`, `late_minutes = 0`.
  - `telat 12 menit`: masuk mulai+12 mnt → `late`, `late_minutes = 12`.
  - `toleransi 0 membuat +1 menit telat` (ubah setting lalu kembalikan).
  - `tidak hadir`: shift kemarin tanpa absen → `absent`.
  - `belum datang`: shift mulai 10 mnt lalu, selesai nanti, tanpa absen → `not_arrived`.
  - `terjadwal`: shift mulai +2 jam → `scheduled`.
  - `pulang cepat`: pulang 1 jam sebelum selesai → `out_status = 'early_leave'`.
  - `lupa absen pulang`: shift kemarin, masuk tanpa pulang → `missed_clock_out`.
  - `di luar jadwal`: absensi tanpa shift → `unscheduled`.
  - `staff tak bisa buka laporan` → `/Hanya owner/`; `rentang 63 hari ditolak` → `/62 hari/`; ownerB untuk cafeA → gagal.
  - `selfie kedaluwarsa`: baris 61 hari lalu dengan 2 path → `expired_selfies` mengembalikan 2 path, baris 59 hari tidak ikut; `forget_selfies` → 2, panggilan kedua → 0; path baris 59 hari tidak tersentuh walau dikirim.
- [ ] **Step 2: Jalankan** → gagal (fungsi belum ada).
- [ ] **Step 3: Implementasi** fungsi di atas di `22-absensi.sql`; tambah `notify pgrst, 'reload schema'` sebelum `commit`.
- [ ] **Step 4: Jalankan** `node test-22-absensi.mjs` lalu `npm test` → lolos semua.
- [ ] **Step 5: Tambah bagian "File 22 — absensi staff"** di `USULAN-DATABASE.md` di atas "File 06" (gaya entri yang ada): urutan menjalankan (setelah 04, 10, 18), apa yang dibuat, query verifikasi, catatan tidak ada pg_cron (pembersihan selfie dipicu saat owner membuka Kehadiran).
- [ ] **Step 6: Berhenti & laporkan.**

### Task 3: Lib absensi, deteksi fitur, dan mock dev

**Files:**
- Create: `web-dashboard/src/lib/attendance.js`
- Create: `web-dashboard/src/dev/mockAttendance.js`
- Modify: `web-dashboard/src/lib/db.js:37-48` (probe `staff_attendance.id` → `features.attendance`)
- Modify: `web-dashboard/src/dev/mockSupabase.js` (sambungkan `attendanceRpc` di `rpc`, seed tabel `staff_attendance`, `staff_shifts`; tambah `createSignedUrl` & `remove` ke mock `storage` bila belum ada — kembalikan placeholder data URL)

**Interfaces:**
- Produces (`attendance.js`):
  - `STATUS_META: Record<status, { label: string, tone: 'success'|'warning'|'danger'|'neutral'|'info' }>` — label: `Terjadwal`, `Belum datang`, `Tidak hadir`, `Tepat waktu`, `Telat`, `Di luar jadwal`; `OUT_META` untuk `Pulang cepat`, `Lupa absen pulang`.
  - `statusText(row) -> string` (mis. `"Telat 12 menit"`).
  - `fetchQrToken(supabase, cafeId) -> Promise<{ token: string, expiresAt: Date }>`
  - `captureSelfie(video: HTMLVideoElement) -> Promise<Blob>` — lebar 480 px, JPEG kualitas 0.7, dicerminkan seperti preview.
  - `uploadSelfie(supabase, cafeId, userId, blob) -> Promise<string>` path `{cafeId}/{userId}/{crypto.randomUUID()}.jpg`.
  - `clockIn(supabase, token, path)`, `clockOut(supabase, token, path)` → baris absensi atau lempar `Error` dengan pesan server.
  - `fetchMyOpenAttendance(supabase, userId) -> Promise<row|null>` (baris terbuka dalam 16 jam).
  - `fetchAttendanceReport(supabase, cafeId, from: Date, to: Date) -> Promise<row[]>`
  - `summarizeByMember(rows) -> { user_id, full_name, on_time, late, late_minutes, absent, unscheduled, early_leave, missed_clock_out }[]` urut nama.
  - `selfieUrl(supabase, path) -> Promise<string>` (signed URL 300 detik).
  - `purgeExpiredSelfies(supabase, cafeId) -> Promise<number>` — ambil path kedaluwarsa, `storage.remove`, lalu `owner_attendance_forget_selfies`; gagal diam-diam (log console), tidak memblokir halaman.
- `mockAttendance.js`: `attendanceRpc(store, name, args, userId)` meniru `attendance_qr_token` (token acak 8 hex tiap 30 dtk), `attendance_clock_in/out` (tanpa cek token kecuali string kosong), `owner_attendance_report` (status dari fixture: minimal satu baris tiap status), `owner_attendance_expired_selfies` → `[]`.

- [ ] **Step 1:** Tulis `attendance.js` dan mock sesuai Interfaces.
- [ ] **Step 2:** `cd web-dashboard && npm run lint && npm run build` → tanpa error.
- [ ] **Step 3: Berhenti & laporkan.**

### Task 4: Layar Absen (QR berputar)

**Files:**
- Create: `web-dashboard/src/pages/attendance/AttendanceScreenPage.jsx` (export `AttendanceScreenPage`)
- Modify: `web-dashboard/src/App.jsx` — route `attendance-screen` di `/staff`, `/preview/staff`, dan di `ownerRoutes()`.
- Modify: `web-dashboard/src/config/staffNavigation.js` — item `{ to: '/staff/attendance-screen', label: 'Layar absen', icon: QrCode }` di grup Operasional.

**Interfaces:** Consumes `fetchQrToken`. Ambil `cafeId` dari konteks layout yang sudah ada (lihat cara `CashierPage.jsx` membacanya).

Perilaku: QR besar (pakai `qrcode-generator`, pola yang sudah dipakai di Pengaturan → Meja) berisi `${window.location.origin}/staff/attendance?t=${token}`; di bawahnya kode 8 karakter besar sebagai cadangan, nama kafe, jam berjalan, bilah hitung mundur ke `expiresAt`. Ambil token baru saat `expiresAt` tercapai (bukan interval tetap); bila gagal, coba lagi tiap 5 dtk dan tampilkan "Koneksi terputus — QR belum diperbarui". Tombol layar penuh (`requestFullscreen`). Bila `features.attendance` false: tampilkan pesan "Fitur absensi belum aktif — jalankan SQL 22".

- [ ] **Step 1:** Implementasi halaman, route, navigasi.
- [ ] **Step 2:** `npm run lint && npm run build` → lolos.
- [ ] **Step 3:** Skill `browser-automation`: buka `/preview/staff/attendance-screen` di `npm run dev` → QR & kode tampil, tanpa error konsol; kode berganti setelah ~30 dtk.
- [ ] **Step 4: Berhenti & laporkan.**

### Task 5: Halaman Absen staff (selfie)

**Files:**
- Create: `web-dashboard/src/pages/attendance/StaffAttendancePage.jsx` (export `StaffAttendancePage`)
- Modify: `web-dashboard/src/App.jsx` — route `attendance` di `/staff` & `/preview/staff`; `RequireAuth` mengirim `state={{ from: location.pathname + location.search }}`.
- Modify: `web-dashboard/src/config/staffNavigation.js` — item `{ to: '/staff/attendance', label: 'Absen', icon: UserCheck }` paling atas grup Operasional.

**Interfaces:** Consumes `fetchMyOpenAttendance`, `captureSelfie`, `uploadSelfie`, `clockIn`, `clockOut`, `statusText`.

Alur:
1. Kode dari `?t=` (lalu hapus dari URL dengan `replace`); bila tidak ada, isian "Kode dari layar absen" (8 karakter) + petunjuk "Scan QR di layar kafe pakai kamera HP".
2. Status kartu: "Belum absen masuk" atau "Masuk sejak 08:03" (dari `fetchMyOpenAttendance`). Tombol utama = **Absen masuk** / **Absen pulang**.
3. Tekan tombol → buka kamera depan (`getUserMedia({ video: { facingMode: 'user' } })`) di dialog dengan preview cermin → **Ambil foto** → pratinjau → **Kirim** (unggah lalu RPC) / **Ulangi**. Matikan track kamera saat dialog ditutup.
4. Tanpa izin kamera / tidak didukung: pesan "Izinkan akses kamera di browser untuk absen. Absen wajib pakai selfie." — tidak ada jalur tanpa foto, tidak ada unggah dari galeri.
5. Error token kedaluwarsa: tampilkan pesan server + kosongkan kode, minta scan ulang. Sukses: toast "Absen masuk tercatat 08:03" dan perbarui kartu.

- [ ] **Step 1:** Implementasi.
- [ ] **Step 2:** `npm run lint && npm run build` → lolos.
- [ ] **Step 3:** `browser-automation`: `/preview/staff/attendance?t=ABCD1234` → kode terisi, URL bersih; tombol Absen masuk membuka dialog kamera (headless boleh berakhir di pesan izin kamera — pastikan pesannya tampil, tanpa error konsol).
- [ ] **Step 4:** Periksa redirect: buka `/staff/attendance?t=X` tanpa sesi → `/login`; baca kode `RequireAuth`/`LoginPage` untuk memastikan `from` membawa `?t=X`.
- [ ] **Step 5: Berhenti & laporkan.**

### Task 6: Tim → Kehadiran (owner) + pengaturan toleransi

**Files:**
- Create: `web-dashboard/src/pages/team/AttendancePage.jsx` (export `AttendancePage`)
- Modify: `web-dashboard/src/pages/team/TeamPages.jsx:22-26` — tab `{ to: 'attendance', label: 'Kehadiran' }` setelah Jadwal shift.
- Modify: `web-dashboard/src/App.jsx` — lazy import + `<Route path="attendance" element={<AttendancePage />} />` di dalam `team`.
- Modify: `web-dashboard/src/pages/settings/SettingsPages.jsx` (`OperationsSettings`) — isian angka "Toleransi telat (menit)" 0–60 untuk `attendance_grace_minutes`, hanya bila `features.attendance`.

**Interfaces:** Consumes `fetchAttendanceReport`, `summarizeByMember`, `STATUS_META`, `OUT_META`, `statusText`, `selfieUrl`, `purgeExpiredSelfies`.

Isi halaman:
- Atas: kartu ringkas hari terpilih — jumlah Tepat waktu / Telat / Tidak hadir / Belum datang. Tombol "Buka layar absen" → `attendance-screen` (tab baru).
- Tab **Harian**: pemilih tanggal (default hari ini, rentang tengah malam lokal → +1 hari), filter staff. Tabel: Nama · Jadwal (08:00–16:00 / "—") · Masuk · Pulang · Status (badge `STATUS_META` + `OUT_META`) · Foto (thumbnail masuk/pulang, klik → dialog gambar besar via `selfieUrl`). Kosong: "Belum ada jadwal atau absen di tanggal ini."
- Tab **Rekap bulan**: pemilih bulan; tabel `summarizeByMember` (Tepat waktu, Telat (total menit), Tidak hadir, Pulang cepat, Lupa pulang, Di luar jadwal); ekspor Excel pakai `write-excel-file` mengikuti pola ekspor yang sudah ada.
- Saat halaman dibuka: panggil `purgeExpiredSelfies` sekali (tanpa menunggu).
- Fitur belum aktif → pesan SQL 22 seperti Task 4.

- [ ] **Step 1:** Implementasi halaman, tab, route, pengaturan.
- [ ] **Step 2:** `npm run lint && npm run build` → lolos.
- [ ] **Step 3:** `browser-automation`: `/preview/owner/team/attendance` → semua badge status dari mock tampil, rekap bulan terisi, thumbnail membuka dialog; `/preview/owner/settings/operations` menampilkan isian toleransi. Tanpa error konsol.
- [ ] **Step 4:** Jalankan `cd supabase/tests && npm test` sekali lagi → lolos semua.
- [ ] **Step 5: Berhenti & laporkan** ringkasan + pengingat: jalankan SQL 22 di Supabase dulu, baru fitur aktif.
