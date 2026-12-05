'use client'

import { useEffect, useRef, useCallback, useMemo } from 'react'
import { showWarningToast } from '@/lib/toast'

/* ==============================================================
   useAutoSave - 通用草稿实时保存 Hook

   - data 变化时实时写入 localStorage
   - beforeunload（关闭/刷新）时保存
   - 组件卸载（Next.js 客户端路由跳转）时保存
   - 提供 clearDraft() 清除草稿
   ============================================================== */

const DRAFT_PREFIX = 'wiki_draft_'

export interface UseAutoSaveOptions<T> {
  /** localStorage 键名（会自动加 wiki_draft_ 前缀） */
  key: string
  /** 要保存的数据 */
  data: T
  /** 是否启用自动保存（表单有内容时才启用） */
  enabled: boolean
  /** 编辑表单关闭时保留旧草稿；仅在实际编辑中清空内容时清除。 */
  active?: boolean
}

/**
 * 通用草稿实时保存 Hook
 *
 * 使用方式：
 * ```ts
 * const { clearDraft } = useAutoSave({
 *   key: 'forum_new',
 *   data: { title, content },
 *   enabled: title.trim() !== '' || content.trim() !== '',
 * })
 * // 提交成功后：
 * clearDraft()
 * ```
 *
 * 草稿恢复使用 loadDraft(key) 工具函数，在页面加载时调用。
 */
export function useAutoSave<T>({
  key,
  data,
  enabled,
  active = true,
}: UseAutoSaveOptions<T>) {
  const storageKey = DRAFT_PREFIX + key
  const serialized = useMemo(() => {
    if (!enabled) return null
    try { return JSON.stringify(data) } catch { return null }
  }, [data, enabled])
  const latest = useRef({ storageKey, serialized, enabled, active })
  const previous = useRef({ storageKey, enabled: false })
  const cleared = useRef<{ storageKey: string; serialized: string | null } | null>(null)
  const warned = useRef(false)

  const reportFailure = useCallback(() => {
    if (warned.current) return
    warned.current = true
    showWarningToast('草稿自动保存失败，请保留当前页面或复制正文')
  }, [])

  const save = useCallback(() => {
    const current = latest.current
    if (!current.active || !current.enabled) return
    if (cleared.current?.storageKey === current.storageKey && cleared.current.serialized === current.serialized) return
    if (current.serialized === null) { reportFailure(); return }
    try {
      localStorage.setItem(current.storageKey, JSON.stringify({
        data: JSON.parse(current.serialized),
        savedAt: new Date().toISOString(),
      }))
      warned.current = false
    } catch { reportFailure() }
  }, [reportFailure])

  useEffect(() => {
    latest.current = { storageKey, serialized, enabled, active }
    const old = previous.current
    previous.current = { storageKey, enabled }
    if (cleared.current && (cleared.current.storageKey !== storageKey || cleared.current.serialized !== serialized)) {
      cleared.current = null
    }
    if (active && !enabled && old.storageKey === storageKey && old.enabled) {
      // 首次挂载时的空表单不删除旧草稿；只处理用户真正清空内容的变化。
      try { localStorage.removeItem(storageKey) } catch { reportFailure() }
      return
    }
    save()
  }, [storageKey, serialized, enabled, active, save, reportFailure])

  useEffect(() => {
    window.addEventListener('beforeunload', save)
    return () => {
      window.removeEventListener('beforeunload', save)
      save()
    }
  }, [save])

  const clearDraft = useCallback(() => {
    cleared.current = { storageKey, serialized: latest.current.serialized }
    previous.current = { storageKey, enabled: false }
    try { localStorage.removeItem(storageKey) } catch { reportFailure() }
  }, [storageKey, reportFailure])

  return { clearDraft, save }
}

/**
 * 从 localStorage 恢复草稿
 */
export function loadDraft<T>(key: string): T | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed?.data ?? null
  } catch {
    return null
  }
}

/**
 * 检查是否有已保存的草稿
 */
