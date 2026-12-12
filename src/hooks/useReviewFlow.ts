'use client'

import { confirmAction, errorMessage, showErrorToast, showSuccessToast } from '@/lib/toast'
import { integerError } from '@/lib/form-validation'

import { useCallback, useEffect, useRef, useState } from 'react'

/** 审核草稿（可编辑的标题/正文） */
export interface ReviewDraft {
    title: string
    content: string
    icon?: string
    aliases?: string
    redirects?: string
}

interface UseReviewFlowOptions<TItem extends { id: string }, TDetail extends { id: string }> {
    /** 当前面板参与统一列表或详情展示 */
    active: boolean
    /** 是否具备审核权限 */
    enabled: boolean
    /** 当前选中条目 id，空串表示列表模式 */
    selectedId: string
    fetchList: () => Promise<TItem[]>
    fetchDetail: (id: string) => Promise<TDetail | null>
    /** 详情加载成功后初始化可编辑草稿 */
    initDraft?: (detail: TDetail) => Partial<ReviewDraft>
    /** 奖励积分默认值（编辑审核 5、新建页面 20） */
    defaultPoints?: number
    /** 操作完成后的收尾导航 */
    onSettled: () => void
}

/**
 * 审核流通用状态机：待审列表 + 详情加载 + 草稿编辑 + 反馈意见 + 批准/驳回。
 * 编辑审核与新建页面请求审核共用同一套逻辑，差异只在渲染层与具体 API。
 */
export function useReviewFlow<TItem extends { id: string }, TDetail extends { id: string }>(
    options: UseReviewFlowOptions<TItem, TDetail>,
) {
    const { active, enabled, selectedId, fetchList, fetchDetail, initDraft, defaultPoints = 0, onSettled } = options
    const canWork = active && enabled

    // ── 列表 ──
    const [items, setItems] = useState<TItem[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [listVersion, setListVersion] = useState(0)
    const reload = useCallback(() => { setLoading(true); setError(null); setListVersion(v => v + 1) }, [])

    // ── 详情 ──
    const [detail, setDetail] = useState<TDetail | null>(null)
    const [detailLoading, setDetailLoading] = useState(true)

    // ── 草稿 / 反馈 / 提交 ──
    const [draft, setDraft] = useState<ReviewDraft>({ title: '', content: '' })
    const [comment, setComment] = useState('')
    const [points, setPoints] = useState(String(defaultPoints))
    const [submitting, setSubmitting] = useState(false)

    // 渲染期重置：选中项或激活态变化时切回详情加载中（避免 effect 内同步 setState）
    const detailKey = (active ? '1' : '0') + '|' + selectedId
    const [prevDetailKey, setPrevDetailKey] = useState(detailKey)
    if (prevDetailKey !== detailKey) {
        setPrevDetailKey(detailKey)
        setDetailLoading(true)
        setDetail(null)
        setComment('')
        setPoints(String(defaultPoints))
    }

    // initDraft 通过 ref 引用，允许调用方传内联箭头函数而不触发详情重载
    const initDraftRef = useRef(initDraft)
    useEffect(() => {
        initDraftRef.current = initDraft
    })

    // 从详情回到统一列表时重新加载另一类待审请求。
    const [prevActive, setPrevActive] = useState(active)
    if (prevActive !== active) {
        setPrevActive(active)
        setLoading(true)
        setError(null)
    }

    // 加载待审列表
    useEffect(() => {
        if (!canWork) return
        let alive = true
        fetchList()
            .then(rows => { if (alive) setItems(rows) })
            .catch((e: { message?: string }) => { if (alive) setError(e?.message ?? '加载失败') })
            .finally(() => { if (alive) setLoading(false) })
        return () => { alive = false }
    }, [canWork, fetchList, listVersion])

    // 加载详情
    useEffect(() => {
        if (!selectedId || !canWork) return
        let alive = true
        fetchDetail(selectedId)
            .then((d) => {
                if (!alive) return
                setDetail(d)
                if (d) setDraft({ title: '', content: '', ...initDraftRef.current?.(d) })
            })
            .catch(() => { if (alive) setDetail(null) })
            .finally(() => { if (alive) setDetailLoading(false) })
        return () => { alive = false }
    }, [selectedId, canWork, fetchDetail])

    /** 打开某条待审项（清空反馈意见、积分回到默认值，返回 id 供路由跳转） */
    const open = useCallback((id: string) => {
        setComment('')
        setPoints(String(defaultPoints))
        return id
    }, [defaultPoints])

    /** 关闭详情回到列表 */
    const close = useCallback(() => {
        setDetail(null)
        setComment('')
    }, [])

    /**
     * 执行批准/驳回。
     * runAction 收到 (id, draft, comment, detail, points)；失败抛错即弹 alert，成功后刷新列表并清场。
     */
    const act = useCallback(
        async (
            kind: 'approve' | 'reject',
            runAction: (id: string, draft: ReviewDraft, comment: string, current: TDetail, points: number) => Promise<unknown>,
        ) => {
            if (!detail || submitting || (kind === 'approve' && integerError(points,0,1000))) return
            if (kind === 'reject' && !comment.trim() && !await confirmAction({title:'驳回申请？', message:'尚未填写反馈意见。',confirmLabel:'驳回',destructive:true})) return
            setSubmitting(true)
            try {
                await runAction(detail.id, draft, comment, detail, kind === 'approve' ? Number(points) : 0)
                setItems(previous => previous.filter(item => item.id !== detail.id))
                reload()
                showSuccessToast(kind === 'approve' ? '已批准' : '已驳回')
                setDetail(null)
                setComment('')
                setPoints(String(defaultPoints))
                onSettled()
            } catch (e) {
                showErrorToast((kind === 'approve' ? '批准失败：' : '驳回失败：') + errorMessage(e, '请重试'))
            } finally {
                setSubmitting(false)
            }
        },
        [detail, submitting, comment, draft, points, defaultPoints, reload, onSettled],
    )

    return {
        items, loading, error, reload,
        detail, detailLoading,
        draft, setDraft,
        comment, setComment,
        points, setPoints,
        submitting,
        open, close, act,
    }
}
