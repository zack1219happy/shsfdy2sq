'use client'

import CommunityTime from '@/components/CommunityTime'
import { integerError, invalidField } from '@/lib/form-validation'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { isAdminRole } from '@/lib/permissions'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import FaIcon from '@/components/FaIcon'
import { faFilter, faClipboardCheck } from '@fortawesome/free-solid-svg-icons'
import { WikiActivityHeader, WikiActivityRefresh, WikiActivityFooter, WikiActivityGroups, WikiActivityEvent } from '@/components/WikiActivityPanel'
import activity from '@/styles/wiki-activity.module.css'
import WikiContent from '@/components/WikiContent'
import { wikiHistoryHref } from '@/lib/wiki-collaboration'
import Link from 'next/link'
import WikiIconPicker from '@/components/WikiIconPicker'
import { proposedWikiIcon, wikiIcon, proposedWikiAliasText, wikiAliasText, wikiAliasError, wikiMetadataPatch } from '@/lib/wiki-frontmatter'
import WikiAliasesEditor from '@/components/WikiAliasesEditor'
import { UserName } from '@/components/UserName'
import { getSession } from '@/lib/auth'
import {
    fetchPendingRevisions,
    fetchRevisionDetail,
    approveWikiRevision,
    rejectWikiRevision,
    fetchPendingPageRequests,
    fetchPageRequestDetail,
    approvePageRequest,
    rejectPageRequest,
    type WikiRevision,
    type RevisionDetail,
    fetchPageAssets,
    type PageRequest,
    type PageRequestDetail,
} from '@/lib/wiki-api'
import { lineDiff, type DiffLine } from '@/lib/diff'
import { useReviewFlow } from '@/hooks/useReviewFlow'
import styles from '@/styles/admin.module.css'
import forumStyles from '@/styles/forum.module.css'

const MarkdownEditor = dynamic(
    () => import('@/components/MarkdownEditor').then((m) => m.MarkdownEditor),
    { ssr: false },
)

export default function AdminRevisionsPage() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const prSelectedId = searchParams.get('rid') || ''
    const selectedId = prSelectedId ? '' : searchParams.get('id') || ''
    const [kind, setKind] = useState('')

    const [session] = useState(getSession())
    const isAdmin = !!session && isAdminRole(session.role)
    const [assetsMap, setAssetsMap] = useState<Record<string, string>>({})

    // ── 编辑修订审核流 ──
    const revisions = useReviewFlow<WikiRevision, RevisionDetail>({
        active: !prSelectedId,
        enabled: isAdmin,
        selectedId,
        fetchList: fetchPendingRevisions,
        fetchDetail: fetchRevisionDetail,
        initDraft: (d) => ({ content: d.content }),
        defaultPoints: 5,
        onSettled: () => router.replace('/admin/revisions'),
    })
    const { draft: revDraft, setDraft: setRevDraft, comment: revComment, setComment: setRevComment } = revisions

    // ── 新建页面请求审核流 ──
    const requests = useReviewFlow<PageRequest, PageRequestDetail>({
        active: !selectedId,
        enabled: isAdmin,
        selectedId: prSelectedId,
        fetchList: fetchPendingPageRequests,
        fetchDetail: fetchPageRequestDetail,
        initDraft: (d) => ({ title: d.title, content: d.content }),
        defaultPoints: 20,
        onSettled: () => router.replace('/admin/revisions'),
    })
    const { draft: prDraft, setDraft: setPrDraft, comment: prComment, setComment: setPrComment } = requests

    // 详情加载后拉取 _assets/ 图片（预览面板渲染 DB 图片；沿父 slug 向上遍历，与 WikiContent 同规则）
    useEffect(() => {
        const slug = selectedId ? revisions.detail?.slug : prSelectedId ? requests.detail?.slug : undefined
        if (!slug) return
        let alive = true
        const segments = slug.split('/')
        ;(async () => {
            const merged = new Map<string, string>()
            for (let i = segments.length; i > 0; i--) {
                try {
                    const assets = await fetchPageAssets(segments.slice(0, i).join('/'))
                    for (const [k, v] of assets) { if (!merged.has(k)) merged.set(k, v) }
                } catch { /* 跳过 */ }
            }
            if (alive) setAssetsMap(Object.fromEntries(merged))
        })()
        return () => { alive = false }
    }, [selectedId, prSelectedId, revisions.detail?.slug, requests.detail?.slug])

    // ── Diff（仅编辑修订）──
    const diffLines: DiffLine[] = useMemo(() => {
        if (!revisions.detail) return []
        return lineDiff(revisions.detail.current_content, revDraft.content)
    }, [revisions.detail, revDraft.content])

    const diffRef = useRef<HTMLDivElement>(null)
    const handleDiffLineClick = useCallback((line: DiffLine) => {
        const el = diffRef.current
        if (!el) return
        const targetLine = line.type === 'add' ? line.newLine : line.oldLine
        if (!targetLine) return
        const lineHeight = 22
        el.scrollTo({ top: (targetLine - 5) * lineHeight, behavior: 'smooth' })
    }, [])

    // ── 操作 ──
    // 批准、发积分、发通知都在数据库里的同一个事务里完成：
    // 通过 → 页面更新 + 提交者获得积分 + 站内通知；驳回 → 只发驳回通知（不发积分）
    const approveRevision = () =>
        revisions.act('approve', async (id, d, _c, cur, points) => {
            if (cur.restore_version != null) {
                await approveWikiRevision(id, { points })
                return
            }
            const error=wikiAliasError(d.aliases??proposedWikiAliasText(cur.current_frontmatter,cur.frontmatter,'aliases'),d.redirects??proposedWikiAliasText(cur.current_frontmatter,cur.frontmatter,'redirects'))
            if(error)throw new Error(error)
            await approveWikiRevision(id, {
                content: d.content.trim() || cur.content,
                frontmatter: wikiMetadataPatch(d.icon,d.aliases,d.redirects),
                points,
            })
        })
    const rejectRevision = () =>
        revisions.act('reject', (id, _d, c) => rejectWikiRevision(id, c.trim()))
    const approveRequest = () =>
        requests.act('approve', async (id, d, _c, cur, points) => {
            const error=wikiAliasError(d.aliases??wikiAliasText(cur.frontmatter,'aliases'),d.redirects??wikiAliasText(cur.frontmatter,'redirects'))
            if(error)throw new Error(error)
            await approvePageRequest(id, {
                title: d.title.trim() || cur.title,
                content: d.content.trim() || cur.content,
                frontmatter: wikiMetadataPatch(d.icon,d.aliases,d.redirects),
                points,
            })
        })
    const rejectRequest = () =>
        requests.act('reject', (id, _d, c) => rejectPageRequest(id, c.trim()))

    const backToList = () => {
        revisions.close()
        requests.close()
        router.replace('/admin/revisions')
    }
    const backToPrList = backToList

    if (!session) return <div className={styles.page}><p className={styles.error}>请先登录</p></div>
    if (!isAdmin) return <div className={styles.page}><p className={styles.error}>无权限</p></div>

    // ==============================================================
    //  渲染：审核管理
    // ==============================================================
    if (!selectedId && !prSelectedId) return renderList()

    return (
        <div className={`${styles.page} ${styles.pageWide}`}>
            <div className={forumStyles.header}>
                <h2><FaIcon name="gavel" /> 审核管理</h2>
            </div>
            {prSelectedId ? renderPrPanel() : renderRevisionPanel()}
        </div>
    )

    function renderList() {
        const rows = [
            ...revisions.items.map(row => ({ kind: 'edit' as const, row })),
            ...requests.items.map(row => ({ kind: 'create' as const, row })),
        ].sort((a, b) => Date.parse(b.row.created_at) - Date.parse(a.row.created_at) || a.row.id.localeCompare(b.row.id))
        const visible = kind ? rows.filter(item => item.kind === kind) : rows
        const busy = revisions.loading || requests.loading
        const error = [revisions.error, requests.error].filter(Boolean).join('；')
        const reload = () => { revisions.reload(); requests.reload() }
        return <main className={activity.page}>
            <WikiActivityHeader title="审核管理" icon="gavel" description="查看并处理待审核的 Wiki 申请。"
                action={<WikiActivityRefresh busy={busy} onClick={reload} />} />
            <div className={activity.changesToolbar}>
                <div className={activity.sectionHeading}><h3>待审核</h3>{!busy && !error && <span>{rows.length} 条</span>}</div>
                <label className={activity.filter}><FaIcon name={faFilter} /><span>类型</span>
                    <select aria-label="类型" value={kind} onChange={event => setKind(event.target.value)}>
                        <option value="">全部</option><option value="create">新建</option><option value="edit">修改</option>
                    </select>
                </label>
            </div>
            <WikiActivityGroups rows={visible} dateOf={item => item.row.created_at} keyOf={item => item.kind + ':' + item.row.id}
                renderRow={item => {
                    const row = item.row
                    const rev = 'base_revision' in row ? row : null
                    const href = item.kind === 'create' ? '/admin/revisions?rid=' + encodeURIComponent(row.id) : '/admin/revisions?id=' + encodeURIComponent(row.id)
                    return <WikiActivityEvent kind={item.kind} title={rev?.page_title ?? row.title} href={href} date={row.created_at}
                        detail={<>{rev && <span className={activity.revision}>#{rev.base_revision} → #{rev.current_revision}</span>}{rev?.is_conflict && <span className={styles.conflictTag}>基于旧版本</span>}</>}
                        meta={<><span><UserName userId={row.author_id} username={row.author_username} /></span>{!rev && <span>{row.slug}</span>}</>}
                        action={<Link className={activity.openPage} href={href}><span>审核</span><FaIcon name="chevron-right" /></Link>} />
                }} />
            <WikiActivityFooter busy={busy} error={error} more={false} count={visible.length}
                empty={<><FaIcon name={faClipboardCheck} /><strong>{kind ? '暂无该类型的待审核申请' : '暂无待审核申请'}</strong></>}
                onMore={() => {}} onRetry={reload} />
        </main>
    }

    // ==============================================================
    //  编辑审核面板（详情含双栏编辑器 + Diff）
    // ==============================================================
    function renderRevisionPanel() {
        const { detail, detailLoading } = revisions
        if (selectedId) {
            if (detailLoading) return <p className={styles.loading}>加载中…</p>
            if (!detail) return (
                <>
                    <p className={styles.error}>❌ 修订不存在</p>
                    <button className={`${forumStyles.btn} ${forumStyles.btnOutline}`} onClick={backToList}>← 返回列表</button>
                </>
            )

            return (
                <div className={styles.detailWrap}>
                    {/* header */}
                    <div className={styles.reviewHeader}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <h2 className={styles.reviewTitle}>
                                审核：{detail.page_title}
                                {detail.is_conflict && <span className={styles.conflictTag}>⚠️ 基于旧版本</span>}
                            </h2>
                            <div className={styles.reviewMeta}>
                                <UserName username={detail.author_username} userId={detail.author_id} />
                                <span>提交于 <CommunityTime value={detail.created_at}/></span>
                                <span>基于 #{detail.base_revision}，当前 #{detail.current_revision}</span>
                            </div>
                        </div>
                        <button className={styles.reviewBack} onClick={backToList} title="返回列表">
                            <FaIcon name="chevron-left" />
                        </button>
                    </div>

                    {detail.restore_version != null ? <section style={{flexShrink:0,maxHeight:'25vh',overflow:'auto'}}>
                        <p><strong>回退申请：</strong><Link href={wikiHistoryHref(detail.slug,detail.restore_version)}>恢复版本 #{detail.restore_version}</Link></p>
                        <p>原因：{detail.change_reason}</p>
                        <p>审核通过后将精确恢复该版本的标题、正文和全部属性，并创建新的正式版本。</p>
                        <details><summary>当前与目标版本属性</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(detail.current_frontmatter,null,2)}{'\n→\n'}{JSON.stringify(detail.frontmatter,null,2)}</pre></details>
                    </section> : <>
                    <WikiAliasesEditor aliases={revDraft.aliases??proposedWikiAliasText(detail.current_frontmatter,detail.frontmatter,'aliases')} redirects={revDraft.redirects??proposedWikiAliasText(detail.current_frontmatter,detail.frontmatter,'redirects')} onAliases={aliases=>setRevDraft({...revDraft,aliases})} onRedirects={redirects=>setRevDraft({...revDraft,redirects})}/>
                    <WikiIconPicker value={revDraft.icon ?? proposedWikiIcon(detail.current_frontmatter, detail.frontmatter)} onChange={icon => setRevDraft({ ...revDraft, icon: icon === proposedWikiIcon(detail.current_frontmatter, detail.frontmatter) ? undefined : icon })} />
                    <div style={{ fontSize: '0.85rem', color: 'var(--color-text-light)' }}>当前图标：<FaIcon name={wikiIcon(detail.current_frontmatter) || 'file-lines'} /> {wikiIcon(detail.current_frontmatter) || '默认'}</div>
                    </>}
                    {/* 双栏编辑器 + Diff */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
                        <div className={styles.editorDiffLayout}>
                            <div className={styles.editorPane}>
                                {detail.restore_version != null ? <div style={{overflow:'auto',height:'100%',padding:12}}><h3>{detail.title}</h3><WikiContent content={detail.content} className="wiki-body" slug={detail.slug}/></div> : <MarkdownEditor value={revDraft.content} onChange={(v) => setRevDraft({ ...revDraft, content: v })} className={styles.editorInner} assetsMap={assetsMap} contextUserId={null} />}
                            </div>
                            <div className={styles.diffPane}>
                                <div className={styles.diffPaneHead}>
                                    <span>与当前版本的差异</span>
                                    <span className={styles.diffStats}>
                                        <span className={styles.diffStatsAdd}>+{diffLines.filter((l) => l.type === 'add').length}</span>
                                        <span className={styles.diffStatsDel}>−{diffLines.filter((l) => l.type === 'del').length}</span>
                                    </span>
                                </div>
                                <div className={styles.diffPaneBody} ref={diffRef}>
                                    {diffLines.length === 0 ? (
                                        <div style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-light)' }}>无差异</div>
                                    ) : (
                                        diffLines.map((line, i) => (
                                            <div
                                                key={i}
                                                className={`${styles.diffLine} ${line.type === 'add' ? styles.diffLineAdd : line.type === 'del' ? styles.diffLineDel : ''}`}
                                                onClick={() => handleDiffLineClick(line)}
                                            >
                                                <span className={styles.diffLineNum}>
                                                    {line.type === 'del' ? line.oldLine : line.type === 'add' ? line.newLine : line.oldLine}
                                                </span>
                                                <span className={`${styles.diffLinePrefix} ${line.type === 'add' ? styles.diffLinePrefixAdd : line.type === 'del' ? styles.diffLinePrefixDel : ''}`}>
                                                    {line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '}
                                                </span>
                                                <span className={styles.diffLineContent}>{line.value || ' '}</span>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        </div>

                        <ReviewActionBar
                            comment={revComment} onCommentChange={setRevComment}
                            points={revisions.points} onPointsChange={revisions.setPoints}
                            onReject={rejectRevision} onApprove={approveRevision}
                            submitting={revisions.submitting}
                        />
                    </div>
                </div>
            )
        }

        return null
    }

    // ==============================================================
    //  新建页面审核面板（详情为标题 + 编辑器，无 Diff）
    // ==============================================================
    function renderPrPanel() {
        const { detail, detailLoading } = requests
        if (prSelectedId) {
            if (detailLoading) return <p className={styles.loading}>加载中…</p>
            if (!detail) return (
                <>
                    <p className={styles.error}>❌ 请求不存在</p>
                    <button className={`${forumStyles.btn} ${forumStyles.btnOutline}`} onClick={backToPrList}>← 返回列表</button>
                </>
            )

            return (
                <div className={styles.detailWrap}>
                    {/* header */}
                    <div className={styles.reviewHeader}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <h2 className={styles.reviewTitle}>
                                审核新建页面：{detail.title}
                            </h2>
                            <div className={styles.reviewMeta}>
                                <UserName username={detail.author_username} userId={detail.author_id} />
                                <span>提交于 <CommunityTime value={detail.created_at}/></span>
                                <span style={{ fontFamily: 'monospace', color: 'var(--color-primary)' }}>
                                    /wiki/{detail.slug}
                                </span>
                            </div>
                        </div>
                        <button className={styles.reviewBack} onClick={backToPrList} title="返回列表">
                            <FaIcon name="chevron-left" />
                        </button>
                    </div>

                    {/* 编辑器 */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0, overflow: 'hidden' }}>
                        <input
                            className={forumStyles.titleInput}
                            type="text"
                            placeholder="页面标题"
                            value={prDraft.title}
                            onChange={(e) => setPrDraft({ ...prDraft, title: e.target.value })}
                            style={{ fontSize: '0.95rem', flexShrink: 0 }}
                        />

                        <WikiAliasesEditor aliases={prDraft.aliases??wikiAliasText(detail.frontmatter,'aliases')} redirects={prDraft.redirects??wikiAliasText(detail.frontmatter,'redirects')} onAliases={aliases=>setPrDraft({...prDraft,aliases})} onRedirects={redirects=>setPrDraft({...prDraft,redirects})}/>
                        <WikiIconPicker value={prDraft.icon ?? wikiIcon(detail.frontmatter)} onChange={icon => setPrDraft({ ...prDraft, icon: icon === wikiIcon(detail.frontmatter) ? undefined : icon })} />
                        <div className={styles.prEditorWrap}>
                            <MarkdownEditor
                                value={prDraft.content}
                                onChange={(v) => setPrDraft({ ...prDraft, content: v })}
                                className={forumStyles.editorNoBorder}
                                assetsMap={assetsMap}
                                contextUserId={null}
                            />
                        </div>
                    </div>

                    <ReviewActionBar
                        comment={prComment} onCommentChange={setPrComment}
                        points={requests.points} onPointsChange={requests.setPoints}
                        onReject={rejectRequest} onApprove={approveRequest}
                        submitting={requests.submitting}
                    />
                </div>
            )
        }

        return null
    }
}

// ── 底部操作条：反馈意见 + 奖励积分 + 驳回 + 批准 ──
function ReviewActionBar({ comment, onCommentChange, points, onPointsChange, onReject, onApprove, submitting }: {
    comment: string
    onCommentChange: (v: string) => void
    points: string
    onPointsChange: (v: string) => void
    onReject: () => void
    onApprove: () => void
    submitting: boolean
}) {
    const pointsError = integerError(points,0,1000)
    const { touch, revealAll, isVisible } = useValidationVisibility()
    const showPointsError = isVisible('points')
    const handleApprove = () => { revealAll(); if (!pointsError) onApprove() }
    return (
        <div className={styles.actionBar}>
            <input
                className={forumStyles.titleInput}
                type="text"
                placeholder="反馈意见（可选）…"
                value={comment}
                onChange={(e) => onCommentChange(e.target.value)}
                style={{ flex: 1, fontSize: '0.85rem' }}
            />
            <div className="validated-field"><label className={styles.pointsField} title="批准后发放给提交者；驳回不发放">
                <span className={styles.pointsLabel}>奖励积分</span>
                <input
                    className={styles.pointsInput}
                    type="text"
                    inputMode="numeric"
                    {...invalidField(pointsError, showPointsError)}
                    value={points}
                    disabled={submitting}
                    onChange={(e) => onPointsChange(e.target.value)}
                    onFocus={() => touch('points')}
                />
            </label>
            <FieldError error={pointsError} visible={showPointsError} /></div>
            <button className={`${forumStyles.btn} ${forumStyles.btnOutline}`} onClick={onReject} disabled={submitting}>
                {submitting ? '处理中…' : '驳回'}
            </button>
            <button className={`${forumStyles.btn} ${forumStyles.btnPrimary}`} onClick={handleApprove} disabled={submitting}>
                {submitting ? '处理中…' : '批准'}
            </button>
        </div>
    )
}
