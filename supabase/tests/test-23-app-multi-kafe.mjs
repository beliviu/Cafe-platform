// Uji file usulan/23: app pelanggan multi-kafe (kode kafe, app_cafe_resolve, pemaksaan pesanan). PGlite — tidak menyentuh live.
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'

const usulan = (name) => fs.readFileSync(new URL(`../usulan/${name}`, import.meta.url), 'utf8')
let passed = 0
const failures = []
const check = (name, ok, detail = '') => { if (ok) passed += 1; else failures.push(`${name} → ${detail}`) }
const J = (value) => JSON.stringify(value)
const db = new PGlite()
const q = async (sql, params = []) => (await db.query(sql, params)).rows
const one = async (sql, params = []) => (await q(sql, params))[0]
async function as(id, aal = 'aal1') {
  await db.exec('reset role')
  await q("select set_config('request.jwt.claim.sub', $1, false)", [id || ''])
  await q("select set_config('request.jwt.claims', $1, false)", [id ? J({ sub: id, aal }) : ''])
  await db.exec(id ? 'set role authenticated' : 'set role anon')
}
const su = async () => { await db.exec('reset role') }
async function fails(name, sql, params, pattern) {
  try {
    await db.query(sql, params)
    failures.push(`${name} → seharusnya gagal`)
  } catch (error) {
    if (pattern && !pattern.test(error.message)) failures.push(`${name} → pesan: ${error.message}`)
    else passed += 1
  }
}
async function works(name, sql, params = []) {
  try {
    const rows = (await db.query(sql, params)).rows
    passed += 1
    return rows
  } catch (error) {
    failures.push(`${name} → ${error.message}`)
    return []
  }
}

// ---------- Skema (file 04–18 dulu, lalu data lama, baru file 23) ----------
await db.exec(fs.readFileSync(new URL('./base-schema.sql', import.meta.url), 'utf8'))
await db.exec("set timezone to 'Asia/Jakarta'; create role service_role nologin bypassrls; grant usage on schema public, auth to service_role;")
await db.exec(`create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant execute on function auth.jwt() to anon, authenticated, service_role;
  grant execute on function auth.uid() to service_role;`)
for (const file of ['04-owner-dashboard.sql', '05-inventori-supplier.sql', '06-pesanan-v2-pos.sql', '07-akuntansi.sql', '08-pelanggan-qr.sql',
  '09-payment-gateway.sql', '10-izin-langganan-keamanan.sql', '12-qris-statis.sql', '13-tamu-qr-meja.sql', '14-platform-admin.sql',
  '15-notifikasi-platform.sql', '16-kesehatan-analitik-tiket.sql', '17-penagihan-otomatis.sql', '18-skala-platform.sql']) await db.exec(usulan(file))

const U = {
  sup: '00000000-0000-0000-0000-0000000000e1',
  ownerA: '00000000-0000-0000-0000-0000000000a1', staffA: '00000000-0000-0000-0000-0000000000a2',
  ownerB: '00000000-0000-0000-0000-0000000000b1', cust: '00000000-0000-0000-0000-0000000000c1',
}
for (const id of Object.values(U)) await q('insert into auth.users (id) values ($1)', [id])
// Dua kafe lama bernama sama — dibuat SEBELUM file 23
const A = (await one("insert into cafes (name) values ('Kopi Senja') returning id")).id
const B = (await one("insert into cafes (name) values ('Kopi Senja') returning id")).id
const C = (await one("insert into cafes (name) values ('!!!') returning id")).id
await q(`insert into profiles (id, cafe_id, full_name, role) values ($1,$2,'Owner A','owner'),($3,$2,'Staff A','staff'),($4,$5,'Owner B','owner'),($6,null,'Rani','customer')`,
  [U.ownerA, A, U.staffA, U.ownerB, B, U.cust])

const result = await db.exec(usulan('23-app-multi-kafe.sql'))
check('verifikasi 3 fungsi', result.at(-1).rows.length === 3, J(result.at(-1).rows))
try { await db.exec(usulan('23-app-multi-kafe.sql')); passed += 1 } catch (error) { failures.push(`dijalankan ulang → ${error.message}`) }

const CODE = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/
const codes = (await q('select id, app_code from cafes where id = any($1::uuid[])', [[A, B, C]]))
const codeOf = (id) => codes.find((row) => row.id === id)?.app_code
check('backfill: dua kafe bernama sama dapat kode unik', codeOf(A) && codeOf(B) && codeOf(A) !== codeOf(B) && CODE.test(codeOf(A)) && CODE.test(codeOf(B)), J(codes))
check('backfill: nama tanpa huruf tetap dapat kode valid', CODE.test(codeOf(C) || ''), J(codeOf(C)))
const fresh = (await one("insert into cafes (name) values ('Kafe Baru') returning id, app_code"))
check('kafe baru otomatis dapat kode', CODE.test(fresh.app_code || ''), J(fresh))
const plans = await q("select code, features from plans where code in ('basic','pro','enterprise')")
check('semua paket punya customer_app', plans.length === 3 && plans.every((plan) => plan.features.includes('customer_app')), J(plans))

// ---------- app_cafe_resolve ----------
const resolve = async (code, id = null) => (await one('select app_cafe_resolve($1, $2) r', [code, id])).r
await as(null)
const okRes = await resolve(codeOf(A))
const ALLOWED = ['id', 'name', 'app_name', 'logo_url', 'tagline', 'brand_color', 'brand_color_2', 'app_code']
check('resolve ok oleh anon', okRes.status === 'ok' && okRes.cafe?.id === A, J(okRes))
check('resolve hanya info publik', Object.keys(okRes.cafe || {}).every((key) => ALLOWED.includes(key)) && !('suspended_at' in okRes.cafe) && !('phone' in okRes.cafe) && !('address' in okRes.cafe), J(Object.keys(okRes.cafe || {})))
check('resolve kode huruf besar + spasi', (await resolve(`  ${codeOf(A).toUpperCase()} `)).status === 'ok')
check('resolve lewat p_cafe_id', (await resolve(null, A)).cafe?.id === A)
check('resolve kode tak ada → not_found', (await resolve('tidak-ada')).status === 'not_found')
check('resolve tanpa argumen → not_found', (await resolve(null, null)).status === 'not_found')

await su()
const unavailable = async (name, mutate, restore) => {
  await su(); await mutate(); await as(null)
  const res = await resolve(codeOf(A))
  check(`unavailable: ${name}`, res.status === 'unavailable' && Object.keys(res.cafe || {}).sort().join() === 'id,name', J(res))
  await su(); await restore()
}
await unavailable('kafe ditangguhkan', () => q('update cafes set suspended_at = now() where id = $1', [A]), () => q('update cafes set suspended_at = null where id = $1', [A]))
await unavailable('langganan dibatalkan', () => q("update cafe_subscriptions set status = 'cancelled' where cafe_id = $1", [A]), () => q("update cafe_subscriptions set status = 'active' where cafe_id = $1", [A]))
await unavailable('trial sudah habis', () => q("update cafe_subscriptions set status = 'trialing', trial_ends_at = now() - interval '1 day' where cafe_id = $1", [A]), () => q("update cafe_subscriptions set status = 'active', trial_ends_at = null where cafe_id = $1", [A]))
const planOfA = (await one('select plan_code from cafe_subscriptions where cafe_id = $1', [A])).plan_code
await unavailable('paket tanpa customer_app', () => q("update plans set features = array_remove(features, 'customer_app') where code = $1", [planOfA]), () => q("update plans set features = array_append(features, 'customer_app') where code = $1", [planOfA]))
await su()
await q('delete from cafe_subscriptions where cafe_id = $1', [A])
await as(null)
check('tanpa data langganan = ok (tidak dibatasi)', (await resolve(codeOf(A))).status === 'ok')
await su()
await q("insert into cafe_subscriptions (cafe_id, plan_code, status) values ($1, $2, 'active')", [A, planOfA])

// ---------- owner_set_app_code ----------
await as(U.ownerA)
const oldCode = codeOf(A)
const saved = (await works('owner mengganti kode', 'select owner_set_app_code($1, $2) c', [A, '  Kopi-Senja-Baru  ']))[0]?.c
check('kode tersimpan dinormalkan', saved === 'kopi-senja-baru', J(saved))
await as(null)
check('kode lama → not_found', (await resolve(oldCode)).status === 'not_found')
check('kode baru → ok', (await resolve('kopi-senja-baru')).status === 'ok')
await as(U.ownerA)
const FORMAT = /3–30 karakter/
for (const bad of ['ab', 'Kopi Senja!', '-abc', 'abc-', 'a'.repeat(31), '']) await fails(`format ditolak: "${bad}"`, 'select owner_set_app_code($1, $2)', [A, bad], FORMAT)
for (const reserved of ['admin', 'MEJA', 'k', 'login']) await fails(`terlarang ditolak: ${reserved}`, 'select owner_set_app_code($1, $2)', [A, reserved], /(3–30 karakter|tidak boleh dipakai)/)
await fails('kode bentrok dengan kafe lain', 'select owner_set_app_code($1, $2)', [A, codeOf(B)], /sudah dipakai kafe lain/)
await as(U.staffA)
await fails('staff tak bisa mengganti kode', 'select owner_set_app_code($1, $2)', [A, 'staff-coba'], /owner/i)
await as(U.ownerB)
await fails('owner kafe lain tak bisa mengganti kode', 'select owner_set_app_code($1, $2)', [A, 'owner-b-coba'], /owner/i)
await as(U.cust)
await fails('pelanggan tak bisa mengganti kode', 'select owner_set_app_code($1, $2)', [A, 'cust-coba'], /owner/i)
await as(null)
await fails('anon tak bisa mengganti kode', 'select owner_set_app_code($1, $2)', [A, 'anon-coba'])

// ---------- Pemaksaan pesanan app ----------
await su()
await works('pesanan app kafe berhak lolos', "insert into orders (cafe_id, total_amount, source) values ($1, 10000, 'app')", [A])
await q("update cafe_subscriptions set status = 'cancelled' where cafe_id = $1", [A])
await fails('pesanan app kafe tak berhak ditolak', "insert into orders (cafe_id, total_amount, source) values ($1, 10000, 'app')", [A], /belum bisa menerima pesanan/)
await works('pesanan pos tetap lolos', "insert into orders (cafe_id, total_amount, source) values ($1, 10000, 'pos')", [A])
await q("update cafe_subscriptions set status = 'active' where cafe_id = $1", [A])

// ---------- Review: dashboard admin paket, masa tenggang, override per kafe, idempoten ----------
await su()
await q("insert into platform_admins (user_id, full_name) values ($1, 'Super')", [U.sup])
const BASIC_LIMITS = '{"staff":3,"tables":10,"products":80}'
const upsertBasic = (features) => `select pa_plan_upsert('basic', 'Basic', 'Kasir', 149000, '${BASIC_LIMITS}'::jsonb, ${features}, true, false, 1)`
await as(U.sup, 'aal2')
await works('pa_plan_upsert menerima customer_app (admin bisa menyimpan paket)', upsertBasic("array['customer_app']"))
await su()
check('customer_app terdaftar sebagai fitur platform', Number((await one("select count(*) c from platform_features where key = 'customer_app'")).c) === 1)
await as(U.sup, 'aal2')
await works('admin bisa mencabut customer_app dari satu paket', upsertBasic('array[]::text[]'))
await su()
await db.exec(usulan('23-app-multi-kafe.sql'))
check('dijalankan ulang TIDAK mengembalikan flag yang dicabut admin', !(await one("select features from plans where code = 'basic'")).features.includes('customer_app'))
await q("update plans set features = array_append(features, 'customer_app') where code = 'basic'")
const codeNow = (await one('select app_code from cafes where id = $1', [A])).app_code
const statusNow = async () => { await as(null); const r = (await resolve(codeNow)).status; await su(); return r }
await q("update cafe_subscriptions set status = 'active', current_period_end = now() - interval '3 days' where cafe_id = $1", [A])
check('periode berakhir 3 hari lalu (masa tenggang 7 hari) → ok', (await statusNow()) === 'ok')
await q("update cafe_subscriptions set current_period_end = now() - interval '10 days' where cafe_id = $1", [A])
check('periode berakhir 10 hari lalu → unavailable', (await statusNow()) === 'unavailable')
await q("update cafe_subscriptions set status = 'past_due', current_period_end = now() - interval '2 days' where cafe_id = $1", [A])
check('past_due dalam masa tenggang → ok', (await statusNow()) === 'ok')
await q("update cafe_subscriptions set status = 'active', current_period_end = null where cafe_id = $1", [A])
await q("insert into cafe_feature_flags (cafe_id, feature, enabled) values ($1, 'customer_app', false)", [A])
check('flag per kafe = mati → unavailable walau paket punya', (await statusNow()) === 'unavailable')
await fails('pesanan app ditolak oleh flag per kafe', "insert into orders (cafe_id, total_amount, source) values ($1, 1000, 'app')", [A], /belum bisa menerima pesanan/)
await q("update cafe_feature_flags set enabled = true where cafe_id = $1 and feature = 'customer_app'", [A])
await q("update plans set features = array_remove(features, 'customer_app') where code = $1", [planOfA])
check('flag per kafe = hidup menang atas paket tanpa customer_app', (await statusNow()) === 'ok')
await q("update plans set features = array_append(features, 'customer_app') where code = $1", [planOfA])
await q('delete from cafe_feature_flags where cafe_id = $1', [A])

console.log(`file 23: ${passed} lulus, ${failures.length} gagal`)
for (const failure of failures) console.log('  ✗ ' + failure)
process.exit(failures.length ? 1 : 0)
