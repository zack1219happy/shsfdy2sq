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

/** 高亮回调：统一输出 code-block-wrapper 结构（带复制按钮） */
function highlightCode(utils: MarkdownIt['utils'], str: string, lang: string): string {
  const escaped = utils.escapeHtml(str)
  const wrap = (displayLang: string, inner: string) =>
    `<div class="code-block-wrapper">` +
    `<div class="code-block-header">` +
    `<span class="code-lang">${utils.escapeHtml(displayLang)}</span>` +
    `<button class="code-copy-btn" data-code-copy-btn title="复制代码">` +
    `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-right:4px"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>复制` +
    `</button>` +
    `</div>` +
    `<pre class="hljs"><code>${inner}</code></pre>` +
    `</div>`
  if (lang && hljs.getLanguage(lang)) {
    try {
      return wrap(lang, hljs.highlight(str, { language: lang, ignoreIllegals: true }).value)
    } catch { /* 高亮失败 → 纯文本兜底 */ }
  }
  return wrap('text', escaped)
}

export const highlightExtensions: MarkdownExtensions = { highlight: highlightCode }
