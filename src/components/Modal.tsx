'use client'

import { createContext, useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import FaIcon from '@/components/FaIcon'
import styles from '@/styles/modal.module.css'

const subscribe = () => () => {}
const FooterContext = createContext<HTMLElement | null>(null)
export function ModalActions({children}: {children: ReactNode}) {
  const footer = useContext(FooterContext)
  return footer ? createPortal(children, footer) : null
}
const BusyContext = createContext<(busy: boolean) => void>(() => {})
export function useModalBusy() { return useContext(BusyContext) }

type ModalProps = {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'compact' | 'normal' | 'wide'
  busy?: boolean
  dismissOnBackdrop?: boolean
  bareBody?: boolean
  id?: string
  variant?: 'standard' | 'image'
  /** Focus an explicitly designated control; otherwise use the title. */
  initialFocus?: string
}

export default function Modal(props: ModalProps) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false)
  return mounted ? createPortal(<ModalSurface {...props} />, document.body) : null
}

function ModalSurface({ title, onClose, children, footer, size = 'normal', busy = false,
  dismissOnBackdrop = true, bareBody = false, id, variant = 'standard', initialFocus }: ModalProps) {
  const [childBusy, setChildBusy] = useState(false)
  const [footerNode, setFooterNode] = useState<HTMLElement|null>(null)
  const blocked = busy || childBusy
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const backdropDown = useRef(false)
  useLayoutEffect(() => {
    const node = dialog.current
    if (!node) return
    const previous = document.activeElement
    node.showModal()
    const target = initialFocus ? node.querySelector<HTMLElement>(initialFocus) : heading.current
    target?.focus({ preventScroll: true })
    return () => {
      if (node.open) node.close()
      if (previous instanceof HTMLElement && previous.isConnected && !previous.closest('dialog:not([open])')) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [initialFocus])
  const close = () => { if (!blocked) onClose() }
  return <dialog ref={dialog} id={id} data-community-modal="" data-size={size} data-variant={variant}
    className={styles.modal} aria-labelledby={titleId} aria-busy={blocked || undefined}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close() }}
    onPointerDown={event => { backdropDown.current = event.target === event.currentTarget }}
    onClick={event => {
      if (event.target === event.currentTarget && backdropDown.current && dismissOnBackdrop) close()
      backdropDown.current = false
      event.stopPropagation()
    }}>
    <div className={styles.panel}>
      <header className={styles.header}>
        <h3 id={titleId} ref={heading} tabIndex={-1}>{title}</h3>
        <button type="button" className={styles.close} aria-label="关闭" disabled={blocked} onClick={close}><FaIcon name="times" /></button>
      </header>
      <div className={bareBody ? styles.bareBody : styles.body}><FooterContext.Provider value={footerNode}><BusyContext.Provider value={setChildBusy}>{children}</BusyContext.Provider></FooterContext.Provider></div>
      <footer ref={setFooterNode} className={styles.footer}>{footer}</footer>
    </div>
  </dialog>
}
