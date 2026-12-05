'use client'

import WikiContentBody, { type WikiContentProps } from './WikiContentBody'
import { renderMarkdownWithRegistry } from '@/lib/markdown'

export default function WikiContent(props: WikiContentProps) {
  return <WikiContentBody {...props} renderMarkdownWithRegistry={renderMarkdownWithRegistry} />
}
