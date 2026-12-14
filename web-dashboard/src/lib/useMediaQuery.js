import { useSyncExternalStore } from 'react'

/** Ikuti media query CSS (mis. '(min-width: 1024px)'). Di luar browser selalu false. */
export function useMediaQuery(query) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}
