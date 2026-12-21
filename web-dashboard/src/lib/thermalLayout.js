/*
 * Tata letak struk & tiket dapur dalam ESC/POS. Murni: menerima model teks yang sudah diformat
 * (lihat printReceipt.js) dan mengembalikan byte siap kirim ke printer thermal.
 */
import { EscposBuilder, columnsForPaper, wrap } from './escpos.js'

/**
 * model: { name, address, header, footer, queue, dateTime, meta, items: [{ qty, name, price, notes }],
 *          lines: [{ label, value, strong }], status }
 * logo: hasil rasterize() atau null.
 */
export function receiptBytes(model, { paperMm = 58, logo = null } = {}) {
  const b = new EscposBuilder(columnsForPaper(paperMm))
  b.align('center')
  if (logo) b.raster(logo).line()
  b.bold(true).size(2).para(model.name, 'center').size(1).bold(false)
  if (model.address) b.para(model.address, 'center')
  if (model.header) b.para(model.header, 'center')
  b.align('left').sep()
  b.row(model.queue, model.dateTime)
  if (model.meta) for (const row of wrap(model.meta, b.width)) b.line(row)
  b.sep()
  for (const item of model.items) {
    b.row(`${item.qty}x ${item.name}`, item.price)
    if (item.notes) for (const row of wrap(item.notes, b.width - 3)) b.line(`  - ${row}`)
  }
  b.sep()
  for (const line of model.lines) {
    if (line.strong) b.bold(true)
    b.row(line.label, line.value)
    if (line.strong) b.bold(false)
  }
  b.sep()
  b.bold(true).para(model.status, 'center').bold(false)
  if (model.footer) b.line().para(model.footer, 'center')
  return b.cut().bytes()
}

/** model: { queue, meta, dateTime, items: [{ qty, name, notes }], notes } */
export function kitchenBytes(model, { paperMm = 58 } = {}) {
  const b = new EscposBuilder(columnsForPaper(paperMm))
  b.align('center').bold(true).size(3).line(model.queue).size(1).bold(false)
  if (model.meta) b.para(model.meta, 'center')
  if (model.dateTime) b.line(model.dateTime)
  b.align('left').sep()
  b.bold(true).size(2)
  for (const item of model.items) {
    for (const [index, row] of wrap(`${item.qty}x ${item.name}`, b.width).entries()) b.line(index ? `   ${row}` : row)
    if (item.notes) {
      b.size(1).bold(false)
      for (const row of wrap(item.notes, b.width - 3)) b.line(`  - ${row}`)
      b.bold(true).size(2)
    }
  }
  b.size(1).bold(false)
  if (model.notes) {
    b.sep().bold(true)
    for (const row of wrap(`Catatan: ${model.notes}`, b.width)) b.line(row)
    b.bold(false)
  }
  return b.cut().bytes()
}

/** Cetak uji sambungan. */
export function testBytes({ paperMm = 58, deviceName = '' } = {}) {
  const b = new EscposBuilder(columnsForPaper(paperMm))
  b.align('center').bold(true).size(2).line('TES CETAK').size(1).bold(false)
  b.line('Printer thermal tersambung').line(deviceName || 'Dailybrew').sep()
  b.align('left').row('Kiri', 'Kanan').row('2x Es Kopi Susu', '36.000')
  b.sep('=').line(`Lebar: ${paperMm} mm (${b.columns} kolom)`).line(new Date().toLocaleString('id-ID'))
  return b.cut().bytes()
}
