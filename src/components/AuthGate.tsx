'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import {
  getSession,
  login,
  clearSession,
  clearStoredSession,
  tryRestoreSessionFromAuth,
  type UserSession,
} from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import styles from '@/styles/auth.module.css'
import { UserColorProvider } from '@/lib/user-colors'
import { BASE_PATH } from '@/lib/constants'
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

  useEffect(() => {
    let active = true
    const restore = async () => {
      try {
        await tryRestoreSessionFromAuth()
      } catch {
        clearSession()
      } finally {
        if (active) {
          setSession(getSession())
          setAuthChecked(true)
        }
      }
    }
    void restore()
    return () => { active = false }
  }, [])

  // Supabase 会话在其他标签页退出或刷新失败时，立即同步页面状态。
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, authSession) => {
      if (event === 'SIGNED_OUT' || !authSession) {
        clearStoredSession()
        setSession(null)
        window.dispatchEvent(new CustomEvent('user-session-changed'))
      }
    })
    return () => subscription.unsubscribe()
  }, [])

  // 定期检查封禁状态（30 秒一次），封禁中则自动退登
  useEffect(() => {
    const interval = setInterval(async () => {
      const s = getSession()
      if (!s) return
      const { data } = await supabase.rpc('check_ban', { p_user_id: s.userId })
      const banned = data ?? (Array.isArray(data) ? data[0] : null)
      if (banned) {
        clearSession()
        setSession(null)
        window.dispatchEvent(new CustomEvent('user-session-changed'))
      }
    }, 30000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    const handler = () => setSession(getSession())
    window.addEventListener('user-session-changed', handler)
    return () => window.removeEventListener('user-session-changed', handler)
  }, [])

  useEffect(() => {
    const interval = setInterval(() => {
      setSession((prev) => {
        const s = getSession()
        if (prev?.userId !== s?.userId || prev?.username !== s?.username) {
          return s
        }
        return prev
      })
    }, 5000)
    return () => clearInterval(interval)
  }, [])

  const handleLoginSuccess = useCallback((s: UserSession) => {
    setSession(s)
    window.dispatchEvent(new CustomEvent('user-session-changed'))
  }, [])

  // Realtime 订阅 + 浏览器通知（必须在条件 return 之前调用，保障 hooks 顺序）
  useBrowserNotifications(session?.userId ?? null)

  if (!mounted || !authChecked) return null
  if (!session) return <LoginScreen onSuccess={handleLoginSuccess} />

  return (
    <UserColorProvider>
      {children}
    </UserColorProvider>
  )
}

/* ==============================================================
   LoginScreen — 全屏登录界面
   ============================================================== */

function LoginScreen({
  onSuccess,
}: {
  onSuccess: (session: UserSession) => void
}) {
  const [name, setName] = useState('')
  const [credential, setCredential] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null)
  const [bannedUntil, setBannedUntil] = useState<string | null>(null)
  const [banDismissed, setBanDismissed] = useState(false)

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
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
    [name, credential, onSuccess],
  )

  const untilStr = bannedUntil
    ? new Date(bannedUntil).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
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
              autoFocus
              maxLength={20}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="auth-cred">密码 / 学号</label>
            <input
              id="auth-cred"
              type="password"
              placeholder="未设密码则填 8 位学号，已设密码则填密码"
              value={credential}
              onChange={(e) => setCredential(e.target.value)}
            />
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
