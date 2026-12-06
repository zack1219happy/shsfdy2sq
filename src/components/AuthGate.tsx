'use client'

import { textError, invalidField } from '@/lib/form-validation'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import {
  getSession,
  login,
  clearStoredSession,
  SESSION_KEY,
  SESSION_CHECK_INTERVAL_MS,
  tryRestoreSessionFromAuth,
  type UserSession,
} from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import styles from '@/styles/auth.module.css'
import { UserColorProvider } from '@/lib/user-colors'
import { BASE_PATH, SHANGHAI_TIME_ZONE, SUPABASE_URL } from '@/lib/constants'
import { loadOffline, syncOffline, offlineBridge, getOfflineState, setOfflinePresentation, isOfflinePresentation } from '@/lib/offline'
import { useBrowserNotifications } from '@/lib/useBrowserNotifications'

/* ==============================================================
   AuthGate — 页面级登录门

   包裹整个 wiki 内容区域：
   - 未登录 → 全屏登录界面
   - 已登录 → 渲染 children
   ============================================================== */

/** 空订阅：仅用于 SSR/hydration 阶段区分客户端挂载状态 */
const emptySubscribe = () => () => {}

interface Props {
  children: React.ReactNode
}

export default function AuthGate({ children }: Props) {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const [session, setSession] = useState<UserSession | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [presentation, setPresentation] = useState(false)
  const [canPresent, setCanPresent] = useState(false)
  const [bannedUntil, setBannedUntil] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const showCached = () => {
      const state = getOfflineState()
      if (!active || !offlineBridge() || !state.enabled || !state.snapshot) return false
      setOfflinePresentation(true)
      setPresentation(true)
      setSession(null)
      return true
    }
    const syncSession = (event: Event) => {
      const until = (event as CustomEvent<{ bannedUntil?: string }>).detail?.bannedUntil
      if (until) setBannedUntil(until)
      const next = getSession()
      if (!next && !navigator.onLine && showCached()) return
      setSession(next)
    }
    const syncStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY || event.key === null) setSession(getSession())
    }
    window.addEventListener('user-session-changed', syncSession)
    window.addEventListener('storage', syncStorage)

    // 只有 SDK 明确登出时才清理；初始化和临时错误不等于退登。
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        if (isOfflinePresentation()) return
        clearStoredSession()
        if (!navigator.onLine && showCached()) return
        setSession(null)
      }
    })

    const restore = async () => {
      try {
        if (offlineBridge()) {
          await loadOffline()
          if (!active) return
          const cached = getOfflineState()
          const available = cached.enabled && !!cached.snapshot
          setCanPresent(available)
          if (available && sessionStorage.getItem('community-force-presentation-once')) {
            sessionStorage.removeItem('community-force-presentation-once')
            if (showCached()) return
          }
          if (available && !sessionStorage.getItem('community-skip-offline-once')) {
            // A disconnected desktop may still have a working local network,
            // so navigator.onLine alone does not establish backend availability.
            if (!navigator.onLine) {
              if (!getSession() && showCached()) return
            } else {
              try {
                const response = await fetch(new URL('/auth/v1/health', SUPABASE_URL), {
                  headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
                  cache: 'no-store', signal: AbortSignal.timeout(2500),
                })
                if (!response.ok) throw new Error('社区服务暂不可用')
              } catch {
                if (showCached()) return
              }
            }
          }
          sessionStorage.removeItem('community-skip-offline-once')
        }
        await tryRestoreSessionFromAuth()
      }
      finally {
        if (active) {
          if (!isOfflinePresentation()) setSession(getSession())
          setAuthChecked(true)
        }
      }
    }
    void restore()
    return () => {
      active = false
      subscription.unsubscribe()
      window.removeEventListener('user-session-changed', syncSession)
      window.removeEventListener('storage', syncStorage)
    }
  }, [])

  // 五分钟检查一次；重新联网或回到前台时按最近成功检查时间补查。
  const userId = session?.userId
  useEffect(() => {
    if (!userId || !offlineBridge()) return
    const refresh = async () => {
      await loadOffline()
      const s = getOfflineState()
      if (s.enabled && (!s.snapshot || !s.snapshot.emojiLibraries || !s.snapshot.wikiAssets || Date.now() - Date.parse(s.snapshot.syncedAt) > 5 * 60 * 1000)) await syncOffline()
    }
    void refresh()
    const timer = window.setInterval(refresh, 5 * 60 * 1000)
    window.addEventListener('online', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('online', refresh) }
  }, [userId])
  useEffect(() => {
    if (!userId) return
    const check = async (force = false) => {
      if (!getSession()) {
        if (!navigator.onLine && offlineBridge() && getOfflineState().enabled && getOfflineState().snapshot) {
          setOfflinePresentation(true)
          setPresentation(true)
        }
        setSession(null)
        return
      }
      await tryRestoreSessionFromAuth(force)
      setSession(getSession())
    }
    const catchUp = () => { void check() }
    const onVisibility = () => { if (!document.hidden) catchUp() }
    const timer = window.setInterval(() => { void check(true) }, SESSION_CHECK_INTERVAL_MS)
    window.addEventListener('online', catchUp)
    window.addEventListener('focus', catchUp)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', catchUp)
      window.removeEventListener('focus', catchUp)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [userId])

  const handleLoginSuccess = useCallback((s: UserSession) => {
    setBannedUntil(null)
    setSession(s)
    window.dispatchEvent(new CustomEvent('user-session-changed'))
  }, [])

  // Realtime 订阅 + 浏览器通知（必须在条件 return 之前调用，保障 hooks 顺序）
  useBrowserNotifications(session?.userId ?? null)

  if (!mounted || !authChecked) return <div className={styles.startup} role="status">正在连接社区…</div>
  if (!session && !presentation) return <LoginScreen key={bannedUntil ?? "login"} initialBannedUntil={bannedUntil} onSuccess={handleLoginSuccess} onPresent={canPresent ? () => {
    setOfflinePresentation(true)
    setPresentation(true)
  } : undefined} />

  return (
    <UserColorProvider>
      {presentation && <div className={styles.presentationBanner} role="status">
        <span>离线展示 · 仅查看已同步内容，无需登录</span>
        <button type="button" onClick={() => {
          sessionStorage.setItem('community-skip-offline-once', '1')
          setOfflinePresentation(false)
          window.location.reload()
        }}>返回联网模式</button>
      </div>}
      {children}
    </UserColorProvider>
  )
}

/* ==============================================================
   LoginScreen — 全屏登录界面
   ============================================================== */

function LoginScreen({
  onSuccess,
  initialBannedUntil,
  onPresent,
}: {
  onSuccess: (session: UserSession) => void
  initialBannedUntil: string | null
  onPresent?: () => void
}) {
  const [name, setName] = useState('')
  const [credential, setCredential] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [bannedUntil, setBannedUntil] = useState<string | null>(initialBannedUntil)
  const [banDismissed, setBanDismissed] = useState(false)

  const { touch, revealAll, isVisible } = useValidationVisibility()
  const nameError = textError(name,20,'姓名或用户名')
  const showNameError = isVisible('name')
  const showCredentialError = isVisible('credential')
  const credentialError = credential.trim() ? '' : '请输入密码或学号'
  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      revealAll()
      if (loading || nameError || credentialError) return
      setMessage(null)
      setBanDismissed(false)

      if (!name.trim()) {
        setMessage({ type: 'error', text: '请输入姓名' })
        return
      }
      if (!credential.trim()) {
        setMessage({ type: 'error', text: '请输入密码或学号' })
        return
      }

      setLoading(true)
      const result = await login(name.trim(), credential.trim())
      setLoading(false)

      if (result.success) {
        const s = getSession()
        if (s) onSuccess(s)
      } else {
        if (result.bannedUntil) {
          setBannedUntil(result.bannedUntil)
        } else {
          setMessage({ type: 'error', text: result.message })
        }
      }
    },
    [name, credential, onSuccess, loading, nameError, credentialError, revealAll],
  )

  const untilStr = bannedUntil
    ? new Date(bannedUntil).toLocaleString('zh-CN', {
        timeZone: SHANGHAI_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''

  return (
    <div className={styles.overlay}>
      <div className={styles.card}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 尺寸由 CSS 控制且 images.unoptimized 已关闭优化，next/image 会引入额外包装元素影响布局 */}
        <img src={`${BASE_PATH}/logo.webp`} alt="" className={styles.cardLogo} />

        <h1>上中二旦社区</h1>
        <p className={styles.cardSubtitle}>上海中学二旦班 · 班级知识库</p>

        <form className={styles.form} onSubmit={handleSubmit}>
          <div className={styles.field}>
            <label htmlFor="auth-name">姓名 / 用户名</label>
            <input
              id="auth-name"
              type="text"
              placeholder="真实姓名或用户名"
              value={name}
              onChange={(e) => setName(e.target.value)}
              {...invalidField(nameError, showNameError)}
              onFocus={() => touch('name')}
            />
            <FieldError error={nameError} visible={showNameError} />
          </div>

          <div className={styles.field}>
            <label htmlFor="auth-cred">密码 / 学号</label>
            <input
              id="auth-cred"
              type="password"
              placeholder="未设密码则填 8 位学号，已设密码则填密码"
              value={credential}
              onChange={(e) => setCredential(e.target.value)}
              {...invalidField(credentialError, showCredentialError)}
              onFocus={() => touch('credential')}
            />
            <FieldError error={credentialError} visible={showCredentialError} />
          </div>

          {message && (
            <div className={`${styles.message} ${message.type === 'error' ? styles.error : styles.success}`}>
              {message.text}
            </div>
          )}

          <button className={styles.submitBtn} type="submit" disabled={loading}>
            {loading ? '登录中…' : '登 录'}
          </button>
        </form>

        {onPresent && <button type="button" className={styles.presentationButton} onClick={onPresent}>无需登录，查看离线资料</button>}
        <p className={styles.pwdNotice}>
          如果你在 2026/7/9 及以前修改过密码，密码可能已被重置为 8 位学号
        </p>
      </div>

      {/* 封禁弹窗 */}
      {bannedUntil && !banDismissed && (
        <div className={styles.banOverlay}>
          <div className={styles.banModal}>
            <div className={styles.banIcon}>🚫</div>
            <h2 className={styles.banTitle}>账号已被封禁</h2>
            <p className={styles.banBody}>
              您因恶意盗号被封禁 3 天
            </p>
            <p className={styles.banExpiry}>
              至 {untilStr} 解禁
            </p>
            <p className={styles.banWarning}>下不为例</p>
            <button
              className={styles.banDismissBtn}
              onClick={() => setBanDismissed(true)}
            >
              我知道了
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
