'use client'

import { useEffect, useState, useCallback, useRef, useSyncExternalStore, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { faCheckCircle, faCircleExclamation, faCircleInfo, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons'
import Modal from '@/components/Modal'
import FaIcon from '@/components/FaIcon'
import type { ConfirmationRequest, ToastKind } from '@/lib/toast'
import styles from '@/styles/feedback.module.css'
import dialogStyles from '@/styles/modal.module.css'

interface Toast {
  id: number
  message: string
  kind: ToastKind
  leaving?: boolean
}

const icons = { success: faCheckCircle, error: faCircleExclamation, warning: faTriangleExclamation, info: faCircleInfo }
let nextToastId = 0
const emptySubscribe = () => () => {}

export default function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null)
  const pending = useRef<ConfirmationRequest | null>(null)
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const toastRoot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = toastRoot.current
    if (!node || typeof node.showPopover !== 'function') return
    if (node.matches(':popover-open')) node.hidePopover()
    if (toasts.length) node.showPopover()
  }, [toasts, mounted])


  const finish = useCallback((accepted: boolean) => {
    const request = pending.current
    pending.current = null
    setConfirmation(null)
    request?.resolve(accepted)
  }, [])

  const addToast = useCallback((message: string, kind: ToastKind) => {
    const id = nextToastId++
    setToasts(prev => [...prev.filter(t => t.message !== message || t.kind !== kind), { id, message, kind }].slice(-4))
    const schedule = (fn: () => void, delay: number) => {
      const timer = setTimeout(() => { timers.current.delete(timer); fn() }, delay)
      timers.current.add(timer)
    }
    schedule(() => {
      setToasts(prev => prev.map(t => t.id === id ? { ...t, leaving: true } : t))
      schedule(() => setToasts(prev => prev.filter(t => t.id !== id)), 200)
    }, kind === 'error' ? 5000 : 3000)
  }, [])

  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{message: string; kind?: ToastKind}>).detail
      if (detail?.message) addToast(detail.message, detail.kind && detail.kind in icons ? detail.kind : 'warning')
    }
    const onConfirm = (event: Event) => {
      const request = (event as CustomEvent<ConfirmationRequest>).detail
      if (!request) return
      event.preventDefault()
      if (pending.current) { request.resolve(false); return }
      pending.current = request
      setConfirmation(request)
    }
    const activeTimers = timers.current
    window.addEventListener('show-toast', onToast)
    window.addEventListener('confirm-action', onConfirm)
    return () => {
      window.removeEventListener('show-toast', onToast)
      window.removeEventListener('confirm-action', onConfirm)
      pending.current?.resolve(false)
      pending.current = null
      activeTimers.forEach(clearTimeout)
      activeTimers.clear()
    }
  }, [addToast])

  return <>
    {children}
    {mounted && createPortal(
      <div ref={toastRoot} popover="manual" className={styles.toastStack}>
        {toasts.map(t => <div key={t.id} className={styles.toast} data-kind={t.kind} data-leaving={t.leaving || undefined} role={t.kind === 'error' ? 'alert' : 'status'}>
          <span className={styles.toastIcon}><FaIcon name={icons[t.kind]} /></span>
          <span>{t.message}</span>
        </div>)}
      </div>, document.body)}
    {mounted && confirmation && <ConfirmationDialog request={confirmation} finish={finish} />}
  </>
}

function ConfirmationDialog({ request, finish }: { request: ConfirmationRequest; finish: (accepted: boolean) => void }) {
  return <Modal title={request.title} onClose={() => finish(false)} size="compact" dismissOnBackdrop={false}
    initialFocus="[data-confirm-cancel]"
    footer={<>
      <button data-confirm-cancel type="button" className={dialogStyles.dialogBtn + ' ' + dialogStyles.dialogBtnCancel} onClick={() => finish(false)}>取消</button>
      <button type="button" className={dialogStyles.dialogBtn + ' ' + (request.destructive ? styles.dangerButton : dialogStyles.dialogBtnConfirm)} onClick={() => finish(true)}>{request.confirmLabel}</button>
    </>}>
    {request.message && <p className={styles.confirmMessage}>{request.message}</p>}
  </Modal>
}
