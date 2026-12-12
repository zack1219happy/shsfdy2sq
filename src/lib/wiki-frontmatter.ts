/** Omitted keys mean unchanged; null icon explicitly restores the default. */
export function wikiIcon(frontmatter?: Record<string, unknown> | null): string {
  return typeof frontmatter?.icon === 'string' ? frontmatter.icon : ''
}

export function proposedWikiIcon(current: Record<string, unknown>, patch?: Record<string, unknown> | null): string {
  return patch && Object.hasOwn(patch, 'icon') ? wikiIcon(patch) : wikiIcon(current)
}

export function wikiIconPatch(value: string | undefined): Record<string, unknown> | undefined {
  return value === undefined ? undefined : { icon: value || null }
}

export type WikiAliasField = 'aliases' | 'redirects'

export function wikiAliasValues(frontmatter: Record<string, unknown> | null | undefined, field: WikiAliasField): string[] {
  const values = frontmatter?.[field]
  return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string' && value.trim() !== '') : []
}

export function wikiAliasText(frontmatter: Record<string, unknown> | null | undefined, field: WikiAliasField): string {
  return wikiAliasValues(frontmatter, field).join('\n')
}

export function proposedWikiAliasText(current: Record<string, unknown>, patch: Record<string, unknown> | null | undefined, field: WikiAliasField): string {
  return wikiAliasText(patch && Object.hasOwn(patch, field) ? patch : current, field)
}

function parseAliases(text: string): string[] {
  return text.split(/\r?\n/).map(value => value.trim()).filter(Boolean)
}

export function wikiAliasError(aliases: string, redirects: string): string {
  const names = parseAliases(aliases), paths = parseAliases(redirects)
  if (names.length > 100 || paths.length > 100) return '每类别名最多 100 条'
  const values = [...names, ...paths]
  if (values.some(v => v.length > 150 || /[\x00-\x1f\x7f|]/.test(v) || v.includes('[[') || v.includes(']]'))) return '别名须为 1–150 字，不得包含控制字符、竖线或 Wiki 链接括号'
  if (paths.some(v => !/^[a-zA-Z0-9一-鿿_-]+(\/[a-zA-Z0-9一-鿿_-]+)*$/.test(v))) return '重定向路径格式不合法'
  if (new Set(values.map(v => v.toLocaleLowerCase())).size !== values.length) return '页面别名重复'
  return ''
}

export function wikiMetadataPatch(icon: string | undefined, aliases: string | undefined, redirects: string | undefined): Record<string, unknown> | undefined {
  const patch = { ...wikiIconPatch(icon), ...(aliases !== undefined ? {aliases:parseAliases(aliases)} : {}), ...(redirects !== undefined ? {redirects:parseAliases(redirects)} : {}) }
  return Object.keys(patch).length ? patch : undefined
}
