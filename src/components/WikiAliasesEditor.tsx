'use client'

import { useId } from 'react'
import styles from '@/styles/wiki-collaboration.module.css'

export default function WikiAliasesEditor({ aliases, redirects, onAliases, onRedirects }: {
  aliases: string
  redirects: string
  onAliases: (value: string) => void
  onRedirects: (value: string) => void
}) {
  const id = useId()
  return <details className={styles.aliasEditor}>
    <summary>别名与重定向</summary>
    <label htmlFor={id+'-aliases'}>名称别名（每行一个）</label>
    <textarea id={id+'-aliases'} value={aliases} onChange={e=>onAliases(e.target.value)} placeholder="简称、旧名称、其他常用称呼" rows={3}/>
    <label htmlFor={id+'-redirects'}>重定向路径（每行一个）</label>
    <textarea id={id+'-redirects'} value={redirects} onChange={e=>onRedirects(e.target.value)} placeholder="例如 campus/old-page" rows={3}/>
    <p className={styles.meta}>名称别名用于搜索和 Wiki 链接；重定向路径用于旧页面链接。审核通过后生效，正式路径不变。</p>
  </details>
}
