/*
 * Pengaturan printer thermal untuk PERANGKAT INI (tersimpan di browser, bukan di database).
 * Sambungkan sekali; setelah itu struk & tiket dapur dicetak langsung tanpa dialog cetak browser.
 */
import { useState, useSyncExternalStore } from 'react'
import { Bluetooth, Cable, PlugZap, Printer, Usb } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Switch, useToast } from '../ui/index.js'
import { testBytes } from '../../lib/thermalLayout.js'
import {
  THERMAL_KIND_LABEL, connectThermal, disconnectThermal, getThermalSnapshot, reconnectThermal,
  sendThermal, setThermalEnabled, subscribeThermal, thermalSupport,
} from '../../lib/thermalPrinter.js'

const STATUS = {
  ready: { tone: 'green', label: 'Tersambung' },
  connecting: { tone: 'amber', label: 'Menyambung…' },
  error: { tone: 'red', label: 'Bermasalah' },
  off: { tone: 'neutral', label: 'Belum tersambung' },
}

export function ThermalPrinterCard({ paperMm = 58 }) {
  const state = useSyncExternalStore(subscribeThermal, getThermalSnapshot)
  const { toast } = useToast()
  const [busy, setBusy] = useState('')
  const support = thermalSupport()
  const anySupport = support.serial || support.usb || support.ble
  const meta = STATUS[state.status] || STATUS.off

  async function run(key, action, successTitle) {
    setBusy(key)
    try {
      await action()
      if (successTitle) toast({ tone: 'success', title: successTitle })
    } catch (error) {
      toast({ tone: 'error', title: 'Printer thermal', description: error.message })
    } finally {
      setBusy('')
    }
  }

  const connect = (kind) => run(kind, () => connectThermal(kind), 'Printer tersambung')

  return (
    <Card className="settings-card thermal-card">
      <CardHeader
        title="Printer thermal"
        description="Cetak langsung ke printer di perangkat ini, tanpa dialog cetak. Pengaturan ini hanya berlaku di komputer/tablet ini."
        actions={<Badge tone={meta.tone}>{meta.label}</Badge>}
      />
      <div className="settings-fields">
        {!anySupport && (
          <p className="ui-field-error settings-span">
            Browser ini belum mendukung cetak langsung. Pakai Chrome atau Edge terbaru lewat HTTPS. Sementara itu struk tetap dicetak lewat dialog browser.
          </p>
        )}

        {state.configured && (
          <div className="settings-span">
            <strong>{state.name || 'Printer'}</strong>
            <span className="receipt-muted"> · {THERMAL_KIND_LABEL[state.kind] || state.kind}</span>
            {state.error && <p className="ui-field-error">{state.error}</p>}
          </div>
        )}

        <div className="settings-span thermal-actions">
          {support.serial && <Button variant="secondary" icon={Cable} loading={busy === 'serial'} onClick={() => connect('serial')}>Serial / Bluetooth</Button>}
          {support.usb && <Button variant="secondary" icon={Usb} loading={busy === 'usb'} onClick={() => connect('usb')}>USB</Button>}
          {support.ble && <Button variant="secondary" icon={Bluetooth} loading={busy === 'ble'} onClick={() => connect('ble')}>Bluetooth BLE</Button>}
        </div>

        {state.configured && (
          <>
            <div className="settings-span thermal-switch">
              <span>Cetak langsung ke printer ini</span>
              <Switch checked={state.enabled} onChange={setThermalEnabled} label="Cetak langsung ke printer ini" onLabel="Aktif" offLabel="Dialog browser" />
            </div>
            <div className="settings-span thermal-actions">
              <Button icon={Printer} loading={busy === 'test'} onClick={() => run('test', () => sendThermal(testBytes({ paperMm, deviceName: state.name })), 'Tes cetak dikirim')}>Tes cetak</Button>
              {state.status !== 'ready' && (
                <Button variant="secondary" icon={PlugZap} loading={busy === 'reconnect'} onClick={() => run('reconnect', async () => {
                  if (!(await reconnectThermal())) throw new Error('Printer belum ketemu. Nyalakan printer lalu pilih ulang lewat tombol di atas.')
                }, 'Printer tersambung')}>Sambung ulang</Button>
              )}
              <Button variant="ghost" loading={busy === 'forget'} onClick={() => run('forget', () => disconnectThermal(true), 'Printer dilupakan')}>Lupakan printer</Button>
            </div>
          </>
        )}

        <details className="settings-span thermal-help">
          <summary>Mana yang harus dipilih?</summary>
          <ul>
            <li><strong>Serial / Bluetooth</strong> — printer Bluetooth yang sudah di-pair di Windows (muncul sebagai port COM), atau printer USB yang membuat port COM.</li>
            <li><strong>USB</strong> — printer USB. Di Windows, driver bawaan printer harus diganti ke WinUSB (mis. dengan Zadig); di Android, ChromeOS, dan Linux langsung bisa.</li>
            <li><strong>Bluetooth BLE</strong> — printer 58 mm murahan yang tidak perlu di-pair di pengaturan sistem.</li>
          </ul>
          <p>Bila gagal, struk otomatis dicoba lewat dialog cetak browser. Lebar kertas mengikuti pilihan di atas ({paperMm} mm).</p>
        </details>
      </div>
    </Card>
  )
}
