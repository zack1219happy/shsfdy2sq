/** Shared code block markup, language metadata and local file download. */
const EXTENSIONS: Record<string, string> = {
  javascript: 'js', js: 'js', jsx: 'jsx', typescript: 'ts', ts: 'ts', tsx: 'tsx',
  python: 'py', py: 'py', cpp: 'cpp', 'c++': 'cpp', cxx: 'cpp', cc: 'cpp', c: 'c',
  'c#': 'cs', csharp: 'cs', cs: 'cs', java: 'java', kotlin: 'kt', kt: 'kt',
  rust: 'rs', rs: 'rs', go: 'go', golang: 'go', swift: 'swift',
  bash: 'sh', sh: 'sh', shell: 'sh', zsh: 'zsh', fish: 'fish', powershell: 'ps1', ps1: 'ps1',
  bat: 'bat', cmd: 'cmd', html: 'html', htm: 'html', sandbox: 'html', xml: 'xml',
  css: 'css', scss: 'scss', sass: 'sass', less: 'less', json: 'json', jsonc: 'jsonc',
  yaml: 'yaml', yml: 'yml', toml: 'toml', ini: 'ini', sql: 'sql',
  markdown: 'md', md: 'md', latex: 'tex', tex: 'tex', lua: 'lua',
  ruby: 'rb', rb: 'rb', php: 'php', perl: 'pl', pl: 'pl', r: 'r',
  dart: 'dart', scala: 'scala', haskell: 'hs', hs: 'hs', elixir: 'ex',
  assembly: 'asm', asm: 'asm', dockerfile: 'dockerfile', makefile: 'mk',
  diff: 'diff', patch: 'patch', csv: 'csv', tsv: 'tsv', txt: 'txt',
}

export function codeExtension(language: string): string {
  const key = language.trim().toLowerCase()
  return Object.hasOwn(EXTENSIONS, key) ? EXTENSIONS[key] : ''
}

export function codeFilename(language: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  const suffix = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  const ext = codeExtension(language)
  return 'script_' + suffix + (ext ? '.' + ext : '')
}

export function downloadCode(source: string, language: string) {
  const url = URL.createObjectURL(new Blob([source], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = codeFilename(language)
  document.body.appendChild(a)
  try { a.click() } finally {
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export function escapeCode(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

const COPY_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>'
const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>'

export const codeActionsHtml = '<div class="code-block-actions">' +
  '<button type="button" class="code-copy-btn" data-code-copy-btn title="复制代码" aria-label="复制代码">' + COPY_ICON + '复制</button>' +
  '<button type="button" class="code-copy-btn code-download-btn" data-code-download-btn title="下载代码" aria-label="下载代码">' + DOWNLOAD_ICON + '</button></div>'

export function renderCodeBlock(source: string, language = '', highlighted?: string, line?: number) {
  const lang = escapeCode(language)
  const lineAttr = line === undefined ? '' : ' data-line="' + line + '"'
  return '<div class="code-block-wrapper" data-code-lang="' + lang + '"' + lineAttr + '>' +
    '<div class="code-block-header"><span class="code-lang">' + (lang || 'text') + '</span>' + codeActionsHtml + '</div>' +
    '<pre class="hljs"><code>' + (highlighted ?? escapeCode(source)) + '</code></pre></div>\n'
}
