/*
 * KHUSUS DEV: klien Supabase tiruan berisi data contoh di memori.
 * Dipakai rute /preview/owner untuk QA visual tanpa login & tanpa menyentuh database.
 * Tidak pernah ikut ke build produksi (dimuat lewat import.meta.env.DEV).
 */
import { createInventoryFixtures, inventoryRpc } from './mockInventory.js'
import { createPosFixtures, posRpc } from './mockPos.js'
import { createFinanceFixtures, financeRpc } from './mockFinance.js'
import { createCustomerFixtures, customerRpc } from './mockCustomer.js'
import { createPaymentFixtures, paymentInvoke, paymentRpc, payLatestIntent } from './mockPayments.js'
import { advisorInvoke, biRpc } from './mockBi.js'
import { createSupportFixtures, supportRpc } from './mockPlatformSupport.js'
import { billingInvoke, billingRpc, createBillingFixtures } from './mockPlatformBilling.js'
import { scaleRpc } from './mockPlatformScale.js'
import { attendanceRpc, mockSelfieDataUrl, seedAttendance } from './mockAttendance.js'

function seeded(seed) {
  let value = seed
  return () => {
    value = (value * 16807) % 2147483647
    return (value - 1) / 2147483646
  }
}

function swatch(color, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${color}"/><circle cx="100" cy="92" r="46" fill="#fffefb" opacity=".85"/><rect x="62" y="130" width="76" height="16" rx="8" fill="#fffefb" opacity=".6"/><text x="100" y="100" text-anchor="middle" font-family="Georgia" font-size="22" fill="${color}">${label}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

/** Pratinjau: tambahkan ?latar=tanpa-kolom untuk meniru database tanpa SQL 24 (kolom cafes.background belum ada). */
export function mockBackgroundColumnMissing() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('latar') === 'tanpa-kolom'
}

export function createFixtures(now = new Date()) {
  const backgroundMissing = mockBackgroundColumnMissing()
  const random = seeded(42)
  const cafeId = 'cafe-1'
  const categories = [
    { id: 'cat-kopi', cafe_id: cafeId, name: 'Kopi Susu', sort_order: 1, created_at: '2026-10-01T00:00:00Z' },
    { id: 'cat-manual', cafe_id: cafeId, name: 'Manual Brew', sort_order: 2, created_at: '2026-10-01T00:00:00Z' },
    { id: 'cat-nonkopi', cafe_id: cafeId, name: 'Non-kopi', sort_order: 3, created_at: '2026-10-01T00:00:00Z' },
    { id: 'cat-pastry', cafe_id: cafeId, name: 'Pastry', sort_order: 4, created_at: '2026-10-01T00:00:00Z' },
    { id: 'cat-kosong', cafe_id: cafeId, name: 'Musiman', sort_order: 5, created_at: '2026-10-01T00:00:00Z' },
  ]
  const productSeed = [
    ['p1', 'cat-kopi', 'Es Kopi Susu Gula Aren', 24000, '#8a6a4f', 'Aren'],
    ['p2', 'cat-kopi', 'Vanilla Latte', 28000, '#b08a63', 'Latte'],
    ['p3', 'cat-kopi', 'Caramel Macchiato', 32000, '#a0703e', 'Macc'],
    ['p4', 'cat-manual', 'V60 Gayo', 30000, '#5e4636', 'V60'],
    ['p5', 'cat-nonkopi', 'Matcha Latte', 30000, '#7f9a63', 'Matcha'],
    ['p6', 'cat-nonkopi', 'Cokelat Panas', 26000, null, ''],
    ['p7', 'cat-pastry', 'Croissant Mentega', 22000, '#d1a660', 'Crois'],
    ['p8', 'cat-pastry', 'Banana Bread', 20000, null, ''],
    ['p9', 'cat-kopi', 'Kopi Susu Rp 1 (uji)', 1, null, ''],
  ]
  const products = productSeed.map(([id, categoryId, name, price, color, label], index) => ({
    id,
    cafe_id: cafeId,
    category_id: categoryId,
    name,
    description: index % 3 === 0 ? 'Espresso, susu segar, dan gula aren cair. Manis pas, cocok untuk siang hari.' : index % 3 === 1 ? 'Lembut dengan aroma vanila.' : null,
    price,
    image_url: color ? swatch(color, label) : null,
    is_available: !['p6', 'p9'].includes(id),
    created_at: new Date(Date.UTC(2026, 9, 1 + index)).toISOString(),
  }))

  const customers = ['Rani Putri', 'Bagas Pratama', 'Sinta Dewi', 'Dimas Arya', '', 'Ayu Lestari', 'Fajar Nugroho']
  const statuses = ['completed', 'completed', 'completed', 'completed', 'completed', 'cancelled']
  const methods = ['qris', 'qris', 'cash', 'cash', 'bank_transfer', 'ewallet']
  const orders = []
  const items = []
  const names = new Map()
  const nowMs = now.getTime()
  let sequence = 0
  for (let dayAgo = 34; dayAgo >= 0; dayAgo -= 1) {
    const count = dayAgo === 0 ? 7 : 2 + Math.floor(random() * 6)
    const perDay = []
    for (let index = 0; index < count; index += 1) {
      const hour = [7, 8, 8, 9, 10, 12, 13, 15, 16, 17, 19, 20][Math.floor(random() * 12)]
      const createdAt = new Date(nowMs - dayAgo * 86400000)
      createdAt.setUTCHours(hour - 7, Math.floor(random() * 60), 0, 0)
      if (createdAt.getTime() > nowMs) createdAt.setTime(nowMs - (count - index) * 7 * 60000)
      perDay.push(createdAt)
    }
    perDay.sort((a, b) => a - b).forEach((createdAt, index) => {
      sequence += 1
      const id = `order-${sequence}`
      let status = statuses[Math.floor(random() * statuses.length)]
      if (dayAgo === 0) status = ['completed', 'ready', 'preparing', 'confirmed', 'pending', 'pending', 'completed'][index] || 'pending'
      const paid = status !== 'cancelled' && (dayAgo > 3 || random() > 0.4) && status === 'completed'
      const lineCount = 1 + Math.floor(random() * 3)
      let total = 0
      for (let line = 0; line < lineCount; line += 1) {
        const product = products[Math.floor(random() * 8)]
        const quantity = 1 + Math.floor(random() * 2)
        total += product.price * quantity
        items.push({
          id: `${id}-item-${line}`,
          order_id: id,
          cafe_id: cafeId,
          product_id: product.id,
          product_name: product.name,
          price: product.price,
          quantity,
          subtotal: product.price * quantity,
          notes: line === 0 && random() > 0.7 ? 'Less sugar, es sedikit' : null,
          created_at: createdAt.toISOString(),
        })
      }
      orders.push({
        id,
        cafe_id: cafeId,
        order_number: String(95449854819529000 + sequence),
        customer_id: `cust-${sequence % 7}`,
        total_amount: total,
        order_status: status,
        payment_status: paid ? 'paid' : 'unpaid',
        payment_method: paid ? methods[Math.floor(random() * methods.length)] : null,
        notes: random() > 0.85 ? 'Tolong dibungkus terpisah ya' : null,
        created_at: createdAt.toISOString(),
        queue_number: index + 1,
        paid_at: paid ? new Date(createdAt.getTime() + 9 * 60000).toISOString() : null,
        cancel_reason: status === 'cancelled' ? 'Menu habis' : null,
        cancelled_at: status === 'cancelled' ? createdAt.toISOString() : null,
      })
      names.set(id, customers[sequence % customers.length])
    })
  }
  orders.push({
    id: 'order-legacy', cafe_id: cafeId, order_number: 'e1c9a5d2-6d4b-4f2e-9c1a-1234567890ab', customer_id: null, total_amount: 1,
    order_status: 'completed', payment_status: 'unpaid', payment_method: null, notes: null,
    created_at: new Date(nowMs - 2 * 86400000).toISOString(), queue_number: null, paid_at: null, cancel_reason: null, cancelled_at: null,
  })

  const events = []
  for (const order of orders.slice(-12)) {
    const base = new Date(order.created_at).getTime()
    events.push({ id: events.length + 1, order_id: order.id, event_type: 'status', from_status: null, to_status: 'pending', note: null, changed_by: null, created_at: order.created_at })
    const flow = ['confirmed', 'preparing', 'ready', 'completed']
    const target = order.order_status === 'cancelled' ? 0 : flow.indexOf(order.order_status) + 1
    flow.slice(0, target).forEach((status, index) => {
      events.push({ id: events.length + 1, order_id: order.id, event_type: 'status', from_status: index ? flow[index - 1] : 'pending', to_status: status, note: null, changed_by: index % 2 ? 'staff-1' : 'owner-1', created_at: new Date(base + (index + 1) * 3 * 60000).toISOString() })
    })
  }

  const inventory = createInventoryFixtures({ cafeId, orders, items, now })
  const pos = createPosFixtures({ cafeId, orders, now })
  const setupMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('finance') === 'setup'
  const { goLive, ...finance } = createFinanceFixtures({ cafeId, now, setup: setupMode })
  const customer = createCustomerFixtures({ cafeId, orders, products, now })
  const payment = createPaymentFixtures({ cafeId, orders, now })

  return {
    cafe: {
      id: cafeId, name: 'Kopi Senja', address: 'Jl. Kaliurang Km 5, Yogyakarta', phone: '0812 3456 7890',
      description: 'Kopi susu gula aren & roti panggang sejak 2019.', opening_hours: null, accepted_payment_methods: ['cash', 'qris'],
      app_name: null, logo_url: null, tagline: null, brand_color: null, brand_color_2: null, app_code: 'kopi-senja',
      ...(backgroundMissing ? {} : { background: {} }),
    },
    // Kolom yang "belum ada" di database tiruan: select/update yang menyebutnya mengembalikan error 42703 seperti Postgres.
    missingColumns: backgroundMissing ? { cafes: ['background'] } : {},
    profile: { id: 'owner-1', full_name: 'Iqlal Iwan', phone: '081200000000', role: 'owner', cafe_id: cafeId },
    tables: {
      categories, products, orders, order_items: items, order_status_events: events,
      payments: orders.filter((order) => order.payment_status === 'paid').map((order) => ({
        id: `pay-${order.id}`, order_id: order.id, method: order.payment_method, payment_method: order.payment_method, status: 'paid',
        payment_status: 'paid', amount: order.total_amount, paid_at: order.paid_at, created_at: order.paid_at,
      })),
      cafes: [],
      profiles: [],
      cafe_settings: [{
        cafe_id: cafeId, timezone: 'Asia/Jakarta', currency: 'IDR', tax_enabled: true, tax_name: 'PB1', tax_rate: 10,
        tax_inclusive: false, service_charge_enabled: false, service_charge_rate: 5, service_charge_taxable: true,
        rounding_unit: 500, order_types: ['dine_in', 'takeaway'], receipt_header: null,
        receipt_footer: 'Terima kasih! Wi-Fi: kopisenja', receipt_show_logo: true, receipt_show_address: true,
        receipt_paper_mm: 58, updated_at: '2026-11-08T00:00:00Z', ...inventory.settings,
        staff_max_discount_pct: 10, print_kitchen_ticket: false, auto_print_receipt: false, accounting_go_live: goLive, ...customer.settings, ...payment.settings,
      }],
      promotional_banners: [
        {
          id: 'banner-1', cafe_id: cafeId, title: 'Ritual pagi, lebih pelan',
          subtitle: 'Es Kopi Susu Gula Aren untuk memulai hari dengan rasa yang akrab.',
          image_path: `${cafeId}/banner-pagi.jpg`, cta_label: 'Lihat menu',
          destination_type: 'product', destination_id: 'p1', destination_path: null,
          starts_at: null, ends_at: null, is_active: true, sort_order: 0,
          created_at: new Date(now.getTime() - 3 * 86400000).toISOString(), updated_at: now.toISOString(),
        },
        {
          id: 'banner-2', cafe_id: cafeId, title: 'Jeda ditemani pastry',
          subtitle: 'Croissant hangat, dibuat untuk menemani kopi sore.',
          image_path: `${cafeId}/banner-sore.jpg`, cta_label: 'Lihat pastry',
          destination_type: 'category', destination_id: 'cat-pastry', destination_path: null,
          starts_at: null, ends_at: null, is_active: true, sort_order: 1,
          created_at: new Date(now.getTime() - 2 * 86400000).toISOString(), updated_at: now.toISOString(),
        },
      ],
      ...finance,
      ...customer.tables,
      ...payment.tables,
      cashier_sessions: pos.cashier_sessions,
      cash_movements: pos.cash_movements,
      refunds: pos.refunds,
      pos_held_orders: pos.pos_held_orders,
      order_item_options: pos.order_item_options,
      stock_reservations: pos.stock_reservations,
      suppliers: inventory.suppliers,
      ingredients: inventory.ingredients,
      ingredient_batches: inventory.ingredient_batches,
      supplier_items: inventory.supplier_items,
      recipe_items: inventory.recipe_items,
      stock_movements: inventory.stock_movements,
      stock_counts: inventory.stock_counts,
      stock_count_lines: inventory.stock_count_lines,
      purchase_orders: inventory.purchase_orders,
      purchase_order_items: inventory.purchase_order_items,
      supplier_payments: inventory.supplier_payments,
      inventory_sync_issues: inventory.inventory_sync_issues,
      document_counters: inventory.document_counters,
      cafe_tables: ['1', '2', '3', '4', 'Teras 1', 'Teras 2'].map((label, index) => ({
        id: `table-${index}`, cafe_id: cafeId, label, area: label.startsWith('Teras') ? 'Teras' : 'Indoor',
        capacity: label.startsWith('Teras') ? 2 : 4, is_active: index !== 5, sort_order: index,
      })),
      staff_shifts: (() => {
        const monday = new Date(Date.now() + 7 * 3600000)
        monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
        const key = monday.toISOString().slice(0, 10)
        const at = (offset, hour) => { const date = new Date(`${key}T${String(hour).padStart(2, '0')}:00:00+07:00`); date.setUTCDate(date.getUTCDate() + offset); return date.toISOString() }
        return [0, 1, 2, 3, 4].flatMap((day) => [
          { id: `shift-a${day}`, cafe_id: cafeId, user_id: 'staff-1', starts_at: at(day, 7), ends_at: at(day, 15), note: day === 0 ? 'Buka toko' : null },
          { id: `shift-b${day}`, cafe_id: cafeId, user_id: 'staff-2', starts_at: at(day, 14), ends_at: at(day, 22), note: null },
        ])
      })(),
      audit_logs: [
        { id: 3, cafe_id: cafeId, actor_id: 'owner-1', action: 'update', entity: 'products', entity_id: 'p1', label: 'Es Kopi Susu Gula Aren', changes: { price: [25000, 28000] }, created_at: new Date(Date.now() - 12 * 60000).toISOString() },
        { id: 2, cafe_id: cafeId, actor_id: 'owner-1', action: 'update', entity: 'cafe_settings', entity_id: cafeId, label: null, changes: { tax_enabled: [false, true], tax_rate: [0, 10] }, created_at: new Date(Date.now() - 3 * 3600000).toISOString() },
        { id: 1, cafe_id: cafeId, actor_id: 'owner-1', action: 'insert', entity: 'staff_account', entity_id: 'staff-2', label: 'Raka Kasir', changes: { email: 'raka@kopisenja.id', job_title: 'Kasir' }, created_at: new Date(Date.now() - 26 * 3600000).toISOString() },
      ],
      product_option_groups: [{ id: 'grp-size', cafe_id: cafeId, product_id: 'p2', name: 'Ukuran', selection_type: 'single', is_required: true, max_select: null, sort_order: 0, created_at: '2026-10-20T00:00:00Z' }],
      product_options: [
        { id: 'opt-reg', cafe_id: cafeId, group_id: 'grp-size', name: 'Regular', price_delta: 0, is_available: true, is_default: true, sort_order: 0, created_at: '2026-10-20T00:00:00Z' },
        { id: 'opt-large', cafe_id: cafeId, group_id: 'grp-size', name: 'Large', price_delta: 6000, is_available: true, is_default: false, sort_order: 1, created_at: '2026-10-20T00:00:00Z' },
      ],
    },
    names,
    customerNames: customer.names,
    team: [
      { id: 'owner-1', full_name: 'Iqlal Iwan', role: 'owner', job_title: 'Pemilik', is_active: true, email: 'iqlal@kopisenja.id', last_sign_in_at: new Date().toISOString(), created_at: '2026-10-01T00:00:00Z' },
      { id: 'staff-1', full_name: 'Nadia Barista', role: 'staff', job_title: 'Barista', is_active: true, email: 'nadia@kopisenja.id', last_sign_in_at: new Date(Date.now() - 2 * 3600000).toISOString(), created_at: '2026-10-03T00:00:00Z' },
      { id: 'staff-2', full_name: 'Raka Pratama', role: 'staff', job_title: 'Kasir', is_active: true, email: 'raka@kopisenja.id', last_sign_in_at: null, created_at: '2026-11-07T00:00:00Z' },
      { id: 'staff-3', full_name: 'Dewi Lestari', role: 'staff', job_title: null, is_active: false, email: 'dewi@kopisenja.id', last_sign_in_at: '2026-10-20T08:00:00Z', created_at: '2026-10-05T00:00:00Z' },
    ],
  }
}

// Nilai bawaan kolom (meniru DEFAULT di database) untuk insert dari UI
const TABLE_DEFAULTS = {
  ingredients: { on_hand: 0, avg_cost: 0, last_purchase_cost: null, updated_at: new Date().toISOString() },
  suppliers: { is_active: true, payment_terms_days: 0 },
  supplier_items: { cafe_id: 'cafe-1', last_purchased_at: null, supplier_sku: null },
}

class Query {
  constructor(store, table) {
    this.store = store
    this.table = table
    this.filters = []
    this.sorts = []
    this.window = null
    this.mode = 'select'
    this.payload = null
    this.single = false
  }
  select(columns) { this.columns = columns; return this }
  eq(column, value) { this.filters.push((row) => column.includes('.') || row[column] === value); return this }
  neq(column, value) { this.filters.push((row) => column.includes('.') || row[column] !== value); return this }
  gte(column, value) { this.filters.push((row) => row[column] >= value); return this }
  gt(column, value) { this.filters.push((row) => row[column] > value); return this }
  lte(column, value) { this.filters.push((row) => row[column] <= value); return this }
  lt(column, value) { this.filters.push((row) => row[column] < value); return this }
  in(column, values) { this.filters.push((row) => values.includes(row[column])); return this }
  is(column, value) { this.filters.push((row) => (row[column] ?? null) === value); return this }
  not(column, operator, value) { this.filters.push((row) => (operator === 'is' ? (row[column] ?? null) !== value : row[column] !== value)); return this }
  or() { return this }
  order(column, { ascending = true } = {}) { this.sorts.push([column, ascending]); return this }
  limit(count) { this.window = [0, count - 1]; return this }
  range(from, to) { this.window = [from, to]; return this }
  maybeSingle() { this.single = true; return this }
  single() { this.single = true; return this }
  update(values) { this.mode = 'update'; this.payload = values; return this }
  insert(values) { this.mode = 'insert'; this.payload = values; return this }
  upsert(values) { this.mode = 'upsert'; this.payload = values; return this }
  delete() { this.mode = 'delete'; return this }

  run() {
    const missing = this.store.__missingColumns?.[this.table]
    if (missing?.length) {
      const used = [...String(this.columns || '').split(',').map((name) => name.trim()), ...Object.keys(this.payload || {})]
      const hit = missing.find((name) => used.includes(name))
      if (hit) return { data: null, error: { code: '42703', message: `column ${this.table}.${hit} does not exist` } }
    }
    const rows = this.store[this.table] || (this.store[this.table] = [])
    if (this.mode === 'insert' || this.mode === 'upsert') {
      const payload = Array.isArray(this.payload) ? this.payload : [this.payload]
      const saved = payload.map((values, index) => {
        const existing = this.mode === 'upsert' && rows.find((row) => row.id === values.id)
        if (existing) return Object.assign(existing, values)
        const row = { id: `${this.table}-${rows.length + index + 1}-${Math.round(performance.now())}`, created_at: new Date().toISOString(), ...(TABLE_DEFAULTS[this.table] || {}), ...values }
        rows.push(row)
        return row
      })
      return { data: this.single ? saved[0] : saved, error: null }
    }
    let matched = rows.filter((row) => this.filters.every((filter) => filter(row)))
    if (this.mode === 'update') {
      matched.forEach((row) => Object.assign(row, this.payload))
      return { data: this.single ? matched[0] || null : matched, error: null }
    }
    if (this.mode === 'delete') {
      this.store[this.table] = rows.filter((row) => !matched.includes(row))
      return { data: this.single ? matched[0] || null : matched, error: null }
    }
    for (const [column, ascending] of [...this.sorts].reverse()) {
      matched = [...matched].sort((a, b) => (a[column] > b[column] ? 1 : a[column] < b[column] ? -1 : 0) * (ascending ? 1 : -1))
    }
    if (this.window) matched = matched.slice(this.window[0], this.window[1] + 1)
    return { data: this.single ? matched[0] || null : matched, error: null }
  }

  then(resolve, reject) {
    return new Promise((done) => window.setTimeout(() => done(this.run()), 120)).then(resolve, reject)
  }
}

export function createMockSupabase(fixtures, { userId = 'owner-1' } = {}) {
  const uploads = new Map()
  const store = fixtures.tables
  Object.defineProperty(store, '__missingColumns', { value: fixtures.missingColumns || {}, enumerable: false, configurable: true })
  store.cafes = [fixtures.cafe]
  store.profiles = [fixtures.profile]
  store.staff_attendance ||= seedAttendance(store.staff_shifts || [], fixtures.cafe.id)
  if (store.cafe_settings[0] && store.cafe_settings[0].attendance_grace_minutes === undefined) store.cafe_settings[0].attendance_grace_minutes = 5
  for (const [index, banner] of (store.promotional_banners || []).entries()) {
    uploads.set(`cafe-banners/${banner.image_path}`, swatch(index ? '#B96843' : '#75543D', index ? 'Sore' : 'Pagi'))
  }
  const listeners = new Set()
  const statusListeners = new Set()
  let extra = 0
  // Kendali QA dari konsol / skrip: tambah pesanan baru, putus/sambung realtime.
  const controls = {
    addOrder(name = 'Customer Baru') {
      extra += 1
      const id = `order-new-${extra}`
      const product = store.products[extra % store.products.length]
      const createdAt = new Date().toISOString()
      const queue = Math.max(0, ...store.orders.filter((order) => order.created_at.slice(0, 10) === createdAt.slice(0, 10)).map((order) => order.queue_number || 0)) + 1
      const order = { id, cafe_id: fixtures.cafe.id, order_number: String(95449854819600000 + extra), customer_id: 'cust-new', total_amount: product.price * 2,
        order_status: 'pending', payment_status: 'unpaid', payment_method: null, notes: extra % 2 ? 'Es dipisah ya kak' : null, created_at: createdAt,
        queue_number: queue, paid_at: null, cancel_reason: null, cancelled_at: null }
      store.orders.push(order)
      store.order_items.push({ id: `${id}-item`, order_id: id, cafe_id: fixtures.cafe.id, product_id: product.id, product_name: product.name, price: product.price, quantity: 2, subtotal: product.price * 2, notes: 'Gula sedikit', created_at: createdAt })
      fixtures.names.set(id, name)
      listeners.forEach((callback) => callback({ eventType: 'INSERT', new: order }))
      return order
    },
    setRealtime(status) { statusListeners.forEach((callback) => callback(status)) },
    // Simulasi webhook gateway: tagihan QRIS menunggu terbaru jadi lunas
    payIntent() { return payLatestIntent(store) },
    isLive: () => listeners.size > 0,
  }
  if (typeof window !== 'undefined') {
    window.__dailybrewMock = controls
    // Untuk skrip QA (dunia terisolasi): document.dispatchEvent(new CustomEvent('dailybrew-mock', { detail: '{"action":"addOrder","args":["Nama"]}' }))
    // StrictMode bisa membuat klien dua kali — teruskan ke semua instance.
    window.__dailybrewMockAll = [...(window.__dailybrewMockAll || []), controls]
    if (!window.__dailybrewMockListener) {
      window.__dailybrewMockListener = (event) => {
        const { action, args = [] } = JSON.parse(event.detail)
        window.__dailybrewMockAll.filter((instance) => action === 'payIntent' || instance.isLive()).forEach((instance) => instance[action]?.(...args))
      }
      document.addEventListener('dailybrew-mock', window.__dailybrewMockListener)
    }
  }
  return {
    from: (table) => new Query(store, table),
    rpc: async (name, args) => {
      if (name === 'staff_order_customer_names') {
        return { data: args.p_order_ids.map((id) => ({ order_id: id, customer_name: fixtures.names.get(id) || '' })), error: null }
      }
      if (name === 'cafe_team_members') return { data: fixtures.team, error: null }
      if (name === 'owner_set_member_title') {
        const member = fixtures.team.find((row) => row.id === args.p_user_id)
        if (member) member.job_title = args.p_job_title?.trim() || null
        return { data: null, error: null }
      }
      if (name === 'staff_mark_order_paid') {
        const order = store.orders.find((row) => row.id === args.p_order_id)
        Object.assign(order, { payment_status: 'paid', payment_method: args.p_method, paid_at: new Date().toISOString(), paid_amount: order.total_amount })
        return { data: order, error: null }
      }
      if (name === 'staff_cancel_order') {
        const order = store.orders.find((row) => row.id === args.p_order_id)
        Object.assign(order, { order_status: 'cancelled', cancel_reason: args.p_reason, cancelled_at: new Date().toISOString() })
        return { data: order, error: null }
      }
      if (name === 'staff_set_product_availability') {
        const product = store.products.find((row) => row.id === args.p_product_id)
        product.is_available = args.p_is_available
        return { data: product, error: null }
      }
      const posResult = posRpc(store, name, args, userId)
      if (posResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 150))
        return posResult
      }
      const paymentResult = paymentRpc(store, name)
      if (paymentResult) return paymentResult
      const customerResult = customerRpc(store, name, args, fixtures.customerNames)
      if (customerResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 150))
        return customerResult
      }
      const financeResult = financeRpc(store, name, args)
      if (financeResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 150))
        return financeResult
      }
      const biResult = biRpc(store, name, args)
      if (biResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 200))
        return biResult
      }
      const inventoryResult = inventoryRpc(store, name, args)
      if (inventoryResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 150))
        return inventoryResult
      }
      fixtures.support ||= createSupportFixtures(fixtures.cafe.id)
      const supportResult = supportRpc(fixtures.support, name, args)
      if (supportResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 150))
        return supportResult
      }
      fixtures.billing ||= createBillingFixtures(fixtures.cafe.id)
      const billingResult = billingRpc(fixtures.billing, name, args)
      if (billingResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 150))
        return billingResult
      }
      if (name === 'app_cafe_resolve') return { data: { status: 'ok', cafe: { id: fixtures.cafe.id, name: fixtures.cafe.name, app_code: fixtures.cafe.app_code } }, error: null }
      if (name === 'owner_set_app_code') {
        const code = String(args.p_code || '').trim().toLowerCase()
        if (code === 'bentrok') return { data: null, error: { message: 'Kode ini sudah dipakai kafe lain', code: '23505' } }
        fixtures.cafe.app_code = code
        return { data: code, error: null }
      }
      const attendanceResult = attendanceRpc(store, fixtures.team, name, args, userId)
      if (attendanceResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 200))
        return attendanceResult
      }
      const scaleResult = scaleRpc(fixtures, name, args)
      if (scaleResult) return scaleResult
      return { data: null, error: { message: `RPC ${name} tidak ada di mock` } }
    },
    storage: {
      // Simpan file sebagai blob URL agar pratinjau bisa menampilkan gambar yang baru diunggah.
      from: (bucket) => ({
        upload: async (path, file) => { uploads.set(`${bucket}/${path}`, URL.createObjectURL(file)); return { error: null } },
        remove: async (paths = []) => { paths.forEach((path) => uploads.delete(`${bucket}/${path}`)); return { error: null } },
        createSignedUrl: async (path) => ({ data: { signedUrl: uploads.get(`${bucket}/${path}`) || (bucket === 'attendance-selfies' ? mockSelfieDataUrl(path) : null) || `data:text/plain;charset=utf-8,${encodeURIComponent(`Nota tiruan: ${path}`)}` }, error: null }),
        getPublicUrl: (path) => ({ data: { publicUrl: uploads.get(`${bucket}/${path}`) || `https://example.invalid/storage/v1/object/public/${bucket}/${path}` } }),
      }),
    },
    auth: { signOut: async () => ({ error: null }) },
    // Edge Function staff-admin tiruan
    functions: {
      invoke: async (_name, { body }) => {
        await new Promise((resolve) => window.setTimeout(resolve, 300))
        if (_name === 'payments') return paymentInvoke(store, body, userId)
        if (_name === 'subscription-billing') return billingInvoke(body)
        if (_name === 'self-signup') {
          if (String(body.email || '').startsWith('gagal')) return { data: { error: 'Nomor WhatsApp tidak valid', field: 'whatsapp' }, error: null }
          return { data: { ok: true, pending: false, message: 'Pendaftaran diterima. Cek email untuk verifikasi, lalu masuk ke dashboard.' }, error: null }
        }
        if (_name === 'advisor') {
          await new Promise((resolve) => window.setTimeout(resolve, 900))
          return advisorInvoke(store, body)
        }
        if (body.action === 'create') {
          fixtures.team.push({ id: `staff-${fixtures.team.length + 1}`, full_name: body.full_name, role: 'staff', job_title: body.job_title || null, is_active: true, email: body.email, last_sign_in_at: null, created_at: new Date().toISOString() })
        }
        if (body.action === 'deactivate' || body.action === 'reactivate') {
          const member = fixtures.team.find((row) => row.id === body.user_id)
          if (member) member.is_active = body.action === 'reactivate'
        }
        return { data: { ok: true }, error: null }
      },
    },
    channel: () => {
      const own = { listeners: [], statuses: [] }
      return {
        on(_event, _filter, callback) { own.listeners.push(callback); listeners.add(callback); return this },
        subscribe(callback) {
          if (callback) {
            own.statuses.push(callback)
            statusListeners.add(callback)
            window.setTimeout(() => callback('SUBSCRIBED'), 300)
          }
          this.own = own
          return this
        },
      }
    },
    removeChannel: (channel) => {
      channel?.own?.listeners.forEach((callback) => listeners.delete(callback))
      channel?.own?.statuses.forEach((callback) => statusListeners.delete(callback))
    },
  }
}
