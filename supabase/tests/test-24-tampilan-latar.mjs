// Uji file usulan/24: cafes.background (latar & glass per kafe). PGlite — tidak menyentuh live.
// Storage (bucket cafe-assets) tidak bisa ditiru di PGlite; asumsinya ada di header file 24.
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'

const usulan = (name) => fs.readFileSync(new URL(`../usulan/${name}`, import.meta.url), 'utf8')
let passed = 0
const failures = []
const check = (name, ok, detail = '') => { if (ok) passed += 1; else failures.push(`${name} → ${detail}`) }
const J = (value) => JSON.stringify(value)
const same = (a, b) => J(Object.entries(a).sort()) === J(Object.entries(b).sort()) // jsonb mengurutkan ulang kunci
const db = new PGlite()
const q = async (sql, params = []) => (await db.query(sql, params)).rows
const one = async (sql, params = []) => (await q(sql, params))[0]
async function as(id) {
  await db.exec('reset role')
  await q("select set_config('request.jwt.claim.sub', $1, false)", [id || ''])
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
const setBg = (cafeId, value) => q('update cafes set background = $2::jsonb where id = $1 returning id', [cafeId, J(value)])

// ---------- Skema live (base) + hak update per kolom & policy owner seperti file 02/03/04 ----------
await db.exec(fs.readFileSync(new URL('./base-schema.sql', import.meta.url), 'utf8'))
await db.exec(`
  revoke insert, update, delete, truncate on public.cafes from anon, authenticated;
  grant update (name, description, address, phone, opening_hours, accepted_payment_methods) on public.cafes to authenticated;
  grant update (app_name, logo_url, tagline, brand_color) on public.cafes to authenticated;
  create policy "Owners can update their cafe" on public.cafes for update to authenticated
    using (public.is_cafe_member(id, array['owner'])) with check (public.is_cafe_member(id, array['owner']));
`)

const U = {
  ownerA: '00000000-0000-0000-0000-0000000000a1', staffA: '00000000-0000-0000-0000-0000000000a2',
  ownerB: '00000000-0000-0000-0000-0000000000b1', cust: '00000000-0000-0000-0000-0000000000c1',
}
for (const id of Object.values(U)) await q('insert into auth.users (id) values ($1)', [id])
const A = (await one("insert into cafes (name) values ('Kopi A') returning id")).id
const B = (await one("insert into cafes (name) values ('Kopi B') returning id")).id
await q(`insert into profiles (id, cafe_id, full_name, role) values ($1,$2,'Owner A','owner'),($3,$2,'Staff A','staff'),($4,$5,'Owner B','owner'),($6,null,'Rani','customer')`,
  [U.ownerA, A, U.staffA, U.ownerB, B, U.cust])

// ---------- Sebelum file 24: kolom belum ada (web memakai fallback lokal) ----------
await as(U.ownerA)
await fails('sebelum 24: select background gagal (probe web = false)', 'select background from cafes limit 1', [], /background/)
await su()

// ---------- Jalankan file 24 ----------
const result = await db.exec(usulan('24-tampilan-latar.sql'))
check('verifikasi kolom: 1 baris', result.at(-2).rows.length === 1, J(result.at(-2).rows))
check('verifikasi constraint: 1 baris', result.at(-1).rows.length === 1, J(result.at(-1).rows))
try { await db.exec(usulan('24-tampilan-latar.sql')); passed += 1 } catch (error) { failures.push(`dijalankan ulang → ${error.message}`) }
const constraints = await q("select conname from pg_constraint where conrelid = 'public.cafes'::regclass and conname = 'cafes_background_valid'")
check('constraint tidak dobel setelah dijalankan ulang', constraints.length === 1, J(constraints))
const col = await one("select data_type, is_nullable, column_default from information_schema.columns where table_name = 'cafes' and column_name = 'background'")
check('kolom jsonb not null default {}', col?.data_type === 'jsonb' && col.is_nullable === 'NO' && /'\{\}'/.test(col.column_default || ''), J(col))
const old = await q('select background from cafes where id = any($1::uuid[])', [[A, B]])
check('kafe lama terisi {} (data lain tidak berubah)', old.length === 2 && old.every((row) => J(row.background) === '{}'), J(old))

// ---------- Siapa boleh menulis ----------
const IMAGE = { type: 'image', color: '#4F86C6', color2: '#1F2A44', angle: 135, image_path: `${A}/background-1.jpg`, overlay: 0.4, blur: 8, luma: 0.62, glass: true }
await as(U.ownerA)
check('owner mengubah latar kafenya', (await setBg(A, IMAGE)).length === 1)
await su()
check('nilai tersimpan utuh (image_path snake_case)', same((await one('select background from cafes where id = $1', [A])).background, IMAGE))

await as(U.staffA)
check('staff tidak bisa mengubah (0 baris)', (await setBg(A, { type: 'solid', color: '#112233' })).length === 0)
await as(U.ownerB)
check('owner kafe lain tidak bisa mengubah (0 baris)', (await setBg(A, { type: 'solid', color: '#112233' })).length === 0)
await as(U.cust)
check('customer tidak bisa mengubah (0 baris)', (await setBg(A, { type: 'solid', color: '#112233' })).length === 0)
await as(null)
await fails('anon tidak bisa mengubah', 'update cafes set background = $2::jsonb where id = $1', [A, J({ type: 'auto' })], /permission denied/)
await su()
check('latar tidak berubah oleh penolakan di atas', same((await one('select background from cafes where id = $1', [A])).background, IMAGE))

// Baca publik (sama seperti logo_url)
await as(null)
check('anon boleh membaca latar (publik)', same((await one('select background from cafes where id = $1', [A])).background, IMAGE))
await as(U.staffA)
check('staff boleh membaca latar', (await one('select background from cafes where id = $1', [A])).background.glass === true)

// ---------- Batas isi ----------
await as(U.ownerA)
const big = { type: 'image', pad: 'x'.repeat(5000) }
await fails('jsonb > 4 KB ditolak', 'update cafes set background = $2::jsonb where id = $1', [A, J(big)], /cafes_background_valid/)
const nearLimit = { type: 'auto', pad: 'x'.repeat(3500) }
check('jsonb < 4 KB diterima', (await setBg(A, nearLimit)).length === 1)
for (const [label, value] of [['array', [1, 2]], ['string', 'merah'], ['angka', 5]]) {
  await fails(`bukan objek ditolak: ${label}`, 'update cafes set background = $2::jsonb where id = $1', [A, J(value)], /cafes_background_valid/)
}
await fails('null ditolak (not null)', 'update cafes set background = null where id = $1', [A], /null value/)
check('objek kosong diterima (kembali ke otomatis)', (await setBg(A, {})).length === 1)
await fails('owner tetap tidak bisa mengubah kolom di luar grant (id)', 'update cafes set id = gen_random_uuid() where id = $1', [A], /permission denied/)
await su()

// ---------- Grant kolom memang wajib & file idempoten memulihkannya ----------
await db.exec('revoke update (background) on public.cafes from authenticated')
await as(U.ownerA)
await fails('tanpa grant kolom, owner ditolak', 'update cafes set background = $2::jsonb where id = $1', [A, J({ type: 'auto' })], /permission denied/)
await su()
await db.exec(usulan('24-tampilan-latar.sql'))
await as(U.ownerA)
check('menjalankan ulang file memulihkan grant', (await setBg(A, { type: 'auto', glass: true })).length === 1)
await su()

// ---------- Rollback di komentar file berfungsi ----------
const sql = usulan('24-tampilan-latar.sql')
const rollback = sql.split('\n').filter((line) => /^--   (begin;|revoke |alter |notify |commit;)/.test(line)).map((line) => line.replace(/^--   /, '')).join('\n')
check('snippet rollback ditemukan', /drop column/.test(rollback) && /drop constraint/.test(rollback), rollback)
await db.exec(rollback)
const gone = await q("select 1 from information_schema.columns where table_name = 'cafes' and column_name = 'background'")
check('rollback menghapus kolom', gone.length === 0)
check('rollback tidak mengubah data lain', (await one('select name from cafes where id = $1', [A])).name === 'Kopi A')
await db.exec(usulan('24-tampilan-latar.sql'))
const back = await q('select background from cafes where id = $1', [A])
check('file bisa dijalankan lagi setelah rollback', back.length === 1 && J(back[0].background) === '{}', J(back))

console.log(`file 24: ${passed} lulus, ${failures.length} gagal`)
for (const failure of failures) console.log('  ✗ ' + failure)
process.exit(failures.length ? 1 : 0)
