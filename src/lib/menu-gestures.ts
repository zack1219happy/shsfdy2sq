/** Input policy for right-click, long-press and keyboard menus. No React state. */
type GestureHandlers = {
  getCurrent: () => {anchor:Element} | null
  canOpen: (target:Element) => boolean
  openAt: (target:Element,x:number,y:number,keyboard?:boolean) => boolean
  closeMenu: () => void
}
function elementOf(event: Event) { return event.target instanceof Element ? event.target : null }
const menuTrigger = '[data-menu-trigger]'

export function installMenuGestures({getCurrent,canOpen,openAt,closeMenu}:GestureHandlers):()=>void {
    let hold: { target: Element; x: number; y: number; id: number; timer: ReturnType<typeof setTimeout> } | null = null
    let suppressed: { target: Element; id: number; until: number } | null = null
    const cancelHold = () => { if (hold) clearTimeout(hold.timer); hold = null }
    const hide = () => { cancelHold(); if (getCurrent()) closeMenu() }
    const onContext = (e: MouseEvent) => {
      const target = elementOf(e)
      if (!target || target.closest('[data-community-menu]')) return
      if (suppressed && performance.now() < suppressed.until && (suppressed.target.contains(target) || target.contains(suppressed.target))) {
        e.preventDefault(); e.stopImmediatePropagation(); return
      }
      const touchHold = hold
      cancelHold()
      const rect = target.getBoundingClientRect()
      const keyboard = e.clientX === 0 && e.clientY === 0
      if (openAt(target, keyboard ? rect.left : e.clientX, keyboard ? rect.bottom : e.clientY, keyboard)) {
        if (touchHold) suppressed = {target, id: touchHold.id, until: performance.now()+1800}
        e.preventDefault(); e.stopImmediatePropagation()
      } else hide()
    }
    const onDown = (e: PointerEvent) => {
      const target = elementOf(e)
      suppressed = null
      if (!target || target.closest('[data-community-menu]')) return
      if (getCurrent()) closeMenu()
      cancelHold()
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return
      if (!e.isPrimary || target.closest(menuTrigger)) return
      if (!canOpen(target)) return
      const {clientX:x,clientY:y,pointerId:id} = e
      hold = {target,x,y,id,timer:setTimeout(() => {
        hold = null
        if (!target.isConnected || !openAt(target,x,y)) return
        suppressed = { target, id, until: performance.now() + 1800 }
      }, 500)}
    }
    const onMove = (e: PointerEvent) => {
      if (hold && (e.pointerId !== hold.id || Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>10)) cancelHold()
    }
    const onUp = (e: PointerEvent) => {
      cancelHold()
      if (suppressed?.id === e.pointerId) suppressed.until = performance.now()+800
    }
    const onClick = (e: MouseEvent) => {
      const target = elementOf(e)
      if (!target) return
      if (suppressed && performance.now()<suppressed.until && (suppressed.target.contains(target)||target.contains(suppressed.target)||target.closest('[data-community-menu]'))) {
        suppressed=null; e.preventDefault();e.stopImmediatePropagation();return
      }
      suppressed=null
      if (target.closest('[data-community-menu]')) return
      const trigger = target.closest(menuTrigger)
      if (trigger) {
        const rect=trigger.getBoundingClientRect()
        if (openAt(trigger,rect.left,rect.bottom+4,e.detail===0)) { e.preventDefault();e.stopImmediatePropagation();return }
      }
      hide()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key==='Escape' && getCurrent()) {
        const anchor=getCurrent()?.anchor
        closeMenu(); e.preventDefault();e.stopImmediatePropagation()
        if(anchor instanceof HTMLElement) anchor.focus({preventScroll:true})
        return
      }
      if (e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')) {
        const target=elementOf(e)
        if(!target)return
        const rect=target.getBoundingClientRect()
        if(openAt(target,rect.left,rect.bottom,true)){e.preventDefault();e.stopImmediatePropagation()}
      }
    }
    const onScroll = (e: Event) => { if (!(elementOf(e)?.closest('[data-community-menu]'))) hide() }
    document.addEventListener('contextmenu',onContext,true)
    document.addEventListener('pointerdown',onDown,true)
    document.addEventListener('pointermove',onMove,true)
    document.addEventListener('pointerup',onUp,true)
    document.addEventListener('pointercancel',cancelHold,true)
    window.addEventListener('click',onClick,true)
    document.addEventListener('keydown',onKey,true)
    window.addEventListener('scroll',onScroll,true)
    window.addEventListener('resize',hide)
    window.addEventListener('blur',hide)
    window.visualViewport?.addEventListener('resize',hide)
    window.visualViewport?.addEventListener('scroll',hide)
    return () => {
      cancelHold();closeMenu()
      document.removeEventListener('contextmenu',onContext,true)
      document.removeEventListener('pointerdown',onDown,true)
      document.removeEventListener('pointermove',onMove,true)
      document.removeEventListener('pointerup',onUp,true)
      document.removeEventListener('pointercancel',cancelHold,true)
      window.removeEventListener('click',onClick,true)
      document.removeEventListener('keydown',onKey,true)
      window.removeEventListener('scroll',onScroll,true)
      window.removeEventListener('resize',hide)
      window.removeEventListener('blur',hide)
      window.visualViewport?.removeEventListener('resize',hide)
      window.visualViewport?.removeEventListener('scroll',hide)
    }
}
