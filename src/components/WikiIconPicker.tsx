'use client'

import { useId, useRef } from 'react'
import FaIcon from '@/components/FaIcon'
import { faCheck, faChevronDown, faXmark } from '@fortawesome/free-solid-svg-icons'
import styles from '@/styles/wiki-icon-picker.module.css'

const options = [
  ['book', '书籍'], ['book-open', '百科'], ['file-lines', '文档'],
  ['folder', '文件夹'], ['school', '学校'], ['building', '建筑'],
  ['user', '人物'], ['users', '群体'], ['calendar-alt', '日期'],
  ['map-marked-alt', '地点'], ['star', '星标'], ['lightbulb', '创意'],
  ['code', '技术'], ['palette', '艺术'], ['newspaper', '新闻'], ['comments', '交流'],
  ['dice', '游戏'], ['gift', '礼物'], ['bullhorn', '公告'], ['gavel', '规则'], ['home', '首页'],
] as const

export default function WikiIconPicker({ value, onChange }: {
  value: string
  onChange: (value: string) => void
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const choices: readonly (readonly [string, string])[] = [
    ['', '默认图标'],
    ...(value && !options.some(([key]) => key === value) ? [[value, value + '（原有图标）'] as const] : []),
    ...options,
  ]
  const label = choices.find(([key]) => key === value)?.[1] ?? '默认图标'
  return <div className={styles.field}>
    <label htmlFor={id}>页面图标</label>
    <button type="button" id={id} aria-label="页面图标" aria-haspopup="dialog" aria-controls={id + '-dialog'}
      data-value={value} className={styles.trigger} onClick={() => dialog.current?.showModal()}>
      <FaIcon name={value || 'file-lines'} /><span>{label}</span><FaIcon name={faChevronDown} />
    </button>
    <dialog ref={dialog} id={id + '-dialog'} aria-labelledby={id + '-title'} className={styles.dialog}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close() }}>
      <div className={styles.inner}>
        <header className={styles.header}>
          <div><h3 id={id + '-title'}>选择页面图标</h3><p>选择适合这个页面的图标。</p></div>
          <button type="button" aria-label="关闭" className={styles.close} onClick={() => dialog.current?.close()}><FaIcon name={faXmark} /></button>
        </header>
        <div className={styles.scroll}>
          <div className={styles.grid}>
            {choices.map(([key, name]) => <button type="button" key={key} data-icon={key} aria-pressed={value === key}
              className={styles.option} onClick={() => { onChange(key); dialog.current?.close() }}>
              <FaIcon name={key || 'file-lines'} /><span>{name}</span>
              {value === key && <FaIcon name={faCheck} className={styles.check} />}
            </button>)}
          </div>
        </div>
      </div>
    </dialog>
  </div>
}
