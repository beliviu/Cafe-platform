import { useEffect, useState } from 'react'
import { Navigate, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { LoadingScreen } from './LoadingScreen.jsx'
import { AccessState } from './shell/AccessState.jsx'
import { KitchenAutoPrinter } from './staff/KitchenAutoPrinter.jsx'
import { AppShell } from './shell/AppShell.jsx'
import { PlatformBanner } from './shell/PlatformBanner.jsx'
import { staffNavigation } from '../config/staffNavigation.js'
import { cafeColumns, detectDbFeatures, setPlanBlockReporter } from '../lib/db.js'
import { fetchOwnPermissions } from '../lib/permissions.js'
import { brandOf, cacheBrand, useDocumentBranding } from '../lib/branding.js'
import { useAppBackdrop } from '../lib/useAppBackdrop.js'

export function StaffLayout() {
  const { session, supabase } = useAuth()
  const navigate = useNavigate()
  const [staffData, setStaffData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [signOutError, setSignOutError] = useState('')
  const [pendingCount, setPendingCount] = useState(0)

  useEffect(() => {
    if (!supabase || !session?.user?.id) return undefined

    let active = true
    async function loadStaffCafe() {
      setLoading(true)
      setLoadError('')
      setStaffData(null)
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, full_name, role, cafe_id')
        .eq('id', session.user.id)
        .maybeSingle()

      if (!active) return
      if (profileError) {
        setLoadError(`Profil staff tidak dapat dimuat: ${profileError.message}`)
        setLoading(false)
        return
      }
      if (!profile || profile.role !== 'staff' || !profile.cafe_id) {
        setLoading(false)
        return
      }

      const features = await detectDbFeatures(supabase)
      if (!active) return
      const { data: cafe, error: cafeError } = await supabase
        .from('cafes')
        .select(cafeColumns(features))
        .eq('id', profile.cafe_id)
        .maybeSingle()

      if (!active) return
      if (cafeError) {
        setLoadError(`Data cafe tidak dapat dimuat: ${cafeError.message}`)
      } else if (cafe) {
        const permissions = await fetchOwnPermissions(supabase, profile.id)
        if (!active) return
        setStaffData({ profile, cafe, features, permissions })
      } else {
        setLoadError('Cafe yang ditugaskan ke akun staff ini tidak ditemukan.')
      }
      setLoading(false)
    }

    loadStaffCafe()
    return () => { active = false }
  }, [attempt, session?.user?.id, supabase])

  async function handleSignOut() {
    setSignOutError('')
    const { error } = await supabase.auth.signOut()
    if (error) {
      setSignOutError(`Tidak dapat keluar: ${error.message}`)
      return
    }
    navigate('/login', { replace: true })
  }

  const brand = staffData ? brandOf(staffData.cafe) : null
  const brandKey = brand ? JSON.stringify(brand) : ''
  useDocumentBranding(brand, 'Staff')
  // Staff: latar kafe ikut, tapi tanpa kaca supaya papan pesanan & kasir tetap jelas
  useAppBackdrop({ cafe: staffData?.cafe, features: staffData?.features, supabase, allowGlass: false })
  useEffect(() => {
    if (brandKey) cacheBrand(JSON.parse(brandKey))
  }, [brandKey])


  // Sinyal upgrade untuk admin platform saat terbentur batas/fitur paket (file 16; diam bila belum ada)
  const cafeIdForSignal = staffData?.cafe?.id
  useEffect(() => {
    if (!supabase || !cafeIdForSignal) return undefined
    setPlanBlockReporter((kind, detail) => {
      supabase.rpc('owner_log_plan_block', { p_cafe: cafeIdForSignal, p_kind: kind, p_detail: detail }).then(() => {}, () => {})
    })
    return () => setPlanBlockReporter(null)
  }, [cafeIdForSignal, supabase])

  if (loading) return <LoadingScreen label="Memeriksa akses staff..." />
  if (loadError) {
    return <AccessState title="Halaman staff belum tersedia" message={loadError} onRetry={() => setAttempt((value) => value + 1)} />
  }
  if (!staffData) return <Navigate to="/" replace />

  return (
    <AppShell
      brand={brand}
      homeTo="/staff"
      grouped={false}
      mobileNav="bottom"
      className="is-staff" storageKey="dailybrew.staff.sidebar" defaultCollapsed
      navigation={staffNavigation(pendingCount)}
      account={{ title: staffData.profile.full_name || staffData.cafe.name, subtitle: `Staff · ${staffData.cafe.name}`, onSignOut: handleSignOut }}
      banner={(
        <>
          <PlatformBanner supabase={supabase} cafeId={staffData.cafe.id} cafeName={staffData.cafe.name} isOwner={false} />
          {signOutError && (
            <div className="shell-banner" role="alert">
              <span>{signOutError}</span>
              <button type="button" onClick={() => setSignOutError('')}>Tutup</button>
            </div>
          )}
        </>
      )}
    >
      <Outlet context={{ ...staffData, setPendingCount }} />
      <KitchenAutoPrinter supabase={supabase} cafe={staffData.cafe} features={staffData.features} />
    </AppShell>
  )
}
