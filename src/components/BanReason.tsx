'use client'

import { useMemo } from 'react'
import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import styles from '@/styles/auth.module.css'

const markdown = new MarkdownIt({html: false})
export default function BanReason({reason}: {reason: string}) {
  const html = useMemo(() => DOMPurify.sanitize(markdown.render(reason), {
    FORBID_TAGS: ['img', 'iframe', 'form', 'input'], FORBID_ATTR: ['style'],
  }), [reason])
  return <div className={styles.banReason} dangerouslySetInnerHTML={{__html: html}} />
}
