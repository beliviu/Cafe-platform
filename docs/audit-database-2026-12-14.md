# Audit database live — 14 Des 2026

Dasar: snapshot `C:/Users/ASUS/cafe-backups/2026-12-14/` (katalog + isi 91 tabel), 3 query read-only ke DB live (RLS, trigger, grant, orphan, cron, storage), dan `supabase db advisors --remote`. Tidak ada satu pun yang ditulis ke DB. Semua SQL di bagian akhir **belum dijalankan**.

## Ringkasan

1. SQL 01–22 **sudah jalan di live** (termasuk 07–11 dan 14–16 yang di memori tercatat belum). Yang belum hanya **23 (app multi-kafe)**. `USULAN-DATABASE.md` dan memori masih menulis 07–22 "siap dijalankan" — perlu diperbarui.
2. DB sehat: 91 tabel semua RLS aktif, **0 baris yatim**, 0 pesanan tanpa item, 0 pesanan selesai-tapi-belum-bayar, file storage tidak ada yang yatim. Ukuran DB cuma 21 MB.
3. Sampah terbesar: kolom `orders.status` (mati, semua baris `pending` padahal pesanan sudah selesai/batal), fungsi lama `create_order(jsonb)`, 2 indeks kembar, dan ~8 policy RLS dobel/lama.
4. Temuan keamanan ringan: policy lama (`products`, `categories`, `promotional_banners`, `orders` update) tidak mengecek `is_active`, jadi owner/staff yang sudah dinonaktifkan masih bisa lewat; policy banner lama juga membuat jadwal tayang banner tidak berlaku. Leaked-password protection Auth mati.
5. Tabel kosong hampir semuanya fitur yang sudah terpasang tapi belum dipakai (kasir, supplier, akuntansi, tiket) — **jangan dihapus**. Tidak ada tabel/kolom yang benar-benar tak dirujuk kode/fungsi.

## Status SQL usulan

Cara cek: semua tabel, kolom (`add column`), fungsi, policy, indeks yang dibuat tiap file dicocokkan ke katalog live.

| File | Status | Bukti singkat |
|---|---|---|
| 01 tutup celah profil | Sudah | policy ada; `create_order(jsonb)` memang sudah dicabut grant-nya |
| 02 fitur operasional | Sudah | tabel, 8 fungsi, 3 indeks, 7 kolom ada |
| 03 branding | Sudah | 4 kolom `cafes` + 4 policy ada |
| 04 owner dashboard | Sudah | 6 tabel, 9 fungsi, 11 policy ada |
| 05 inventori/supplier | Sudah | 13 tabel, 24 fungsi, 21 indeks (policy dibuat dinamis, ada) |
| 06 pesanan v2/POS | Sudah | 6 tabel, 22 fungsi, 30 kolom ada |
| 07 akuntansi | **Sudah** (memori salah) | `accounts` 38 baris, `journal_entries` 74, `journal_lines` 220 |
| 08 pelanggan & QR | **Sudah** | 10 tabel, 37 fungsi; voucher_redemptions 32 baris, wishlist, ulasan terisi |
| 09 payment gateway | **Sudah** | `payment_intents/events/refunds` ada (kosong, belum ada transaksi gateway) |
| 10 izin/langganan/keamanan | **Sudah** | `plans` 3, `cafe_subscriptions` 3 |
| 11 BI analitik | **Sudah** | 12 fungsi + `ai_advisor_logs` ada (kosong) |
| 12 QRIS statis | Sudah | `cafe_settings.qris_image_url` + fungsi ada |
| 13 tamu QR meja | Sudah | fungsi ada; 23 pengguna anonim di `auth.users` (anonymous sign-in aktif) |
| 14 platform admin | **Sudah** (memori salah) | `platform_admins` 1 baris, `platform_audit_logs` 6 |
| 15 notifikasi platform | **Sudah** | `platform_notifications` 7; cron `dailybrew-harian` (01:00 UTC → `pa_daily_check`) aktif |
| 16 kesehatan/analitik/tiket | **Sudah** | `cafe_health_daily` 53, `cafe_mrr_monthly` 4; tiket kosong |
| 17 penagihan otomatis | Sudah | 6 tabel, 43 fungsi, 21 kolom ada (invoice kosong) |
| 18 skala platform | Sudah | 10 tabel, 55 fungsi ada. `has_cafe_role` sengaja tidak dibuat (file melewati bila tipe `app_role` tak ada) — normal |
| 19 reset transaksi owner | Sudah | fungsi ada |
| 20 voucher tamu | Sudah | kolom `vouchers.audience` + 3 fungsi |
| 21 rincian harga checkout | Sudah | `customer_quote_order` ada |
| 22 absensi | Sudah | 3 tabel, 12 fungsi, 6 policy; `staff_attendance` kosong, 3 perangkat terdaftar |
| **23 app multi-kafe** | **Belum** | tak ada `cafes.app_code`, indeks `cafes_app_code_key`, 7 dari 8 fungsi. Kode dashboard (`appCode.js`, `AppCustomerSettings.jsx`) dan app mobile sudah merujuknya; dashboard mengecek kolom dulu (`probeColumns`) jadi tidak error, tapi menu "App pelanggan" belum berfungsi |
| diagnostik-fase2, reset-data-kosong, reset-data-transaksi, reset-transaksi | Bukan migrasi | skrip bantu (reset = destruktif). Jangan dijalankan sembarang; pertimbangkan pindah ke folder terpisah agar tak ikut "dijalankan berurutan" |

## Kandidat rapihin

Saran: **aman** = bisa dijalankan setelah disetujui; **hati-hati** = perlu cek/uji dulu; **jangan** = biarkan.

| # | Item | Bukti | Risiko kalau diubah | Saran |
|---|---|---|---|---|
| 1 | Kolom `orders.status` (kembar `order_status`) | App (dashboard, app mobile, edge function) hanya baca/tulis `order_status` (`orderActions.js` update `order_status`; semua `select` pakai `order_status`). Tak ada fungsi/policy/indeks yang memakai `orders.status` (hanya `orders_status_check`). Data: 51 baris semua `status='pending'` padahal 39 `completed` + 12 `cancelled` — jadi basi/menyesatkan. Satu-satunya penulis: `create_order(jsonb)` yang sudah mati (#2). Satu `select('*')` di `PaymentDialog.jsx` tidak memakainya | Build app lama yang `select status` akan error; nilai tak ada artinya (bisa dibangun ulang = `order_status`) | **hati-hati**: lakukan #2 dulu, tunggu beberapa hari, lalu drop (SQL B1) |
| 2 | Fungsi `create_order(p_items jsonb)` (overload lama) | Kembaran `create_order(uuid,jsonb,text,text)` yang dipakai app (`checkout.jsx`). Versi lama: `SECURITY DEFINER`, tanpa cek login, grant sudah dicabut dari anon/authenticated (live: false/false), isinya insert `payments(method,status)` tanpa `payment_method` (NOT NULL) → pasti gagal | Tak ada pemanggil (grep seluruh repo + app) | **aman** (B2) |
| 3 | Indeks kembar `idx_order_items_order` = `order_items_order_idx` | advisor `duplicate_index`; definisi identik `(order_id)` | Nol (satu tetap ada) | **aman** (B3) |
| 4 | Indeks `accounts_cafe_idx (cafe_id, code)` | Identik dengan unique `accounts_cafe_id_code_key (cafe_id, code)` | Nol | **aman** (B3) |
| 5 | Indeks `orders_cafe_created_idx` vs `orders_cafe_created_at_idx` (`cafe_id, created_at` vs `... DESC`); `idx_orders_cafe` dan `idx_products_cafe` tercakup indeks komposit lain | Hasil analisis prefix indeks (advisor tidak menandai) | Query urut menaik/menurun tetap bisa memakai satu indeks; hemat kecil di tabel 51 baris | **jangan** sekarang (untung nyaris nol, tabel kecil) |
| 6 | Policy dobel `categories` | `Owners can manage categories in their cafe` (cek profil, tanpa `is_active`) ≡ `Owners manage categories` (`is_cafe_member`); `Public read categories` ≡ `Public can view categories` (`true`) | Tak ada perubahan akses kecuali owner nonaktif kehilangan akses (memang diinginkan) | **aman** (B4) |
| 7 | Policy `promotional_banners`: `Owners can manage cafe banners` (ALL) + 4 policy per-perintah yang sama; `Public can read active cafe banners` (hanya `is_active`) + `promotional_banners_read_active` (dengan jendela tanggal) | advisor `multiple_permissive_policies`. Karena policy permissive di-OR, yang longgar menang → banner terjadwal (`starts_at` di masa depan / `ends_at` lewat) tetap terbaca publik | Banner terjadwal berhenti tampil sebelum waktunya (perilaku yang dimaksud). 3 banner sekarang aktif; cek kolom tanggalnya kosong/valid | **hati-hati** (B5) |
| 8 | Policy lama `products` (`Owners can manage products...`, `Owners can read their cafe products`) | Berbasis tabel `profiles`, tanpa `is_active`, `auth.uid()` per baris (advisor `auth_rls_initplan`). `Public read products` sudah `true`, jadi policy baca owner mubazir. Tak ada pengganti berbasis `is_cafe_member` | Salah tulis policy = owner tak bisa kelola produk | **hati-hati**, uji dengan akun owner/staff dulu (B6) |
| 9 | Policy `orders` update / `payments`, `order_items`, `profiles` baca | Pola sama (initplan + tanpa `is_active`). Update status pesanan oleh staff nonaktif masih diblok sebagian oleh trigger `perm_orders` | Menyentuh jalur kritis kasir | **jangan** ubah dalam pembersihan ini; masukkan ke tugas "perketat RLS" terpisah |
| 10 | Kolom kembar `payments.method/status` vs `payment_method/payment_status` | Keduanya terisi sama (39/39). Ditulis serentak oleh `pay_apply_status`, `pos_apply_payments`, `refund_approve_internal`; kedua nama dibaca app (`method, payment_method, status` di app mobile + dashboard). CHECK berbeda (`method` hanya cash/qris/bank_transfer/ewallet) | Perlu ubah 4 fungsi + 2 app | **jangan** (butuh refactor, bukan sekadar drop) |
| 11 | Kolom kembar `order_items.price` vs `unit_price` | Trigger `set_order_item_snapshot_fields` menyamakan; 52/52 sama; app mobile membaca `item.price` sebagai cadangan | Sama seperti #10 | **jangan** |
| 12 | Fungsi `record_customer_payment_simulation(uuid)` | Demo "QRIS simulasi"; tak dipanggil kode mana pun; masih bisa dieksekusi `authenticated`; hanya mengisi payment `pending` (bukan celah bayar-gratis, sudah diperiksa); app mobile masih punya label "Simulasi" | Pesanan lama bermetode `simulated` tak ada (data: hanya qris/cash) | **hati-hati**: cabut EXECUTE dulu (B7), drop belakangan |
| 13 | Fungsi tanpa pemanggil lain: `pa_mrr_backfill`, `pa_install_read_only_guards` (sekali pakai, service only), `subscription_set` (service only, digantikan `pa_subscription_set_plan`) | grep app/edge/fungsi lain nihil; grant sudah terkunci (false/false) | Tak berbahaya | **jangan** (arsip; bisa dipakai ulang). `pa_daily_check` dipakai cron — **jangan** |
| 14 | Fungsi trigger dari `anon`: `handle_new_user`, `acc_check_balanced` dapat dieksekusi anon/authenticated via RPC (SECURITY DEFINER) | advisor `anon_security_definer_function_executable` | Pencabutan EXECUTE tidak mengganggu trigger (izin dicek saat trigger dibuat). Sentuh `handle_new_user` = jalur daftar akun, uji dulu | **hati-hati** (B7) |
| 15 | 8 fungsi publik untuk tamu (`cafe_status`, `customer_quote_order`, `product_availability`, `product_rating_summary`, `product_reviews_public`, `public_status`, `table_qr_resolve`, `voucher_check`) | Dipanggil anon memang disengaja (menu/QR tamu) | Dicabut = app tamu rusak | **jangan** |
| 16 | 70 FK tanpa indeks | advisor. Relevan saat skala besar: `order_items.product_id`, `orders.voucher_id`, `products.category_id`, `loyalty_*.customer_id`, `notifications.cafe_id`, `support_tickets.order_id`, `product_reviews.customer_id` | Tabel masih puluhan baris; nol manfaat sekarang, indeks menambah biaya tulis | **jangan** sekarang; ambil 6 indeks di B8 saat data > ±10 ribu baris |
| 17 | 25 indeks "belum dipakai" | advisor `unused_index`; DB baru, statistik belum bermakna (mis. indeks PO/supplier karena fitur belum dipakai) | Menghapus akan merugikan begitu fitur dipakai | **jangan** |
| 18 | 30 tabel RLS aktif tanpa policy | advisor INFO; semuanya tabel internal platform/edge (`platform_*`, `billing_*`, `signup_attempts`, `document_counters`, ...) diakses lewat RPC/service role — itu desain "tolak semua" | — | **jangan** (benar adanya) |
| 19 | Tabel kosong (42 dari 91) | Dibagi di bawah | — | lihat bawah |
| 20 | Data uji: kafe **`tricoff 2`** (id `67461b68…`) | 0 pesanan/produk/kategori/meja, langganan `trialing`, dibuat 30 Nov, hanya 6 audit log + 14 health harian + 4 notifikasi trial. Bukan "(uji)" literal, tapi kuat dugaan akun coba. Pemilik: 1 profil owner | Hapus kafe = menghapus owner/trial; jangan tanpa konfirmasi Anda | **hati-hati** — tanyakan dulu apakah ini milik pelanggan sungguhan |
| 21 | Voucher nonaktif bernama bercanda | `ZIZOUKECE` ("vapeharam"), `NGOPIDITHREEMENKOFF` ("midnightvibes"), semua 5 voucher `is_active=false`; 32 redemption merujuk voucher (SOFTOPENING dsb.) | Voucher terpakai tak boleh dihapus (histori diskon) | **jangan** (cukup biarkan nonaktif) |
| 22 | Pengguna anonim `auth.users` | 43 pengguna, 23 anonim (tamu QR meja). Bertambah terus | Hapus yang tak punya pesanan aman, tapi menyentuh skema `auth` | **hati-hati**, jadwalkan nanti (belum mendesak) |
| 23 | Produk "(uji)" | **Tidak ditemukan.** 15 produk semuanya produk nyata (ada salah ketik "Coffe", bukan sampah). 0 produk tanpa kategori | — | tak ada tindakan |

### Tabel kosong: fitur belum dipakai vs terbengkalai

Kosong tapi fitur **sudah terpasang dan ada di UI**, jadi sah belum terpakai: `expenses`, `cash_movements`, `cashier_sessions`, `pos_held_orders`, `refunds`, `purchase_orders(+items)`, `suppliers`, `supplier_items`, `supplier_payments`, `stock_counts(+lines)`, `accounting_periods`, `staff_attendance`, `support_tickets/messages`, `loyalty_ledger`, `push_tokens` (app mobile punya `push.js`; belum ada perangkat terdaftar), `payment_intents/events/refunds` (menunggu akun Midtrans), `ai_advisor_logs`, `inventory_sync_issues`, `acc_sync_issues`.

Kosong karena **fitur platform belum dipakai** (kode admin ada): `platform_incidents/_updates`, `platform_announcements`, `platform_tickets/_messages`, `platform_promo_codes`, `platform_impersonations`, `platform_ai_logs`, `billing_groups`, `billing_code_attempts`, `cafe_credit_ledger`, `cafe_referrals`, `cafe_feature_flags`, `cafe_notes`, `plan_block_events`, `subscription_invoices`, `invoice_number_counters`, `signup_attempts`.

**Tidak ada tabel yang terbengkalai** (tak dirujuk kode maupun fungsi). Mirip tapi bukan duplikat: `notifications` (kotak masuk pengguna) / `cafe_notifications` (lonceng owner) / `platform_notifications` (lonceng admin) / `notification_outbox` (antrean kirim); `cafe_mrr_monthly` (per kafe) vs `platform_mrr_snapshots` (total) — agak tumpang tindih, tapi keduanya dipakai fungsi analitik; biarkan.

Kolom: dari 983 kolom, **0 kolom yang tak disebut sama sekali** di app, fungsi, policy, indeks, maupun constraint. 58 kolom hanya disentuh DB/edge (audit, metadata, dedupe) — wajar, jangan dihapus.

## Keamanan & performa (advisors)

`supabase db advisors --remote --level info`: 424 temuan, tanpa ERROR.

| Lint | Jumlah | Catatan |
|---|---|---|
| `authenticated_security_definer_function_executable` | 194 | Desain RPC-nya (fungsi mengecek peran di dalam). Perlu audit isi terpisah bila ingin dikurangi; bukan untuk dibersihkan massal |
| `auth_allow_anonymous_sign_ins` | 63 | Dampak langsung login tamu QR (SQL 13) — disengaja; pastikan tabel hanya mengizinkan lewat fungsi |
| `anon_security_definer_function_executable` | 10 | 8 disengaja (item #15); 2 fungsi trigger (item #14) perlu dicabut |
| `unindexed_foreign_keys` | 70 | Lihat #16; belum mendesak |
| `rls_enabled_no_policy` | 30 | Sengaja (#18) |
| `unused_index` | 25 | Lihat #17; abaikan |
| `multiple_permissive_policies` | 17 | `categories`, `promotional_banners`, `products`, `cafe_tables`, `product_options/_groups`, `vouchers`, `staff_shifts`, `platform_tickets`. Yang benar-benar dobel: #6 dan #7. Sisanya (publik-baca + owner-kelola) normal; bisa dipisah per perintah nanti agar tidak OR dua kali |
| `auth_rls_initplan` | 13 | Policy lama di `profiles`, `products`, `categories`, `orders`, `order_items`, `payments`, `promotional_banners`: ganti `auth.uid()` jadi `(select auth.uid())`. Terselesaikan oleh B4–B6 sebagian besar |
| `duplicate_index` | 1 | `order_items` (#3) |
| `auth_leaked_password_protection` | 1 | Mati. Aktifkan di dashboard Supabase Auth bila paket mengizinkan (bukan lewat SQL) |

Pemeriksaan lain yang bersih: semua 91 tabel RLS aktif (tidak ada yang dimatikan), 0 view, 171 trigger semuanya aktif, extension `pg_cron`, `pg_stat_statements`, `pgcrypto`, `supabase_vault`, bucket storage (`product-images` 15 file, `cafe-assets` 3, `cafe-banners` 3) semuanya terpakai, `order_number` bertipe text.

## Butuh persetujuan

Sebelum apa pun dijalankan: cadangan sudah ada di `C:/Users/ASUS/cafe-backups/2026-12-14/` (definisi fungsi + policy + data). Jalankan satu blok per satu, di SQL Editor oleh Anda. Semua dibungkus transaksi.

**B3. Indeks kembar (aman, balik = buat ulang)** — ✅ dijalankan 14 Des (file 25)
```sql
begin;
drop index if exists public.idx_order_items_order;   -- tersisa order_items_order_idx
drop index if exists public.accounts_cafe_idx;       -- tersisa unique accounts_cafe_id_code_key
commit;
-- Rollback:
-- create index idx_order_items_order on public.order_items (order_id);
-- create index accounts_cafe_idx on public.accounts (cafe_id, code);
```

**B2. Fungsi lama `create_order(jsonb)` (aman)**
```sql
begin;
drop function if exists public.create_order(jsonb);
commit;
-- Rollback: definisi lengkap ada di catalog.json (functions[].def, args = "p_items jsonb"); jalankan ulang lalu
-- revoke execute on function public.create_order(jsonb) from public, anon, authenticated;
```

**B4. Policy `categories` dobel (aman)** — ✅ dijalankan 14 Des (file 25) — pengganti `Owners manage categories` dan `Public can view categories` tetap ada.
```sql
begin;
drop policy "Owners can manage categories in their cafe" on public.categories;
drop policy "Public read categories" on public.categories;
commit;
-- Rollback:
-- create policy "Public read categories" on public.categories for select to public using (true);
-- create policy "Owners can manage categories in their cafe" on public.categories for all to authenticated
--   using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.cafe_id = categories.cafe_id))
--   with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.cafe_id = categories.cafe_id));
```

**B5. Policy banner (hati-hati)** — sebelum jalan, cek `select id, starts_at, ends_at from promotional_banners` agar tak ada banner yang tiba-tiba hilang.
```sql
begin;
drop policy "Owners can manage cafe banners" on public.promotional_banners;      -- sudah dicakup 4 policy owner per-perintah
drop policy "Public can read active cafe banners" on public.promotional_banners; -- sisa promotional_banners_read_active (dengan tanggal)
commit;
-- Rollback:
-- create policy "Public can read active cafe banners" on public.promotional_banners for select to anon, authenticated using (is_active = true);
-- create policy "Owners can manage cafe banners" on public.promotional_banners for all to authenticated
--   using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.cafe_id = promotional_banners.cafe_id))
--   with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.cafe_id = promotional_banners.cafe_id));
```

**B6. Policy `products` modern (hati-hati; uji dengan owner & staff dulu)**
```sql
begin;
create policy "Owners manage products" on public.products for all to authenticated
  using (public.is_cafe_member(cafe_id, array['owner']))
  with check (public.is_cafe_member(cafe_id, array['owner']));
drop policy "Owners can manage products in their cafe" on public.products;
drop policy "Owners can read their cafe products" on public.products;  -- "Public read products" (true) sudah cukup
commit;
-- Rollback: drop policy "Owners manage products" on public.products; lalu buat ulang dua policy lama
-- dari catalog.json (policies, tablename = 'products').
```

**B7. Cabut EXECUTE fungsi yang tak perlu publik (hati-hati; tes daftar akun baru sesudahnya)**
```sql
begin;
revoke execute on function public.record_customer_payment_simulation(uuid) from public, anon, authenticated;
revoke execute on function public.acc_check_balanced() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
commit;
-- Rollback:
-- grant execute on function public.record_customer_payment_simulation(uuid) to authenticated;
-- grant execute on function public.acc_check_balanced() to public;   -- grant semula: anon + authenticated
-- grant execute on function public.handle_new_user() to public;
```

**B1. Drop `orders.status` (hati-hati; HANYA setelah B2 dan beberapa hari tanpa error; build app lama sudah tak ada)**
```sql
begin;
alter table public.orders drop column status;   -- ikut menghapus constraint orders_status_check
commit;
-- Rollback (nilai lama semuanya 'pending', tak bermakna; isi ulang dari order_status):
-- alter table public.orders add column status text not null default 'pending'
--   constraint orders_status_check check (status in ('pending','confirmed','preparing','ready','completed','cancelled'));
-- update public.orders set status = order_status;
```

**B8. Indeks FK (opsional, tunggu data besar; balik = drop index)**
```sql
create index if not exists order_items_product_id_idx on public.order_items (product_id);
create index if not exists orders_voucher_id_idx on public.orders (voucher_id) where voucher_id is not null;
create index if not exists products_category_id_idx on public.products (category_id);
create index if not exists loyalty_ledger_customer_id_idx on public.loyalty_ledger (customer_id);
create index if not exists notifications_cafe_id_idx on public.notifications (cafe_id);
create index if not exists support_tickets_order_id_idx on public.support_tickets (order_id);
```

**Lain-lain (non-SQL)**
- Jalankan `23-app-multi-kafe.sql` bila ingin menu "App pelanggan" hidup (file sudah aditif/idempoten; build ulang dashboard admin sesudahnya).
- Perbarui `USULAN-DATABASE.md` (status 07–22 → "sudah dijalankan") dan memori.
- Aktifkan leaked-password protection di Supabase Auth bila paket mengizinkan.
- Putuskan nasib kafe `tricoff 2` (#20): hapus lewat fitur admin bila memang uji, bukan lewat DELETE manual.
