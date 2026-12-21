/*
 * Kirim byte ESC/POS langsung ke printer thermal dari browser (tanpa dialog cetak).
 * Tiga jalur — semuanya hanya di Chrome/Edge, lewat HTTPS atau localhost:
 *   serial → Web Serial: printer Bluetooth klasik yang sudah di-pair (muncul sebagai port COM) atau USB-serial.
 *   usb    → WebUSB: printer USB (di Windows butuh driver WinUSB; di Android/ChromeOS/Linux langsung bisa).
 *   ble    → Web Bluetooth: printer BLE (umumnya yang murah 58 mm).
 * Printer melekat pada perangkat kasir, jadi pilihan disimpan di localStorage perangkat ini, bukan di database.
 */

const PREF_KEY = 'dailybrew.thermal.v1'
const BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', '0000ff00-0000-1000-8000-00805f9b34fb', '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '38eb4a80-c570-11e3-9507-0002a5d5c51b',
]
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

export const THERMAL_KIND_LABEL = { serial: 'Serial / Bluetooth klasik', usb: 'USB', ble: 'Bluetooth BLE' }

export function thermalSupport() {
  if (typeof navigator === 'undefined') return { serial: false, usb: false, ble: false }
  return { serial: Boolean(navigator.serial), usb: Boolean(navigator.usb), ble: Boolean(navigator.bluetooth) }
}

/* ---------- Preferensi perangkat ---------- */

function readPref() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREF_KEY) || 'null')
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch { return null }
}
function writePref(pref) {
  try {
    if (pref) localStorage.setItem(PREF_KEY, JSON.stringify(pref))
    else localStorage.removeItem(PREF_KEY)
  } catch { /* penyimpanan penuh/dimatikan: abaikan, sambungan tetap jalan sesi ini */ }
}

/* ---------- State bersama (dipakai useSyncExternalStore) ---------- */

let connection = null // { kind, name, write(bytes), close() }
let snapshot = buildSnapshot('off')
const listeners = new Set()

function buildSnapshot(status, error = '') {
  const pref = readPref()
  return Object.freeze({
    status, error, kind: connection?.kind ?? pref?.kind ?? null, name: connection?.name ?? pref?.name ?? '',
    configured: Boolean(pref?.kind), enabled: pref?.enabled !== false && Boolean(pref?.kind),
  })
}
function publish(status, error = '') {
  snapshot = buildSnapshot(status, error)
  for (const listener of listeners) listener()
}
export const getThermalSnapshot = () => snapshot
export function subscribeThermal(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Apakah cetak harus dicoba lewat printer thermal (sudah dipasang di perangkat ini & tidak dimatikan)? */
export const thermalConfigured = () => snapshot.configured && snapshot.enabled

export function setThermalEnabled(enabled) {
  const pref = readPref()
  if (!pref) return
  writePref({ ...pref, enabled })
  publish(snapshot.status, snapshot.error)
}

/* ---------- Transport ---------- */

async function openSerial(port, name) {
  await port.open({ baudRate: 9600, bufferSize: 4096 })
  const writer = port.writable.getWriter()
  return {
    kind: 'serial', name,
    async write(bytes) {
      for (let i = 0; i < bytes.length; i += 1024) await writer.write(bytes.slice(i, i + 1024))
    },
    async close() {
      try { writer.releaseLock() } catch { /* sudah dilepas */ }
      try { await port.close() } catch { /* sudah tertutup */ }
    },
  }
}

async function openUsb(device) {
  await device.open()
  if (device.configuration === null) await device.selectConfiguration(1)
  let target = null
  for (const iface of device.configuration.interfaces) {
    for (const alt of iface.alternates) {
      const out = alt.endpoints.find((endpoint) => endpoint.direction === 'out' && endpoint.type === 'bulk')
      if (!out) continue
      // utamakan kelas printer (7); bila tak ada, endpoint bulk-out pertama
      if (!target || alt.interfaceClass === 7) target = { iface, alt, out }
    }
  }
  if (!target) { await device.close(); throw new Error('Perangkat USB ini tidak punya jalur cetak (bulk out).') }
  await device.claimInterface(target.iface.interfaceNumber)
  if (target.alt.alternateSetting) await device.selectAlternateInterface(target.iface.interfaceNumber, target.alt.alternateSetting)
  const name = [device.manufacturerName, device.productName].filter(Boolean).join(' ') || 'Printer USB'
  return {
    kind: 'usb', name,
    async write(bytes) {
      for (let i = 0; i < bytes.length; i += 4096) await device.transferOut(target.out.endpointNumber, bytes.slice(i, i + 4096))
    },
    async close() {
      try { await device.releaseInterface(target.iface.interfaceNumber) } catch { /* abaikan */ }
      try { await device.close() } catch { /* abaikan */ }
    },
  }
}

async function openBle(device) {
  const server = await device.gatt.connect()
  let characteristic = null
  for (const service of await server.getPrimaryServices()) {
    for (const candidate of await service.getCharacteristics()) {
      if (candidate.properties.write || candidate.properties.writeWithoutResponse) { characteristic = candidate; break }
    }
    if (characteristic) break
  }
  if (!characteristic) { device.gatt.disconnect(); throw new Error('Printer Bluetooth ini tidak punya jalur tulis yang dikenal.') }
  const withoutResponse = characteristic.properties.writeWithoutResponse
  return {
    kind: 'ble', name: device.name || 'Printer Bluetooth',
    async write(bytes) {
      // paket kecil + jeda: buffer printer BLE murah mudah penuh
      for (let i = 0; i < bytes.length; i += 100) {
        const chunk = bytes.slice(i, i + 100)
        if (withoutResponse) await characteristic.writeValueWithoutResponse(chunk)
        else await characteristic.writeValueWithResponse(chunk)
        await sleep(20)
      }
    },
    async close() { try { device.gatt.disconnect() } catch { /* abaikan */ } },
  }
}

const describeError = (error) => {
  if (error?.name === 'NotFoundError') return 'Tidak ada perangkat yang dipilih.'
  if (error?.name === 'SecurityError') return 'Izin ditolak browser. Pastikan situs dibuka lewat HTTPS.'
  if (error?.name === 'NetworkError' || /access denied|claimInterface|Unable to claim/i.test(error?.message || '')) {
    return 'Printer tidak bisa dibuka — mungkin dipakai program lain, atau di Windows driver bawaannya belum diganti ke WinUSB. Coba jalur Serial/Bluetooth.'
  }
  return error?.message || 'Gagal menyambung ke printer.'
}

/** Pilih & sambungkan printer. Harus dipanggil dari klik tombol (butuh gestur pengguna). */
export async function connectThermal(kind) {
  if (!thermalSupport()[kind]) throw new Error('Browser ini tidak mendukung jalur tersebut. Pakai Chrome atau Edge terbaru.')
  await closeConnection()
  publish('connecting')
  try {
    let next
    let pref
    if (kind === 'serial') {
      const port = await navigator.serial.requestPort()
      const info = port.getInfo()
      next = await openSerial(port, info.usbVendorId ? `Port serial (USB ${info.usbVendorId.toString(16)}:${(info.usbProductId ?? 0).toString(16)})` : 'Port serial / Bluetooth')
      pref = { kind, name: next.name, usbVendorId: info.usbVendorId ?? null, usbProductId: info.usbProductId ?? null }
    } else if (kind === 'usb') {
      const device = await navigator.usb.requestDevice({ filters: [] })
      next = await openUsb(device)
      pref = { kind, name: next.name, vendorId: device.vendorId, productId: device.productId }
    } else {
      const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES })
      next = await openBle(device)
      pref = { kind, name: next.name, deviceId: device.id }
      device.addEventListener('gattserverdisconnected', () => { if (connection === next) { connection = null; publish('off') } })
    }
    connection = next
    writePref({ ...pref, enabled: true })
    publish('ready')
    return snapshot
  } catch (error) {
    connection = null
    publish('error', describeError(error))
    throw new Error(describeError(error), { cause: error })
  }
}

/** Sambung ulang diam-diam ke printer yang pernah diizinkan (tanpa dialog). true bila berhasil. */
export async function reconnectThermal() {
  const pref = readPref()
  if (!pref?.kind || connection) return Boolean(connection)
  publish('connecting')
  try {
    let next = null
    if (pref.kind === 'serial' && navigator.serial) {
      const ports = await navigator.serial.getPorts()
      const port = ports.find((candidate) => {
        const info = candidate.getInfo()
        return (info.usbVendorId ?? null) === pref.usbVendorId && (info.usbProductId ?? null) === pref.usbProductId
      }) || ports[0]
      if (port) next = await openSerial(port, pref.name)
    } else if (pref.kind === 'usb' && navigator.usb) {
      const devices = await navigator.usb.getDevices()
      const device = devices.find((candidate) => candidate.vendorId === pref.vendorId && candidate.productId === pref.productId)
      if (device) next = await openUsb(device)
    } else if (pref.kind === 'ble' && navigator.bluetooth?.getDevices) {
      const devices = await navigator.bluetooth.getDevices()
      const device = devices.find((candidate) => candidate.id === pref.deviceId)
      if (device) next = await openBle(device)
    }
    connection = next
    publish(next ? 'ready' : 'off')
    return Boolean(next)
  } catch (error) {
    connection = null
    publish('error', describeError(error))
    return false
  }
}

async function closeConnection() {
  const old = connection
  connection = null
  if (old) await old.close()
}

/** Putuskan. forget=true juga melupakan printer (cetak kembali lewat dialog browser). */
export async function disconnectThermal(forget = false) {
  await closeConnection()
  if (forget) writePref(null)
  publish('off')
}

/* Kegagalan saat mencetak (bukan saat menyambung) — didengarkan satu komponen di App untuk menampilkan toast. */
const failureListeners = new Set()
export function onThermalPrintFailure(listener) {
  failureListeners.add(listener)
  return () => failureListeners.delete(listener)
}
export function reportThermalPrintFailure(error, fallbackOpened) {
  for (const listener of failureListeners) listener(error, fallbackOpened)
}

let queue = Promise.resolve()

/** Kirim byte ke printer; antre supaya dua cetakan tidak bertabrakan. Menyambung ulang otomatis bila perlu. */
export function sendThermal(bytes) {
  const job = queue.then(async () => {
    if (!connection && !(await reconnectThermal())) {
      throw new Error('Printer thermal belum tersambung. Buka Pengaturan → Struk → Printer thermal lalu sambungkan.')
    }
    try {
      await connection.write(bytes)
    } catch (error) {
      // sambungan putus (kabel dicabut, printer mati): bersihkan supaya percobaan berikut menyambung ulang
      await closeConnection()
      publish('error', 'Sambungan printer terputus.')
      throw new Error(describeError(error), { cause: error })
    }
  })
  queue = job.catch(() => {})
  return job
}
