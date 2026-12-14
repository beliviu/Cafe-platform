# App Pelanggan Multi-Kafe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Satu app pelanggan dipakai banyak kafe: kafe dipilih lewat kode / link / QR meja, hanya kafe berlangganan yang aktif yang bisa dibuka dan menerima pesanan.

**Architecture:** SQL 23 menambah `cafes.app_code`, fungsi publik `app_cafe_resolve`, dan trigger yang menolak pesanan app untuk kafe tak berhak. Dashboard owner dapat tab Pengaturan → App pelanggan (kode, link, QR). App Expo (repo terpisah) menentukan "kafe aktif" secara dinamis (disimpan lokal) menggantikan kafe tunggal/pertama-abjad, dengan jalur mundur ke perilaku lama bila SQL 23 belum dijalankan.

**Tech Stack:** Postgres/Supabase + PGlite (uji SQL), React 19 + Vite (`web-dashboard`), Expo 58 + expo-router + AsyncStorage (`C:\Users\ASUS\cafe-platform-app`), `node:test` untuk logika murni app.

**Spec:** `docs/superpowers/specs/2026-12-02-app-pelanggan-multi-kafe-design.md`

## Global Constraints

- Database live read-only bagi Claude: SQL hanya ditulis ke `supabase/usulan/23-app-multi-kafe.sql` + `USULAN-DATABASE.md`; pemilik yang menjalankan.
- App pelanggan ada di repo terpisah `C:\Users\ASUS\cafe-platform-app` (branch main). Jangan menyentuh perubahan lama pemilik di `src/app/menu.jsx`.
- Jangan commit/push apa pun di kedua repo kecuali diminta.
- Kode kafe: huruf kecil a–z, angka 0–9, tanda minus; 3–30 karakter; tidak diawali/diakhiri minus; kata terlarang ditolak (minimal: `admin`, `api`, `app`, `meja`, `k`, `login`, `daftar`, `www`, `dailybrew`).
- Flag paket `customer_app` ditambahkan ke **semua paket** (basic, pro, enterprise).
- Maksimal 10 kafe di "Kafe saya".
- Build satu-kafe lama (`EXPO_PUBLIC_CAFE_ID` terisi) tetap jalan; **jika SQL 23 belum dijalankan, app berperilaku seperti sebelumnya** (tidak crash).
- Dashboard: komponen `@dailybrew/ui`, tanpa warna hardcode, teks Indonesia; `npm run lint` + `npm run build` bersih.
- App: jalankan `npx expo lint` dan `npx tsc --noEmit` sebelum menyatakan selesai (AGENTS.md app); paket baru hanya lewat `npx expo install`.

## Review Focus

1. Dua kafe bernama sama → kode otomatis tetap unik (Task 1).
2. Owner mengganti kode → link/QR lama menjawab `not_found` (Task 1).
3. Pelanggan mengetik kode dengan huruf besar, spasi, atau menempel seluruh link → tetap terbuka (Task 3).
4. Kafe tersimpan kemudian ditangguhkan / paket dicabut → app menampilkan "belum tersedia", bukan menu (Task 3 logika, Task 5 layar).
5. Keranjang berisi item kafe A lalu scan QR meja kafe B → pindah kafe dengan konfirmasi, keranjang lama kosong, tidak tercampur (Task 5).

---

### Task 1: SQL 23 — kode kafe, resolve, pemaksaan pesanan

**Files:**
- Create: `supabase/usulan/23-app-multi-kafe.sql`
- Create: `supabase/tests/test-23-app-multi-kafe.mjs` (kerangka helper dari `test-22-absensi.mjs`; muat base-schema + file 04–18 + 22 lalu 23)
- Modify: `supabase/tests/package.json` (tambah `&& node test-23-app-multi-kafe.mjs`), `USULAN-DATABASE.md` (baris status 23 + bagian "File 23" bergaya file 22)

**Interfaces — Produces (SQL):**
- `alter table public.cafes add column if not exists app_code text`; indeks unik `cafes_app_code_key` pada `lower(app_code)`; check format sesuai Global Constraints (`app_code ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'`, null boleh).
- `public._app_code_reserved(p_code text) returns boolean` dan `public._app_code_make(p_name text) returns text` (slug dari nama; bila kosong/terlarang/bentrok tambah akhiran `-<angka>` sampai unik). Backfill semua kafe tanpa kode; trigger `cafes_set_app_code` (before insert, isi bila null) untuk kafe baru.
- `update public.plans set features = array_append(features, 'customer_app') where not 'customer_app' = any(features)` (semua paket).
- `public._cafe_app_available(p_cafe_id uuid) returns boolean` — benar bila: `cafes.suspended_at is null`, dan (tidak ada baris `cafe_subscriptions` **atau** status `active`/`past_due`/`trialing` dengan `trial_ends_at` null/belum lewat), dan `'customer_app' = any((cafe_plan).features)` (atau tanpa baris langganan). Tak dapat dipanggil `anon`/`authenticated`.
- `public.app_cafe_resolve(p_code text default null, p_cafe_id uuid default null) returns jsonb` — `security definer`, dapat dipanggil `anon` dan `authenticated`. Cari kafe dari `p_cafe_id` bila ada, selain itu dari `lower(btrim(p_code))`. Hasil: `{"status":"not_found"}`, `{"status":"unavailable","cafe":{"id","name"}}`, atau `{"status":"ok","cafe":{"id","name","app_name","logo_url","tagline","brand_color","brand_color_2","app_code"}}` — **tidak ada kolom lain** (kolom branding hanya bila ada di skema: pakai `to_jsonb(c) - ...`/cek `information_schema`).
- `public.owner_set_app_code(p_cafe_id uuid, p_code text) returns text` — hanya owner kafe itu; normalisasi `lower(btrim())`; pesan error persis: `'Kode kafe 3–30 karakter: huruf kecil, angka, dan tanda minus'`, `'Kode ini tidak boleh dipakai'`, `'Kode ini sudah dipakai kafe lain'`; mengembalikan kode tersimpan.
- Trigger `orders_block_no_app` (before insert on `public.orders`, hanya bila `new.source = 'app'`): jika `not _cafe_app_available(new.cafe_id)` → `raise exception 'Kafe ini belum bisa menerima pesanan dari aplikasi.' using errcode='P0001', hint='app_unavailable'`. Pesanan `source='pos'` tidak terpengaruh.
- Verifikasi akhir file: `select proname from pg_proc where proname in ('app_cafe_resolve','owner_set_app_code','_cafe_app_available')` (3 baris). Bungkus `begin; … commit;`, `notify pgrst, 'reload schema'`, aman dijalankan ulang.

- [ ] **Step 1: Tulis uji yang gagal** (`test-23-app-multi-kafe.mjs`), nama = string `check`:
  - `backfill: dua kafe bernama sama dapat kode unik` (buat kafe 'Kopi Senja' ×2 **sebelum** memuat file 23, lalu muat 23 → kode berbeda, keduanya cocok regex).
  - `kafe baru otomatis dapat kode` (insert kafe setelah 23 → `app_code` terisi).
  - `resolve ok oleh anon memberi info publik saja`: kunci objek `cafe` persis sama dengan daftar di Interfaces (tanpa `suspended_at`, `phone`, `address`); `status='ok'`.
  - `resolve kode huruf besar + spasi` → ok; `resolve p_cafe_id` → ok; kode tak ada → `not_found`.
  - `unavailable` untuk tiap sebab: `suspended_at` terisi; langganan `cancelled`; trial `trial_ends_at` lampau; paket tanpa `customer_app` (hapus flag dari plan lalu kembalikan); `cafe tanpa baris langganan = ok`.
  - `owner mengganti kode: kode lama → not_found, kode baru → ok`.
  - `owner_set_app_code` ditolak: format (`ab`, `Kopi Senja!`, `-abc`), terlarang (`admin`, `meja`), bentrok dengan kafe lain, staff, owner kafe lain → pesan persis.
  - `pesanan app ditolak untuk kafe tak berhak` (`insert into orders (cafe_id, total_amount, source)` dengan kafe ditangguhkan → gagal `/belum bisa menerima pesanan/`) dan `pesanan pos tetap lolos`.
  - `dijalankan ulang` tanpa error; baris verifikasi 3.
- [ ] **Step 2:** `cd supabase/tests && node test-23-app-multi-kafe.mjs` → gagal (file 23 tidak ada).
- [ ] **Step 3:** Tulis `23-app-multi-kafe.sql` sesuai Interfaces.
- [ ] **Step 4:** Jalankan uji 23 → semua lulus; jalankan ulang 17–22 satu-satu (`npm test` terhenti di file 16 yang sudah gagal sebelum pekerjaan ini) → tetap hijau.
- [ ] **Step 5:** Tambahkan ke `package.json` dan `USULAN-DATABASE.md` (tabel status, bagian cara menjalankan, verifikasi 3 baris, dan catatan: "sebelum 23 dijalankan, app lama tetap jalan seperti biasa").

### Task 2: Dashboard owner — Pengaturan → App pelanggan

**Files:**
- Create: `web-dashboard/src/lib/appCode.js`, `web-dashboard/src/pages/settings/AppCustomerSettings.jsx`
- Modify: `web-dashboard/src/pages/settings/SettingsLayout.jsx` (tab `{ to: 'app', label: 'App pelanggan' }` setelah "Pesanan app"), `web-dashboard/src/App.jsx` (lazy route `app` di `settings`), `web-dashboard/src/lib/db.js` (probe `cafes.app_code` → `features.appCode`; sertakan kolom `app_code` di `cafeColumns` bila aktif), `web-dashboard/src/dev/mockSupabase.js` (+ kolom `app_code` di fixture kafe, RPC `owner_set_app_code`, `features.appCode` di `StaffPreview`/`OwnerPreview`), `web-dashboard/src/styles/attendance.css` tidak dipakai — gaya baru di `styles/owner.css`.

**Interfaces — Produces (`lib/appCode.js`):**
- `APP_CODE_PATTERN: RegExp`, `validateAppCode(input: string) -> string` (kembalikan pesan error Indonesia atau `''`; normalisasi huruf kecil/spasi dulu; pesan sama dengan SQL).
- `appLink(code: string) -> string | null` = `${CUSTOMER_APP_URL}/k/${code}`; `null` bila `CUSTOMER_APP_URL` kosong.
- `setAppCode(supabase, cafeId, code) -> Promise<string>` (RPC `owner_set_app_code`, lempar `Error` ber-pesan server).

- [ ] **Step 1: Uji gagal** — `node` skrip uji murni (di scratchpad atau `web-dashboard/scripts/`) untuk `validateAppCode`: `'ab'`→error, `'Kopi Senja'`→error, `' KopiSenja '`→`''` (dinormalkan), `'kopi-senja'`→`''`, `'-kopi'`→error, 31 karakter→error, `'admin'`→error terlarang; `appLink` memakai URL berakhiran `/` dengan benar (tanpa `//k/`).
- [ ] **Step 2:** jalankan → gagal. **Step 3:** implement `appCode.js`. **Step 4:** lulus.
- [ ] **Step 5:** Halaman `AppCustomerSettings`: tampilkan status (aktif / "Paket ini belum termasuk app" / "Kafe ditangguhkan" bila info ada; tanpa fitur → pesan "jalankan SQL 23"); kolom kode + simpan (dengan `ConfirmDialog` peringatan "link & QR lama berhenti berlaku"); link + tombol salin; QR link (pakai `qrMatrix`/`qrPngDataUrl` dari `lib/qr.js`) dengan unduh PNG; bila `appLink` null tampilkan petunjuk mengisi `VITE_CUSTOMER_APP_URL`.
- [ ] **Step 6:** `cd web-dashboard && npm run lint && npm run build` bersih; skill `browser-automation`: `/preview/owner/settings/app` → kode, link, QR tampil, menyimpan kode valid berhasil, kode tak valid menampilkan pesan, 0 error konsol.

### Task 3: App — logika murni "kafe aktif"

**Files (repo app):**
- Create: `src/brand/activeCafe.js`, `src/brand/activeCafe.test.js`
- Modify: `package.json` (script `"test:unit": "node --experimental-default-type=module --test src/**/*.test.js"` bila perlu — sesuaikan agar berjalan di Node 22)

**Interfaces — Produces (`activeCafe.js`, tanpa import React/RN agar bisa diuji di Node):**
- `MAX_RECENTS = 10`
- `normalizeCafeCode(input: string) -> string` — huruf kecil, trim; bila berisi URL (`.../k/<kode>`, `mobilecustomer://k/<kode>`) ambil segmen setelah `/k/`; buang kueri/hash/garis miring akhir.
- `pickCafeSource({ explicit, stored, tenantId }) -> { kind: 'explicit' | 'stored' | 'tenant' | 'none', id?: string, code?: string }` — urutan prioritas sesuai spec: explicit, stored, tenantId, none.
- `addRecent(list: Recent[], cafe: Recent, max = MAX_RECENTS) -> Recent[]` dengan `Recent = { id, name, app_code, logo_url, openedAt }`; kafe sama dipindah ke depan (tanpa duplikat), dipotong ke `max`.
- `removeRecent(list, id) -> Recent[]`.
- `interpretResolve(result: { status, cafe? }) -> { ok: boolean, status: 'ok' | 'unavailable' | 'not_found', cafe? }` (tolak bentuk tak dikenal sebagai `not_found`).
- `isLegacyMode(error: unknown) -> boolean` — benar bila error menandakan fungsi `app_cafe_resolve` belum ada (PGRST202 / 42883 / pesan "Could not find the function"); dipakai agar app lama tetap jalan.

- [ ] **Step 1: Uji gagal** (`node:test`): `normalizeCafeCode('  KopiSenja ')==='kopisenja'`; dari `'https://x.id/k/kopi-senja?a=1#b'`→`'kopi-senja'`; dari `'mobilecustomer://k/kopi-senja/'`→`'kopi-senja'`; `''`→`''`; `pickCafeSource` keempat urutan + `explicit` mengalahkan `stored`; `addRecent` dedupe + urutan + batas 10; `removeRecent`; `interpretResolve({status:'ok',cafe})`, `({status:'unavailable'})`, `(null)`, `({status:'aneh'})`→not_found; `isLegacyMode({code:'PGRST202'})`→true, `({code:'42883'})`→true, `({message:'timeout'})`→false.
- [ ] **Step 2:** jalankan → gagal. **Step 3:** implement. **Step 4:** lulus.

### Task 4: App — BrandProvider dinamis (kafe aktif tersimpan)

**Files (repo app):** Modify `src/brand/BrandProvider.jsx`, `src/brand/BrandContext.js` (bila perlu), `src/dev/mockSupabase.js` (RPC `app_cafe_resolve` + dua kafe contoh agar pratinjau bisa berpindah).

**Interfaces — Consumes:** Task 3 (`pickCafeSource`, `normalizeCafeCode`, `interpretResolve`, `addRecent`, `removeRecent`, `isLegacyMode`). **Produces (nilai `useBrand()` — semua bidang lama tetap: `cafe`, `brand`, `loading`, `error`, `reload`):**
- `status: 'ready' | 'none' | 'unavailable'`
- `recents: Recent[]`
- `tenantLocked: boolean` (true bila `EXPO_PUBLIC_CAFE_ID` terisi → picker dimatikan)
- `openCafeByCode(code: string) -> Promise<{ ok: boolean, status: 'ok'|'unavailable'|'not_found', cafe? }>` dan `openCafeById(id: string) -> Promise<same>` — bila `ok`: set kafe aktif, simpan `dailybrew.activeCafe` + tambah ke recents (`dailybrew.recentCafes`, AsyncStorage), muat ulang tema.
- `forgetRecent(id: string) -> void`, `leaveCafe() -> void` (hapus kafe aktif → `status:'none'`).
- Perilaku: kafe aktif dimuat dari `pickCafeSource({ stored, tenantId })` lalu diperiksa ulang lewat `app_cafe_resolve({p_cafe_id})` saat app dibuka (`unavailable` → `status:'unavailable'`, `cafe:null`, kafe dibiarkan di recents). **Hapus fallback kafe-pertama-abjad.** Jika `isLegacyMode(error)` → jalur lama persis (ambil kafe pertama / tenant) agar app tidak rusak sebelum SQL 23.

- [ ] **Step 1:** Implementasi dengan menjaga seluruh 33 pemakai `useBrand()` tetap kompatibel (hanya menambah bidang).
- [ ] **Step 2:** `npx expo lint && npx tsc --noEmit` bersih; `npm run test:unit` (Task 3) tetap hijau.
- [ ] **Step 3:** Periksa lewat mock/Expo web: tanpa kafe tersimpan → `status:'none'`; setelah `openCafeByCode('kopi-senja')` tema & nama berganti; muat ulang halaman → kafe tersimpan dipakai; kafe contoh `unavailable` → `status:'unavailable'`; panggilan RPC yang hilang (mode lama) → perilaku lama.

### Task 5: App — layar & rute (kode, link, QR meja, Kafe saya)

**Files (repo app):**
- Create: `src/app/k/[code].jsx`, `src/app/pilih-kafe.jsx`, `src/app/kafe-tidak-tersedia.jsx`, `src/components/RecentCafes.jsx`
- Modify: `src/app/index.jsx` (gerbang: `status:'none'` → `/pilih-kafe`, `unavailable` → `/kafe-tidak-tersedia`, selain itu seperti sekarang), `src/app/meja/[token].jsx` (QR kafe lain → berpindah: bila keranjang berisi kafe lain tampilkan konfirmasi lalu kosongkan; kafe asal QR `unavailable` → layar tidak tersedia), `src/app/(tabs)/profile.jsx` (bagian "Kafe saya" + "Ganti kafe", disembunyikan bila `tenantLocked`), `src/app/checkout.jsx` (error `hint === 'app_unavailable'` → pesan jelas + arahkan ke "Kafe saya"), `src/app/_layout.jsx` (daftarkan rute baru bila diperlukan).

**Interfaces — Consumes:** Task 4 (`useBrand()` bidang baru), Task 3 (`normalizeCafeCode`). **Produces:** rute `/k/<code>`, `/pilih-kafe`, `/kafe-tidak-tersedia`; komponen `RecentCafes({ onPick: (cafe) => void })`.

Keputusan: pemindai QR di dalam app **ditunda** (butuh `expo-camera` + izin); QR berisi tautan sehingga kamera HP biasa membuka app. Layar pilih kafe berisi input kode (menerima kode atau tautan penuh via `normalizeCafeCode`), pesan kesalahan jelas ("Kode tidak ditemukan", "Kafe ini belum tersedia"), dan daftar "Kafe saya".

- [ ] **Step 1:** Implementasi layar/rute sesuai Interfaces; teks Indonesia, komponen `src/components/ui`, warna dari tema (tanpa hex baru).
- [ ] **Step 2:** `npx expo lint && npx tsc --noEmit && npm run test:unit` bersih.
- [ ] **Step 3:** Browser (Expo web + mock): `/pilih-kafe` kode salah → pesan; kode benar → menu kafe dengan tema kafe itu; `/k/kopi-senja` langsung masuk; kafe `unavailable` → layar tidak tersedia; di Profil "Kafe saya" berpindah antar dua kafe contoh; `/meja/<token kafe lain>` dengan keranjang terisi → konfirmasi lalu keranjang kosong; mode `tenantLocked` tidak menampilkan picker. 0 error konsol.
- [ ] **Step 4:** Ringkas hasil + kirim pengingat: jalankan SQL 23 di Supabase, isi `VITE_CUSTOMER_APP_URL`, dan deploy ulang web/app agar jalur baru aktif.
