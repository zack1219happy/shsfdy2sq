'use client'

import { useId } from 'react'
import FaIcon from '@/components/FaIcon'
import styles from '@/styles/forum.module.css'

const options = [
  ['book', '书籍'], ['book-open', '百科'], ['file-lines', '文档'],
  ['folder', '文件夹'], ['school', '学校'], ['building', '建筑'],
  ['user', '人物'], ['users', '群体'], ['calendar-alt', '日期'],
  ['map-marked-alt', '地点'], ['star', '星标'], ['lightbulb', '创意'],
  ['code', '技术'], ['palette', '艺术'], ['newspaper', '新闻'],
  ['comments', '交流'], ['dice', '游戏'], ['gift', '礼物'],
  ['bullhorn', '公告'], ['gavel', '规则'], ['home', '首页'],
] as const

export default function WikiIconPicker({ value, onChange }: {
  value: string
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flexShrink: 0 }}>
      <label htmlFor={id}>页面图标</label>
      <FaIcon name={value || 'file-lines'} />
      <select id={id} className={styles.titleInput} style={{ width: 'auto', flex: '1 1 120px', minWidth: 0, maxWidth: '100%' }} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">默认图标</option>
        {value && !options.some(([key]) => key === value) && <option value={value}>{value}（原有图标）</option>}
        {options.map(([key, label]) => <option key={key} value={key}>{label} · {key}</option>)}
      </select>
    </div>
  )
}
