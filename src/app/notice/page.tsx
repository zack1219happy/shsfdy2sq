'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getSession } from '@/lib/auth'
import { clearAllNotifications, deleteNotifications, fetchNotifications, markNotificationRead } from '@/lib/api/notifications'
import { usePersonRegistry } from '@/lib/person-registry-source'
import { BASE_PATH } from '@/lib/constants'
import {
  formatNotificationSummary,
  getModerationNotificationHref,
  getNotificationTarget,
  isModerationNotificationType,
} from '@/lib/notification-text'
import { desktopBridge } from '@/lib/useBrowserNotifications'
import FaIcon from '@/components/FaIcon'
import { UserName } from '@/components/UserName'
import { showErrorToast, showWarningToast } from '@/lib/toast'
import type { Notification } from '@/lib/api/notifications'
import styles from '@/styles/auth.module.css'

function subscribePermissionChange(callback: () => void) {
  window.addEventListener('focus', callback)
  window.addEventListener('notification-permission-changed', callback)
  return () => {
    window.removeEventListener('focus', callback)
    window.removeEventListener('notification-permission-changed', callback)
  }
}

function notificationPermission() {
  if (desktopBridge()?.showNotification) return 'granted'
  return typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
}

export default function NoticePage() {
  const typeFilter = useSearchParams().get('type')
  // 分类切换时重置列表及游标，旧请求只能更新已卸载的实例。
  return <NoticeList key={typeFilter ?? 'all'} typeFilter={typeFilter} />
}

function NoticeList({ typeFilter }: { typeFilter: string | null }) {
  const registry=usePersonRegistry()
  const router = useRouter()
  const [notifs, setNotifs] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const operationPending = useRef(false)
  const permission = useSyncExternalStore(subscribePermissionChange, notificationPermission, () => 'unsupported')
  // 加载完成时生成一次缓存戳（用于跳转 URL 破缓存），避免在渲染期间调用 Date.now()
  const [cacheBust, setCacheBust] = useState(0)

  const typeTitle = typeFilter
    ? ({
        comment_reply: '评论回复',
        page_owner: '页面动态',
        forum_reply: '论坛回复',
        forum_own_post: '帖子动态',
        forum_post_update: '关注更新',
        forum_like: '赞',
        plaza_like: '赞',
        plaza_tip: '投币',
        bounty_award: '悬赏奖励',
        wish_reply: '工单回复',
        wish_status_update: '工单动态',
        wish_new: '新许愿',
        wiki_revision_pending: '页面编辑审核',
        wiki_page_request_pending: '新建页面审核',
        wiki_review_approved: '审核通过',
        wiki_version: 'Wiki 更新',
        wiki_review_rejected: '审核驳回',
        moderation_reviewed: '审核完成',
        follow_new_post: '关注更新',
        follow_new_article: '关注更新',
        follow_new_benben: '关注更新',
        tag_submission_pending: '标签审核',
        user_message: '主页留言',
        mention: '提到你',
        mention_edit: '提到你',
        emoji_pack_deleted: '表情包',
      } as Record<string, string>)[typeFilter] ?? '通知'
    : '通知'

  useEffect(() => {
    const s = getSession()
    if (!s) { router.push('/'); return }
    let active = true
    fetchNotifications(undefined, typeFilter)
      .then((data) => {
        if (!active) return
        setNotifs(data)
        setHasMore(data.length === 50)
        setError(null)
        setCacheBust(Date.now())
      })
      .catch((e: Error) => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [router, typeFilter])

  const loadMore = async () => {
    if (operationPending.current || !notifs.length || !hasMore) return
    operationPending.current = true
    setLoadingMore(true)
    try {
      const next = await fetchNotifications(notifs[notifs.length - 1], typeFilter)
      setNotifs(prev => [...prev, ...next.filter(n => !prev.some(old => old.id === n.id))])
      setHasMore(next.length === 50)
    } catch (e) {
      showErrorToast(e instanceof Error ? e.message : '加载失败')
    } finally {
      operationPending.current = false
      setLoadingMore(false)
    }
  }

  const filtered = typeFilter
    ? notifs.filter((n) => n.type === typeFilter)
    : notifs

  const handleRead = useCallback(async (id: string) => {
    await markNotificationRead(id)
    setNotifs((prev) => prev.map((n) => n.id === id ? { ...n, read: true } : n))
    window.dispatchEvent(new CustomEvent('new-notification'))
  }, [])

  const handleNotificationClick = useCallback(async (
    event: MouseEvent<HTMLAnchorElement>,
    notification: Notification,
    href: string | undefined,
  ) => {
    if (!href) return
    event.preventDefault()
    try {
      await handleRead(notification.id)
    } catch {
      // 页面仍然应该可以打开；详情页加载时还会再次按目标内容标记已读。
    }
    window.location.assign(href)
  }, [handleRead])

  const handleBulk = useCallback(async (action: 'read' | 'delete') => {
    if (operationPending.current || loading) return
    operationPending.current = true
    setBulkBusy(true)
    try {
      if (action === 'read') {
        await clearAllNotifications(typeFilter ?? undefined)
        setNotifs(prev => prev.map(n => ({ ...n, read: true })))
      } else {
        await deleteNotifications(typeFilter ?? undefined)
        setNotifs([])
        setHasMore(false)
      }
      window.dispatchEvent(new CustomEvent('new-notification'))
    } catch (e) {
      showErrorToast(e instanceof Error ? e.message : '操作失败，请重试')
    } finally {
      operationPending.current = false
      setBulkBusy(false)
    }
  }, [typeFilter, loading])

  const enableBrowserNotifications = async () => {
    if (permission === 'denied') {
      showWarningToast('浏览器已阻止通知，请在地址栏的网站设置中允许通知')
      return
    }
    try {
      const result = await window.Notification.requestPermission()
      window.dispatchEvent(new Event('notification-permission-changed'))
      if (result === 'denied') showWarningToast('浏览器已阻止通知，请在地址栏的网站设置中允许通知')
    } catch {
      showWarningToast('无法申请通知权限，请检查浏览器的网站设置')
    }
  }

  return (
    <div className={styles.noticePage}>
      <div className={styles.noticeHeader}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2><FaIcon name="bell" /> {typeTitle}</h2>
          {permission !== 'granted' && permission !== 'unsupported' && (
            <button className={styles.notifClear} onClick={() => void enableBrowserNotifications()}>开启浏览器通知</button>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className={styles.notifClear} disabled={loading || loadingMore || bulkBusy} onClick={() => void handleBulk('read')}>全部已读</button>
          <button className={styles.notifClear} disabled={loading || loadingMore || bulkBusy} onClick={() => void handleBulk('delete')}>清空</button>
        </div>
      </div>

      {loading && <CommunityLoading />}
      {error && <p className={styles.noticeStatusError}>❌ {error}</p>}

      {!loading && !error && filtered.length === 0 && (
        <p className={styles.noticeStatus}>暂无通知</p>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className={styles.noticeList}>
          {filtered.map((n) => {
            const basePath = BASE_PATH
            const page = n.page ? (registry.oldToNewSlug[n.page] ?? n.page) : undefined
            const pageKey = page ?? ''
            // 兼容旧通知中的 forum/post?id=...、plaza/post?slug=... 格式。
            const target = getNotificationTarget(pageKey)
            const isUser = target?.kind === 'user'
            const isForum = target?.kind === 'forum'
            const isPlaza = target?.kind === 'plaza'
            const isWish = target?.kind === 'wish'
            const isAgreement = target?.kind === 'agreement'
            const isDm = target?.kind === 'dm'
            const isEmoji = target?.kind === 'emoji'
            // wiki 审核通知的 page 带 'wiki/' 前缀，跳转前去掉
            const wikiSlug = target?.kind === 'wiki' ? target.key : pageKey
            const commentQuery = n.comment_id ? '&comment=' + encodeURIComponent(n.comment_id) : ''
            const cacheQuery = `&_=${cacheBust}`
            const moderationNotification = isModerationNotificationType(n.type)
            const moderationHref = moderationNotification
              ? getModerationNotificationHref(n.type, pageKey, basePath, cacheBust)
              : undefined
            const benbenId = /^benben\/([0-9a-f-]{36})$/i.exec(pageKey)?.[1]
            const history = n.type === 'wiki_version' ? /^wiki\/history\?slug=([^&]+)&version=(\d+)$/.exec(pageKey) : null
            const regularHref = history
              ? `${basePath}/wiki/history?slug=${encodeURIComponent(history[1])}&version=${history[2]}${cacheQuery}`
              : n.type === 'tag_review_result'
              ? `${basePath}/user/shop`
              : n.type === 'follow_new_benben' || n.type === 'benben_like'
              ? benbenId ? `${basePath}/?benben=${encodeURIComponent(benbenId)}#benben-${benbenId}` : `${basePath}/#benben`
              : isEmoji
              ? `${basePath}/user/emoji${cacheQuery}`
              : isDm && target
                ? `${basePath}/dm?conv=${encodeURIComponent(target.key)}${cacheQuery}`
                : isAgreement && target
                  ? `${basePath}/agreement/${encodeURIComponent(target.key)}${cacheQuery}`
                  : isUser && target
                    ? `${basePath}/user/mypage?user=${encodeURIComponent(target.key)}${commentQuery}${cacheQuery}`
              : isForum && target
                ? `${basePath}/forum/post?id=${encodeURIComponent(target.key)}${commentQuery}${cacheQuery}`
                : isPlaza && target
                  ? `${basePath}/plaza/post?slug=${encodeURIComponent(target.key)}${commentQuery}${cacheQuery}`
                  : isWish && target
                    ? `${basePath}/wishes/post?id=${encodeURIComponent(target.key)}${commentQuery}${cacheQuery}`
                    : wikiSlug
                      ? `${basePath}/wiki/page?slug=${encodeURIComponent(wikiSlug)}${commentQuery}${cacheQuery}`
                      : undefined
            const href = moderationNotification ? moderationHref : regularHref

            let label = '评论'
            if (isForum) {
              if (n.type === 'forum_like') label = '赞'
              else if (n.type === 'forum_reply') label = '论坛回复'
              else if (n.type === 'forum_own_post') label = '帖子动态'
              else if (n.type === 'forum_post_update') label = '关注更新'
            } else if (isPlaza) {
              if (n.type === 'plaza_like') label = '赞'
              else if (n.type === 'plaza_tip') label = '投币'
              else if (n.type === 'bounty_award') label = '悬赏奖励'
              else if (n.type === 'forum_reply') label = '文章回复'
              else if (n.type === 'forum_own_post') label = '文章动态'
              else label = '文章通知'
            } else if (isWish) {
              if (n.type === 'wish_reply') label = '工单回复'
              else if (n.type === 'wish_status_update') label = '工单动态'
            } else if (isAgreement) {
              label = '公告'
            } else if (isDm) {
              label = '私信'
            } else if (isEmoji) {
              label = '表情包'
            } else if (isUser) {
              label = '主页留言'
            }
            if (n.type === 'wiki_version') label = 'Wiki 更新'
            else if (n.type === 'wiki_revision_pending') label = '页面编辑审核'
            else if (n.type === 'wiki_page_request_pending') label = '新建页面审核'
            else if (n.type === 'wiki_review_approved') label = '审核通过'
            else if (n.type === 'wiki_review_rejected') label = '审核驳回'
            else if (n.type === 'moderation_reviewed') label = '审核完成'
            else if (n.type === 'follow_new_post' || n.type === 'follow_new_article' || n.type === 'follow_new_benben') label = '关注更新'
            else if (n.type === 'tag_submission_pending') label = '标签审核'
            else if (n.type === 'tag_review_result') label = '标签审核结果'
            else if (n.type === 'new_follower') label = '新关注'
            else if (n.type === 'benben_like') label = '赞'
            else if (n.type === 'wish_new') label = '新许愿'
            // 提及标签统一覆盖，避免落到「文章通知」这类兜底文案
            if (n.type === 'mention') label = '提到你'
            else if (n.type === 'mention_edit') label = '编辑后提到你'

            const isDeleted = n.excerpt === '评论已删除'
            const summary = formatNotificationSummary(n)
            const actor = n.from_username?.replace(/\s+/g, ' ').trim()
            const marker = '\uE000notification-actor\uE001'
            const markedSummary = actor ? formatNotificationSummary({ ...n, from_username: marker }) : ''
            const markerIndex = markedSummary.indexOf(marker)
            const showActor = !!actor && markerIndex >= 0 && markedSummary.replace(marker, actor) === summary

            return (
              <a
                key={n.id}
                className={`${styles.notifItem} ${n.read ? styles.notifRead : ''} ${isDeleted ? styles.notifDeleted : ''}`}
                href={isDeleted ? undefined : href}
                onClick={(event) => handleNotificationClick(event, n, isDeleted ? undefined : href)}
                style={isDeleted ? { pointerEvents: 'none' } : undefined}
              >
                <span className={styles.notifFrom}>
                  <span className={styles.notifType}>{label}</span>
                </span>
                <span className={styles.notifText}>
                  {showActor ? <>{markedSummary.slice(0, markerIndex)}<UserName username={actor} userId={n.from_user_id} link={false} />{markedSummary.slice(markerIndex + marker.length)}</> : summary}
                </span>
              </a>
            )
          })}
        </div>
      )}
      {!loading && hasMore && <button className={styles.notifClear} onClick={() => void loadMore()} disabled={loadingMore || bulkBusy}>{loadingMore ? '加载中…' : '加载更多'}</button>}
    </div>
  )
}
