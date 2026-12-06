'use client'

import { textError, invalidField } from '@/lib/form-validation'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getSession, setPassword, changeUsername, clearSession } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import FaIcon from '@/components/FaIcon'
import { UserName } from '@/components/UserName'
import type { UserSession } from '@/lib/auth'
import styles from '@/styles/auth.module.css'

export default function UserSettingsPage() {
  const router = useRouter()
  const [session] = useState<UserSession | null>(getSession())
  const [realName, setRealName] = useState<string | null>(null)
  const [nameLoaded, setNameLoaded] = useState(false)

  useEffect(() => {
    if (!session) router.push('/')
  }, [router, session])

  // 从数据库获取正确的姓名（通过 SECURITY DEFINER RPC 绕过 RLS）
  useEffect(() => {
    const s = getSession()
    if (!s) return
    supabase.rpc('get_all_users').then(({ data }) => {
      setNameLoaded(true)
      if (!data) return
      const users = data as Array<{ id: string; username: string; name: string }>
      const me = users.find(u => u.id === s.userId)
      if (me?.name) setRealName(me.name)
    })
  }, [])

  if (!session) return null

  return (
    <div className={styles.settingsPage}>
      <h2 className={styles.settingsTitle}>
        <FaIcon name="user" /> 账号设置
      </h2>

      <div className={styles.settingsSection}>
        <h3 className={styles.settingsSectionTitle}>个人信息</h3>
        <div className={styles.settingsInfo}>
          <div className={styles.settingsInfoRow}>
            <span className={styles.settingsLabel}>姓名</span>
            <span>{nameLoaded ? (realName || '—') : '…'}</span>
          </div>
          <div className={styles.settingsInfoRow}>
            <span className={styles.settingsLabel}>用户名</span>
            <span><UserName username={session.username} userId={session.userId} /></span>
          </div>
          <div className={styles.settingsInfoRow}>
            <span className={styles.settingsLabel}>学号</span>
            <span>{session.studentId}</span>
          </div>
        </div>
      </div>

      <PasswordForm studentId={session.studentId} />

      <UsernameForm studentId={session.studentId} currentUsername={session.username} />

      <button
        className={styles.logoutBtn}
        onClick={() => { clearSession(); router.push('/') }}
      >
        <FaIcon name="sign-out-alt" /> 退出登录
      </button>
    </div>
  )
}

/* ==============================================================
   PasswordForm — 设置/修改密码（内联表单）
   ============================================================== */

function PasswordForm({ studentId }: { studentId: string }) {
  const [credential, setCredential] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const { touch: touchPassword, revealAll: revealPasswordErrors, isVisible: showPasswordError, reset: resetPasswordValidation } = useValidationVisibility()
  const credentialError = credential ? '' : '请输入当前密码或学号'
  const showPasswordCredentialError = showPasswordError('credential')
  const showNewPasswordError = showPasswordError('newPwd')
  const showConfirmPasswordError = showPasswordError('confirmPwd')
  const passwordError = newPwd.length >= 4 ? '' : '密码至少 4 位'
  const confirmError = confirmPwd && confirmPwd === newPwd ? '' : '两次输入的密码需一致'
  const handleSubmit = useCallback(async () => {
    if (loading) return
    revealPasswordErrors()
    setMessage(null)
    if (!newPwd) { setMessage({ type: 'error', text: '请输入新密码' }); return }
    if (newPwd.length < 4) { setMessage({ type: 'error', text: '密码至少 4 位' }); return }
    if (newPwd !== confirmPwd) { setMessage({ type: 'error', text: '两次输入的密码不一致' }); return }
    if (!credential) { setMessage({ type: 'error', text: '请输入当前密码或学号' }); return }
    setLoading(true)
    const result = await setPassword(studentId, credential, newPwd)
    setLoading(false)
    if (result.success) {
      setMessage({ type: 'success', text: '密码已更新' })
      setNewPwd(''); setConfirmPwd(''); setCredential('')
      resetPasswordValidation()
    } else {
      setMessage({ type: 'error', text: result.message })
    }
  }, [studentId, credential, newPwd, confirmPwd, loading, revealPasswordErrors, resetPasswordValidation])

  return (
    <div className={styles.settingsSection}>
      <h3 className={styles.settingsSectionTitle}>修改密码</h3>
      <div className={styles.form}>
        <div className={styles.field}>
          <label>当前密码 / 学号</label>
          <input type="password" placeholder="有密码填密码，无密码填学号" value={credential} onChange={(e) => setCredential(e.target.value)} {...invalidField(credentialError, showPasswordCredentialError)} onFocus={() => touchPassword('credential')} />
          <FieldError error={credentialError} visible={showPasswordCredentialError} />
        </div>
        <div className={styles.field}>
          <label>新密码</label>
          <input type="password" placeholder="至少 4 位" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} {...invalidField(passwordError, showNewPasswordError)} onFocus={() => touchPassword('newPwd')} />
          <FieldError error={passwordError} visible={showNewPasswordError} />
        </div>
        <div className={styles.field}>
          <label>确认新密码</label>
          <input type="password" placeholder="再次输入新密码" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} {...invalidField(confirmError, showConfirmPasswordError)} onFocus={() => touchPassword('confirmPwd')} />
          <FieldError error={confirmError} visible={showConfirmPasswordError} />
        </div>
        {message && (
          <div className={`${styles.message} ${message.type === 'error' ? styles.error : styles.success}`}>
            {message.text}
          </div>
        )}
        <button className={styles.submitBtn} type="button" onClick={handleSubmit} disabled={loading}>
          {loading ? '提交中…' : '更新密码'}
        </button>
      </div>
    </div>
  )
}

/* ==============================================================
   UsernameForm — 修改用户名（内联表单）
   ============================================================== */

function UsernameForm({ studentId, currentUsername }: { studentId: string; currentUsername: string }) {
  const [newUsername, setNewUsername] = useState(currentUsername)
  const [password, setPassword_] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const { touch: touchUsername, revealAll: revealUsernameErrors, isVisible: showUsernameError } = useValidationVisibility()
  const usernameError = textError(newUsername,20,'新用户名')
  const showNameError = showUsernameError('username')
  const showUsernameCredentialError = showUsernameError('credential')
  const credentialError = password ? '' : '请输入密码或学号'
  const handleSubmit = useCallback(async () => {
    if (loading) return
    revealUsernameErrors()
    if (usernameError || credentialError) return
    setMessage(null)
    setLoading(true)
    const result = await changeUsername(studentId, password, newUsername.trim())
    setLoading(false)
    if (result.success) {
      setMessage({ type: 'success', text: '用户名已更新，请重新登录' })
    } else {
      setMessage({ type: 'error', text: result.message })
    }
  }, [studentId, newUsername, password, loading, usernameError, credentialError, revealUsernameErrors])

  return (
    <div className={styles.settingsSection}>
      <h3 className={styles.settingsSectionTitle}>修改用户名</h3>
      <div className={styles.form}>
        <div className={styles.field}>
          <label>新用户名</label>
          <input type="text" placeholder="新用户名" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} {...invalidField(usernameError, showNameError)} onFocus={() => touchUsername('username')} />
          <FieldError error={usernameError} visible={showNameError} />
        </div>
        <div className={styles.field}>
          <label>密码 / 学号</label>
          <input type="password" placeholder="有密码填密码，无密码填学号" value={password} onChange={(e) => setPassword_(e.target.value)} {...invalidField(credentialError, showUsernameCredentialError)} onFocus={() => touchUsername('credential')} />
          <FieldError error={credentialError} visible={showUsernameCredentialError} />
        </div>
        {message && (
          <div className={`${styles.message} ${message.type === 'error' ? styles.error : styles.success}`}>
            {message.text}
          </div>
        )}
        <button className={styles.submitBtn} type="button" onClick={handleSubmit} disabled={loading}>
          {loading ? '提交中…' : '更新用户名'}
        </button>
      </div>
    </div>
  )
}
