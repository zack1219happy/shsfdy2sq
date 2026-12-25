'use client'

import { useEffect, useLayoutEffect, useRef, useCallback, useMemo, useState } from 'react'
import { getSession, getSessionIdentity } from '@/lib/auth'
import { draftStorageKey, readStoredDraft } from '@/lib/draft-storage'
import { showErrorToast } from '@/lib/toast'

/* ==============================================================
   useAutoSave - 通用草稿实时保存 Hook

   - data 变化时实时写入 localStorage
   - beforeunload（关闭/刷新）时保存
   - 组件卸载（Next.js 客户端路由跳转）时保存
   - 提供 clearDraft() 清除草稿
   ============================================================== */

// Keep old unowned drafts untouched; they cannot safely be attributed to an account.

export interface UseAutoSaveOptions<T> {
  /** 草稿目标键（自动按当前账号隔离） */
  key: string
  /** 要保存的数据 */
  data: T
  /** 是否启用自动保存（表单有内容时才启用） */
  enabled: boolean
  /** 编辑表单关闭时保留旧草稿；仅在实际编辑中清空内容时清除。 */
  active?: boolean
  /** Private message drafts live only in this tab/session, not the durable public archive. */
  privateDraft?: boolean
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
  privateDraft = false,
}: UseAutoSaveOptions<T>) {
  const [owner] = useState(() => getSession()?.userId ?? null)
  const [sessionIdentity] = useState(getSessionIdentity)
  const storageKey = draftStorageKey(owner, key)
  const storage = useCallback(() => privateDraft ? sessionStorage : localStorage, [privateDraft])
  const serialized = useMemo(() => {
    if (!enabled) return null
    try { return JSON.stringify(data) } catch { return null }
  }, [data, enabled])
  const latest = useRef({ storageKey, serialized, enabled, active })
  const previous = useRef({ storageKey, enabled: false })
  const cleared = useRef<{ storageKey: string | null; serialized: string | null } | null>(null)
  const warned = useRef(false)

  const reportFailure = useCallback(() => {
    if (warned.current) return
    warned.current = true
    showErrorToast('草稿自动保存失败，请保留当前页面或复制正文')
  }, [])

  const save = useCallback(() => {
    const current = latest.current
    if (!current.storageKey || getSessionIdentity() !== sessionIdentity || !current.active || !current.enabled) return
    if (cleared.current?.storageKey === current.storageKey && cleared.current.serialized === current.serialized) return
    if (current.serialized === null) { reportFailure(); return }
    try {
      storage().setItem(current.storageKey, JSON.stringify({
        data: JSON.parse(current.serialized),
        savedAt: new Date().toISOString(),
      }))
      warned.current = false
    } catch { reportFailure() }
  }, [reportFailure, sessionIdentity, storage])

  useLayoutEffect(() => {
    latest.current = { storageKey, serialized, enabled, active }
    const old = previous.current
    previous.current = { storageKey, enabled }
    if (cleared.current && (cleared.current.storageKey !== storageKey || cleared.current.serialized !== serialized)) {
      cleared.current = null
    }
    if (storageKey && getSessionIdentity() === sessionIdentity && active && !enabled && old.storageKey === storageKey && old.enabled) {
      // 首次挂载时的空表单不删除旧草稿；只处理用户真正清空内容的变化。
      try { storage().removeItem(storageKey) } catch { reportFailure() }
      return
    }
    save()
  }, [storageKey, serialized, enabled, active, save, reportFailure, sessionIdentity, storage])

  useEffect(() => {
    window.addEventListener('beforeunload', save)
    return () => {
      window.removeEventListener('beforeunload', save)
      save()
    }
  }, [save])

  // A callback retained by an async submit belongs to that render's snapshot.
  // Never clear a later edit (including one saved by a newly mounted form).
  const clearDraft = useCallback((): boolean => {
    if (!storageKey || getSessionIdentity() !== sessionIdentity) return false
    if (latest.current.storageKey !== storageKey || latest.current.serialized !== serialized) return false
    try {
      const disk = storage().getItem(storageKey)
      if (disk && JSON.stringify(JSON.parse(disk).data) !== serialized) return false
      storage().removeItem(storageKey)
      cleared.current = { storageKey, serialized }
      previous.current = { storageKey, enabled: false }
      return true
    } catch { reportFailure(); return false }
  }, [storageKey, serialized, reportFailure, sessionIdentity, storage])

  return { clearDraft, save }
}

/**
 * 从 localStorage 恢复草稿
 */
export function loadDraft<T>(key: string, privateDraft = false): T | null {
  if (typeof window === 'undefined') return null
  try { return readStoredDraft<T>(privateDraft ? sessionStorage : localStorage, draftStorageKey(getSession()?.userId, key)) } catch { return null }
}

/** Use with a component keyed by its account and editing target. */
export function useTextDraft(key: string, privateDraft = false) {
  const [text, setText] = useState(() => { const draft=loadDraft<unknown>(key, privateDraft); return typeof draft==='string'?draft:'' })
  const { clearDraft } = useAutoSave({ key, data: text, enabled: text !== '', privateDraft })
  return { text, setText, clearDraft }
}
