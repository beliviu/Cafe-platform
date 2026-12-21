import assert from 'node:assert/strict'
import { eligibleKitchenOrders, readKitchenState, resetKitchenState, runKitchenCycle } from '../src/lib/kitchenQueue.js'

const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) } }
const NOW = Date.parse('2026-12-22T10:00:00Z')
const at = (minutes) => new Date(NOW + minutes * 60000).toISOString()
const order = (id, extra = {}) => ({ id, order_status: 'pending', created_at: at(0), source: 'app', ...extra })
const ids = (list) => list.map((o) => o.id)
const state = { since: NOW - 10 * 60000, printed: ['done'] }

assert.deepEqual(ids(eligibleKitchenOrders([
  order('new'),
  order('confirmed', { order_status: 'confirmed' }),
  order('done'),
  order('pos', { source: 'pos' }),
  order('cancelled', { order_status: 'cancelled' }),
  order('before-enable', { created_at: at(-30) }),
  order('later', { scheduled_for: at(180) }),
  order('soon', { scheduled_for: at(20), created_at: at(-5) }),
], state, NOW)), ['new', 'confirmed', 'soon'])
assert.deepEqual(ids(eligibleKitchenOrders([order('stale', { created_at: at(-90) })], { since: 0, printed: [] }, NOW)), [], 'pesanan basi tidak dicetak')

// Siklus: cetak sekali, gagal → dicoba lagi
const storage = memory()
readKitchenState('c1', storage, NOW - 60000)
const sent = []
let fail = true
const run = () => runKitchenCycle({
  cafeId: 'c1', storage, now: NOW, orders: [order('a'), order('b')],
  loadItems: async (list) => new Map(list.map((o) => [o.id, [{ quantity: 1, product_name: 'Kopi' }]])),
  send: async ({ order: o }) => { if (fail && o.id === 'b') throw new Error('printer mati'); sent.push(o.id) },
})
await assert.rejects(run(), /printer mati/)
fail = false
await run()
await run()
assert.deepEqual(sent, ['a', 'b'])

// Item belum ada → jangan ditandai tercetak
await runKitchenCycle({ cafeId: 'c1', storage, now: NOW, orders: [order('kosong')], loadItems: async () => new Map(), send: async () => { throw new Error('tidak boleh') } })
assert.ok(!readKitchenState('c1', storage, NOW).printed.includes('kosong'))

resetKitchenState('c1', storage)
assert.equal(readKitchenState('c1', storage, NOW + 5).printed.length, 0)
console.log('kitchen-queue: ok')
