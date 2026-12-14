-- =====================================================================
-- 25 · BERSIH-BERSIH: indeks kembar + policy categories dobel (audit 2026-12-14, B3 + B4)
-- Disetujui owner 14 Des 2026. Dijalankan Claude lewat Supabase CLI setelah cek read-only:
--   * indeks yang dihapus identik dengan yang tersisa (order_items_order_idx; unique accounts_cafe_id_code_key)
--   * policy pengganti ada: "Owners manage categories" (is_cafe_member owner, ALL) dan
--     "Public can view categories" (SELECT true, anon+authenticated); 3/3 owner aktif → tak ada yang kehilangan akses
-- Cadangan katalog sebelum ini: C:/Users/ASUS/cafe-backups/2026-12-14/catalog.json
--
-- ROLLBACK:
--   create index idx_order_items_order on public.order_items (order_id);
--   create index accounts_cafe_idx on public.accounts (cafe_id, code);
--   create policy "Public read categories" on public.categories for select to public using (true);
--   create policy "Owners can manage categories in their cafe" on public.categories for all to authenticated
--     using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.cafe_id = categories.cafe_id))
--     with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.cafe_id = categories.cafe_id));
-- =====================================================================
begin;
drop index if exists public.idx_order_items_order;
drop index if exists public.accounts_cafe_idx;
drop policy if exists "Owners can manage categories in their cafe" on public.categories;
drop policy if exists "Public read categories" on public.categories;
commit;

select indexname as indeks_tersisa from pg_indexes
 where schemaname='public' and indexname in ('idx_order_items_order','order_items_order_idx','accounts_cafe_idx','accounts_cafe_id_code_key')
union all
select 'policy: '||policyname from pg_policies where schemaname='public' and tablename='categories';
