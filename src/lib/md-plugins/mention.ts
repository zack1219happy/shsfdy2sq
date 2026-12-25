import MarkdownIt from 'markdown-it'

/* @ 提及插件：只识别 @UUID，绝不再依赖可变用户名。 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i
type InlineToken = { type: string; content: string; children?: InlineToken[] | null }
const ESCAPED: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
function esc(value: string): string { return value.replace(/[&<>"]/g, (ch) => ESCAPED[ch] ?? ch) }

/** 从 Markdown 普通文本节点抽取 UUID 提及，代码与链接节点天然跳过。 */
export function extractExistingMentions(content: string, known: Set<string>): string[] {
  if (!content) return []
  const md = new MarkdownIt({ html: true })
  const found: string[] = []
  const seen = new Set<string>()
  const visit = (tokens: InlineToken[], insideLink = false) => {
    let linkDepth = insideLink ? 1 : 0
    for (const token of tokens) {
      if (token.type === 'link_open') linkDepth++
      if (token.type === 'inline' && token.children) visit(token.children, linkDepth > 0)
      if (token.type === 'text' && linkDepth === 0) {
        const re = /(^|[^0-9A-Za-z_.-])@([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(?![0-9A-Za-z_.-])/gi
        let match: RegExpExecArray | null
        while ((match = re.exec(token.content)) !== null) {
          const before = token.content.slice(0, match.index + match[1].length)
          const lastSpace = Math.max(before.lastIndexOf(' '), before.lastIndexOf('\n'), before.lastIndexOf('\t'))
          if (/(?:https?:\/\/|www\.)/i.test(before.slice(lastSpace + 1))) continue
          const id = match[2].toLowerCase()
          if (known.has(id) && !seen.has(id)) { seen.add(id); found.push(id) }
        }
      }
      if (token.type === 'link_close') linkDepth = Math.max(0, linkDepth - 1)
    }
  }
  const withoutMath = content.replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, (value) => value.replace(/[^\n]/g, ' '))
  visit(md.parse(withoutMath, {}))
  return found
}

export function mentionPlugin(md: MarkdownIt, isKnownUserId: (id: string) => boolean): void {
  md.inline.ruler.after('text', 'mention_uuid', (state, silent) => {
    const pos = state.pos
    const src = state.src
    const max = state.posMax
    if (pos >= max || src.charCodeAt(pos) !== 0x40) return false
    if ((state as typeof state & { linkLevel: number }).linkLevel > 0) return false
    if (pos > 0 && /[0-9A-Za-z_.-]/.test(src[pos - 1])) return false
    if (pos > 0 && src[pos - 1] === '\\') return false

    const lineStart = Math.max(src.lastIndexOf('\n', pos - 1), src.lastIndexOf(' ', pos - 1), src.lastIndexOf('\t', pos - 1)) + 1
    const prefix = src.slice(lineStart, pos)
    if (/(?:https?:\/\/|www\.)[^\s]*$/i.test(prefix)) return false

    const m = UUID_RE.exec(src.slice(pos + 1, Math.min(pos + 38, max)))
    if (!m) return false
    const id = m[0].toLowerCase()
    const next = src[pos + 1 + m[0].length]
    if (next && /[0-9A-Za-z_.-]/.test(next)) return false
    if (!isKnownUserId(id)) return false
    if (!silent) {
      const token = state.push('mention', '', 0)
      token.meta = { id }
    }
    state.pos = pos + 1 + m[0].length
    return true
  })
  md.renderer.rules.mention = (tokens, idx) => {
    const id = (tokens[idx].meta as { id: string }).id
    return '<span class="md-mention" data-mention-id="' + esc(id) + '"></span>'
  }
}
