import { ClipboardList, Coffee, History, LifeBuoy, PackageX, Printer, QrCode, ShoppingCart, Store, UserCheck, Wallet } from 'lucide-react'

export function staffNavigation(pendingCount = 0) {
  return [
    {
      label: 'Operasional',
      icon: Store,
      items: [
        { to: '/staff/attendance', label: 'Absen', icon: UserCheck },
        { to: '/staff', label: 'Pesanan', icon: ClipboardList, end: true, badge: pendingCount || null },
        { to: '/staff/pos', label: 'Kasir', icon: ShoppingCart },
        { to: '/staff/cashier', label: 'Sesi kasir', icon: Wallet },
        { to: '/staff/history', label: 'Riwayat', icon: History },
        { to: '/staff/attendance-screen', label: 'Layar absen', icon: QrCode },
      ],
    },
    {
      label: 'Menu & pelanggan',
      icon: Coffee,
      items: [
        { to: '/staff/menu', label: 'Menu habis', icon: PackageX },
        { to: '/staff/printer', label: 'Printer', icon: Printer },
        { to: '/staff/support', label: 'Bantuan pelanggan', icon: LifeBuoy },
      ],
    },
  ]
}
