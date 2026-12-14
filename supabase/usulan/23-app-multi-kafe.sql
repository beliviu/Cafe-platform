-- =====================================================================
-- 23 · APP PELANGGAN MULTI-KAFE (satu app, kafe dipilih lewat kode / link / QR)
-- ---------------------------------------------------------------------
-- Bergantung pada file 10 (cafe_subscriptions, plans, is_cafe_member) dan 14 (cafes.suspended_at, cafe_plan,
-- pa_plan_upsert). Bila file 18 sudah dijalankan, flag per kafe (cafe_flag) ikut dihormati.
--
--   * cafes.app_code: kode pendek unik per kafe (huruf kecil, angka, minus; 3–30). Kafe lama diisi
--     otomatis dari namanya; kafe baru terisi otomatis lewat trigger. Owner bisa mengubahnya.
--   * Flag paket 'customer_app' ditambahkan ke SEMUA paket pada jalan pertama (bisa dicabut per paket dari
--     dashboard admin; menjalankan ulang file ini tidak mengembalikannya). Terdaftar juga sebagai fitur platform.
--   * app_cafe_resolve(kode atau id): bisa dipanggil tanpa login; hanya mengembalikan info publik
--     (nama, logo, warna, tagline). Status: ok | unavailable | not_found.
--   * Pesanan dari app (source = 'app') ditolak untuk kafe yang tidak berhak (langganan tidak aktif / lewat masa
--     tenggang / paket tanpa customer_app / flag mati). Kafe yang ditangguhkan tetap ditangani orders_block_suspended (file 14).
--
-- Aditif (kolom/fungsi/trigger baru; pa_plan_upsert didefinisikan ulang hanya untuk menambah modul customer_app).
-- Aman dijalankan ulang. App lama tanpa file ini tetap jalan.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- A. Kode kafe
-- ---------------------------------------------------------------------
alter table public.cafes add column if not exists app_code text;
alter table public.cafes drop constraint if exists cafes_app_code_format;
alter table public.cafes add constraint cafes_app_code_format
  check (app_code is null or app_code ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$');
create unique index if not exists cafes_app_code_key on public.cafes (lower(app_code));

create or replace function public._app_code_reserved(p_code text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(coalesce(p_code, '')) = any (array['admin', 'api', 'app', 'meja', 'k', 'login', 'daftar', 'www', 'dailybrew',
    'pilih-kafe', 'status', 'bantuan', 'support', 'null', 'undefined'])
$$;

-- Slug dari nama; bentrok/terlarang → akhiran -2, -3, ...
create or replace function public._app_code_make(p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text := trim(both '-' from regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g'));
  v_candidate text;
  v_n integer := 1;
begin
  v_base := trim(both '-' from left(v_base, 24));
  if char_length(v_base) < 3 then
    v_base := 'kafe';
  end if;
  v_candidate := v_base;
  while public._app_code_reserved(v_candidate)
        or exists (select 1 from public.cafes c where lower(c.app_code) = v_candidate) loop
    v_n := v_n + 1;
    v_candidate := v_base || '-' || v_n::text;
  end loop;
  return v_candidate;
end;
$$;
revoke all on function public._app_code_make(text) from public, anon, authenticated;

-- Kafe lama: isi berurutan (kode sebelumnya sudah terlihat oleh yang berikutnya)
do $$
declare
  v_row record;
begin
  for v_row in select c.id, c.name from public.cafes c where c.app_code is null order by c.created_at, c.id loop
    update public.cafes set app_code = public._app_code_make(v_row.name) where id = v_row.id;
  end loop;
end;
$$;

create or replace function public.cafes_set_app_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.app_code is null then
    new.app_code := public._app_code_make(new.name);
  end if;
  return new;
end;
$$;
revoke all on function public.cafes_set_app_code() from public, anon, authenticated;
drop trigger if exists cafes_set_app_code on public.cafes;
create trigger cafes_set_app_code before insert on public.cafes for each row execute function public.cafes_set_app_code();

-- ---------------------------------------------------------------------
-- B. Flag paket 'customer_app' + fitur platform + dashboard admin paket
-- ---------------------------------------------------------------------
-- Hanya pada jalan pertama (bila belum ada paket yang memilikinya): menjalankan ulang tidak mengembalikan flag yang dicabut admin.
update public.plans set features = array_append(features, 'customer_app')
where not ('customer_app' = any (features)) and not exists (select 1 from public.plans p2 where 'customer_app' = any (p2.features));

-- Terdaftar sebagai fitur platform (file 18) agar bisa diatur per kafe lewat flag
do $$
begin
  if to_regclass('public.platform_features') is not null then
    insert into public.platform_features (key, label, description, kind)
    values ('customer_app', 'App pelanggan', 'Pelanggan memesan lewat aplikasi pelanggan (kode, tautan, QR meja)', 'module')
    on conflict (key) do nothing;
  end if;
end;
$$;

-- pa_plan_upsert (file 14) menolak modul yang tidak dikenal: tambahkan customer_app ke daftar. Isi lain sama persis dengan file 14.
create or replace function public.pa_plan_upsert(
  p_code text, p_name text, p_description text, p_price_monthly numeric, p_limits jsonb, p_features text[],
  p_is_public boolean default true, p_is_archived boolean default false, p_sort_order integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := lower(trim(coalesce(p_code, '')));
  v_name text := nullif(left(trim(coalesce(p_name, '')), 60), '');
  v_features text[];
  v_before jsonb;
  v_after jsonb;
begin
  perform public.pa_require();
  if v_code !~ '^[a-z0-9_-]{2,30}$' then
    raise exception 'Kode paket 2–30 karakter: huruf kecil, angka, - atau _' using errcode = 'P0001';
  end if;
  if v_name is null then
    raise exception 'Nama paket wajib diisi' using errcode = 'P0001';
  end if;
  if p_price_monthly is not null and p_price_monthly < 0 then
    raise exception 'Harga tidak boleh negatif' using errcode = 'P0001';
  end if;
  if p_limits is null or jsonb_typeof(p_limits) <> 'object' then
    raise exception 'Batas paket tidak valid' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_each(p_limits) e
    where e.key not in ('staff', 'tables', 'products') or jsonb_typeof(e.value) <> 'number'
       or (e.value #>> '{}')::numeric < 1 or (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)
  ) then
    raise exception 'Batas hanya staff/tables/products berupa bilangan bulat ≥ 1 (kosong = tanpa batas)' using errcode = 'P0001';
  end if;
  v_features := array(select distinct f from unnest(coalesce(p_features, '{}')) f order by f);
  if exists (select 1 from unnest(v_features) f where f not in ('inventory', 'finance', 'loyalty', 'qr_ordering', 'payment_gateway', 'ai_advisor', 'customer_app')) then
    raise exception 'Modul tidak dikenal' using errcode = 'P0001';
  end if;
  if v_code = 'basic' and coalesce(p_is_archived, false) then
    raise exception 'Paket basic dipakai sebagai paket cadangan dan tidak bisa diarsipkan' using errcode = 'P0001';
  end if;

  select to_jsonb(p) into v_before from public.plans p where p.code = v_code for update;
  insert into public.plans (code, name, description, price_monthly, limits, features, is_public, is_archived, sort_order)
  values (v_code, v_name, nullif(left(trim(coalesce(p_description, '')), 200), ''), p_price_monthly, p_limits, v_features,
          coalesce(p_is_public, true), coalesce(p_is_archived, false),
          coalesce(p_sort_order, (select coalesce(max(sort_order), 0) + 1 from public.plans)))
  on conflict (code) do update
  set name = excluded.name, description = excluded.description, price_monthly = excluded.price_monthly,
      limits = excluded.limits, features = excluded.features, is_public = excluded.is_public,
      is_archived = excluded.is_archived, sort_order = coalesce(p_sort_order, public.plans.sort_order)
  returning to_jsonb(plans.*) into v_after;
  perform public.pa_log(case when v_before is null then 'plan.create' else 'plan.update' end, null, 'plan', v_code, v_before, v_after);
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------
-- C. Apakah kafe boleh dipakai lewat app? (internal)
-- ---------------------------------------------------------------------
create or replace function public._cafe_app_available(p_cafe_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_flag boolean;
begin
  if not exists (select 1 from public.cafes c where c.id = p_cafe_id and c.suspended_at is null) then
    return false;
  end if;
  if not exists (select 1 from public.cafe_subscriptions s where s.cafe_id = p_cafe_id) then
    return true; -- tanpa data langganan = tidak dibatasi
  end if;
  -- Flag per kafe (file 18) menang atas paket, sama seperti cafe_has_feature
  if to_regprocedure('public.cafe_flag(uuid, text)') is not null then
    execute 'select public.cafe_flag($1, $2)' into v_flag using p_cafe_id, 'customer_app';
    if v_flag is not null then
      return v_flag;
    end if;
  end if;
  -- Aturan sama dengan cafe_plan (file 14): aktif/past_due sampai akhir periode + 7 hari, trial sampai trial_ends_at
  return exists (
    select 1 from public.cafe_subscriptions s join public.plans p on p.code = s.plan_code
    where s.cafe_id = p_cafe_id
      and ((s.status in ('active', 'past_due') and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()))
           or (s.status = 'trialing' and (s.trial_ends_at is null or s.trial_ends_at > now())))
      and 'customer_app' = any (p.features)
  );
end;
$$;
revoke all on function public._cafe_app_available(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- D. Membuka kafe dari kode / id (tanpa login)
-- ---------------------------------------------------------------------
create or replace function public.app_cafe_resolve(p_code text default null, p_cafe_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cafe public.cafes;
  v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if p_cafe_id is not null then
    select * into v_cafe from public.cafes where id = p_cafe_id;
  elsif v_code <> '' then
    select * into v_cafe from public.cafes where lower(app_code) = v_code;
  end if;
  if v_cafe.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not public._cafe_app_available(v_cafe.id) then
    return jsonb_build_object('status', 'unavailable', 'cafe', jsonb_build_object('id', v_cafe.id, 'name', v_cafe.name));
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'cafe', jsonb_build_object('id', v_cafe.id, 'name', v_cafe.name) || (
      select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
      from jsonb_each(to_jsonb(v_cafe)) as e
      where e.key in ('app_name', 'logo_url', 'tagline', 'brand_color', 'brand_color_2', 'app_code')
    )
  );
end;
$$;
revoke all on function public.app_cafe_resolve(text, uuid) from public;
grant execute on function public.app_cafe_resolve(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- E. Owner mengganti kode kafe
-- ---------------------------------------------------------------------
create or replace function public.owner_set_app_code(p_cafe_id uuid, p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if not public.is_cafe_member(p_cafe_id, array['owner']) then
    raise exception 'Hanya owner kafe ini yang bisa mengubah kode kafe' using errcode = '42501';
  end if;
  if v_code !~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$' then
    raise exception 'Kode kafe 3–30 karakter: huruf kecil, angka, dan tanda minus' using errcode = '22023';
  end if;
  if public._app_code_reserved(v_code) then
    raise exception 'Kode ini tidak boleh dipakai' using errcode = '22023';
  end if;
  if exists (select 1 from public.cafes c where lower(c.app_code) = v_code and c.id <> p_cafe_id) then
    raise exception 'Kode ini sudah dipakai kafe lain' using errcode = '23505';
  end if;
  begin
    update public.cafes set app_code = v_code where id = p_cafe_id;
  exception when unique_violation then
    raise exception 'Kode ini sudah dipakai kafe lain' using errcode = '23505';
  end;
  return v_code;
end;
$$;
revoke all on function public.owner_set_app_code(uuid, text) from public, anon;
grant execute on function public.owner_set_app_code(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- F. Pesanan dari app ditolak untuk kafe yang tidak berhak
-- ---------------------------------------------------------------------
create or replace function public.orders_block_no_app()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source = 'app'
     and not exists (select 1 from public.cafes c where c.id = new.cafe_id and c.suspended_at is not null) -- ditangani orders_block_suspended
     and not public._cafe_app_available(new.cafe_id) then
    raise exception 'Kafe ini belum bisa menerima pesanan dari aplikasi.' using errcode = 'P0001', hint = 'app_unavailable';
  end if;
  return new;
end;
$$;
revoke all on function public.orders_block_no_app() from public, anon, authenticated;
drop trigger if exists orders_block_no_app on public.orders;
create trigger orders_block_no_app before insert on public.orders for each row execute function public.orders_block_no_app();

notify pgrst, 'reload schema';

commit;

-- Verifikasi: 3 baris
select proname as fungsi_terpasang from pg_proc where proname in ('app_cafe_resolve', 'owner_set_app_code', '_cafe_app_available') order by 1;
