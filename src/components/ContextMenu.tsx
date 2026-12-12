'use client'

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { usePathname, useSearchParams } from 'next/navigation'
import { installMenuGestures } from '@/lib/menu-gestures'
import styles from '@/styles/context-menu.module.css'

export type MenuItem = { label: string; action: () => void | Promise<void>; disabled?: boolean; danger?: boolean }
type MenuResult = MenuItem[] | null
type Source = { root: RefObject<HTMLElement | null>; resolve: (target: Element) => MenuResult; priority: number }
type OpenMenu = { items: MenuItem[]; x: number; y: number; anchor: Element; source: Source; keyboard: boolean }
const sources = new Set<Source>()
const listeners = new Set<() => void>()
let current: OpenMenu | null = null
function setMenu(next: OpenMenu | null) {
  current = next
  listeners.forEach(fn => fn())
}
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }

/** null falls through to another source; [] consumes a gesture without showing actions. */
export function useMenuSource(root: RefObject<HTMLElement | null>, resolve: Source['resolve'], priority = 0) {
  const latest = useRef(resolve)
  useLayoutEffect(() => { latest.current = resolve }, [resolve])
  useEffect(() => {
    const source: Source = { root, priority, resolve: target => latest.current(target) }
    sources.add(source)
    return () => {
      sources.delete(source)
      if (current?.source === source) setMenu(null)
    }
  }, [root, priority])
}
function match(target: Element) {
  const candidates = [...sources].filter(source => source.root.current?.contains(target))
    .sort((a,b) => b.priority - a.priority || (a.root.current?.contains(b.root.current) ? 1 : -1))
  for (const source of candidates) {
    const items = source.resolve(target)
    if (items !== null) return { source, items }
  }
  return null
}
function openAt(target: Element, x: number, y: number, keyboard = false) {
  const result = match(target)
  if (!result) return false
  setMenu(result.items.length ? { ...result, anchor: target, x, y, keyboard } : null)
  return true
}
export function ContextMenuHost() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const menu = useSyncExternalStore(subscribe, () => current, () => null)
  useEffect(() => { setMenu(null) }, [pathname, search])
  useEffect(() => installMenuGestures({
    getCurrent: () => current,
    canOpen: target => !!match(target)?.items.length,
    openAt,
    closeMenu: () => setMenu(null),
  }), [])
  if (!menu) return null
  return createPortal(<MenuSurface key={menu.x+':'+menu.y+':'+menu.items.map(i=>i.label).join(':')} menu={menu}/>, menu.anchor.closest('dialog[open]') ?? document.body)
}
function MenuSurface({menu}:{menu:OpenMenu}) {
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const node=ref.current
    if(!node)return
    if(typeof node.showPopover==='function') node.showPopover()
    const v=window.visualViewport
    const left=v?.offsetLeft??0, top=v?.offsetTop??0, width=v?.width??innerWidth,height=v?.height??innerHeight
    const rect=node.getBoundingClientRect()
    const x=menu.x+rect.width>left+width-8?menu.x-rect.width:menu.x
    const y=menu.y+rect.height>top+height-8?menu.y-rect.height:menu.y
    // Place using measured size, not a guessed menu width or item count.
    node.style.left=Math.max(left+8,Math.min(x,left+width-rect.width-8))+'px'
    node.style.top=Math.max(top+8,Math.min(y,top+height-rect.height-8))+'px'
    if(menu.keyboard) node.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true})
    return ()=>{if(node.matches(':popover-open'))node.hidePopover()}
  },[menu])
  return <div ref={ref} popover="manual" data-community-menu="" role="menu" aria-label="快捷操作" className={styles.menu}
    style={{left:menu.x,top:menu.y}}
    onContextMenu={e=>{e.preventDefault();e.stopPropagation()}}
    onPointerDown={e=>e.stopPropagation()}
    onClick={e=>e.stopPropagation()}
    onKeyDown={e=>{
      const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      const index=buttons.indexOf(document.activeElement as HTMLButtonElement)
      if(e.key==='Tab'){setMenu(null);return}
      if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)||!buttons.length)return
      e.preventDefault()
      buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowDown'?1:buttons.length-1)+buttons.length)%buttons.length]?.focus()
    }}>
    {menu.items.map((item,i)=><button key={i} type="button" role="menuitem" disabled={item.disabled} data-danger={item.danger||undefined} className={styles.item}
      onClick={()=>{
        const action = menu.anchor.isConnected && menu.source.resolve(menu.anchor)?.find(next=>next.label===item.label && !next.disabled)
        setMenu(null)
        if (action) void action.action()
      }}>{item.label}</button>)}
  </div>
}
