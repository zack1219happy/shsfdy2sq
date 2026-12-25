'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { errorMessage, showErrorToast, showSuccessToast, showWarningToast } from '@/lib/toast'
import { isAdminRole } from '@/lib/permissions'
import { tagStyle } from '@/lib/tag-style'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import FaIcon from '@/components/FaIcon'
import { getSession } from '@/lib/auth'
import { fetchMyPoints } from '@/lib/api/points'
import { approveTagSubmission, fetchShopItems, fetchTagSubmissions, fetchMyTagSubmissions, fetchUserPurchases, purchaseItem, rejectTagSubmission } from '@/lib/api/shop'
import type { ShopItem, TagSubmission } from '@/types/gist'
import TagSubmissionModal from '@/components/TagSubmissionModal'
import styles from '@/styles/points.module.css'

type PageState = 'loading' | 'ready' | 'error'

export default function ShopPage() {
  const router = useRouter()
  const [session] = useState(getSession())
  const [pageState, setPageState] = useState<PageState>('loading')
  const [items, setItems] = useState<ShopItem[]>([])
  const [ownedIds, setOwnedIds] = useState<Set<string>>(new Set())
  const [myPoints, setMyPoints] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  const [buyingId, setBuyingId] = useState<string | null>(null)

  // ── 标签投稿：待审核投稿只在管理员商城内以「正常商品卡片」展示，普通用户不可见 ──
  const isAdmin = session && isAdminRole(session.role)
  const [pendingSubs, setPendingSubs] = useState<TagSubmission[]>([])
  const [handlingSubId, setHandlingSubId] = useState<string | null>(null)

  // 投稿弹窗
  const [showSubmitModal, setShowSubmitModal] = useState(false)
  const [initialSubmission, setInitialSubmission] = useState<TagSubmission>()
  const [mySubs, setMySubs] = useState<TagSubmission[]>([])
  const [mySubsMore,setMySubsMore] = useState(false)
  const [mySubsLoading,setMySubsLoading] = useState(false)
  const [mySubsError,setMySubsError] = useState('')
  const loadMySubs = useCallback(async (offset = 0) => {
    setMySubsLoading(true);setMySubsError('')
    try {
      const rows = await fetchMyTagSubmissions(offset)
      setMySubs(previous => offset ? [...previous,...rows.filter(row=>!previous.some(old=>old.id===row.id))] : rows)
      setMySubsMore(rows.length===50)
    } catch(e) {setMySubsError(e instanceof Error?e.message:'加载投稿失败')}
    finally {setMySubsLoading(false)}
  },[])

  const loadShop = useCallback(async () => {
    await Promise.all([
      fetchShopItems(),
      fetchUserPurchases(),
      fetchMyPoints(),
      isAdmin ? fetchTagSubmissions() : Promise.resolve([]),
    ]).then(([itemsData, purchases, points, subs]) => {
      setItems(itemsData)
      setOwnedIds(new Set(purchases.map(p => p.item_id)))
      setMyPoints(points)
      setPendingSubs((subs ?? []).filter(s => s.status === 'pending'))
      setPageState('ready')
    }).catch((e) => {
      setErrorMsg(e instanceof Error ? e.message : '加载失败')
      setPageState('error')
    })
  }, [isAdmin])

  const handleRetry = useCallback(() => {
    setPageState('loading')
    setErrorMsg('')
    loadShop()
    void loadMySubs()
  }, [loadShop, loadMySubs])

  useEffect(() => {
    if (!session) { router.push('/'); return }
    loadShop()
    void Promise.resolve().then(()=>loadMySubs())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (pageState !== 'ready') return
    const submissionId = new URLSearchParams(window.location.search).get('submission')
    if (!submissionId || !pendingSubs.some((submission) => submission.id === submissionId)) return

    document.getElementById(`tag-submission-${submissionId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }, [pageState, pendingSubs])

  const handleBuy = useCallback(async (itemId: string) => {
    setBuyingId(itemId)
    try {
      const result = await purchaseItem(itemId)
      if (!result.success) { showErrorToast(result.message || '购买失败，请重试'); return }
      setOwnedIds(prev => new Set(prev).add(itemId))
      showSuccessToast('购买成功')
      // 写入已成功；刷新失败不能再宣称购买失败。
      try {
        const [freshPurchases, points] = await Promise.all([fetchUserPurchases(), fetchMyPoints()])
        setOwnedIds(new Set(freshPurchases.map(p => p.item_id)))
        setMyPoints(points)
      } catch { showWarningToast('购买已完成，商城数据刷新失败，请刷新页面') }
    } catch (e) {
      showErrorToast(errorMessage(e, '购买失败，请重试'))
    } finally {
      setBuyingId(null)
    }
  }, [])

  // ── 审核：同意（上架）──
  const handleApproveSub = useCallback(async (id: string) => {
    setHandlingSubId(id)
    try {
      const res = await approveTagSubmission(id)
      if (!res.success) {
        showErrorToast(res.message || '操作失败，请重试')
      } else {
        await loadShop()
        void loadMySubs()
      }
    } catch (e) {
      showErrorToast(errorMessage(e))
    } finally {
      setHandlingSubId(null)
    }
  }, [loadShop, loadMySubs])

  // ── 审核：驳回 ──
  const handleRejectSub = useCallback(async (id: string) => {
    setHandlingSubId(id)
    try {
      const res = await rejectTagSubmission(id)
      if (!res.success) {
        showErrorToast(res.message || '操作失败，请重试')
      } else {
        await loadShop()
        void loadMySubs()
      }
    } catch (e) {
      showErrorToast(errorMessage(e))
    } finally {
      setHandlingSubId(null)
    }
  }, [loadShop, loadMySubs])

  if (!session) return null

  if (pageState === 'loading') {
    return (
      <div className={styles.pointsPage}>
        <h2 className={styles.pointsTitle}><FaIcon name="gift" /> 积分商城</h2>
        <CommunityLoading />
      </div>
    )
  }

  if (pageState === 'error') {
    return (
      <div className={styles.pointsPage}>
        <h2 className={styles.pointsTitle}><FaIcon name="gift" /> 积分商城</h2>
        <div className={styles.statusError}>
          <p>{errorMsg}</p>
          <button className={styles.pageBtn} onClick={handleRetry}>重试</button>
        </div>
      </div>
    )
  }

  const colors = items.filter(i => i.item_type === 'color')
  const tags = items.filter(i => i.item_type === 'tag')
  const showTagSection = tags.length > 0 || (isAdmin && pendingSubs.length > 0)

  return (
    <div className={styles.pointsPage}>
      <h2 className={styles.pointsTitle}>
        <FaIcon name="gift" /> 积分商城
        <span className={styles.myPointsBadge}>
          <FaIcon name="coins" /> {myPoints}
        </span>
      </h2>

      {colors.length > 0 && (
        <section className={styles.shopSection}>
          <h3 className={styles.shopSectionTitle}>
            <FaIcon name="palette" /> 颜色
          </h3>
          <div className={styles.shopGrid}>
            {colors.map(item => (
              <ShopCard
                key={item.id}
                item={item}
                owned={ownedIds.has(item.id)}
                myPoints={myPoints}
                buying={buyingId === item.id}
                onBuy={handleBuy}
                username={session?.username ?? '用户'}
              />
            ))}
          </div>
        </section>
      )}

      {showTagSection && (
        <section className={styles.shopSection}>
          <h3 className={styles.shopSectionTitle}>
            <FaIcon name="star" /> 标签
          </h3>
          <div className={styles.shopGrid}>
            {tags.map(item => (
              <ShopCard
                key={item.id}
                item={item}
                owned={ownedIds.has(item.id)}
                myPoints={myPoints}
                buying={buyingId === item.id}
                onBuy={handleBuy}
              />
            ))}
            {/* 管理员：待审核投稿以正常商品卡片展示，按钮换成「同意」「驳回」 */}
            {isAdmin && pendingSubs.map(sub => (
              <PendingSubCard
                key={sub.id}
                sub={sub}
                handling={handlingSubId === sub.id}
                onApprove={() => handleApproveSub(sub.id)}
                onReject={() => handleRejectSub(sub.id)}
              />
            ))}
          </div>
        </section>
      )}

      {items.length === 0 && pendingSubs.length === 0 && (
        <div className={styles.shopPlaceholder}>
          <div className={styles.shopPlaceholderIcon}>🏪</div>
          <p className={styles.shopPlaceholderTitle}>暂无商品</p>
          <p className={styles.shopPlaceholderText}>商城正在上架商品，请稍后再来</p>
        </div>
      )}

      <section className={styles.shopSection}>
        <h3 className={styles.shopSectionTitle}><FaIcon name="star" /> 我的标签投稿</h3>
        <div className={styles.shopSubmissionEntry}>
          <button
            className={styles.appearanceSubmitTagBtn}
            onClick={() => { setInitialSubmission(undefined); setShowSubmitModal(true) }}
          >
            <FaIcon name="lightbulb" /> 投稿新标签
          </button>
        </div>
        {mySubsError && <p role="alert">{mySubsError} <button type="button" onClick={()=>void loadMySubs()}>重试</button></p>}
        {!mySubsLoading && !mySubsError && !mySubs.length && <p className={styles.status}>暂无投稿</p>}
        <div className={styles.shopGrid}>
          {mySubs.map(sub => (
            <MySubmissionCard
              key={sub.id}
              sub={sub}
              onResubmit={() => { setInitialSubmission(sub); setShowSubmitModal(true) }}
            />
          ))}
        </div>
        {mySubsLoading && <p className={styles.status}>加载中…</p>}
        {mySubsMore && <button className={styles.pageBtn} disabled={mySubsLoading} onClick={()=>void loadMySubs(mySubs.length)}>加载更多</button>}
      </section>
      {showSubmitModal && (
        <TagSubmissionModal key={initialSubmission?.id ?? 'new'} initial={initialSubmission} onSubmitted={()=>void loadMySubs()} onClose={() => setShowSubmitModal(false)} />
      )}
    </div>
  )
}

/* ==============================================================
   ShopCard — 单个商品卡片
   ============================================================== */

function ShopCard({
  item,
  owned,
  myPoints,
  buying,
  onBuy,
  username,
}: {
  item: ShopItem
  owned: boolean
  myPoints: number
  buying: boolean
  onBuy: (id: string) => void
  username?: string
}) {
  const isCustom = item.value === '__custom__'
  const isPioneer = item.value === '开拓者'

  // 开拓者促销：8.1 前 ≥50 积分免费获取
  const pioneerActive = isPioneer && new Date() < new Date('2026-08-01T00:00:00+08:00')
  const pioneerExpired = isPioneer && !pioneerActive
  const canAfford = isPioneer ? myPoints >= 50 : myPoints >= item.price

  if (pioneerExpired && !owned) return null // 过期后不显示

  return (
    <ShopCardFrame
      owned={owned}
      preview={item.item_type === 'color'
        ? <ColorPreview value={item.value} name={item.name} username={username} />
        : <TagPreview value={item.value} color={item.tag_color} custom={isCustom} />}
      name={isCustom ? '自定义灰色' : item.name}
      footer={
        owned ? (
          <span className={styles.shopOwnedBadge}>已拥有</span>
        ) : pioneerActive ? (
          <>
            <span className={styles.shopPrice}>
              ≥50积分 <span style={{ fontSize: '0.7rem', color: 'var(--color-primary)' }}>免费</span>
            </span>
            <button
              className={styles.shopBuyBtn}
              disabled={!canAfford || buying}
              onClick={() => onBuy(item.id)}
            >
              {buying ? '…' : !canAfford ? '积分不足' : '免费获取'}
            </button>
          </>
        ) : (
          <>
            <ShopPrice price={item.price} />
            <button
              className={styles.shopBuyBtn}
              disabled={!canAfford || buying}
              onClick={() => onBuy(item.id)}
            >
              {buying ? '…' : !canAfford ? '积分不足' : '购买'}
            </button>
          </>
        )
      }
    />
  )
}

/* ==============================================================
   PendingSubCard — 待审核投稿卡片（仅管理员可见）
   样式与普通商品一致，仅按钮换成「同意」「驳回」
   ============================================================== */

function PendingSubCard({
  sub,
  handling,
  onApprove,
  onReject,
}: {
  sub: TagSubmission
  handling: boolean
  onApprove: () => void
  onReject: () => void
}) {
  return (
    <ShopCardFrame
      id={`tag-submission-${sub.id}`}
      pending
      preview={<TagPreview value={sub.value} color={sub.tag_color} custom={false} />}
      name={sub.value}
      footer={<>
        <ShopPrice price={sub.price} />
        <span style={{ display: 'flex', gap: 6 }}>
          <button
            className={`${styles.subIconBtn} ${styles.subRejectBtn}`}
            disabled={handling}
            onClick={onReject}
            title="驳回"
            aria-label="驳回"
          >
            <FaIcon name="times" />
          </button>
          <button
            className={`${styles.subIconBtn} ${styles.subApproveBtn}`}
            disabled={handling}
            onClick={onApprove}
            title="同意"
            aria-label="同意"
          >
            {handling ? <FaIcon name="spinner" spin /> : <FaIcon name="check" />}
          </button>
        </span>
      </>}
    />
  )
}

/** 所有商品和投稿共用预览、名称及底部操作区。 */
function ShopCardFrame({ preview, name, footer, owned = false, id, pending }: {
  preview: ReactNode
  name: ReactNode
  footer: ReactNode
  owned?: boolean
  id?: string
  pending?: boolean
}) {
  return (
    <div id={id} className={`${styles.shopCard} ${owned ? styles.shopCardOwned : ''}`} data-pending-sub={pending || undefined}>
      <div className={styles.shopPreview}>{preview}</div>
      <div className={styles.shopCardName}>{name}</div>
      <div className={styles.shopCardFooter}>{footer}</div>
    </div>
  )
}

function ShopPrice({ price }: { price: number }) {
  return <span className={styles.shopPrice}><FaIcon name="coins" /> {price}</span>
}

/** 作者查看自己的历史投稿，沿用商品卡片，仅底部操作不同。 */
function MySubmissionCard({ sub, onResubmit }: { sub: TagSubmission; onResubmit: () => void }) {
  const rejected = sub.status === 'rejected'
  return (
    <ShopCardFrame
      preview={<TagPreview value={sub.value} color={sub.tag_color} custom={false} />}
      name={rejected ? <>{sub.value} <span className={styles.subStatus}>· 已驳回</span></> : sub.value}
      footer={<>
        <ShopPrice price={sub.price} />
        {rejected ? (
          <button type="button" className={styles.shopBuyBtn} onClick={onResubmit} title="修改投稿" aria-label="修改投稿">
            修改
          </button>
        ) : (
          <span className={styles.subStatus}>{sub.status === 'pending' ? '待审核' : '已通过'}</span>
        )}
      </>}
    />
  )
}

/** 颜色预览 — 用你的用户名模拟着色效果 */
function ColorPreview({ value, name, username }: { value: string; name: string; username?: string }) {
  const isGradient = value.startsWith('linear-gradient(')
  return (
    <div className={styles.colorPreviewWrap} title={name}>
      <span
        className={styles.colorPreviewText}
        style={
          isGradient
            ? {
                background: value,
                backgroundClip: 'text',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                display: 'inline-block',
              }
            : { color: value }
        }
      >
        {username ?? '用户'}
      </span>
    </div>
  )
}

/** 标签预览 */
function TagPreview({ value, color, custom }: { value: string; color: string | null; tag_color?: string; custom: boolean }) {
  const isPioneer = value === '开拓者'
  const customStyle = tagStyle(color)
  return (
    <span
      className={styles.tagPreview}
      style={isPioneer ? {
        background: 'linear-gradient(135deg, #fbbf24, #f59e0b, #b45309)',
        color: '#fff',
        fontWeight: 700,
        textShadow: '0 1px 2px rgba(0,0,0,0.3)',
        border: 'none',
      } : customStyle}
    >
      {custom ? '自定义' : value}
    </span>
  )
}
