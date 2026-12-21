import { useEffect, useMemo, useState } from 'react'
import { ArrowRightLeft, Printer, Wallet } from 'lucide-react'
import { useAuth } from '../../auth/useAuth.js'
import { combineOrders, dueOf, groupByTable, isUnpaid } from '../../lib/bill.js'
import { brandOf } from '../../lib/branding.js'
import { cafePaymentMethods, customerLabel, fetchOrderItems, friendlyError } from '../../lib/db.js'
import { formatQueueNumber, formatRupiah } from '../../lib/format.js'
import { useCan } from '../../lib/permissions.js'
import { printReceipt } from '../../lib/printReceipt.js'
import { orderStatusMeta, paymentMethodLabel } from '../../lib/status.js'
import { Button, Dialog, EmptyState, RupiahInput, Select, useToast } from '../ui/index.js'

const SQL_HINT = 'Database belum disiapkan: jalankan supabase/usulan/26-pindah-meja-gabung-tagihan.sql di SQL Editor.'
const errorText = (error) => (error.code === 'PGRST202' ? SQL_HINT : friendlyError(error))

/** Pindah meja dan bayar beberapa pesanan sekaligus. */
export function TableBillDialog({ cafe, orders, onClose, onChanged }) {
  const { supabase } = useAuth()
  const { toast } = useToast()
  const can = useCan()
  const [picked, setPicked] = useState(() => new Set())
  const [tables, setTables] = useState([])
  const [tableId, setTableId] = useState('')
  const [allowed] = useState(() => cafePaymentMethods(cafe).filter((value) => value === 'cash' || can('payment.manual')))
  const methods = allowed.length ? allowed : ['cash']
  const [method, setMethod] = useState(methods[0])
  const [tendered, setTendered] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    supabase.from('cafe_tables').select('id, label, area').eq('cafe_id', cafe.id).eq('is_active', true).order('sort_order').order('label')
      .then(({ data }) => { if (active) setTables(data || []) })
    return () => { active = false }
  }, [cafe.id, supabase])

  const groups = useMemo(() => groupByTable(orders), [orders])
  const selected = groups.flatMap((group) => group.orders).filter((order) => picked.has(order.id))
  const unpaid = selected.filter(isUnpaid)
  const total = unpaid.reduce((sum, order) => sum + dueOf(order), 0)
  const canMerge = selected.length >= 2 && unpaid.length === selected.length

  function toggle(list, on) {
    setError('')
    setPicked((current) => {
      const next = new Set(current)
      list.forEach((order) => (on ? next.add(order.id) : next.delete(order.id)))
      return next
    })
  }

  async function printBill(list, payments = [], status = 'unpaid') {
    const [{ byOrder, error: itemsError }, settings] = await Promise.all([
      fetchOrderItems(supabase, list.map((order) => order.id)),
      supabase.from('cafe_settings').select('*').eq('cafe_id', cafe.id).maybeSingle(),
    ])
    if (itemsError) throw new Error(friendlyError(itemsError))
    const order = { ...combineOrders(list, list.map(formatQueueNumber).join(' + ')), payment_status: status }
    printReceipt({
      order, items: list.flatMap((entry) => byOrder.get(entry.id) || []), payments, cafe, settings: settings.data || {}, brand: brandOf(cafe),
    })
  }

  async function run(key, action) {
    setBusy(key)
    setError('')
    try {
      await action()
    } catch (caught) {
      setError(caught.message)
    }
    setBusy('')
  }

  const move = () => run('move', async () => {
    const { error: failure } = await supabase.rpc('order_move_table', { p_order_ids: selected.map((order) => order.id), p_table_id: tableId })
    if (failure) throw new Error(errorText(failure))
    toast({ tone: 'success', title: `${selected.length} pesanan dipindah ke meja ${tables.find((table) => table.id === tableId)?.label}` })
    setPicked(new Set())
    onChanged()
  })

  const pay = () => run('pay', async () => {
    const cash = method === 'cash' && tendered !== ''
    if (cash && Number(tendered) < total) throw new Error('Uang diterima kurang dari total.')
    const list = unpaid
    const { data, error: failure } = await supabase.rpc('bill_pay', {
      p_order_ids: list.map((order) => order.id), p_method: method, p_expected_total: total, p_tendered: cash ? Number(tendered) : null,
    })
    if (failure) throw new Error(errorText(failure))
    const change = Number(data?.change) || 0
    toast({ tone: 'success', title: `${list.length} pesanan lunas · ${formatRupiah(total)}`, description: change ? `Kembalian ${formatRupiah(change)}` : undefined })
    setPicked(new Set())
    setTendered('')
    onChanged()
    // Pembayaran sudah tersimpan: gagal cetak tidak boleh terlihat seperti gagal bayar.
    try {
      await printBill(list, [{ status: 'paid', method, amount: total, tendered_amount: cash ? Number(tendered) : null, change_amount: change }], 'paid')
    } catch (caught) {
      toast({ tone: 'error', title: 'Lunas, tapi struk gagal dicetak', description: caught.message })
    }
  })

  return (
    <Dialog
      title="Meja & tagihan"
      description="Centang pesanan untuk dipindah meja, atau dua pesanan lebih untuk dibayar sekaligus."
      onClose={busy ? undefined : onClose}
      dismissible={!busy}
      footer={<Button variant="ghost" onClick={onClose} disabled={Boolean(busy)}>Tutup</Button>}
    >
      <div className="bill-groups">
        {!groups.length && <EmptyState compact title="Tidak ada pesanan aktif atau belum dibayar" />}
        {groups.map((group) => (
          <fieldset key={group.label} className="bill-group">
            <legend>
              <label>
                <input type="checkbox" checked={group.orders.every((order) => picked.has(order.id))} onChange={(event) => toggle(group.orders, event.target.checked)} />
                <strong>{group.label ? `Meja ${group.label}` : 'Tanpa meja'}</strong>
              </label>
              {group.due > 0 && <span className="tabular">belum bayar {formatRupiah(group.due)}</span>}
            </legend>
            {group.orders.map((order) => (
              <label key={order.id} className="bill-row">
                <input type="checkbox" checked={picked.has(order.id)} onChange={(event) => toggle([order], event.target.checked)} />
                <span><strong className="tabular">{formatQueueNumber(order)}</strong> {customerLabel(order)}<small>{orderStatusMeta(order.order_status).label}</small></span>
                <span className="tabular">{isUnpaid(order) ? formatRupiah(dueOf(order)) : 'Lunas'}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>

      {selected.length > 0 && (
        <div className="bill-actions">
          <div className="bill-line">
            <Select hideLabel label="Pindah ke meja" value={tableId} onChange={(event) => setTableId(event.target.value)}
              options={[{ value: '', label: tables.length ? 'Pindah ke meja…' : 'Belum ada meja' }, ...tables.map((table) => ({ value: table.id, label: `Meja ${table.label}${table.area ? ` · ${table.area}` : ''}` }))]} />
            <Button variant="secondary" icon={ArrowRightLeft} onClick={move} disabled={!tableId || Boolean(busy)} loading={busy === 'move'}>Pindah</Button>
          </div>
          {canMerge ? (
            <>
              <div className="paid-total"><span>Total {selected.length} pesanan</span><strong className="tabular">{formatRupiah(total)}</strong></div>
              <div className="bill-line">
                <Select hideLabel label="Metode pembayaran" value={method} onChange={(event) => { setMethod(event.target.value); setTendered('') }}
                  options={methods.map((value) => ({ value, label: paymentMethodLabel(value) }))} />
                {method === 'cash' && <RupiahInput hideLabel label="Uang diterima" placeholder="Uang diterima" value={tendered} onChange={setTendered} />}
              </div>
              {method === 'cash' && Number(tendered) > total && <p className="pos-change">Kembalian <strong className="tabular">{formatRupiah(Number(tendered) - total)}</strong></p>}
              <div className="bill-line">
                <Button variant="ghost" icon={Printer} disabled={Boolean(busy)} loading={busy === 'print'} onClick={() => run('print', () => printBill(unpaid))}>Cetak tagihan</Button>
                <Button icon={Wallet} onClick={pay} disabled={Boolean(busy)} loading={busy === 'pay'}>Bayar gabungan</Button>
              </div>
            </>
          ) : (
            <p className="settings-note">Untuk gabung tagihan, pilih minimal 2 pesanan yang belum lunas.</p>
          )}
        </div>
      )}
      {error && <p className="ui-field-error" role="alert">{error}</p>}
    </Dialog>
  )
}
