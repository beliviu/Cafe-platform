-- 26. Pindah meja & gabung tagihan (hanya MENAMBAH dua fungsi; aman dijalankan ulang).
-- Butuh file 06 (POS) dan 08 (meja). Jalankan seluruh isi file di Supabase SQL Editor.
--
-- order_move_table : pindahkan pesanan yang belum selesai/belum lunas ke meja lain (satu kafe).
-- bill_pay         : bayar beberapa pesanan sekaligus, atomik (semua lunas atau tidak sama sekali).
--                    Pesanan tidak dilebur, jadi stok, dapur, dan jurnal tetap per pesanan.

begin;

create or replace function public.order_move_table(p_order_ids uuid[], p_table_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table public.cafe_tables%rowtype;
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Login diperlukan' using errcode = '28000';
  end if;
  select * into v_table from public.cafe_tables t where t.id = p_table_id;
  if not found or not public.is_cafe_member(v_table.cafe_id) then
    raise exception 'Meja tidak ditemukan' using errcode = 'P0002';
  end if;
  if not v_table.is_active then
    raise exception 'Meja % sedang tidak dipakai', v_table.label using errcode = '22023';
  end if;
  if p_order_ids is null or cardinality(p_order_ids) not between 1 and 20 then
    raise exception 'Pilih 1–20 pesanan' using errcode = '22023';
  end if;

  update public.orders o
  set table_id = v_table.id, table_label = v_table.label, order_type = 'dine_in', updated_at = now()
  where o.id = any (p_order_ids) and o.cafe_id = v_table.cafe_id and o.order_status <> 'cancelled'
    and (o.order_status <> 'completed' or o.payment_status not in ('paid', 'refunded'));
  get diagnostics v_count = row_count;
  if v_count <> (select count(distinct x) from unnest(p_order_ids) x) then
    raise exception 'Ada pesanan yang sudah selesai, batal, atau bukan milik kafe ini. Muat ulang lalu coba lagi.' using errcode = '22023';
  end if;
  return v_count;
end;
$$;
revoke all on function public.order_move_table(uuid[], uuid) from public, anon;
grant execute on function public.order_move_table(uuid[], uuid) to authenticated;

-- p_expected_total = total yang dilihat kasir; beda dengan database → ditolak (tidak ada salah tagih).
-- p_tendered = uang tunai yang diterima (hanya untuk cash); kembalian dicatat pada pembayaran terakhir.
create or replace function public.bill_pay(p_order_ids uuid[], p_method text, p_expected_total numeric, p_tendered numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_ids uuid[];
  v_cafe uuid;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2) := 0;
  v_due numeric(12, 2);
  v_pay jsonb;
  v_index integer := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'Login diperlukan' using errcode = '28000';
  end if;
  select array_agg(x order by x) into v_ids from (select distinct unnest(p_order_ids) x) s;
  if v_ids is null or cardinality(v_ids) not between 2 and 20 then
    raise exception 'Gabung tagihan butuh 2–20 pesanan' using errcode = '22023';
  end if;

  -- kunci dalam urutan id supaya dua kasir tidak saling tunggu
  for v_order in select * from public.orders o where o.id = any (v_ids) order by o.id for update loop
    v_index := v_index + 1;
    if not public.is_cafe_member(v_order.cafe_id) or (v_cafe is not null and v_order.cafe_id <> v_cafe) then
      raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002';
    end if;
    v_cafe := v_order.cafe_id;
    if v_order.order_status = 'cancelled' or v_order.payment_status in ('paid', 'refunded') then
      raise exception 'Ada pesanan yang sudah lunas atau batal. Muat ulang lalu coba lagi.' using errcode = '22023';
    end if;
    v_total := v_total + (v_order.total_amount - v_order.paid_amount);
  end loop;
  if v_index <> cardinality(v_ids) then
    raise exception 'Pesanan tidak ditemukan' using errcode = 'P0002';
  end if;
  if p_expected_total is null or abs(v_total - p_expected_total) > 0.5 then
    raise exception 'Total tagihan berubah menjadi %. Muat ulang lalu bayar lagi.', to_char(v_total, 'FM999G999G990') using errcode = '22023';
  end if;
  if p_tendered is not null then
    if p_method is distinct from 'cash' then
      raise exception 'Uang diterima hanya untuk tunai' using errcode = '22023';
    end if;
    if p_tendered < v_total then
      raise exception 'Uang diterima kurang dari nominal tunai' using errcode = '22023';
    end if;
    v_change := p_tendered - v_total;
  end if;

  v_index := 0;
  for v_order in select * from public.orders o where o.id = any (v_ids) order by o.id loop
    v_index := v_index + 1;
    v_due := v_order.total_amount - v_order.paid_amount;
    if v_due <= 0 then
      raise exception 'Ada pesanan tanpa sisa tagihan' using errcode = '22023';
    end if;
    v_pay := jsonb_build_object('method', p_method, 'amount', v_due);
    if p_method = 'cash' and p_tendered is not null then
      v_pay := v_pay || jsonb_build_object('tendered', case when v_index = cardinality(v_ids) then v_due + v_change else v_due end);
    end if;
    -- semua aturan kasir (metode diterima, sesi tunai, izin, jurnal) sama dengan bayar biasa
    perform public.pos_apply_payments(v_order.id, jsonb_build_array(v_pay), true);
  end loop;

  return jsonb_build_object('total', v_total, 'change', v_change, 'count', v_index);
end;
$$;
revoke all on function public.bill_pay(uuid[], text, numeric, numeric) from public, anon;
grant execute on function public.bill_pay(uuid[], text, numeric, numeric) to authenticated;

notify pgrst, 'reload schema';

commit;
