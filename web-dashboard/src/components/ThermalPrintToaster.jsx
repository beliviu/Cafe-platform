/* Memberi tahu kasir bila cetak ke printer thermal gagal (cetak berjalan di latar, jadi tanpa ini gagalnya senyap). */
import { useEffect } from 'react'
import { useToast } from './ui/index.js'
import { onThermalPrintFailure } from '../lib/thermalPrinter.js'

export function ThermalPrintToaster() {
  const { toast } = useToast()
  useEffect(() => onThermalPrintFailure((error, fallbackOpened) => toast({
    tone: 'error',
    title: 'Struk belum tercetak di printer thermal',
    description: `${error?.message || 'Printer tidak merespons.'}${fallbackOpened ? ' Dialog cetak browser dibuka sebagai cadangan.' : ' Cek printer lalu cetak ulang.'}`,
  })), [toast])
  return null
}
