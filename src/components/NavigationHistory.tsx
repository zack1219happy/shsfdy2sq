'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'

let currentPath: string | null = null
let previousPath: string | null = null

export function NavigationHistory() {
  const path = usePathname()
  useEffect(() => {
    if (currentPath !== path) {
      previousPath = currentPath
      currentPath = path
    }
  }, [path])
  return null
}

export function useReturnToPrevious(fallback: string) {
  const router = useRouter()
  return () => {
    let sameSiteReferrer = false
    try {
      const referrer = new URL(document.referrer)
      sameSiteReferrer = referrer.origin === location.origin && referrer.pathname !== location.pathname
    } catch { /* no referrer */ }
    if (history.length > 1 && (previousPath !== null || sameSiteReferrer)) router.back()
    else router.push(fallback)
  }
}
