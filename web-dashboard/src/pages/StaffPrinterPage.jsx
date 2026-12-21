import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { ThermalPrinterCard } from '../components/settings/ThermalPrinterCard.jsx'
import { PageHeader } from '../components/ui/index.js'

/** Staff menyambungkan printer thermal di perangkat ini sendiri — tanpa perlu owner. */
export function StaffPrinterPage() {
  const { cafe } = useOutletContext()
  const { supabase } = useAuth()
  const [paperMm, setPaperMm] = useState(58)

  useEffect(() => {
    let active = true
    // Hanya untuk ukuran kertas pada struk tes; gagal dibaca → 58 mm.
    supabase.from('cafe_settings').select('receipt_paper_mm').eq('cafe_id', cafe.id).maybeSingle()
      .then(({ data }) => { if (active && Number(data?.receipt_paper_mm) === 80) setPaperMm(80) })
      .catch(() => {})
    return () => { active = false }
  }, [cafe.id, supabase])

  return (
    <div className="page page-narrow">
      <PageHeader
        eyebrow={cafe.name}
        title="Printer"
        description="Sambungkan printer struk di perangkat ini. Cukup sekali; setelah itu struk dan tiket dapur tercetak langsung."
      />
      <ThermalPrinterCard paperMm={paperMm} />
    </div>
  )
}
