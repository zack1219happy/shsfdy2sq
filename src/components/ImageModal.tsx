'use client'

import { useEffect, useState, useCallback } from 'react'
import Modal from '@/components/Modal'
import styles from '@/styles/image-modal.module.css'

/**
 * 图片放大查看弹窗
 *
 * 通过事件委托监听所有带 data-image-modal 属性的图片点击，
 * 展示悬浮放大图片。
 * 适用于静态导出（GitHub Pages），不依赖任何路由或动态导入。
 */
export default function ImageModal() {
  const [src, setSrc] = useState<string | null>(null)

  const close = useCallback(() => setSrc(null), [])

  // 事件委托：监听所有带 data-image-modal 的图片点击
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'IMG' && target.hasAttribute('data-image-modal')) {
        setSrc((target as HTMLImageElement).src)
      }
    }
    document.addEventListener('click', handler, true)
    return () => document.removeEventListener('click', handler, true)
  }, [])

  if (!src) return null

  return <Modal title="查看图片" onClose={close} variant="image">
    {/* eslint-disable-next-line @next/next/no-img-element -- 任意尺寸的用户图片 */}
    <img src={src} alt="" className={styles.image} />
  </Modal>
}
