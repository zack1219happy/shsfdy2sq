/* ============================================
   useCodeCopy — 代码块复制、下载按钮事件委托 hook

   监听容器上的 click 事件，通过 [data-code-copy-btn]
   捕获复制按钮点击，将对应 code 块内容写入剪贴板。
   ============================================ */

'use client'

import { copyText } from '@/lib/clipboard'
import { useEffect, type RefObject } from 'react'
import { codeActionsHtml, downloadCode } from './code-block'
import { showErrorToast } from './toast'

const COPIED_HTML =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-right:4px"><polyline points="20 6 9 17 4 12"/></svg>已复制'

const FAILED_HTML =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-right:4px"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>失败'

export function useCodeCopy(containerRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    // Raw HTML <pre><code> blocks bypass the Markdown renderer.
    const decorate = () => {
      for (const pre of el.querySelectorAll('pre')) {
        if (pre.closest('.code-block-wrapper')) continue
        const code = pre.querySelector('code')
        if (!code) continue
        const language = Array.from(code.classList).find(c => c.startsWith('language-'))?.slice(9) || ''
        const wrapper = document.createElement('div')
        wrapper.className = 'code-block-wrapper'
        wrapper.dataset.codeLang = language
        const header = document.createElement('div')
        header.className = 'code-block-header'
        const label = document.createElement('span')
        label.className = 'code-lang'
        label.textContent = language || 'text'
        header.append(label)
        header.insertAdjacentHTML('beforeend', codeActionsHtml)
        pre.before(wrapper)
        wrapper.append(header, pre)
      }
    }
    decorate()
    const observer = new MutationObserver(records => {
      if (records.some(r => Array.from(r.addedNodes).some(n => n instanceof Element && (n.matches('pre') || n.querySelector('pre'))))) decorate()
    })
    observer.observe(el, {childList:true,subtree:true})
    const feedback = new Map<HTMLButtonElement, {html:string,timer:ReturnType<typeof setTimeout>}>()

    const handler = async (e: MouseEvent) => {
      const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-code-copy-btn], [data-code-download-btn]')
      if (!btn) return
      const wrapper = btn.closest<HTMLElement>('.code-block-wrapper')
      if (!wrapper) return
      const code = wrapper.querySelector('pre code')
      const source = code?.textContent ?? wrapper.dataset.codeSource
      if (source === undefined || source === null) return
      e.preventDefault()
      if (btn.hasAttribute('data-code-download-btn')) {
        try { downloadCode(source, wrapper.dataset.codeLang || '') } catch { showErrorToast('代码下载失败') }
        return
      }
      const previous = feedback.get(btn)
      const original = previous?.html ?? btn.innerHTML
      if (previous) clearTimeout(previous.timer)
      try {
        await copyText(source)
        btn.innerHTML = COPIED_HTML
      } catch {
        btn.innerHTML = FAILED_HTML
      }
      const timer = setTimeout(() => { btn.innerHTML = original; feedback.delete(btn) }, 2000)
      feedback.set(btn, {html:original,timer})
    }

    el.addEventListener('click', handler)
    return () => {
      observer.disconnect()
      el.removeEventListener('click', handler)
      for (const [btn, item] of feedback) { clearTimeout(item.timer); btn.innerHTML = item.html }
    }
  }, [containerRef])
}
