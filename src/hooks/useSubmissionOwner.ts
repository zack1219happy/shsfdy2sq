'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { getSessionIdentity } from '@/lib/auth'

/** A completed mutation can report its outcome, but only its still-mounted
 * originating view may navigate or launch a follow-up write. */
export function useSubmissionOwner() {
  const pathname=usePathname()
  const query=useSearchParams().toString()
  const lifetime=useRef<object|null>(null)
  useLayoutEffect(()=>{
    lifetime.current={}
    return ()=>{lifetime.current=null}
  },[pathname,query])
  return useCallback(()=>{
    const token=lifetime.current
    const identity=getSessionIdentity()
    const url=location.pathname+location.search
    return ()=>!!token&&lifetime.current===token&&getSessionIdentity()===identity&&location.pathname+location.search===url
  },[])
}
