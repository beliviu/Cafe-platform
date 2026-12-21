import { useEffect, useSyncExternalStore } from 'react'
import { customerLabel, fetchCustomerNames, fetchOrderItems, orderColumns } from '../../lib/db.js'
import { formatQueueNumber } from '../../lib/format.js'
import { runKitchenCycle } from '../../lib/kitchenQueue.js'
import { sendKitchenTicket } from '../../lib/printReceipt.js'
import { loadStaffPrefs } from '../../lib/staffPrefs.js'
import { getThermalSnapshot, subscribeThermal, thermalConfigured } from '../../lib/thermalPrinter.js'
import { useToast } from '../ui/index.js'

const POLL_MS = 20000

/**
 * Mencetak tiket dapur otomatis untuk pesanan app/QR, di halaman staff mana pun.
 * Hanya jalan bila perangkat ini tersambung ke printer thermal (tanpa dialog browser).
 */
export function KitchenAutoPrinter({ supabase, cafe, features }) {
  const { toast } = useToast()
  const { configured, enabled } = useSyncExternalStore(subscribeThermal, getThermalSnapshot)

  useEffect(() => {
    if (!configured || !enabled) return undefined
    let active = true
    let running = false
    let again = false
    let lastError = ''

    async function cycle() {
      if (!thermalConfigured() || loadStaffPrefs().autoKitchen === false) return
      const { data: settings } = await supabase.from('cafe_settings').select('*').eq('cafe_id', cafe.id).maybeSingle()
      if (settings?.print_kitchen_ticket === false) return
      const { data, error } = await supabase
        .from('orders')
        .select(orderColumns(features))
        .eq('cafe_id', cafe.id)
        .in('order_status', ['pending', 'confirmed', 'preparing'])
        .order('created_at', { ascending: true })
        .limit(200)
      if (error || !active) return
      await runKitchenCycle({
        cafeId: cafe.id,
        storage: window.localStorage,
        orders: data,
        loadItems: async (orders) => (await fetchOrderItems(supabase, orders.map((order) => order.id))).byOrder,
        send: async ({ order, items }) => {
          const { names } = await fetchCustomerNames(supabase, [order.id])
          const named = { ...order, customer_name: names.get(order.id) || '' }
          try {
            await sendKitchenTicket({ order: named, items, settings })
          } catch (caught) {
            throw new Error(`${formatQueueNumber(order)} · ${customerLabel(named)}: ${caught.message}`, { cause: caught })
          }
        },
      })
      lastError = ''
    }

    // Satu siklus pada satu waktu (juga antar-tab) supaya tiket tidak dobel.
    async function tick() {
      if (running) { again = true; return }
      running = true
      try {
        if (navigator.locks) await navigator.locks.request('dailybrew-kitchen', cycle)
        else await cycle()
      } catch (error) {
        if (active && error.message !== lastError) {
          lastError = error.message
          toast({ tone: 'error', title: 'Tiket dapur gagal dicetak', description: `${error.message} Dicoba lagi otomatis.`, duration: 8000 })
        }
      }
      running = false
      if (again && active) { again = false; tick() }
    }

    tick()
    const poll = window.setInterval(tick, POLL_MS)
    const channel = supabase
      .channel(`kitchen-printer-${cafe.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `cafe_id=eq.${cafe.id}` }, tick)
      .subscribe()
    return () => {
      active = false
      window.clearInterval(poll)
      supabase.removeChannel(channel)
    }
  }, [cafe.id, configured, enabled, features, supabase, toast])

  return null
}
