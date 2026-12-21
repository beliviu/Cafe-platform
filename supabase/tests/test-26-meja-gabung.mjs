// Uji usulan/26: pindah meja & bayar gabungan. PGlite, tidak menyentuh database live.
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'

const ROOT = new URL('../usulan/', import.meta.url)
const usulan = (name) => fs.readFileSync(new URL(name, ROOT), 'utf8')
const db = new PGlite()
let passed = 0
const failures = []
const check = (name, ok, detail = '') => { if (ok) passed += 1; else failures.push(`${name}${detail !== '' ? ` → ${detail}` : ''}`) }
const su = () => db.exec('reset role')
async function as(userId) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ''])
  await db.exec(userId ? 'set role authenticated' : 'set role anon')
}
const q = async (sql, params = []) => (await db.query(sql, params)).rows
const one = async (sql, params = []) => (await q(sql, params))[0]
async function fails(name, sql, params, pattern) {
  try {
    await db.query(sql, params)
    failures.push(`${name} → seharusnya gagal`)
  } catch (error) {
    if (pattern && !pattern.test(error.message)) failures.push(`${name} → pesan: ${error.message}`)
    else passed += 1
  }
}
const num = Number
const J = (value) => JSON.stringify(value)

// ---------- Skema live + 04 + 05; pesanan lama dibuat sebelum 06 ----------
await db.exec(fs.readFileSync(new URL('./base-schema.sql', import.meta.url), 'utf8'))
await db.exec('create role service_role nologin bypassrls; grant usage on schema public, auth to service_role;')
await db.exec("set timezone to 'Asia/Jakarta'") // current_date di tes = tanggal WIB (sama dengan kode)
await db.exec(usulan('04-owner-dashboard.sql'))
await db.exec(usulan('05-inventori-supplier.sql'))

const U = {
  owner: '00000000-0000-0000-0000-00000000000a', staff: '00000000-0000-0000-0000-00000000005a',
  staff2: '00000000-0000-0000-0000-00000000005b', ownerB: '00000000-0000-0000-0000-00000000000b',
  customer: '00000000-0000-0000-0000-0000000000cc', customer2: '00000000-0000-0000-0000-0000000000cd',
}
for (const id of Object.values(U)) await db.query('insert into auth.users (id) values ($1)', [id])
const cafe = (await one("insert into cafes (name, accepted_payment_methods) values ('Kopi A', array['cash','qris','bank_transfer']) returning id")).id
const cafeB = (await one("insert into cafes (name) values ('Kopi B') returning id")).id
await db.query(`insert into profiles (id, cafe_id, full_name, role) values
  ($1,$2,'Owner','owner'),($3,$2,'Staff','staff'),($4,$2,'Staff Dua','staff'),($5,$6,'Owner B','owner'),($7,null,'Cust','customer'),($8,null,'Cust2','customer')`,
[U.owner, cafe, U.staff, U.staff2, U.ownerB, cafeB, U.customer, U.customer2])
const latte = (await one("insert into products (cafe_id, name, price) values ($1,'Latte',28000) returning id", [cafe])).id
const croissant = (await one("insert into products (cafe_id, name, price) values ($1,'Croissant',22000) returning id", [cafe])).id
const tehB = (await one("insert into products (cafe_id, name, price) values ($1,'Teh B',15000) returning id", [cafeB])).id

for (const file of ['06-pesanan-v2-pos.sql', '07-akuntansi.sql', '08-pelanggan-qr.sql', '09-payment-gateway.sql', '10-izin-langganan-keamanan.sql']) await db.exec(usulan(file))
await db.exec(usulan('26-pindah-meja-gabung-tagihan.sql'))
await db.exec(usulan('26-pindah-meja-gabung-tagihan.sql'))

await su()
const table = async (c, label, active = true) => (await one('insert into cafe_tables (cafe_id, label, is_active) values ($1,$2,$3) returning id', [c, label, active])).id
const t1 = await table(cafe, '1'), t2 = await table(cafe, '2'), tOff = await table(cafe, '9', false), tB = await table(cafeB, '1')
const place = async (items) => {
  await as(U.customer)
  const id = (await one('select create_order($1, $2::jsonb, $3, null) id', [cafe, J(items), 'cash'])).id
  await su()
  return id
}
const row = async (id) => { await su(); return one('select * from orders where id = $1', [id]) }
const a = await place([{ product_id: latte, quantity: 1 }])
const b = await place([{ product_id: croissant, quantity: 2 }])
const total = num((await row(a)).total_amount) + num((await row(b)).total_amount)

// ---------- Pindah meja ----------
await as(U.staff)
check('pindah 2 pesanan', (await one('select order_move_table($1::uuid[], $2) n', [[a, b], t2])).n === 2)
const moved = await row(a)
check('meja & tipe tersimpan', moved.table_id === t2 && moved.table_label === '2' && moved.order_type === 'dine_in')
await as(U.staff)
await fails('meja nonaktif', 'select order_move_table($1::uuid[], $2)', [[a], tOff], /tidak dipakai/)
await fails('meja kafe lain', 'select order_move_table($1::uuid[], $2)', [[a], tB], /tidak ditemukan/)
await as(U.ownerB)
await fails('kafe lain tidak bisa pindah', 'select order_move_table($1::uuid[], $2)', [[a], t1], /tidak ditemukan/)
await as(U.customer)
await fails('customer ditolak', 'select order_move_table($1::uuid[], $2)', [[a], t1], /tidak ditemukan/)

// ---------- Gabung tagihan ----------
await as(U.staff)
await fails('satu pesanan', 'select bill_pay($1::uuid[], $2, $3)', [[a, a], 'qris', total], /2–20/)
await fails('total beda', 'select bill_pay($1::uuid[], $2, $3)', [[a, b], 'qris', total - 1000], /berubah/)
await fails('tunai tanpa sesi', 'select bill_pay($1::uuid[], $2, $3, $4)', [[a, b], 'cash', total, total], /sesi kasir/)
await fails('metode tidak diterima', 'select bill_pay($1::uuid[], $2, $3)', [[a, b], 'ewallet', total], /tidak diterima/)
check('gagal → tidak ada yang lunas', (await row(a)).payment_status !== 'paid' && (await row(b)).payment_status !== 'paid')
await as(U.ownerB)
await fails('kafe lain tidak bisa bayar', 'select bill_pay($1::uuid[], $2, $3)', [[a, b], 'qris', total], /tidak ditemukan/)
await as(U.staff)
await db.query('select cashier_open($1, $2, null)', [cafe, 100000])
const result = (await one('select bill_pay($1::uuid[], $2, $3, $4) r', [[a, b], 'cash', total, total + 5000])).r
check('total & kembalian', num(result.total) === total && num(result.change) === 5000, J(result))
for (const id of [a, b]) check('lunas', (await row(id)).payment_status === 'paid')
await su()
const pays = await one('select sum(amount) amount, sum(change_amount) change, sum(tendered_amount) tendered from payments where order_id = any($1::uuid[])', [[a, b]])
check('pembayaran tercatat tepat', num(pays.amount) === total && num(pays.change) === 5000 && num(pays.tendered) === total + 5000, J(pays))
await as(U.staff)
await fails('bayar dua kali ditolak', 'select bill_pay($1::uuid[], $2, $3)', [[a, b], 'qris', total], /sudah lunas/)

await su()
if (failures.length) { console.error(`GAGAL ${failures.length}:\n- ${failures.join('\n- ')}`); process.exit(1) }
console.log(`test-26: ${passed} lulus`)
