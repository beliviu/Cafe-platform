import { BookOpen, Boxes, Building2, ChefHat, ClipboardList, Gift, HeartHandshake, Home, Landmark, Layers3, LayoutDashboard, LifeBuoy, Lightbulb, Megaphone, MessagesSquare, Package2, ReceiptText, Settings2, ShoppingBag, ShoppingCart, Sparkles, Star, TrendingUp, UserCheck, Users, Wallet, Warehouse } from 'lucide-react'

/** Menu owner: 6 grup. Hanya modul yang sudah berfungsi yang tampil. `icon` grup = ikon di rail sidebar. */
export const OWNER_NAVIGATION = [
  {
    label: 'Beranda',
    icon: Home,
    items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true }],
  },
  {
    label: 'Penjualan',
    icon: ShoppingBag,
    items: [
      { to: '/orders', label: 'Transaksi', icon: ClipboardList },
      { to: '/cashier', label: 'Kasir & refund', icon: Wallet },
    ],
  },
  {
    label: 'Menu',
    icon: BookOpen,
    items: [
      { to: '/products', label: 'Produk', icon: Package2 },
      { to: '/categories', label: 'Kategori', icon: Layers3 },
      { to: '/recipes', label: 'Resep & HPP', icon: ChefHat },
    ],
  },
  {
    label: 'Stok',
    icon: Warehouse,
    items: [
      { to: '/inventory', label: 'Stok bahan', icon: Boxes },
      { to: '/purchases', label: 'Pembelian', icon: ShoppingCart },
      { to: '/suppliers', label: 'Supplier', icon: Building2 },
    ],
  },
  {
    label: 'Keuangan',
    icon: Landmark,
    items: [
      { to: '/finance', label: 'Ringkasan keuangan', icon: Landmark },
      { to: '/expenses', label: 'Beban', icon: ReceiptText },
    ],
  },
  {
    label: 'Pelanggan',
    icon: HeartHandshake,
    items: [
      { to: '/loyalty', label: 'Loyalti & voucher', icon: Gift },
      { to: '/promotions', label: 'Banner promosi', icon: Megaphone },
      { to: '/reviews', label: 'Ulasan', icon: Star },
      { to: '/support', label: 'Pesan pelanggan', icon: LifeBuoy },
    ],
  },
]

/**
 * Bagian bawah sidebar. Grup berlabel + ikon ("Lanjutan") bisa dibuka-tutup (tertutup secara default);
 * grup tanpa label adalah daftar menu biasa.
 */
export const OWNER_FOOTER_NAVIGATION = [
  {
    label: 'Lanjutan',
    icon: Sparkles,
    items: [
      { to: '/advisor', label: 'Advisor bisnis', icon: Lightbulb },
      { to: '/sales-forecast', label: 'Prediksi penjualan', icon: TrendingUp },
      { to: '/customer-analytics', label: 'Analitik pelanggan', icon: UserCheck },
    ],
  },
  {
    items: [
      { to: '/team', label: 'Tim', icon: Users },
      { to: '/settings', label: 'Pengaturan', icon: Settings2 },
      { to: '/bantuan', label: 'Bantuan Dailybrew', icon: MessagesSquare },
    ],
  },
]

/** Beri awalan pada semua route (mode "lihat sebagai" dan pratinjau). Route "/" menjadi awalan itu sendiri. */
export const prefixNavigation = (groups, prefix) => groups.map((group) => ({
  ...group,
  items: group.items.map((item) => ({ ...item, to: item.to === '/' ? prefix : `${prefix}${item.to}` })),
}))
