# App Pelanggan Multi-Kafe (satu app, kafe dipilih lewat kode / QR / link)

Tanggal: 2026-12-02 · Status: menunggu persetujuan pemilik

## Maksud
Aplikasi pelanggan (repo `Cafe-platform-app`, Expo) jadi **fitur langganan**: satu app dipakai banyak kafe. Pelanggan melihat menu, logo, warna, dan voucher/poin kafe yang sedang dia buka. Hari ini app terkunci ke satu kafe (variabel build `EXPO_PUBLIC_CAFE_ID`, atau kafe pertama urut abjad bila kosong), sehingga kafe kedua yang berlangganan akan salah tampil.

## Tujuan
- Pelanggan masuk ke kafe lewat QR meja, link kafe, atau mengetik kode kafe. Tanpa daftar publik.
- Kafe terakhir yang dibuka diingat; ada daftar "Kafe saya" untuk berpindah.
- Hanya kafe yang paketnya mencakup app dan langganannya aktif yang bisa dibuka/dipakai memesan — dipaksa di database, bukan hanya di tampilan.
- Owner punya halaman untuk melihat/mengatur kode kafe, link, dan QR app-nya (Pengaturan → App pelanggan).
- Semua data tetap terpisah per kafe (menu, pesanan, voucher, poin, ulasan). Satu akun pelanggan boleh dipakai di banyak kafe.

## Bukan tujuan (versi ini)
- Daftar/pencarian publik semua kafe.
- Build atau listing toko aplikasi per kafe.
- Notifikasi push per kafe, pencarian lintas kafe, domain/subdomain per kafe.

## Anti-tujuan
- Pelanggan memesan di kafe yang salah (termasuk fallback "kafe pertama").
- Kafe yang ditangguhkan, kedaluwarsa, atau paketnya tanpa app tetap bisa menerima pesanan dari app.
- Kode kafe membocorkan data selain info publik minimal (nama, logo, warna, tagline).

## Batasan
- Database live read-only bagi Claude: SQL ditulis ke `supabase/usulan/23-app-multi-kafe.sql` + catatan di `USULAN-DATABASE.md`; pemilik yang menjalankan.
- Kode app ada di repo terpisah (`C:\Users\ASUS\cafe-platform-app`, branch main). Perubahan di sana diperlakukan terpisah dan tidak di-commit sebelum diminta.
- Jangan commit/push kecuali diminta. Dashboard memakai design system `@dailybrew/ui`; app memakai tema `src/theme`.
- App lama (build satu kafe dengan `EXPO_PUBLIC_CAFE_ID`) tetap harus jalan.

## Pendekatan yang dipertimbangkan
1. **Kode kafe + link + QR, kafe aktif disimpan di app (dipilih pemilik, "ikut saran").** Jalan di HP dan web, tanpa infrastruktur tambahan.
2. Subdomain per kafe (`namakafe.domain.id`). Ditolak: hanya efektif untuk web, butuh DNS wildcard dan hosting; app HP tetap butuh cara memilih kafe.
3. Satu build/app per kafe. Ditolak pemilik: butuh akun toko dan build per kafe berlangganan.

## Desain

**Database — SQL 23**
- `cafes.app_code text` unik, huruf kecil a–z, 0–9, tanda minus, 3–30 karakter; kata terlarang (mis. `admin`, `api`, `meja`, `k`) ditolak. Diisi otomatis untuk kafe yang sudah ada dari namanya (dibuat unik dengan akhiran bila bentrok). Owner bisa mengubahnya; mengubah kode mematikan link/QR lama dan harus diperingatkan di UI.
- Flag paket `customer_app` di `plans.features`. Bawaan: **semua paket** (basic, pro, enterprise) mendapatkannya — bisa dicabut per paket lewat dashboard admin yang sudah ada.
- `app_cafe_resolve(p_code text default null, p_cafe_id uuid default null) returns jsonb` — bisa dipanggil tanpa login. Kembalikan `{ status: 'ok' | 'unavailable' | 'not_found', cafe: { id, name, app_name, logo_url, tagline, brand_color, brand_color_2, app_code } }`; `cafe` hanya bila `ok`. `unavailable` bila kafe ditangguhkan (`suspended_at`), langganan tidak aktif/kedaluwarsa, atau paket tanpa `customer_app`. Dipakai app untuk membuka via kode dan untuk memeriksa ulang kafe tersimpan saat app dibuka.
- Pemaksaan di server: pesanan dari app (`source = 'app'`) ditolak untuk kafe tanpa `customer_app` atau tidak aktif, dengan pesan yang bisa ditampilkan app (pola `sub_guard_feature` / `orders_block_suspended`).
- Pengaturan owner: fungsi `owner_set_app_code(p_cafe_id, p_code)` dengan validasi dan pesan kesalahan jelas (format, terlarang, sudah dipakai).

**Dashboard owner — Pengaturan → App pelanggan**
- Tampilkan kode kafe (bisa diubah, dengan peringatan), link `<VITE_CUSTOMER_APP_URL>/k/<kode>`, QR link (unduh PNG / cetak, memakai `lib/qr.js`), dan status: aktif / "paket ini belum termasuk app" / ditangguhkan.

**App pelanggan (`Cafe-platform-app`)**
- `BrandProvider`: kafe aktif ditentukan berurutan — (1) pilihan eksplisit dari QR meja / link `/k/[code]`, (2) kafe tersimpan di AsyncStorage, (3) `EXPO_PUBLIC_CAFE_ID` bila diisi (mode satu-kafe lama), (4) tidak ada → layar "Masukkan kode kafe atau scan QR". **Fallback "kafe pertama urut abjad" dihapus.** Kafe tersimpan diperiksa ulang lewat `app_cafe_resolve` saat app dibuka; bila `unavailable`, tampilkan layar "Kafe ini belum tersedia" dan tawarkan "Kafe saya".
- Rute baru `/k/[code]` (resolve → jadikan kafe aktif → menu) dan layar pilih kafe (input kode + scan). Rute `/meja/[token]` tidak lagi menolak QR kafe lain: ia berpindah ke kafe QR itu (keranjang kafe lama dikosongkan dengan konfirmasi, memakai logika `CartProvider` yang sudah ada).
- "Kafe saya" di Profil: maksimal 10 kafe terakhir (nama, logo), disimpan lokal; ketuk untuk berpindah, bisa dihapus dari daftar.
- Tema, logo, dan nama mengikuti kafe aktif (sudah berbasis data kafe); berpindah kafe memuat ulang tema.

## Diserahkan ke builder
- Nama persis rute dan layar, bentuk visual layar pilih kafe dan "Kafe saya".
- Algoritma slug otomatis dan daftar kata terlarang lengkap.
- Pembatasan laju untuk `app_cafe_resolve` bila diperlukan.
- Uji: PGlite untuk SQL 23 (ok / not_found / unavailable per sebab, kode unik, pemaksaan pesanan); app diperiksa lint + typecheck + browser (Expo web).

## Keputusan yang diambil pembangun (ditandai sebagai usulan, bukan kesepakatan)
- Bawaan paket: semua paket mendapat `customer_app`. Alasan: deskripsi paket Basic sudah menyebut "pesanan app".
- Tanpa daftar publik di versi ini (sesuai pilihan pemilik), tanpa pembatasan laju di awal.
