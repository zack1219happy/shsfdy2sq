import katex from 'katex'
import texmath from 'markdown-it-texmath'
import type { MarkdownExtensions } from './markdown-core'

export const mathExtensions: MarkdownExtensions = {
  installMath: md => { md.use(texmath, { engine: katex, delimiters: 'dollars' }) },
  renderDisplayMath: expression => katex.renderToString(expression, { displayMode: true, throwOnError: false }),
}
