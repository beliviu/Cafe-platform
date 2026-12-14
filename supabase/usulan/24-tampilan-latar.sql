-- =====================================================================
-- 24 · TAMPILAN: LATAR & GLASS PER KAFE (cafes.background)
-- ---------------------------------------------------------------------
-- Satu kolom jsonb di cafes untuk pilihan latar web owner/staff, mis.
--   { "type": "image", "color": "#4F86C6", "color2": "#1F2A44", "angle": 135,
--     "image_path": "<cafe_id>/background-<uuid>.jpg", "overlay": 0.4, "blur": 8, "luma": 0.62, "glass": true }
-- Bentuk isinya divalidasi di aplikasi (shared/ui/theme/background.js, normalizeBackground); database hanya menjaga
-- bahwa isinya objek JSON dan kecil (< 4 KB), supaya kolom ini tidak bisa dipakai menyimpan data besar.
--
-- Aditif dan aman dijalankan ulang: kolom baru dengan default '{}', satu check constraint (dijaga agar tidak dobel),
-- dan satu GRANT kolom. Tidak ada DROP, tidak ada perubahan data lama. Web lama tanpa file ini tetap jalan
-- (pilihan latar disimpan lokal di perangkat sampai file ini dijalankan).
--
-- Siapa boleh mengubah (diverifikasi dari snapshot live 2026-12-14):
--   * Kolom pada cafes diubah lewat GRANT UPDATE per kolom (file 02/03/04), jadi `background` HARUS diberi grant
--     sendiri di bawah ini; tanpa itu update ditolak "permission denied for table cafes".
--   * Baris diubah hanya lewat policy "Owners can update their cafe" (UPDATE, role authenticated,
--     using/with check: is_cafe_member(id, array['owner'])). Staff, customer, anon, dan owner kafe lain ditolak.
--   * Baca: policy "Public read cafes" (SELECT, semua orang). Latar bukan rahasia (sama seperti logo_url).
--
-- Penyimpanan gambar: TIDAK ada bucket/policy baru. Gambar memakai bucket publik 'cafe-assets' yang sudah ada
-- (dibuat file 03), path "<cafe_id>/background-<uuid>.jpg". Policy storage live (snapshot 2026-12-14):
--   INSERT "Cafe owners can upload cafe assets" / UPDATE "...update cafe assets" / DELETE "...delete cafe assets":
--     authenticated, bucket_id = 'cafe-assets' dan ada profiles p dengan p.id = auth.uid(), p.role = 'owner',
--     p.cafe_id::text = (storage.foldername(name))[1]  → hanya owner kafe itu, hanya di folder <cafe_id>/.
--   SELECT "Public can view cafe assets": anon + authenticated, bucket_id = 'cafe-assets'.
--   (Policy storage tidak bisa ditiru di PGlite; asumsi di atas tidak diuji otomatis.)
--
-- ROLLBACK (jalankan manual bila perlu; menghapus pilihan latar semua kafe):
--   begin;
--   revoke update (background) on public.cafes from authenticated;
--   alter table public.cafes drop constraint if exists cafes_background_valid;
--   alter table public.cafes drop column if exists background;
--   notify pgrst, 'reload schema';
--   commit;
--   -- File gambar latar (cafe-assets/<cafe_id>/background-*) tidak ikut terhapus; hapus lewat Storage bila perlu.
-- =====================================================================

begin;

alter table public.cafes add column if not exists background jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.cafes'::regclass and conname = 'cafes_background_valid') then
    alter table public.cafes add constraint cafes_background_valid
      check (jsonb_typeof(background) = 'object' and pg_column_size(background) < 4096);
  end if;
end;
$$;

-- Owner boleh mengubah kolom ini (policy UPDATE owner dari file 02 sudah ada)
grant update (background) on public.cafes to authenticated;

notify pgrst, 'reload schema';

commit;

-- Verifikasi: 1 baris (kolom ada) dan 1 baris (constraint ada)
select column_name as kolom_terpasang from information_schema.columns
  where table_schema = 'public' and table_name = 'cafes' and column_name = 'background';
select conname as constraint_terpasang from pg_constraint
  where conrelid = 'public.cafes'::regclass and conname = 'cafes_background_valid';
