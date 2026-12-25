'use client'

import { useEffect } from 'react'
import { communityImagePath, resolveCommunityImage } from '@/lib/protected-images'
import { showErrorToast } from '@/lib/toast'
import { downloadCachedAttachment, installOfflineResourceDisplay } from '@/lib/offline-resource-display'

interface ElectronAPI {
  isElectron?: boolean
  openExternal: (href: string) => void
}

interface ElectronWindow extends Window {
  electronAPI?: ElectronAPI
}

/* ==============================================================
   ExternalLinkHandler — 全局外部链接处理

   通过事件委托监听所有 <a> 点击：
   - 外部链接（http(s):// 且非本站）→ 新标签页打开
   - 内部链接 → 保持默认行为（当前页导航）
   ============================================================== */

/**
 * 全局外部链接处理组件
 *
 * 挂载在 layout.tsx 中，通过事件委托处理所有外部链接的点击。
 * 覆盖所有内容区域：WikiContent、编辑器预览、评论区等。
 */
export default function ExternalLinkHandler({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if(e.defaultPrevented || e.button!==0 || !(e.target instanceof Element)) return
      const a = e.target.closest<HTMLAnchorElement>('a[href]')
      if (!a) return

      const href = a.getAttribute('href')
      if (!href || a.hasAttribute('download') || href.startsWith('blob:')) return

      // 跳过 JavaScript 链接、锚点、邮件链接等
      if (
        href.startsWith('javascript:') ||
        href.startsWith('#') ||
        href.startsWith('mailto:') ||
        href.startsWith('tel:')
      ) {
        return
      }

      // 判断是否是外部链接
      try {
        const url = new URL(href, window.location.origin)
        if ((url.protocol==='http:'||url.protocol==='https:') && url.origin !== window.location.origin) {
          const electronWindow = window as ElectronWindow
          if(communityImagePath(url.href)){
            e.preventDefault();e.stopPropagation()
            const external=electronWindow.electronAPI?.isElectron
            const newTab=external?null:window.open('about:blank','_blank')
            if(newTab)newTab.opener=null
            void resolveCommunityImage(url.href).then(signed=>{
              if(!signed){newTab?.close();showErrorToast('图片暂不可访问');return}
              if(external)electronWindow.electronAPI?.openExternal(signed)
              else if(newTab)newTab.location.href=signed
              else showErrorToast('浏览器未允许打开新标签页')
            })
            return
          }
          if (downloadCachedAttachment(url.href)) { e.preventDefault(); e.stopPropagation(); return }
          if(!electronWindow.electronAPI?.isElectron && (e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||a.target))return
          e.preventDefault()
          e.stopPropagation()
          // Electron 环境走系统浏览器打开
          if (electronWindow.electronAPI?.isElectron) {
            electronWindow.electronAPI.openExternal(url.href)
          } else {
            window.open(href, '_blank', 'noopener,noreferrer')
          }
        }
        // 同源链接保持默认行为（当前页导航）
      } catch {
        // 无法解析的 URL（如纯相对路径）→ 保持默认行为
      }
    }

    document.addEventListener('click', handler)
    const stopResources=installOfflineResourceDisplay()
    return () => { document.removeEventListener('click', handler); stopResources() }
  }, [])

  return <>{children}</>
}
