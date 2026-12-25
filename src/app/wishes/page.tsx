'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import FaIcon from '@/components/FaIcon'
import RememberScroll from '@/components/RememberScroll'
import { getSession } from '@/lib/auth'
import { fetchAllWishes } from '@/lib/api/wishes'
import type { WishItem } from '@/types/wishes'
import { WISH_STATUS_MAP, WISH_TIER_MAP, WISH_TIER_OPTIONS } from '@/types/wishes'
import { CardLink } from '@/components/CardLink'
import { UserName } from '@/components/UserName'
import { stripMarkdown } from '@/lib/markdown'
import wishStyles from '@/styles/wishes.module.css'

/* ==============================================================
   许愿池列表页 — 展示所有许愿需求，筛选通过 FilePad + URL 参数
   ============================================================== */

export default function WishesListPage() {
  const searchParams = useSearchParams()
  const [wishes, setWishes] = useState<WishItem[]>([])
  const [failure, setFailure] = useState<{ tier: string; message: string } | null>(null)
  const [retry, setRetry] = useState(0)
  // 记录最后一次完成加载对应的筛选值，用于推导 loading，避免在 effect 中同步 setState
  const [loadedTier, setLoadedTier] = useState<string | null>(null)

  const tierFilter = searchParams.get('tier') || null
  const loading = loadedTier !== (tierFilter ?? '')
  const error = failure?.tier === (tierFilter ?? '') ? failure.message : null

  useEffect(() => {
    let cancelled = false
    fetchAllWishes(tierFilter || undefined)
      .then((data) => { if (!cancelled) { setWishes(data); setFailure(null) } })
      .catch((e: Error) => { if (!cancelled) setFailure({ tier: tierFilter ?? '', message: e.message }) })
      .finally(() => { if (!cancelled) setLoadedTier(tierFilter ?? '') })
    return () => { cancelled = true }
  }, [tierFilter, retry])

  const headerTitle = useMemo(() => {
    if (tierFilter) {
      const found = WISH_TIER_OPTIONS.find((t) => t.value === tierFilter)
      if (found) return found.label
    }
    return '所有需求'
  }, [tierFilter])

  return (
    <div className={wishStyles.page}>
      <RememberScroll pageKey={`wishes:${JSON.stringify([getSession()?.userId ?? '', tierFilter])}`} ready={!loading} />
      <div className={wishStyles.container}>
        <div className={wishStyles.header}>
          <h1>
            <FaIcon name="coins" /> 许愿池 · {headerTitle}
          </h1>
          <p className={wishStyles.subtitle}>
            想要什么功能？告诉我，我来帮你实现
          </p>
        </div>

        {loading && <CommunityLoading />}
        {error && <p className={wishStyles.error} role="alert">{error} <button type="button" onClick={() => setRetry(v => v + 1)}>重试</button></p>}
        {!loading && !error && wishes.length === 0 && (
          <p className={wishStyles.empty}>暂无需求</p>
        )}

        {!loading && !error && wishes.length > 0 && (
          <div className={wishStyles.wishList}>
            {wishes.map((w) => (
              <WishCard key={w.id} wish={w} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ==============================================================
   WishCard — 许愿卡片
   ============================================================== */

function WishCard({ wish }: { wish: WishItem }) {
  const tierLabel = WISH_TIER_MAP[wish.estimated_tier] || wish.estimated_tier
  const statusLabel = WISH_STATUS_MAP[wish.status] || wish.status

  const tierColors: Record<string, string> = {
    small: '#2ecc40',
    medium: '#f39c12',
    large: '#e74c3c',
  }

  const isFinished = wish.status === 'done' || wish.status === 'cancelled'

  return (
    <div
      data-link-card=""
      style={{
        display: 'block',
        padding: '16px 20px',
        borderRadius: 'var(--border-radius)',
        background: isFinished ? 'var(--color-sidebar-bg)' : 'var(--color-bg)',
        boxShadow: isFinished ? undefined : '0 1px 3px rgba(0,0,0,0.06), 0 0 0 1px rgba(0,0,0,0.04)',
        cursor: 'pointer',
        transition: 'box-shadow 0.15s, transform 0.15s',
        marginBottom: 12,
        opacity: isFinished ? 0.55 : 1,
      }}
      onMouseEnter={(e) => {
        if (isFinished) return
        ;(e.currentTarget as HTMLDivElement).style.boxShadow = '0 2px 12px rgba(26, 115, 232, 0.12), 0 0 0 1px rgba(26, 115, 232, 0.15)'
        ;(e.currentTarget as HTMLDivElement).style.transform = 'translateY(-1px)'
      }}
      onMouseLeave={(e) => {
        if (isFinished) return
        ;(e.currentTarget as HTMLDivElement).style.boxShadow = '0 1px 3px rgba(0,0,0,0.06), 0 0 0 1px rgba(0,0,0,0.04)'
        ;(e.currentTarget as HTMLDivElement).style.transform = ''
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '1rem', color: 'var(--color-text)' }}>
              <CardLink href={'/wishes/post?id='+encodeURIComponent(wish.id)}>#{String(wish.request_number).padStart(4, '0')}</CardLink>
            </strong>
            {wish.author_username && (
              <span style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', fontWeight: 500, minWidth: 0, maxWidth: '100%' }}>
                <UserName username={wish.author_username} userId={wish.user_id} />
              </span>
            )}
            <span style={{ fontSize: '0.78rem', color: tierColors[wish.estimated_tier] || '#888', fontWeight: 600 }}>
              {tierLabel}
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-light)' }}>
              {statusLabel}
            </span>
          </div>
          <p style={{ margin: '6px 0 0', fontSize: '0.9rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
            {stripMarkdown(wish.description)}
          </p>
        </div>
        {wish.extra_money > 0 && (
          <span style={{
            fontSize: '0.78rem',
            fontWeight: 600,
            color: '#dc2626',
            whiteSpace: 'nowrap',
            padding: '2px 8px',
            background: '#fee2e2',
            borderRadius: 'var(--border-radius)',
          }}>
            +¥{wish.extra_money}
          </span>
        )}
      </div>
    </div>
  )
}
