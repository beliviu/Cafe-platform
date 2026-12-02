-- =====================================================================
-- 22 · ABSENSI STAFF (QR BERPUTAR + SELFIE)
-- ---------------------------------------------------------------------
-- Bergantung pada file 04 (cafe_settings, staff_shifts, is_cafe_member) dan 18 (is_cafe_member terbaru).
--
-- Cara kerja:
--   * Perangkat kafe menampilkan QR berisi kode 8 karakter yang berganti tiap 30 detik
--     (attendance_qr_token). Kode dibuat dari rahasia per kafe yang tidak bisa dibaca siapa pun.
--   * Staff scan QR → selfie → attendance_clock_in / attendance_clock_out. Kode diterima untuk
--     jendela sekarang dan satu sebelumnya (maks ±60 detik), jadi foto QR yang dikirim ke teman cepat basi.
--   * owner_attendance_report menghitung status per shift: tepat waktu / telat / belum datang /
--     tidak hadir / pulang cepat / lupa absen pulang / di luar jadwal.
--   * Selfie di bucket privat attendance-selfies; foto > 60 hari dihapus saat owner membuka
--     halaman Kehadiran (owner_attendance_expired_selfies + owner_attendance_forget_selfies).
--
-- Aditif (tabel/kolom/fungsi baru). Aman dijalankan ulang.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- A. Pengaturan: toleransi telat
-- ---------------------------------------------------------------------
alter table public.cafe_settings
  add column if not exists attendance_grace_minutes smallint not null default 5;
alter table public.cafe_settings drop constraint if exists cafe_settings_attendance_grace_check;
alter table public.cafe_settings add constraint cafe_settings_attendance_grace_check
  check (attendance_grace_minutes between 0 and 60);
grant update (attendance_grace_minutes) on public.cafe_settings to authenticated;

-- ---------------------------------------------------------------------
-- B. Tabel absensi
-- ---------------------------------------------------------------------
create table if not exists public.staff_attendance (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  shift_id uuid references public.staff_shifts (id) on delete set null,
  clock_in_at timestamptz not null default now(),
  clock_out_at timestamptz,
  selfie_in_path text,
  selfie_out_path text,
  created_at timestamptz not null default now(),
  constraint staff_attendance_out_after_in check (clock_out_at is null or clock_out_at > clock_in_at)
);
create index if not exists staff_attendance_cafe_time_idx on public.staff_attendance (cafe_id, clock_in_at);
create index if not exists staff_attendance_user_time_idx on public.staff_attendance (user_id, clock_in_at);
create index if not exists staff_attendance_shift_idx on public.staff_attendance (shift_id);

alter table public.staff_attendance enable row level security;
revoke all on public.staff_attendance from anon, authenticated;
grant select on public.staff_attendance to authenticated;
drop policy if exists "Staff read own attendance, owners read cafe" on public.staff_attendance;
create policy "Staff read own attendance, owners read cafe" on public.staff_attendance for select to authenticated
  using (user_id = (select auth.uid()) or public.is_cafe_member(cafe_id, array['owner']));

-- Rahasia QR per kafe: tidak ada policy & tidak ada grant → hanya fungsi security definer yang bisa membaca.
create table if not exists public.attendance_secrets (
  cafe_id uuid primary key references public.cafes (id) on delete cascade,
  secret text not null default gen_random_uuid()::text
);
alter table public.attendance_secrets enable row level security;
revoke all on public.attendance_secrets from anon, authenticated;

-- ---------------------------------------------------------------------
-- C. Token QR
-- ---------------------------------------------------------------------
create or replace function public._attendance_token(p_cafe_id uuid, p_window bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  insert into public.attendance_secrets (cafe_id) values (p_cafe_id) on conflict (cafe_id) do nothing;
  select s.secret into v_secret from public.attendance_secrets as s where s.cafe_id = p_cafe_id;
  return upper(left(encode(sha256(convert_to(v_secret || ':' || p_window::text, 'UTF8')), 'hex'), 8));
end;
$$;
revoke all on function public._attendance_token(uuid, bigint) from public, anon, authenticated;

-- Perangkat layar absen: hanya perangkat yang dipasangkan owner yang bisa menampilkan QR.
-- Tanpa ini, staff bisa membuka "Layar absen" di HP sendiri dari rumah dan absen tanpa datang.
-- Kunci asli hanya dikembalikan sekali ke perangkat (disimpan di browser perangkat itu); database menyimpan hash-nya.
create table if not exists public.attendance_devices (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  key_hash text not null unique,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index if not exists attendance_devices_cafe_idx on public.attendance_devices (cafe_id);
alter table public.attendance_devices enable row level security;
revoke all on public.attendance_devices from anon, authenticated;
grant select (id, cafe_id, name, created_at, last_seen_at, revoked_at) on public.attendance_devices to authenticated;
drop policy if exists "Owners read attendance devices" on public.attendance_devices;
create policy "Owners read attendance devices" on public.attendance_devices for select to authenticated
  using (public.is_cafe_member(cafe_id, array['owner']));

create or replace function public.owner_attendance_pair_device(p_cafe_id uuid, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_cafe_member(p_cafe_id, array['owner']) then
    raise exception 'Hanya owner kafe ini yang bisa mendaftarkan perangkat absen' using errcode = '42501';
  end if;
  insert into public.attendance_devices (cafe_id, name, key_hash)
  values (p_cafe_id, coalesce(nullif(btrim(p_name), ''), 'Perangkat kafe'), encode(sha256(convert_to(v_key, 'UTF8')), 'hex'));
  return v_key;
end;
$$;
revoke all on function public.owner_attendance_pair_device(uuid, text) from public, anon;
grant execute on function public.owner_attendance_pair_device(uuid, text) to authenticated;

create or replace function public.owner_attendance_revoke_device(p_device_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cafe uuid;
begin
  select d.cafe_id into v_cafe from public.attendance_devices as d where d.id = p_device_id;
  if v_cafe is null or not public.is_cafe_member(v_cafe, array['owner']) then
    raise exception 'Hanya owner kafe ini yang bisa mencabut perangkat absen' using errcode = '42501';
  end if;
  update public.attendance_devices set revoked_at = coalesce(revoked_at, now()) where id = p_device_id;
end;
$$;
revoke all on function public.owner_attendance_revoke_device(uuid) from public, anon;
grant execute on function public.owner_attendance_revoke_device(uuid) to authenticated;

drop function if exists public.attendance_qr_token(uuid);
create or replace function public.attendance_qr_token(p_cafe_id uuid, p_device_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window bigint := floor(extract(epoch from now()) / 30)::bigint;
  v_device uuid;
begin
  if not public.is_cafe_member(p_cafe_id) then
    raise exception 'Hanya staff atau owner kafe ini yang bisa membuka layar absen' using errcode = '42501';
  end if;
  select d.id into v_device from public.attendance_devices as d
  where d.cafe_id = p_cafe_id and d.revoked_at is null
    and d.key_hash = encode(sha256(convert_to(coalesce(p_device_key, ''), 'UTF8')), 'hex');
  if v_device is null then
    raise exception 'Perangkat ini belum didaftarkan owner sebagai layar absen' using errcode = '42501', hint = 'attendance_device_required';
  end if;
  update public.attendance_devices set last_seen_at = now()
  where id = v_device and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');
  return jsonb_build_object(
    'token', public._attendance_token(p_cafe_id, v_window),
    'expires_at', to_timestamp((v_window + 1) * 30),
    'seconds_left', ceil((v_window + 1) * 30 - extract(epoch from now()))::integer
  );
end;
$$;
revoke all on function public.attendance_qr_token(uuid, text) from public, anon;
grant execute on function public.attendance_qr_token(uuid, text) to authenticated;

-- Absen yang masih "terbuka" milik staff di kafe ini: belum pulang, masuk < 16 jam lalu, dan bila terhubung shift,
-- shift itu belum selesai lebih dari 4 jam. Yang lain dianggap lupa absen pulang (tidak memblokir shift berikutnya).
create or replace function public._attendance_open_id(p_user_id uuid, p_cafe_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id from public.staff_attendance as a
  left join public.staff_shifts as s on s.id = a.shift_id
  where a.user_id = p_user_id and a.cafe_id = p_cafe_id and a.clock_out_at is null
    and a.clock_in_at > now() - interval '16 hours'
    and (s.id is null or s.ends_at + interval '4 hours' > now())
  order by a.clock_in_at desc
  limit 1
$$;
revoke all on function public._attendance_open_id(uuid, uuid) from public, anon, authenticated;

create or replace function public.attendance_my_open()
returns setof public.staff_attendance
language sql
stable
security definer
set search_path = ''
as $$
  select a.* from public.staff_attendance as a
  where a.id = public._attendance_open_id(
    (select auth.uid()),
    (select p.cafe_id from public.profiles as p where p.id = (select auth.uid()))
  )
$$;
revoke all on function public.attendance_my_open() from public, anon;
grant execute on function public.attendance_my_open() to authenticated;

-- Pemeriksaan bersama absen masuk/pulang: kembalikan cafe_id staff pemanggil.
create or replace function public._attendance_check(p_token text, p_selfie_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cafe uuid;
  v_window bigint := floor(extract(epoch from now()) / 30)::bigint;
  v_token text := upper(btrim(coalesce(p_token, '')));
  v_fresh boolean;
begin
  select p.cafe_id into v_cafe from public.profiles as p
  where p.id = v_uid and p.role = 'staff' and p.is_active and p.cafe_id is not null;
  if v_cafe is null then
    raise exception 'Hanya staff kafe yang bisa absen' using errcode = '42501';
  end if;
  -- Jendela sekarang + 2 sebelumnya (±60–90 detik): cukup untuk scan, izin kamera, selfie, dan unggah di HP lambat
  if v_token = '' or v_token not in (public._attendance_token(v_cafe, v_window), public._attendance_token(v_cafe, v_window - 1),
                                     public._attendance_token(v_cafe, v_window - 2)) then
    raise exception 'Kode absen salah atau sudah kedaluwarsa. Scan ulang QR di kafe.' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_selfie_path, '')), '') is null then
    raise exception 'Foto selfie wajib' using errcode = '22023';
  end if;
  if left(p_selfie_path, length(v_cafe::text || '/' || v_uid::text || '/')) <> v_cafe::text || '/' || v_uid::text || '/'
     or p_selfie_path like '%..%' then
    raise exception 'Foto selfie tidak valid' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.staff_attendance as a
    where a.user_id = v_uid and (a.selfie_in_path = btrim(p_selfie_path) or a.selfie_out_path = btrim(p_selfie_path))
  ) then
    raise exception 'Foto selfie sudah dipakai. Ambil selfie baru.' using errcode = '22023';
  end if;
  -- Foto harus benar-benar baru diunggah (≤ 10 menit) ke bucket absen. Dilewati bila schema storage tidak ada (uji lokal).
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2 and created_at > now() - interval ''10 minutes'')'
      into v_fresh using 'attendance-selfies', btrim(p_selfie_path);
    if not v_fresh then
      raise exception 'Foto selfie belum terunggah. Ambil selfie lagi.' using errcode = '22023';
    end if;
  end if;
  return v_cafe;
end;
$$;
revoke all on function public._attendance_check(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- D. Absen masuk / pulang
-- ---------------------------------------------------------------------
create or replace function public.attendance_clock_in(p_token text, p_selfie_path text)
returns public.staff_attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cafe uuid := public._attendance_check(p_token, p_selfie_path);
  v_shift uuid;
  v_row public.staff_attendance;
begin
  -- Kunci per staff agar dua ketukan cepat tidak membuat dua baris
  perform 1 from public.profiles where id = v_uid for update;
  if public._attendance_open_id(v_uid, v_cafe) is not null then
    raise exception 'Kamu sudah absen masuk. Absen pulang dulu.' using errcode = '23505';
  end if;

  select s.id into v_shift from public.staff_shifts as s
  where s.cafe_id = v_cafe and s.user_id = v_uid
    and now() between s.starts_at - interval '2 hours' and s.ends_at
  order by abs(extract(epoch from now() - s.starts_at))
  limit 1;

  insert into public.staff_attendance (cafe_id, user_id, shift_id, clock_in_at, selfie_in_path)
  values (v_cafe, v_uid, v_shift, now(), btrim(p_selfie_path))
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.attendance_clock_in(text, text) from public, anon;
grant execute on function public.attendance_clock_in(text, text) to authenticated;

create or replace function public.attendance_clock_out(p_token text, p_selfie_path text)
returns public.staff_attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cafe uuid := public._attendance_check(p_token, p_selfie_path);
  v_row public.staff_attendance;
begin
  update public.staff_attendance as a
  set clock_out_at = now(), selfie_out_path = btrim(p_selfie_path)
  where a.id = public._attendance_open_id(v_uid, v_cafe) and a.clock_out_at is null
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Kamu belum absen masuk.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;
revoke all on function public.attendance_clock_out(text, text) from public, anon;
grant execute on function public.attendance_clock_out(text, text) to authenticated;

-- ---------------------------------------------------------------------
-- E. Laporan kehadiran owner (status per shift)
-- ---------------------------------------------------------------------
-- status: scheduled | not_arrived | absent | on_time | late | unscheduled
-- out_status: early_leave | missed_clock_out | null
-- Telat dihitung dalam menit bulat: telat bila floor(menit sejak mulai) > toleransi.
create or replace function public.owner_attendance_report(p_cafe_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  user_id uuid, full_name text, shift_id uuid, shift_starts_at timestamptz, shift_ends_at timestamptz,
  attendance_id uuid, clock_in_at timestamptz, clock_out_at timestamptz, selfie_in_path text, selfie_out_path text,
  status text, late_minutes integer, out_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_grace integer;
begin
  if not public.is_cafe_member(p_cafe_id, array['owner']) then
    raise exception 'Hanya owner kafe ini yang bisa melihat kehadiran' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'Rentang laporan tidak valid' using errcode = '22023';
  end if;
  if p_to - p_from > interval '62 days' then
    raise exception 'Rentang laporan maksimal 62 hari' using errcode = '22023';
  end if;
  select coalesce(max(cs.attendance_grace_minutes), 5) into v_grace from public.cafe_settings as cs where cs.cafe_id = p_cafe_id;

  return query
  with rows as (
    select s.user_id, s.id as shift_id, s.starts_at, s.ends_at,
           a.id as attendance_id, a.clock_in_at, a.clock_out_at, a.selfie_in_path, a.selfie_out_path
    from public.staff_shifts as s
    -- Beberapa absen dalam satu shift (mis. keluar sebentar lalu masuk lagi) digabung:
    -- masuk = yang pertama, pulang = yang terakhir (kosong bila masih ada yang terbuka).
    left join lateral (
      select (array_agg(x.id order by x.clock_in_at))[1] as id,
             min(x.clock_in_at) as clock_in_at,
             case when bool_or(x.clock_out_at is null) then null else max(x.clock_out_at) end as clock_out_at,
             (array_agg(x.selfie_in_path order by x.clock_in_at))[1] as selfie_in_path,
             (array_agg(x.selfie_out_path order by x.clock_out_at desc nulls last))[1] as selfie_out_path
      from public.staff_attendance as x
      where x.shift_id = s.id and x.user_id = s.user_id
      having count(*) > 0
    ) as a on true
    where s.cafe_id = p_cafe_id and s.starts_at >= p_from and s.starts_at < p_to
    union all
    -- Absen tanpa shift, atau yang shift-nya sudah dipindah ke staff lain
    select a.user_id, null, null, null, a.id, a.clock_in_at, a.clock_out_at, a.selfie_in_path, a.selfie_out_path
    from public.staff_attendance as a
    where a.cafe_id = p_cafe_id and a.clock_in_at >= p_from and a.clock_in_at < p_to
      and (a.shift_id is null or not exists (
        select 1 from public.staff_shifts as s2 where s2.id = a.shift_id and s2.user_id = a.user_id))
  ), graded as (
    select r.*, floor(extract(epoch from r.clock_in_at - r.starts_at) / 60)::integer as minutes_after
    from rows as r
  )
  select g.user_id, p.full_name, g.shift_id, g.starts_at, g.ends_at,
         g.attendance_id, g.clock_in_at, g.clock_out_at, g.selfie_in_path, g.selfie_out_path,
         case
           when g.shift_id is null then 'unscheduled'
           when g.attendance_id is null and now() >= g.ends_at then 'absent'
           when g.attendance_id is null and now() >= g.starts_at + make_interval(mins => v_grace) then 'not_arrived'
           when g.attendance_id is null then 'scheduled'
           when g.minutes_after > v_grace then 'late'
           else 'on_time'
         end,
         case when g.attendance_id is not null and g.shift_id is not null and g.minutes_after > v_grace then g.minutes_after else 0 end,
         case
           when g.attendance_id is null then null
           when g.clock_out_at is not null and g.ends_at is not null and g.clock_out_at < g.ends_at - make_interval(mins => v_grace) then 'early_leave'
           when g.clock_out_at is null and g.ends_at is not null and now() >= g.ends_at + interval '4 hours' then 'missed_clock_out'
           when g.clock_out_at is null and g.ends_at is null and g.clock_in_at < now() - interval '16 hours' then 'missed_clock_out'
           else null
         end
  from graded as g
  left join public.profiles as p on p.id = g.user_id
  order by coalesce(g.starts_at, g.clock_in_at), p.full_name;
end;
$$;
revoke all on function public.owner_attendance_report(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.owner_attendance_report(uuid, timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------------
-- F. Pembersihan selfie > 60 hari (dipanggil halaman Kehadiran owner)
-- ---------------------------------------------------------------------
create or replace function public.owner_attendance_expired_selfies(p_cafe_id uuid)
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_cafe_member(p_cafe_id, array['owner']) then
    raise exception 'Hanya owner kafe ini yang bisa menghapus foto absen' using errcode = '42501';
  end if;
  return query
  select x.path from (
    select a.selfie_in_path as path from public.staff_attendance as a
    where a.cafe_id = p_cafe_id and a.clock_in_at < now() - interval '60 days' and a.selfie_in_path is not null
    union
    select a.selfie_out_path from public.staff_attendance as a
    where a.cafe_id = p_cafe_id and a.clock_in_at < now() - interval '60 days' and a.selfie_out_path is not null
  ) as x
  limit 500;
  -- File yatim: terunggah tapi absennya gagal (kode kedaluwarsa, batal) → tidak tercatat di tabel
  if to_regclass('storage.objects') is not null then
    return query execute
      'select o.name::text from storage.objects as o
       where o.bucket_id = $1 and o.name like $2 and o.created_at < now() - interval ''60 days''
       limit 500'
      using 'attendance-selfies', p_cafe_id::text || '/%';
  end if;
end;
$$;
revoke all on function public.owner_attendance_expired_selfies(uuid) from public, anon;
grant execute on function public.owner_attendance_expired_selfies(uuid) to authenticated;

create or replace function public.owner_attendance_forget_selfies(p_cafe_id uuid, p_paths text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_in integer;
  v_out integer;
begin
  if not public.is_cafe_member(p_cafe_id, array['owner']) then
    raise exception 'Hanya owner kafe ini yang bisa menghapus foto absen' using errcode = '42501';
  end if;
  update public.staff_attendance as a set selfie_in_path = null
  where a.cafe_id = p_cafe_id and a.clock_in_at < now() - interval '60 days' and a.selfie_in_path = any (p_paths);
  get diagnostics v_in = row_count;
  update public.staff_attendance as a set selfie_out_path = null
  where a.cafe_id = p_cafe_id and a.clock_in_at < now() - interval '60 days' and a.selfie_out_path = any (p_paths);
  get diagnostics v_out = row_count;
  return v_in + v_out;
end;
$$;
revoke all on function public.owner_attendance_forget_selfies(uuid, text[]) from public, anon;
grant execute on function public.owner_attendance_forget_selfies(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------------
-- G. Storage selfie (privat, folder = cafe_id/user_id). Dilewati bila schema storage tidak ada.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('attendance-selfies', 'attendance-selfies', false, 2097152, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  execute 'drop policy if exists "Staff upload own attendance selfies" on storage.objects';
  execute $p$create policy "Staff upload own attendance selfies" on storage.objects for insert to authenticated
    with check (bucket_id = 'attendance-selfies' and (storage.foldername(name))[2] = auth.uid()::text
      and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'staff' and p.is_active and p.cafe_id::text = (storage.foldername(name))[1]))$p$;
  execute 'drop policy if exists "Staff read own attendance selfies" on storage.objects';
  execute $p$create policy "Staff read own attendance selfies" on storage.objects for select to authenticated
    using (bucket_id = 'attendance-selfies' and (storage.foldername(name))[2] = auth.uid()::text)$p$;
  execute 'drop policy if exists "Owners read attendance selfies" on storage.objects';
  execute $p$create policy "Owners read attendance selfies" on storage.objects for select to authenticated
    using (bucket_id = 'attendance-selfies' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.is_active and p.cafe_id::text = (storage.foldername(name))[1]))$p$;
  execute 'drop policy if exists "Owners delete attendance selfies" on storage.objects';
  execute $p$create policy "Owners delete attendance selfies" on storage.objects for delete to authenticated
    using (bucket_id = 'attendance-selfies' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner' and p.is_active and p.cafe_id::text = (storage.foldername(name))[1]))$p$;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- Verifikasi: 3 tabel, dan baris "tanpa_rls" TIDAK boleh muncul
select 'table' as kind, table_name as name
from information_schema.tables
where table_schema = 'public' and table_name in ('staff_attendance', 'attendance_secrets', 'attendance_devices')
union all
select 'tanpa_rls', c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
order by 1, 2;
