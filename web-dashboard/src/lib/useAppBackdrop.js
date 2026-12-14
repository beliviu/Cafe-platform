/*
 * Pasang latar kafe (otomatis / satu warna / gradasi / gambar) dan efek kaca di <html>.
 * Gaya ada di shared/ui/styles/glass.css; nilai dihitung shared/ui/theme/background.js.
 * allowGlass=false untuk web staff: papan pesanan & kasir tetap solid (cepat dan jelas di tablet).
 */
import { useEffect } from 'react'
import { backgroundVars, useThemeMode } from '@dailybrew/ui'
import { useCafeBackground } from './background.js'

export function useAppBackdrop({ cafe, features, supabase, allowGlass = true }) {
  const state = useCafeBackground(cafe, features, supabase)
  const { mode } = useThemeMode()
  const { background, imageUrl } = state
  const glass = allowGlass && background.glass
  const varsKey = JSON.stringify(backgroundVars(background, mode, imageUrl || undefined))

  useEffect(() => {
    if (!cafe?.id) return undefined
    const root = document.documentElement
    const vars = JSON.parse(varsKey)
    root.dataset.backdrop = background.type
    if (glass) root.dataset.glass = 'on'
    else delete root.dataset.glass
    for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value)
    return () => {
      delete root.dataset.backdrop
      delete root.dataset.glass
      for (const key of Object.keys(vars)) root.style.removeProperty(key)
    }
  }, [cafe?.id, background.type, glass, varsKey])

  return state
}
