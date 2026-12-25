'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { textError, invalidField } from '@/lib/form-validation'
import FieldError from '@/components/FieldError'
import { useValidationVisibility } from '@/hooks/useValidationVisibility'

import { tagStyle } from '@/lib/tag-style'

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import FaIcon from '@/components/FaIcon'
import { getSession } from '@/lib/auth'
import { fetchUserBuiltinTags } from '@/lib/api/users'
import { equipColor, equipTags, fetchUserEquipped, fetchUserExclusiveTags, fetchUserPurchases } from '@/lib/api/shop'
import type { UserPurchase, TagData } from '@/types/gist'
import { CUSTOM_TAG_VALUE } from '@/types/gist'
import styles from '@/styles/points.module.css'

type PageState = 'loading' | 'ready' | 'error'

export default function AppearancePage() {
  const router = useRouter()
  const [session] = useState(getSession())
  const [pageState, setPageState] = useState<PageState>('loading')
  const [errorMsg, setErrorMsg] = useState('')

  // 已购买的商品
  const [purchases, setPurchases] = useState<UserPurchase[]>([])

  // 独有标签（非 shop 商品）
  const [exclusiveTags, setExclusiveTags] = useState<TagData[]>([])

  // 当前装备
  const [currentColor, setCurrentColor] = useState<string | null>(null)
  const [currentColorId, setCurrentColorId] = useState<string | null>(null)
  const [currentTags, setCurrentTags] = useState<string[]>([])
  const [builtinTags, setBuiltinTags] = useState<string[]>([])

  // 自定义 tag 输入
  const [customTagText, setCustomTagText] = useState('')
  const [editingCustomTag, setEditingCustomTag] = useState(false)
  const { touch: touchCustomTag, revealAll: revealCustomTagError, isVisible: isCustomTagErrorVisible } = useValidationVisibility(editingCustomTag)
  const showCustomTagError = isCustomTagErrorVisible('customTag')
  const [tagBeforeEdit,setTagBeforeEdit] = useState(customTagText)
  const [customTagSaveError,setCustomTagSaveError] = useState('')

  // 操作状态
  const [saving, setSaving] = useState(false)

  const loadData = useCallback(async () => {
    if (!session) return
    await Promise.all([
      fetchUserPurchases(),
      fetchUserEquipped(),
      fetchUserExclusiveTags(),
      fetchUserBuiltinTags(session.userId),
    ]).then(([purchasesData, equipped, exclusive, builtin]) => {
      setPurchases(purchasesData)
      setExclusiveTags(exclusive)
      setCurrentColor(equipped.color)
      setCurrentTags(equipped.tags.map(t => t.v))
      setBuiltinTags(builtin)

      // 找出当前颜色对应的 item_id
      if (equipped.color) {
        const colorItem = purchasesData.find(
          p => p.item_type === 'color' && p.value === equipped.color
        )
        if (colorItem) setCurrentColorId(colorItem.item_id)
      }

      // 如果当前装备了自定义 tag（不在已购 tag 列表中的短文本即为自定义），回填输入框
      const customTag = equipped.tags.find(t => t.v.length <= 5 && !purchasesData.some(p => p.item_type === 'tag' && p.value === t.v))
      if (customTag) setCustomTagText(customTag.v)

      setPageState('ready')
    }).catch((e) => {
      setErrorMsg(e instanceof Error ? e.message : '加载失败')
      setPageState('error')
    })
  }, [session])

  const handleRetry = useCallback(() => {
    setPageState('loading')
    setErrorMsg('')
    loadData()
  }, [loadData])

  useEffect(() => {
    if (!session) { router.push('/'); return }
    loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 已购颜色
  const ownedColors = purchases.filter(p => p.item_type === 'color')
  // 已购标签（排除自定义 item）
  const ownedTags = purchases.filter(p => p.item_type === 'tag' && p.value !== CUSTOM_TAG_VALUE)
  const customTagPurchase = useMemo(() => purchases.find(p => p.item_type === 'tag' && p.value === CUSTOM_TAG_VALUE), [purchases])
  const isCustomEquipped = customTagText.trim().length > 0 && currentTags.includes(customTagText.trim())

  // 当前用户 ID（从 session）；内置标签不受用户名修改影响
  const username = session?.username ?? ''

  // 总共可显示的 tags = 内置 + 已装备（最多 3 个用户 tag）
  const displayTags = [...builtinTags, ...currentTags]

  // 标签颜色映射（tag value → tag_color，来自购买记录）
  const tagColorMap: Record<string, string | null> = useMemo(() => {
    const map: Record<string, string | null> = {}
    for (const p of purchases) {
      if (p.item_type === 'tag' && p.value !== CUSTOM_TAG_VALUE) {
        map[p.value] = p.tag_color
      }
    }
    return map
  }, [purchases])
  // 自定义灰色（购买了"自定义灰色"商品的用户可以用，未购买时自定义 tag 显示纯灰）
  const customGrayColor: string | null = useMemo(() => customTagPurchase?.tag_color ?? null, [customTagPurchase])

  // 处理颜色选择
  const handleColorSelect = useCallback(async (itemId: string, colorValue: string) => {
    if (saving) return
    setSaving(true)

    // 如果点击的是当前已选中的颜色，则卸装
    const newId = itemId === currentColorId ? null : itemId
    const newColor = itemId === currentColorId ? null : colorValue

    // 乐观更新
    setCurrentColorId(newId)
    setCurrentColor(newColor)

    try {
      const result = await equipColor(newId)
      if (!result.success) {
        // 回退
        setCurrentColorId(currentColorId)
        setCurrentColor(currentColor)
      }
    } catch {
      setCurrentColorId(currentColorId)
      setCurrentColor(currentColor)
    } finally {
      setSaving(false)
    }
  }, [saving, currentColorId, currentColor])

  // 处理标签切换
  const handleTagToggle = useCallback(async (tagValue: string) => {
    if (saving) return
    setSaving(true)

    let newTags: string[]
    if (currentTags.includes(tagValue)) {
      newTags = currentTags.filter(t => t !== tagValue)
    } else {
      if (currentTags.length >= 3) {
        setSaving(false)
        return
      }
      newTags = [...currentTags, tagValue]
    }

    // 乐观更新
    setCurrentTags(newTags)

    try {
      const result = await equipTags(toTagData(newTags, tagColorMap, customGrayColor))
      if (!result.success) {
        setCurrentTags(currentTags)
      }
    } catch {
      setCurrentTags(currentTags)
    } finally {
      setSaving(false)
    }
  }, [saving, currentTags, tagColorMap, customGrayColor])

  // 自定义 tag — 单击切换装备
  const handleCustomTagToggle = useCallback(async () => {
    if (saving) return
    const trimmed = customTagText.trim()
    if (!trimmed) { setTagBeforeEdit(customTagText); setCustomTagSaveError(''); setEditingCustomTag(true); return }

    setSaving(true)
    let newTags: string[]
    if (currentTags.includes(trimmed)) {
      newTags = currentTags.filter(t => t !== trimmed)
    } else {
      if (currentTags.length >= 3) { setSaving(false); return }
      newTags = [...currentTags, trimmed]
    }
    setCurrentTags(newTags)
    try {
      const r = await equipTags(toTagData(newTags, tagColorMap, customGrayColor))
      if (!r.success) setCurrentTags(currentTags)
    } catch { setCurrentTags(currentTags) }
    finally { setSaving(false) }
  }, [saving, customTagText, currentTags, tagColorMap, customGrayColor])

  // 自定义 tag — 双击编辑
  const handleCustomTagStartEdit = useCallback(() => {
    setTagBeforeEdit(customTagText)
    setCustomTagSaveError('')
    setEditingCustomTag(true)
  }, [customTagText])

  // 自定义 tag — 显式确认后保存
  const customTagError = textError(customTagText,5,'标签文字')
  const handleCustomTagSave = useCallback(async () => {
    const trimmed = customTagText.trim()
    if (saving) return
    revealCustomTagError()
    if (customTagError) return

    // 替换旧自定义 tag 值
    const otherTags = currentTags.filter(t => t !== currentTags.find(ct => !ownedTags.some(ot => ot.value === ct) && !builtinTags.includes(ct)))
    const newTags = otherTags.includes(trimmed) ? otherTags : [...otherTags, trimmed]
    if (newTags.length > 3) {setCustomTagSaveError('最多装备 3 个标签，请先卸下一个');return}
    setCustomTagSaveError('')
    setSaving(true)
    setCurrentTags(newTags)
    try {
      const r = await equipTags(toTagData(newTags, tagColorMap, customGrayColor))
      if (!r.success) {setCurrentTags(currentTags);setCustomTagSaveError(r.message || '保存失败')}
      else setEditingCustomTag(false)
    } catch { setCurrentTags(currentTags);setCustomTagSaveError('保存失败，请重试') }
    finally { setSaving(false) }
  }, [customTagText, currentTags, ownedTags, tagColorMap, customGrayColor, builtinTags, customTagError, saving, revealCustomTagError])

  if (!session) return null

  if (pageState === 'loading') {
    return (
      <div className={styles.appearancePage}>
        <h2 className={styles.appearanceTitle}><FaIcon name="palette" /> 名称装扮</h2>
        <CommunityLoading />
      </div>
    )
  }

  if (pageState === 'error') {
    return (
      <div className={styles.appearancePage}>
        <h2 className={styles.appearanceTitle}><FaIcon name="palette" /> 名称装扮</h2>
        <div className={styles.statusError}>
          <p>{errorMsg}</p>
          <button className={styles.pageBtn} onClick={handleRetry}>重试</button>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.appearancePage}>
      <h2 className={styles.appearanceTitle}>
        <FaIcon name="palette" /> 名称装扮
      </h2>

      {/* 提示：装扮需刷新页面方能完全生效 */}
      <div className={styles.appearanceHint}>
        <FaIcon name="lightbulb" />
        <span>名称装扮穿戴完毕后，需要<strong>刷新页面</strong>才能在所有页面完全生效（仅切换页面无效）。</span>
      </div>

      {/* 预览区 */}
      <div className={styles.appearancePreview}>
        <div className={styles.appearancePreviewLabel}>当前效果预览</div>
        <div className={styles.appearancePreviewName}>
          <DecoratedName
            username={username}
            color={currentColor}
            tags={displayTags}
            tagColorMap={tagColorMap}
            customGray={customGrayColor}
          />
        </div>
      </div>

      {/* 颜色选择 */}
      <section className={styles.appearanceSection}>
        <h3 className={styles.appearanceSectionTitle}>
          <FaIcon name="palette" /> 颜色（已拥有 {ownedColors.length} 个）
        </h3>
        {ownedColors.length === 0 ? (
          <div className={styles.appearanceEmpty}>
            还没有颜色哦，<Link href="/user/shop" className={styles.appearanceEmptyLink}>去商城看看</Link>
          </div>
        ) : (
          <div className={styles.appearanceGrid}>
            {ownedColors.map(item => {
              const isActive = item.item_id === currentColorId
              const isGradient = item.value.startsWith('linear-gradient(')
              return (
                <div
                  key={item.item_id}
                  className={`${styles.appearanceColorItem} ${isActive ? styles.appearanceColorItemActive : ''}`}
                  style={{
                    background: item.value,
                    ...(isGradient ? {} : { backgroundColor: item.value }),
                  }}
                  onClick={() => handleColorSelect(item.item_id, item.value)}
                  title={item.name}
                >
                  {isActive && (
                    <span className={styles.appearanceColorCheck}>
                      <FaIcon name="check" />
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 标签选择 */}
      <section className={styles.appearanceSection}>
        <h3 className={styles.appearanceSectionTitle}>
          <FaIcon name="star" /> 标签（最多 3 个，已选 {currentTags.length}/3）
        </h3>
        {builtinTags.length === 0 && ownedTags.length === 0 && exclusiveTags.length === 0 && !customTagPurchase ? (
          <div className={styles.appearanceEmpty}>
            还没有标签哦，<Link href="/user/shop" className={styles.appearanceEmptyLink}>去商城看看</Link>
          </div>
        ) : (
          <div className={styles.appearanceGrid}>
            {/* 内置身份 tag（只读、始终激活、不占槽位） */}
            {builtinTags.map((tag, i) => (
              <span
                key={`builtin-${i}`}
                className={`${styles.appearanceTagItem} ${styles.appearanceTagItemActive}`}
                style={{ opacity: 0.8, cursor: 'default' }}
                title="内置身份标签，不可卸装"
              >
                {tag} ✓
              </span>
            ))}

            {/* 已购标签 */}
            {ownedTags.map(item => {
              const isActive = currentTags.includes(item.value)
              const atLimit = !isActive && currentTags.length >= 3
              return (
                <span
                  key={item.item_id}
                  className={`${styles.appearanceTagItem} ${isActive ? styles.appearanceTagItemActive : ''} ${atLimit ? styles.appearanceTagItemDisabled : ''}`}
                  style={isActive ? tagStyle(item.tag_color) : undefined}
                  onClick={() => !atLimit && handleTagToggle(item.value)}
                >
                  {item.name}
                  {isActive && ' ✓'}
                </span>
              )
            })}

            {/* 独有标签（非 shop 商品，需手动装备） */}
            {exclusiveTags.map((tag, i) => {
              const isActive = currentTags.includes(tag.v)
              const atLimit = !isActive && currentTags.length >= 3
              return (
                <span
                  key={`exclusive-${i}`}
                  className={`${styles.appearanceTagItem} ${isActive ? styles.appearanceTagItemActive : ''} ${atLimit ? styles.appearanceTagItemDisabled : ''}`}
                  onClick={() => !atLimit && handleTagToggle(tag.v)}
                >
                  {tag.v}
                  {isActive && ' ✓'}
                </span>
              )
            })}

            {/* 自定义 tag（单击切换，双击编辑文字） */}
            {customTagPurchase && (
              editingCustomTag ? (
                <div className="validated-field"><div className="inline-validation-actions"><input
                  className={styles.appearanceCustomInlineInput}
                  type="text"
                  placeholder="输入文字(≤5字)"
                  {...invalidField(customTagError, showCustomTagError)}
                  value={customTagText}
                  onFocus={() => touchCustomTag('customTag')}
                  disabled={saving}
                  onChange={e => {setCustomTagText(e.target.value);setCustomTagSaveError('')}}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleCustomTagSave(); if(e.key==='Escape'&&!saving){setCustomTagText(tagBeforeEdit);setEditingCustomTag(false)} }}
                />
                <button type="button" onClick={handleCustomTagSave} disabled={saving}>保存</button>
                <button type="button" disabled={saving} onClick={()=>{setCustomTagText(tagBeforeEdit);setEditingCustomTag(false)}}>取消</button></div>
                <FieldError error={customTagError || customTagSaveError} visible={showCustomTagError || !!customTagSaveError} /></div>
              ) : (
                <span
                  className={`${styles.appearanceTagItem} ${isCustomEquipped ? styles.appearanceTagItemActive : ''}`}
                  style={{ borderColor: isCustomEquipped ? '#9ca3af' : undefined, color: isCustomEquipped ? '#9ca3af' : undefined }}
                  onClick={handleCustomTagToggle}
                  onDoubleClick={handleCustomTagStartEdit}
                  title="双击编辑文字"
                >
                  {customTagText || '自定义灰色'}
                  {isCustomEquipped && ' ✓'}
                </span>
              )
            )}
          </div>
        )}
      </section>
    </div>
  )
}

/** 将标签值数组 + 颜色映射转换为 TagData[] */
function toTagData(values: string[], colorMap: Record<string, string | null>, customGray: string | null): TagData[] {
  return values.map(v => ({ v, c: colorMap[v] ?? customGray ?? null }))
}

/* ==============================================================
   DecoratedName — 带颜色和标签的用户名预览
   ============================================================== */

function DecoratedName({
  username,
  color,
  tags,
  tagColorMap,
  customGray,
}: {
  username: string
  color: string | null
  tags: string[]
  tagColorMap: Record<string, string | null>
  customGray: string | null
}) {
  const nameEl = color ? (
    color.startsWith('linear-gradient(') ? (
      <span style={{
        background: color,
        backgroundClip: 'text',
        WebkitBackgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        display: 'inline-block',
      }}>
        {username}
      </span>
    ) : (
      <span style={{ color }}>{username}</span>
    )
  ) : (
    <span>{username}</span>
  )

  return (
    <>
      {nameEl}
      {tags.map((tag, i) => {
        const builtinStyle = getTagBuiltinStyle(tag)
        const tagColor = tagColorMap[tag] ?? customGray
        const previewStyle = builtinStyle ?? tagStyle(tagColor) ?? {}
        return (
          <span key={i} className={styles.previewTag} style={previewStyle}>
            {tag}
          </span>
        )
      })}
    </>
  )
}

/** 内置身份 tag 的特殊样式 — 返回 null 表示非内置 tag */
function getTagBuiltinStyle(text: string): CSSProperties | null {
  if (text === '创始人') return { background: '#000', color: '#fff' }
  if (text === '工程师') return { background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)', color: '#fff' }
  if (text === '开拓者') return {
    background: 'linear-gradient(135deg, #fbbf24, #f59e0b, #b45309)',
    color: '#fff',
    fontWeight: 700,
    textShadow: '0 1px 2px rgba(0,0,0,0.3)',
  }
  if (text === '社区提案者') return {
    background: 'linear-gradient(135deg, #ef4444, #3b82f6)',
    color: '#ffd700',
    fontWeight: 600,
  }
  return null
}
