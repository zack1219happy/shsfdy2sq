/* 完整 Markdown 渲染器：旧同步接口保持兼容。 */
import { createMarkdownRenderer } from './markdown-core'
import { highlightExtensions } from './markdown-highlight'
import { mathExtensions } from './markdown-math'

export * from './markdown-core'

export const {
  createMarkdown,
  renderMarkdown,
  renderMarkdownWithRegistry,
  renderInlineTitle,
  renderAttributesFromFrontmatter,
  stripMarkdown,
} = createMarkdownRenderer({ ...highlightExtensions, ...mathExtensions })
