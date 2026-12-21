/*
 * Antrean tiket dapur otomatis: menentukan pesanan app/QR mana yang belum dicetak di PERANGKAT INI.
 * Pesanan kasir (source 'pos') dilewati karena sudah dicetak saat dibuat di halaman Kasir.
 * Tanpa impor browser supaya bisa diuji dengan node.
 */
const MAX_AGE_MS = 60 * 60000
const SCHEDULE_LEAD_MS = 30 * 60000
const KEEP_IDS = 500
const PRINTABLE = ['pending', 'confirmed', 'preparing']

const keyOf = (cafeId) => `dailybrew.kitchen.${cafeId}`

/** since = saat fitur mulai aktif di perangkat ini; pesanan sebelumnya tidak pernah dicetak. */
export function readKitchenState(cafeId, storage, now = Date.now()) {
  try {
    const stored = JSON.parse(storage.getItem(keyOf(cafeId)) || 'null')
    if (stored && Number.isFinite(stored.since) && Array.isArray(stored.printed)) return stored
  } catch { /* data rusak → mulai baru */ }
  const fresh = { since: now - 60000, printed: [] }
  writeKitchenState(cafeId, storage, fresh)
  return fresh
}

function writeKitchenState(cafeId, storage, state) {
  try {
    storage.setItem(keyOf(cafeId), JSON.stringify({ since: state.since, printed: state.printed.slice(-KEEP_IDS) }))
  } catch { /* mode privat */ }
}

export function resetKitchenState(cafeId, storage) {
  try { storage.removeItem(keyOf(cafeId)) } catch { /* mode privat */ }
}

export function eligibleKitchenOrders(orders, state, now = Date.now()) {
  const printed = new Set(state.printed)
  return orders.filter((order) => {
    if (printed.has(order.id) || order.source === 'pos' || !PRINTABLE.includes(order.order_status)) return false
    const created = Date.parse(order.created_at)
    if (created < state.since) return false
    // Pesanan terjadwal dicetak menjelang jam ambil, bukan saat dipesan.
    if (order.scheduled_for) return Date.parse(order.scheduled_for) - now <= SCHEDULE_LEAD_MS
    return now - created <= MAX_AGE_MS
  })
}

/** Cetak semua yang belum tercetak, berurutan. Gagal kirim → berhenti, dicoba lagi siklus berikutnya. */
export async function runKitchenCycle({ cafeId, storage, orders, loadItems, send, now = Date.now() }) {
  const pending = eligibleKitchenOrders(orders, readKitchenState(cafeId, storage, now), now)
  if (!pending.length) return 0
  const items = await loadItems(pending)
  let count = 0
  for (const order of pending) {
    const rows = items.get(order.id) || []
    if (!rows.length) continue
    await send({ order, items: rows })
    const state = readKitchenState(cafeId, storage, now)
    writeKitchenState(cafeId, storage, { ...state, printed: [...state.printed, order.id] })
    count += 1
  }
  return count
}
