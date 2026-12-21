/*
 * Cetak struk dari daftar pesanan (Papan Staff & Riwayat) tanpa membuka halaman lain.
 * Memuat item, pembayaran, dan pengaturan struk seperlunya, lalu memakai printReceipt.
 * Hanya membaca data — tidak menulis apa pun.
 */
import { brandOf } from './branding.js'
import { friendlyError } from './db.js'
import { printReceipt } from './printReceipt.js'

/** Mengembalikan { ok, warning? }. Pengaturan struk gagal dibaca → tetap cetak dengan bawaan + warning. */
export async function printOrderReceipt({ supabase, cafe, features, order }) {
  try {
    const [itemsResult, paymentsResult, settingsResult] = await Promise.all([
      order.items?.length
        ? Promise.resolve({ data: order.items, error: null })
        : supabase.from('order_items').select('id, product_name, price, quantity, subtotal, notes').eq('order_id', order.id).order('created_at', { ascending: true }),
      supabase.from('payments').select(`id, method, payment_method, status, payment_status, amount, paid_at, created_at${features?.pos ? ', reference, tendered_amount, change_amount, refund_id, recorded_by' : ''}`).eq('order_id', order.id).order('created_at', { ascending: true }),
      supabase.from('cafe_settings').select('*').eq('cafe_id', cafe.id).maybeSingle(),
    ])
    if (itemsResult.error) return { ok: false, error: friendlyError(itemsResult.error) }
    const items = itemsResult.data || []
    if (!items.length) return { ok: false, error: 'Pesanan ini belum punya item.' }
    printReceipt({
      order,
      items,
      payments: paymentsResult.error ? [] : paymentsResult.data || [],
      cafe,
      settings: settingsResult.error ? {} : settingsResult.data || {},
      brand: brandOf(cafe),
    })
    return { ok: true, warning: settingsResult.error ? 'Pengaturan struk tidak terbaca, memakai tampilan bawaan.' : '' }
  } catch (error) {
    return { ok: false, error: friendlyError(error) }
  }
}
