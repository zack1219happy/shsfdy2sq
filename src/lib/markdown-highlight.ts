import type MarkdownIt from 'markdown-it'
import type { MarkdownExtensions } from './markdown-core'
// 只注册需要用到的语言，大幅减小 bundle
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import markdown from 'highlight.js/lib/languages/markdown'
import python from 'highlight.js/lib/languages/python'
import cpp from 'highlight.js/lib/languages/cpp'
import javascript from 'highlight.js/lib/languages/javascript'
import rust from 'highlight.js/lib/languages/rust'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml' // HTML 在 highlight.js 里是 xml
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('markdown', markdown)
hljs.registerLanguage('python', python)
hljs.registerLanguage('cpp', cpp)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('rust', rust)
hljs.registerLanguage('css', css)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('xml', xml)

/** Return highlighted code only; shared block renderer owns controls. */
function highlightCode(utils: MarkdownIt['utils'], str: string, lang: string): string {
  if (lang && hljs.getLanguage(lang)) {
    try { return hljs.highlight(str, { language: lang, ignoreIllegals: true }).value } catch { /* fall back */ }
  }
  return utils.escapeHtml(str)
}

export const highlightExtensions: MarkdownExtensions = { highlight: highlightCode }
