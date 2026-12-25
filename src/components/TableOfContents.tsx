'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import Link from 'next/link'
import type { WikiBacklink } from '@/lib/wiki-discovery'
import type { Heading } from '@/lib/markdown'
import FaIcon from '@/components/FaIcon'
import styles from '@/styles/toc.module.css'

/**
 * 计算 TOC 是否可见：内容右边缘 + TOC 宽度 + gap ≤ 视口宽度
 *
 * 内容右边缘 = marginLeft + 内容 max-width + padding
 * 对于 wiki/agreement 页面：文章 max-width: 800px, padding: 24px, gap: 24px
 * 文章居中在 flex:1 容器内，但实际位置取决于容器可用空间
 *
 * 这里采用保守策略：用 document.body 的第一个 .page-content 测量内容区域右边界
 */
function checkTocSpace(): boolean {
  if (typeof document === 'undefined') return false

  const html = document.documentElement
  const style = getComputedStyle(html)
  const sidebarW = parseFloat(style.getPropertyValue('--sidebar-width')) || 60
  const filepadW = parseFloat(style.getPropertyValue('--filepad-width')) || 0
  const contentMax = parseFloat(style.getPropertyValue('--content-max-width')) || 800

  // 内容区域起始 = sidebar + filepad
  const contentStart = sidebarW + filepadW

  // 内容实际可用空间 = 视口 - contentStart
  const availableForContent = window.innerWidth - contentStart

  // 如果内容区连 max-width 都放不下，那 TOC 更没空间
  if (availableForContent < contentMax) return false

  // TOC 需要：width + right gap(24px) + 与内容间距(24px)
  const tocW = html.getAttribute('data-toc-visible') === 'true'
    ? (parseFloat(html.style.getPropertyValue('--toc-actual-width')) || 240)
    : 240
  const tocNeed = tocW + 24 + 24

  // 内容区需要的实际宽度 = min(contentMax, availableForContent中扣除TOC后的)
  // 如果 availableForContent >= contentMax + tocNeed，则 TOC 可以显示
  return availableForContent >= contentMax + tocNeed
}

function updateTocVisibility() {
  if (typeof document === 'undefined') return
  const visible = checkTocSpace()
  const html = document.documentElement
  html.setAttribute('data-toc-visible', visible ? 'true' : 'false')

  // 同步设置 TOC 宽度为视口比例
  if (visible) {
    const contentStart = (parseFloat(getComputedStyle(html).getPropertyValue('--sidebar-width')) || 60)
      + (parseFloat(getComputedStyle(html).getPropertyValue('--filepad-width')) || 0)
    const availableForContent = window.innerWidth - contentStart
    const contentMax = parseFloat(getComputedStyle(html).getPropertyValue('--content-max-width')) || 800
    // TOC 占用剩余空间中合理比例的部分
    const remaining = availableForContent - contentMax - 24 - 24 // gap between content and toc, and toc right gap
    // TOC 宽度在 180px ~ 280px 之间，按剩余空间缩放
    const tocWidth = Math.max(180, Math.min(280, remaining))
    html.style.setProperty('--toc-actual-width', `${tocWidth}px`)
  }
}

interface Props {
  headings: Heading[]
  /** 是否处于编辑模式（可选，用于原子编辑器） */
  isEditing?: boolean
  /** 切换编辑/阅读模式回调 */
  onToggleEdit?: () => void
  backlinks?: WikiBacklink[]
  extra?: React.ReactNode
  historyOnly?: boolean
}

export default function TableOfContents({ headings, isEditing, onToggleEdit, backlinks = [], extra, historyOnly = false }: Props) {
  const [activeId, setActiveId] = useState<string>('')
  const observerRef = useRef<IntersectionObserver | null>(null)

  useEffect(() => {
    if (headings.length === 0) return

    const timer = setTimeout(() => {
      observerRef.current = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              setActiveId(entry.target.id)
              break
            }
          }
        },
        { rootMargin: '-80px 0px -60% 0px', threshold: 0.6 }
      )

      headings.forEach((h) => {
        const el = document.getElementById(h.id)
        if (el) observerRef.current?.observe(el)
      })
    }, 100)

    return () => {
      clearTimeout(timer)
      observerRef.current?.disconnect()
    }
  }, [headings])

  // TOC 显隐：根据实际可用空间动态计算（感知 FilePad 折叠 + 窗口大小）
  useEffect(() => {
    if (!historyOnly && headings.length === 0 && backlinks.length === 0) {
      document.documentElement.removeAttribute('data-toc-visible')
      return
    }

    const handle = () => updateTocVisibility()
    handle()

    window.addEventListener('resize', handle)
    // FilePad 折叠/展开会触发 transition，用 MutationObserver 监听 --filepad-width 变化
    const mo = new MutationObserver(() => handle())
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })

    return () => {
      window.removeEventListener('resize', handle)
      mo.disconnect()
      document.documentElement.removeAttribute('data-toc-visible')
    }
  }, [headings, backlinks.length, historyOnly])

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [])

  const scrollToBottom = useCallback(() => {
    window.scrollTo({
      top: document.body.scrollHeight,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [])

  return (
    <aside className={styles.toc}>
      <div className={styles.titleRow}>
        <span className={styles.title}>{historyOnly ? "历史版本" : "目录"}</span>
        <div className={styles.navBtns}>
          {/* 编辑模式切换按钮 */}
          {!historyOnly && onToggleEdit && (
            <button
              className={`${styles.navBtn} ${styles.editToggle} ${isEditing ? styles.editActive : ''}`}
              onClick={onToggleEdit}
              title={isEditing ? '切换为阅读模式' : '切换为编辑模式'}
              aria-label={isEditing ? '切换为阅读模式' : '切换为编辑模式'}
            >
              <FaIcon name={isEditing ? 'eye' : 'pen'} />
            </button>
          )}
          <button
            className={styles.navBtn}
            onClick={scrollToTop}
            title="回到顶部"
            aria-label="回到顶部"
          >
            <FaIcon name="arrow-up" />
          </button>
          <button
            className={styles.navBtn}
            onClick={scrollToBottom}
            title="跳到底部"
            aria-label="跳到底部"
          >
            <FaIcon name="arrow-down" />
          </button>
        </div>
      </div>

      {!historyOnly && headings.length > 0 ? (
        <ul className={styles.list}>
          {headings.map((h) => (
            <li key={h.id} className={h.level === 2 ? styles.h2 : styles.h3}>
              <a
                href={`#${encodeURIComponent(h.id)}`}
                className={activeId === h.id ? styles.active : undefined}
                onClick={(e) => {
                  // Keep native link behavior for opening a heading in a new tab.
                  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
                  const target = document.getElementById(h.id)
                  if (!target) return
                  e.preventDefault()
                  // A heading jump is a reading-position change, not a new page.
                  // Preserve Next.js's existing history state and the previous page.
                  history.replaceState(history.state, '', `#${encodeURIComponent(h.id)}`)
                  target.scrollIntoView({ behavior: 'smooth' })
                  setActiveId(h.id)
                }}
              >
                {h.text}
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {extra}
      {backlinks.length > 0 && (
        <section className={styles.backlinks} aria-label="被提到">
          <div className={styles.backlinkTitle}>被提到</div>
          <ul className={styles.list}>
            {backlinks.map((page) => (
              <li key={page.slug}>
                <Link
                  href={page.slug === 'home' ? '/wiki' : '/wiki/page?slug=' + encodeURIComponent(page.slug)}
                  title={page.title}
                >
                  {page.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}
