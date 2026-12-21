/*
 * Gabung tagihan: pengelompokan per meja dan penjumlahan beberapa pesanan menjadi satu struk.
 * Tanpa impor browser supaya bisa diuji dengan node.
 */
const SUM_FIELDS = ['subtotal_amount', 'discount_amount', 'service_charge_amount', 'tax_amount', 'rounding_amount', 'total_amount', 'paid_amount']
const ACTIVE = ['pending', 'confirmed', 'preparing', 'ready']

export const dueOf = (order) => Math.max(Number(order.total_amount) - Number(order.paid_amount || 0), 0)
export const isUnpaid = (order) => order.order_status !== 'cancelled' && !['paid', 'refunded'].includes(order.payment_status) && dueOf(order) > 0

/** Pesanan yang masih perlu diurus (aktif atau belum lunas), dikelompokkan per meja; "tanpa meja" di akhir. */
export function groupByTable(orders) {
  const groups = new Map()
  for (const order of orders) {
    if (order.order_status === 'cancelled' || (!ACTIVE.includes(order.order_status) && !isUnpaid(order))) continue
    const label = order.table_label || ''
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(order)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (!a) - (!b) || a.localeCompare(b, 'id', { numeric: true }))
    .map(([label, list]) => ({ label, orders: list, due: list.filter(isUnpaid).reduce((sum, order) => sum + dueOf(order), 0) }))
}

/** Beberapa pesanan → satu "pesanan" untuk struk gabungan. */
export function combineOrders(orders, queueLabel) {
  const [first] = orders
  const labels = [...new Set(orders.map((order) => order.table_label).filter(Boolean))]
  const combined = { ...first, queue_label: queueLabel, table_label: labels.join(', '), discount_reason: '', created_at: new Date().toISOString() }
  for (const field of SUM_FIELDS) {
    // Pesanan lama tanpa rincian harga → rincian disembunyikan, hanya total.
    combined[field] = orders.some((order) => order[field] === null || order[field] === undefined)
      ? null
      : orders.reduce((sum, order) => sum + Number(order[field]), 0)
  }
  combined.total_amount = orders.reduce((sum, order) => sum + dueOf(order), 0)
  // Ada yang sudah dibayar sebagian → rincian tidak cocok lagi dengan sisa tagihan.
  if (orders.some((order) => Number(order.paid_amount) > 0)) combined.subtotal_amount = null
  return combined
}
