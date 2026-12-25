'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { COMMUNITY_REQUEST_TIMEOUT_MS } from '@/lib/network-policy'
import Modal from '@/components/Modal'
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
  type AccountBan,
  isAuthTransitionInProgress,
} from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import styles from '@/styles/auth.module.css'
import { UserColorProvider } from '@/lib/user-colors'
import { BASE_PATH, SHANGHAI_TIME_ZONE, SUPABASE_URL } from '@/lib/constants'
import { loadOffline, syncOffline, offlineBridge, getOfflineState, hasCurrentSnapshot, setOfflinePresentation, isOfflinePresentation, OFFLINE_AUTOSYNC_INTERVAL_MS } from '@/lib/offline'
import dynamic from 'next/dynamic'
const BanReason = dynamic(() => import('./BanReason'), { ssr: false, loading: () => <p role="status">加载封禁原因…</p> })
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
  const [ban, setBan] = useState<AccountBan | null>(null)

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
      const next = getSession()
      const notice = (event as CustomEvent<{ ban?: AccountBan }>).detail?.ban
      setBan(next ? null : notice ?? null)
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
        if (isOfflinePresentation() || isAuthTransitionInProgress()) return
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
                  cache: 'no-store', signal: AbortSignal.timeout(COMMUNITY_REQUEST_TIMEOUT_MS),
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

  // 活跃时每分钟核验；启动、恢复、重新联网时立即核验，留出五分钟退登期限的余量。
  const userId = session?.userId
  useEffect(() => {
    if (!userId || !offlineBridge()) return
    let active = true
    let checking = false
    let timer: number | undefined
    const refresh = async () => {
      if (!active || checking) return
      checking = true
      window.clearTimeout(timer)
      let delay = OFFLINE_AUTOSYNC_INTERVAL_MS
      try {
        await loadOffline()
        if (!active) return
        const s = getOfflineState()
        if (!s.enabled || !navigator.onLine) return
        const age = Date.now()-Date.parse(s.snapshot?.syncedAt ?? '')
        if (hasCurrentSnapshot(s.snapshot) && Number.isFinite(age) && age >= 0 && age < OFFLINE_AUTOSYNC_INTERVAL_MS) {
          delay = Math.max(1000,OFFLINE_AUTOSYNC_INTERVAL_MS-age)
          return
        }
        await syncOffline()
      } finally {
        checking = false
        if (active) timer = window.setTimeout(refresh,delay)
      }
    }
    void refresh()
    window.addEventListener('online', refresh)
    return () => {
      active = false
      window.clearTimeout(timer)
      window.removeEventListener('online', refresh)
    }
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
    const catchUp = () => { void check(true) }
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
    setBan(null)
    setSession(s)
    window.dispatchEvent(new CustomEvent('user-session-changed'))
  }, [])

  // Realtime 订阅 + 浏览器通知（必须在条件 return 之前调用，保障 hooks 顺序）
  useBrowserNotifications(session?.userId ?? null)

  if (!mounted || !authChecked) return <div className={styles.startup}><CommunityLoading label="正在连接社区…" /></div>
  if (!session && !presentation) return <LoginScreen key={ban ? ban.userId + ban.until : "login"} initialBan={ban} onSuccess={handleLoginSuccess} onPresent={canPresent ? () => {
    setOfflinePresentation(true)
    setPresentation(true)
  } : undefined} />

  return (
    <UserColorProvider key={session ? JSON.stringify([session.userId,session.sessionEpoch??session.loginTime]) : "offline-public"}>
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
  initialBan,
  onPresent,
}: {
  onSuccess: (session: UserSession) => void
  initialBan: AccountBan | null
  onPresent?: () => void
}) {
  const [name, setName] = useState('')
  const [credential, setCredential] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [ban, setBan] = useState<AccountBan | null>(initialBan)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ban) return
    const tick = () => {
      const current = Date.now()
      setNow(current)
      if (Date.parse(ban.until) <= current) setBan(null)
    }
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [ban])
  const remaining = ban ? Math.max(0, Math.ceil((Date.parse(ban.until) - now) / 1000)) : 0
  const remainingText = [Math.floor(remaining / 86400) && Math.floor(remaining / 86400) + '天',
    Math.floor(remaining / 3600) % 24 && Math.floor(remaining / 3600) % 24 + '小时',
    Math.floor(remaining / 60) % 60 && Math.floor(remaining / 60) % 60 + '分钟',
    remaining % 60 + '秒'].filter(Boolean).join(' ')
  const reason = ban?.reason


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
      setBan(null)

      if (!name.trim()) {
        setMessage({ type: 'error', text: '请输入姓名' })
        return
      }
      if (!credential.trim()) {
        setMessage({ type: 'error', text: '请输入密码或学号' })
        return
      }

      setLoading(true)
      const result = await login(name.trim(), credential.trim()).catch(() => ({ success: false, message: "登录服务暂时不可用，请稍后重试", ban: undefined }))
      setLoading(false)

      if (result.success) {
        const s = getSession()
        if (s) onSuccess(s)
      } else {
        if (result.ban) {
          setNow(Date.now())
          setBan(result.ban)
        } else {
          setMessage({ type: 'error', text: result.message })
        }
      }
    },
    [name, credential, onSuccess, loading, nameError, credentialError, revealAll],
  )

  const untilStr = ban
    ? new Date(ban.until).toLocaleString('zh-CN', {
        timeZone: SHANGHAI_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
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
              disabled={loading}
              onChange={(e) => { setName(e.target.value); setBan(null); setMessage(null) }}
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
              disabled={loading}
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
      {ban && remaining > 0 && (
        <Modal title="账号已被封禁" onClose={() => { setBan(null); setCredential("") }} size="compact" dismissOnBackdrop={false}>
            <p className={styles.banBody}>账号：{ban.username}</p>
            {reason?.trim() && <BanReason reason={reason} />}
            <p className={styles.banExpiry}>
              至 {untilStr}（北京时间）解禁<br />剩余 {remainingText}
            </p>
            <button
              className={styles.banDismissBtn}
              onClick={() => { setBan(null); setCredential("") }}
            >
              返回登录 / 切换账号
            </button>
        </Modal>
      )}
    </div>
  )
}
