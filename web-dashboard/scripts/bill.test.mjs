import assert from 'node:assert/strict'
import { combineOrders, groupByTable } from '../src/lib/bill.js'

const order = (id, extra = {}) => ({ id, order_status: 'preparing', payment_status: 'unpaid', total_amount: 10000, paid_amount: 0, subtotal_amount: 10000,
  discount_amount: 0, service_charge_amount: 0, tax_amount: 0, rounding_amount: 0, table_label: '2', ...extra })

const groups = groupByTable([
  order('a'), order('b', { table_label: '10' }), order('c', { table_label: null }),
  order('lunas-selesai', { order_status: 'completed', payment_status: 'paid', paid_amount: 10000 }),
  order('selesai-belum-bayar', { order_status: 'completed' }), order('batal', { order_status: 'cancelled' }),
])
assert.deepEqual(groups.map((g) => [g.label, g.orders.map((o) => o.id), g.due]),
  [['2', ['a', 'selesai-belum-bayar'], 20000], ['10', ['b'], 10000], ['', ['c'], 10000]])

const sum = combineOrders([order('a', { queue_number: 1 }), order('b', { total_amount: 25000, subtotal_amount: 25000, table_label: '3' })], '#1 + #2')
assert.equal(sum.total_amount, 35000)
assert.equal(sum.subtotal_amount, 35000)
assert.equal(sum.table_label, '2, 3')
assert.equal(sum.queue_label, '#1 + #2')
const partial = combineOrders([order('a', { paid_amount: 4000 }), order('b')], 'x')
assert.equal(partial.total_amount, 16000)
assert.equal(partial.subtotal_amount, null)
console.log('bill: ok')
