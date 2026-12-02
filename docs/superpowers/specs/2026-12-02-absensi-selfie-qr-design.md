# Absensi Staff: Selfie + QR Berputar

Tanggal: 2026-12-02 · Status: disetujui pemilik (chat)

## Maksud
Owner kafe bisa tahu dari mana saja apakah staff yang jaga shift datang tepat waktu, telat, atau tidak hadir — tanpa harus datang ke kafe untuk memastikan. Absen harus tidak bisa dititipkan.

## Tujuan
- Staff absen masuk/pulang dari HP sendiri (akun staff yang sudah login).
- Bukti hadir fisik: scan QR yang berganti tiap 30 detik, ditampilkan di perangkat kafe.
- Bukti orangnya: selfie saat absen, bisa dilihat owner.
- Status otomatis dicocokkan dengan `staff_shifts` (jadwal shift yang sudah ada, SQL 04).
- Halaman owner Tim → Kehadiran: daftar harian + rekap bulanan per staff.

## Bukan tujuan (versi ini)
- Pengenalan wajah otomatis / liveness.
- GPS / geofence.
- Notifikasi WA/push ke owner (menyusul).
- Hitung gaji otomatis.

## Anti-tujuan
- QR yang difoto lalu dikirim ke teman masih bisa dipakai → gagal.
- Owner harus mengecek kafe untuk tahu kebenaran data → gagal.
- Selfie bisa dilihat staff lain / publik → gagal.

## Batasan
- Database live read-only bagi Claude: semua SQL ditulis sebagai `supabase/usulan/22-absensi.sql` + ringkasan di `USULAN-DATABASE.md`; pemilik yang menjalankan.
- UI memakai design system `@dailybrew/ui` (Warm Luxury), tanpa warna hardcode.
- Jangan commit sampai diminta; hanya ke branch kerja, bukan main.

## Pendekatan yang dipertimbangkan
1. **Selfie + QR berputar (dipilih).** Murah, jalan di HP apa saja, QR membuktikan kehadiran fisik, selfie mencegah titip absen. Owner verifikasi foto secara visual bila perlu.
2. Pengenalan wajah otomatis. Ditolak: mudah ditipu foto tanpa liveness, berat di HP murah, gagal di cahaya redup, data biometrik butuh persetujuan eksplisit (UU PDP).
3. GPS saja. Ditolak: mudah dipalsukan, meleset di dalam ruangan.

## Desain
**Data**
- Tabel `staff_attendance`: cafe_id, user_id, shift_id (nullable), clock_in_at, clock_out_at, selfie_in_path, selfie_out_path, created_at. Satu baris terbuka per staff per kafe (unique partial index saat clock_out_at null).
- Pengaturan kafe: `attendance_grace_minutes` (default 5).
- QR token: dibuat server (RPC) dari cafe_id + jendela waktu 30 detik, ditandatangani dengan rahasia per kafe (sha256); verifikasi menerima jendela sekarang dan dua sebelumnya (±60–90 detik).
- **Perangkat layar absen (ditambahkan setelah review):** token hanya diberikan ke perangkat yang dipasangkan owner (`attendance_devices`, kunci disimpan di browser perangkat, database menyimpan hash). Tanpa ini staff bisa membuka layar absen di HP sendiri dari rumah. Owner bisa mencabut perangkat.
- Selfie wajib baru diunggah (≤ 10 menit, dicek di `storage.objects`) dan tidak boleh dipakai ulang.
- RPC: `attendance_qr_token(cafe_id)` (staff/owner kafe), `attendance_clock_in(token, selfie_path)`, `attendance_clock_out(token, selfie_path)`, `owner_attendance_report(cafe_id, from, to)` yang mengembalikan status per shift.
- Storage bucket privat `attendance-selfies`, path `{cafe_id}/{user_id}/...`; staff hanya bisa upload miliknya, owner kafe bisa baca. Foto lebih dari 60 hari dihapus (job terjadwal / fungsi pembersih).

**Status (dihitung saat laporan)**
- Tepat waktu: masuk ≤ mulai shift + toleransi.
- Telat X menit: masuk > mulai + toleransi.
- Tidak hadir: shift sudah lewat, tanpa absen masuk.
- Pulang cepat: keluar < akhir shift. Lupa absen pulang: masih terbuka setelah akhir shift.
- Di luar jadwal: absen tanpa shift yang cocok.
- Pencocokan shift: shift milik staff yang jendelanya (mulai − 2 jam … akhir) memuat waktu absen masuk.

**Layar**
- Layar Absen (perangkat kafe): QR besar, auto-refresh 30 detik, jam, nama kafe.
- Absen (HP staff): tombol Scan QR → kamera selfie → konfirmasi; tampilkan status hari ini (sudah masuk jam berapa).
- Kehadiran (owner, di Tim): tab Harian (tabel + thumbnail selfie yang bisa dibuka) dan Rekap bulanan (jumlah tepat waktu/telat/tidak hadir per staff), filter staff.
- Pengaturan: isian toleransi telat.

## Diserahkan ke builder
- Library scan QR di browser dan cara ambil selfie (getUserMedia / input capture).
- Detail tata letak mengikuti pola halaman Tim yang ada.
- Mock dev (`web-dashboard/src/dev/`) untuk data absensi agar bisa diuji tanpa SQL live.
