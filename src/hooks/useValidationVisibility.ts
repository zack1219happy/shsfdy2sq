'use client'

import { useCallback, useState } from 'react'

/**
 * Validation feedback stays quiet until a field is focused or its form is submitted.
 * Pass a changing resetKey when a reusable form starts a new editing session.
 */
export function useValidationVisibility(resetKey?: unknown) {
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [submitted, setSubmitted] = useState(false)
  const [previousResetKey, setPreviousResetKey] = useState(resetKey)

  if (resetKey !== undefined && !Object.is(previousResetKey, resetKey)) {
    setPreviousResetKey(resetKey)
    setTouched({})
    setSubmitted(false)
  }

  const touch = useCallback((field: string) => {
    setTouched((previous) => previous[field] ? previous : { ...previous, [field]: true })
  }, [])
  const revealAll = useCallback(() => setSubmitted(true), [])
  const reset = useCallback(() => { setTouched({}); setSubmitted(false) }, [])
  const isVisible = useCallback((field: string) => submitted || !!touched[field], [submitted, touched])

  return { touch, revealAll, isVisible, reset}
}
