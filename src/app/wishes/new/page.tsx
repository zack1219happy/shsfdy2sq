'use client'

import { showErrorToast } from '@/lib/toast'
import { useAutoSave, loadDraft } from '@/hooks/useAutoSave'

import { integerError } from '@/lib/form-validation'

import { useState, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import FaIcon from '@/components/FaIcon'
import { supabase } from '@/lib/supabase'
import { getSession } from '@/lib/auth'
import { fetchMyPoints } from '@/lib/api/points'
import { fetchWishModels, payWishWithPoints } from '@/lib/api/wishes'
import ComplexityQuiz from './_parts/ComplexityQuiz'
import WishForm from './_parts/WishForm'
import PaymentPanel from './_parts/PaymentPanel'
import {
    Q1, Q2,
    type ModelOption,
    POINTS_PER_RMB, RMB_PER_QUOTA_PERCENT, WEEKLY_QUOTA_RMB,
    serviceFeeToPoints, estimateTier,
} from './_parts/constants'
import styles from '@/styles/wishes.module.css'

/* ==============================================================
   许愿池 — 单页表单 + 扫码付款流程
   页面只负责状态编排；题目/表单/付款 UI 在 _parts/
   ============================================================== */

export default function WishingPoolPage() {
    const router = useRouter()
    const session = getSession()

    const [savedDraft] = useState(() => loadDraft<{q1Idx:number|null;q2Idx:number|null;description:string;contactType:string;contactDetail:string;modelPref:string;extraMoney:string;budgetCap:string}>('wish_new',true))
    // —— 步骤 1：复杂度 ——
    const [q1Idx, setQ1Idx] = useState<number | null>(savedDraft?.q1Idx ?? null)
    const [q2Idx, setQ2Idx] = useState<number | null>(savedDraft?.q2Idx ?? null)
    // —— 步骤 2：表单 ——
    const [description, setDescription] = useState(savedDraft?.description ?? (''))
    const [contactType, setContactType] = useState(savedDraft?.contactType ?? (session ? 'dm' : 'wechat'))
    const [contactDetail, setContactDetail] = useState(savedDraft?.contactDetail ?? (''))
    const [modelPref, setModelPref] = useState(savedDraft?.modelPref ?? '')
    const [extraMoney, setExtraMoney] = useState(savedDraft?.extraMoney ?? (''))
    const [budgetCap, setBudgetCap] = useState(savedDraft?.budgetCap ?? (''))
    const [models, setModels] = useState<ModelOption[]>([])
    const [modelsLoading, setModelsLoading] = useState(true)
    const [modelsError, setModelsError] = useState<string | null>(null)
    const [modelsAttempt, setModelsAttempt] = useState(0)
    const selectedModel = models.find(model => model.value === modelPref) ?? models[0] ?? null
    const modelReplaced = !!modelPref && !!selectedModel && selectedModel.value !== modelPref

    useEffect(() => {
        let active = true
        fetchWishModels().then(items => {
            if (!active) return
            setModels(items)
            setModelsError(items.length ? null : '目前没有可选模型，请稍后重试')
        }).catch(() => {
            if (active) { setModels([]); setModelsError('模型列表加载失败，请检查网络后重试') }
        }).finally(() => { if (active) setModelsLoading(false) })
        return () => { active = false }
    }, [modelsAttempt])
    const retryModels = () => { setModelsLoading(true); setModelsError(null); setModelsAttempt(v => v + 1) }

    // —— 流程状态 ——
    const [submitted, setSubmitted] = useState(false)
    const [requestNumber, setRequestNumber] = useState<number | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    // —— 积分支付 ——
    const [wishId, setWishId] = useState<string | null>(null)
    const [myPoints, setMyPoints] = useState(0)
    const [payingWithPoints, setPayingWithPoints] = useState(false)
    const [pointsPayResult, setPointsPayResult] = useState<{ success: boolean; message: string } | null>(null)
    // —— 支付 tab ——
    const [paymentTab, setPaymentTab] = useState<'wechat' | 'points'>('wechat')

    const { clearDraft } = useAutoSave({key:'wish_new',privateDraft:true,
        data:{q1Idx,q2Idx,description,contactType,contactDetail,modelPref,extraMoney,budgetCap},
        enabled:q1Idx!==null || q2Idx!==null || !!(description || contactDetail || extraMoney || budgetCap) || !!modelPref || contactType!==(session?'dm':'wechat'),
        active:!!session && !submitted})

    // 加载用户积分
    useEffect(() => {
        if (session) {
            fetchMyPoints().then(setMyPoints).catch(() => showErrorToast('获取积分失败，请刷新页面'))
        }
    }, [session])

    // 预估
    const scores: [number, number] = [
        q1Idx !== null ? Q1.options[q1Idx].scores[0] : 0,
        q2Idx !== null ? Q2.options[q2Idx].scores[1] : 0,
    ]
    const estimate = estimateTier(
        (q1Idx !== null || q2Idx !== null) ? scores : [0, 0],
        selectedModel,
    )
    const bothAnswered = q1Idx !== null && q2Idx !== null

    // 提交
    const handleSubmit = useCallback(async () => {
        if (!description.trim() || submitting || modelsLoading || modelsError || !selectedModel || integerError(extraMoney,0,2147483647,false) || integerError(budgetCap,0,2147483647,false)) return
        setSubmitting(true)
        setError(null)

        try {
            const { data, error: rpcError } = await supabase.rpc('submit_wish', {
                p_description: description.trim(),
                p_contact_type: contactType,
                p_contact_detail: contactType === 'dm' ? null : (contactDetail.trim() || null),
                p_model_preference: selectedModel.value,
                p_extra_money: extraMoney.trim() ? Number(extraMoney.trim()) : 0,
                p_api_budget_cap: budgetCap.trim() ? Number(budgetCap.trim()) : null,
                p_estimated_tier: estimate.tier,
                p_user_id: session?.userId || null,
            })

            if (rpcError) throw new Error(rpcError.message)
            setRequestNumber(data.request_number)
            setWishId(data.id)
            clearDraft()
            setSubmitted(true)
        } catch (e: unknown) {
            setError((e as { message?: string } | null)?.message || '提交失败，请稍后再试')
        } finally {
            setSubmitting(false)
        }
    }, [description, submitting, contactType, contactDetail, selectedModel, modelsLoading, modelsError, extraMoney, budgetCap, estimate, session, clearDraft])

    // ── 积分支付 ──
    const pointsNeeded = serviceFeeToPoints(estimate.serviceFee)
    const canPayWithPoints = !!session && myPoints >= pointsNeeded

    const handlePayWithPoints = useCallback(async () => {
        if (!wishId || payingWithPoints) return
        setPayingWithPoints(true)
        setPointsPayResult(null)
        try {
            const result = await payWishWithPoints(wishId)
            setPointsPayResult(result)
            if (result.success) {
                setMyPoints((prev) => prev - pointsNeeded)
            }
        } catch (e: unknown) {
            setPointsPayResult({ success: false, message: (e as { message?: string } | null)?.message || '支付请求失败' })
        } finally {
            setPayingWithPoints(false)
        }
    }, [wishId, payingWithPoints, pointsNeeded])

    return (
        <div className={styles.page}>
            <div className={styles.container}>

                {/* ========== 标题 ========== */}
                <div className={styles.header}>
                    <h1>
                        <FaIcon name="coins" /> 许愿池
                    </h1>
                    <p className={styles.subtitle}>
                        想要什么功能？告诉我，我来帮你实现
                    </p>
                </div>

                {/* ========== 流程说明 ========== */}
                <div className={styles.flowCard}>
                    <div className={styles.flowSteps}>
                        {[
                            { step: '①', label: '写需求', desc: '填表说清楚你想要的' },
                            { step: '②', label: '付服务费', desc: '微信扫码或积分支付' },
                            { step: '③', label: '等开发', desc: '1-2 个工作日开工' },
                            { step: '④', label: '付 API 成本', desc: '实报实销，不赚差价' },
                        ].map((f) => (
                            <div key={f.step} className={styles.flowStep}>
                                <span className={styles.flowStepNum}>{f.step}</span>
                                <strong>{f.label}</strong>
                                <span className={styles.flowStepDesc}>{f.desc}</span>
                            </div>
                        ))}
                    </div>

                    <div className={styles.warningBox}>
                        <p><strong>⚠️ 开始之前先看清楚：</strong></p>
                        <ul>
                            <li>
                                <strong>服务费 ≠ 全部费用</strong>。服务费是首付，除此之外还可能有：
                                <ul>
                                    <li>
                                        <strong>API 成本</strong>：按实际使用结算。周额度计费为每周 ¥{WEEKLY_QUOTA_RMB}，每 1% 计 ¥{RMB_PER_QUOTA_PERCENT}；各模型的额度倍率以模型选项中的说明为准。
                                    </li>
                                    <li><strong>数据库月费 / 域名年费</strong> —— 如果功能需要单独的数据库或域名，我会给几个方案让你选，费用你自己承担。</li>
                                </ul>
                            </li>
                            <li><strong>需求写得越详细，做得越贴合你的想法</strong>，反复修改才烧钱。</li>
                            <li><strong>🐛 修 bug 免费</strong>，不需要走许愿池，直接站内私信我就行。</li>
                            <li><strong>加钱越多，同类需求排名越靠前</strong>。</li>
                            <li>支持<strong>微信支付</strong>和<strong>积分支付</strong>（1 RMB = {POINTS_PER_RMB} 积分）。积分可用于抵扣服务费和 API 成本，不可用于月费。</li>
                        </ul>
                    </div>
                </div>

                {!submitted ? (
                    <>
                        <ComplexityQuiz
                            q1Idx={q1Idx}
                            q2Idx={q2Idx}
                            onSelectQ1={setQ1Idx}
                            onSelectQ2={setQ2Idx}
                            estimate={estimate}
                            pointsNeeded={pointsNeeded}
                            bothAnswered={bothAnswered}
                        />

                        {modelReplaced && <p role="status">草稿中选择的模型已停用，已切换为 {selectedModel?.label}，请确认后提交。</p>}
                        <WishForm
                            session={session ? { userId: session.userId, username: session.username } : null}
                            description={description}
                            onDescriptionChange={setDescription}
                            contactType={contactType}
                            onContactTypeChange={setContactType}
                            contactDetail={contactDetail}
                            onContactDetailChange={setContactDetail}
                            modelPref={selectedModel?.value ?? ''}
                            models={models}
                            modelsLoading={modelsLoading}
                            modelsError={modelsError}
                            onRetryModels={retryModels}
                            onModelPrefChange={setModelPref}
                            extraMoney={extraMoney}
                            onExtraMoneyChange={setExtraMoney}
                            budgetCap={budgetCap}
                            onBudgetCapChange={setBudgetCap}
                            myPoints={myPoints}
                            bothAnswered={bothAnswered}
                            pointsNeeded={pointsNeeded}
                            error={error}
                            submitting={submitting}
                            onSubmit={handleSubmit}
                        />
                    </>
                ) : requestNumber !== null && selectedModel && (
                    <PaymentPanel
                        estimate={estimate}
                        selectedModel={selectedModel}
                        requestNumber={requestNumber}
                        extraMoney={extraMoney}
                        paymentTab={paymentTab}
                        onTabChange={setPaymentTab}
                        myPoints={myPoints}
                        pointsNeeded={pointsNeeded}
                        canPayWithPoints={canPayWithPoints}
                        loggedIn={!!session}
                        payingWithPoints={payingWithPoints}
                        pointsPayResult={pointsPayResult}
                        onPayWithPoints={handlePayWithPoints}
                        onBackToWishes={() => router.push('/wishes')}
                    />
                )}

            </div>
        </div>
    )
}
