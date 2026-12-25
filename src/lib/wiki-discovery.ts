import { searchableContent } from '@/lib/searchable-content'
import { renderMarkdownWithRegistry } from './markdown-lite'
import { enhancePersonLinks, replaceWikiLinks, buildWikiLinkIndex, resolveWikiLinkTarget } from './wiki-links'
import { canonicalPersonSlug, knownTeacherPage } from './person-paths'
import { resolveText, type PersonEntry, type PersonRegistry, type TeacherEntry } from './people'
import { BASE_PATH } from './constants'
import type { WikiPageDocument } from './wiki-api'
import { wikiAliasValues } from './wiki-frontmatter'

export interface WikiBacklink {
  slug: string
  title: string
}

export interface WikiSearchResult extends WikiBacklink {
  snippet: string
  score: number
}

type PersonType = 'stu' | 'tch'

interface PersonAlias {
  type: PersonType
  aliases: string[]
  /** Only set when this person has a real, individual Wiki page. */
  slug: string | null
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map(value => value?.trim()).filter((value): value is string => !!value))]
}

function canonicalSlug(slug: string, registry: PersonRegistry): string {
  return registry.oldToNewSlug[slug] ?? canonicalPersonSlug(slug)
}

function studentAliases(entry: PersonEntry): string[] {
  return uniqueStrings([
    entry.initials,
    entry.name,
    entry.pinyin,
    entry.pinyinPrefix,
    entry.pinyinRestInitials,
    entry.hyphenForm,
    entry.newSlug,
    entry.oldSlug,
    entry.newSlug.split('/').pop(),
    entry.oldSlug?.split('/').pop(),
  ])
}

function teacherAliases(entry: TeacherEntry): string[] {
  const pageSlug = knownTeacherPage(entry.initials) ?? 'people/teachers/' + entry.initials
  return uniqueStrings([
    entry.initials,
    entry.name,
    entry.pinyin,
    entry.pinyinPrefix,
    entry.pinyinRestInitials,
    entry.hyphenForm,
    pageSlug,
    pageSlug.split('/').pop(),
  ])
}

function personAliases(registry: PersonRegistry, pages: WikiPageDocument[]): PersonAlias[] {
  const pageSlugs = new Set(pages.map(page => canonicalSlug(page.slug, registry)))

  return [
    ...registry.students.map(entry => {
      const slug = canonicalSlug(entry.newSlug, registry)
      return {
        type: 'stu' as const,
        aliases: studentAliases(entry),
        slug: pageSlugs.has(slug) ? slug : null,
      }
    }),
    ...registry.teachers.map(entry => {
      const candidate = canonicalSlug(
        knownTeacherPage(entry.initials) ?? 'people/teachers/' + entry.initials,
        registry,
      )
      return {
        type: 'tch' as const,
        aliases: teacherAliases(entry),
        // A teacher without an individual page links to the shared teacher index.
        // Do not use that shared target for abbreviation search, or every teacher
        // reference would become a false-positive result for every other teacher.
        slug: pageSlugs.has(candidate) ? candidate : null,
      }
    }),
  ]
}

/** Runtime title/alias map: database pages + unambiguous registered person names and pinyin. */
export function buildWikiTitleSlugMap(
  pages: WikiPageDocument[],
  registry: PersonRegistry,
): Record<string, string> {
  const map: Record<string, string> = Object.create(null)
  const pageSlugs = new Set(pages.map(page => canonicalSlug(page.slug, registry)))
  const aliasTargets = new Map<string, Set<string>>()

  const add = (key: string, slug: string) => {
    const normalized = key.trim()
    const target = canonicalSlug(slug, registry)
    if (!normalized || !pageSlugs.has(target)) return
    const targets = aliasTargets.get(normalized.toLocaleLowerCase()) ?? new Set<string>()
    targets.add(target)
    aliasTargets.set(normalized.toLocaleLowerCase(), targets)
  }

  for (const page of [...pages].sort((a, b) => a.slug.localeCompare(b.slug))) {
    const slug = canonicalSlug(page.slug, registry)
    map[page.slug] = slug
    map[slug] = slug
    map[page.slug.split('/').pop() ?? page.slug] ??= slug
    map[page.title] ??= slug
    const resolvedTitle = resolveText(page.title, registry).trim()
    if (resolvedTitle) map[resolvedTitle] ??= slug
  }

  for (const page of pages) {
    for(const alias of [...wikiAliasValues(page.frontmatter,'aliases'),...wikiAliasValues(page.frontmatter,'redirects')]) {
      add(alias,page.slug)
      if (!Object.hasOwn(map,alias)) map[alias]=canonicalSlug(page.slug,registry)
    }
  }

  for (const person of personAliases(registry, pages)) {
    if (!person.slug) continue
    for (const alias of person.aliases) add(alias, person.slug)
  }

  for (const [alias, targets] of aliasTargets) {
    if (targets.size === 1) map[alias] ??= [...targets][0]
  }

  return map
}

function internalWikiTarget(href: string, registry: PersonRegistry): string | null {
  try {
    const url = new URL(href.replace(/&amp;/g, '&'), 'https://wiki.invalid')
    if (url.origin !== 'https://wiki.invalid') return null

    let pathname = url.pathname
    const basePath = BASE_PATH.replace(/\/+$/, '')
    if (basePath && pathname.startsWith(basePath + '/')) pathname = pathname.slice(basePath.length)
    else if (basePath && pathname === basePath) pathname = '/'

    if (pathname.endsWith('/wiki/page')) {
      const slug = url.searchParams.get('slug')
      return slug ? canonicalSlug(slug, registry) : null
    }
    if (pathname === '/wiki' || pathname === '/wiki/') return 'home'
    if (pathname.startsWith('/wiki/')) {
      return canonicalSlug(decodeURIComponent(pathname.slice('/wiki/'.length)), registry)
    }
  } catch {
    return null
  }
  return null
}

// A parsed link is valid only for this document, title map and person registry.
const linkedTargetCache = new WeakMap<Record<string,string>, {registry: PersonRegistry; pages: WeakMap<WikiPageDocument, Set<string>>}>()
type PreparedDiscovery = { registry: PersonRegistry; pages: WikiPageDocument[]; titleSlugMap: Record<string,string>; linkIndex: ReturnType<typeof buildWikiLinkIndex>; people: PersonAlias[] }
const preparedCache = new WeakMap<WikiPageDocument[], PreparedDiscovery>()
export function prepareWikiDiscovery(pages: WikiPageDocument[], registry: PersonRegistry, previous?: PreparedDiscovery): PreparedDiscovery {
  const cached = preparedCache.get(pages)
  if (cached?.registry === registry) return cached
  let map = buildWikiTitleSlugMap(pages,registry)
  // Reuse immutable mapping and its WeakMap-backed document parses when only
  // page bodies changed. Never retain obsolete documents or registry entries.
  if (previous?.registry === registry && JSON.stringify(previous.titleSlugMap) === JSON.stringify(map)) map = previous.titleSlugMap
  const next = {registry,pages,titleSlugMap:map,linkIndex:buildWikiLinkIndex(map),people:personAliases(registry,pages)}
  preparedCache.set(pages,next)
  return next
}

/** Extract real internal links using the same Markdown/person-link pipeline as Wiki pages. */
export function extractWikiLinkTargets(
  page: WikiPageDocument,
  titleSlugMap: Record<string, string>,
  registry: PersonRegistry,
): Set<string> {
  let scope = linkedTargetCache.get(titleSlugMap)
  if (!scope || scope.registry !== registry) {
    scope = {registry,pages:new WeakMap()}
    linkedTargetCache.set(titleSlugMap,scope)
  }
  const cached = scope.pages.get(page)
  if (cached) return cached

  const rawHtml = renderMarkdownWithRegistry(
    page.content,
    registry,
    { highlight: false, texmath: false, anchor: false, mention: false },
    false,
  )
  const withWikiLinks = replaceWikiLinks(rawHtml, titleSlugMap, BASE_PATH)
  const html = enhancePersonLinks(withWikiLinks, titleSlugMap, BASE_PATH)
  const targets = new Set<string>()
  const anchorPattern = /<a\b[^>]*\bhref=(?:"([^"]+)"|'([^']+)')[^>]*>/gi
  let match: RegExpExecArray | null

  while ((match = anchorPattern.exec(html)) !== null) {
    const target = internalWikiTarget(match[1] ?? match[2] ?? '', registry)
    if (target) targets.add(titleSlugMap[target] ?? titleSlugMap[target.toLocaleLowerCase()] ?? target)
  }

  scope.pages.set(page,targets)
  return targets
}

export function findWikiBacklinks(
  currentSlug: string,
  pages: WikiPageDocument[],
  registry: PersonRegistry,
): WikiBacklink[] {
  const target = canonicalSlug(currentSlug, registry)
  const { titleSlugMap } = prepareWikiDiscovery(pages,registry)

  return pages
    .filter(page => canonicalSlug(page.slug, registry) !== target)
    .filter(page => extractWikiLinkTargets(page, titleSlugMap, registry).has(target))
    .map(page => ({
      slug: page.slug,
      title: resolveText(page.title, registry),
    }))
    .sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN') || a.slug.localeCompare(b.slug))
}

function parseSearchQuery(query: string): { type: string | null; value: string } {
  const person = /^\[(stu|usr|tch|per):\s*([^\]]+)\]$/i.exec(query.trim())
  if (person) {
    return {
      type: person[1].toLowerCase() === 'usr' ? 'stu' : person[1].toLowerCase(),
      value: person[2].trim(),
    }
  }

  const wiki = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(query.trim())
  if (wiki) return { type: null, value: wiki[1].trim() }

  return { type: null, value: query.trim() }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&')
}

function containsAlias(text: string, alias: string): boolean {
  const value = alias.trim()
  if (!value) return false

  // Short Latin abbreviations should match as a token, not as a random substring.
  if (/^[a-z0-9_-]+$/i.test(value) && value.length <= 8) {
    return new RegExp('(^|[^a-z0-9])' + escapeRegExp(value) + '($|[^a-z0-9])', 'i').test(text)
  }
  return text.toLocaleLowerCase().includes(value.toLocaleLowerCase())
}

function plainSnippet(content: string): string {
  return content
    .replace(/^\s*\x60{3}[\s\S]*?^\s*\x60{3}\s*$/gm, ' ')
    .replace(/\x60([^\x60]+)\x60/g, '$1')
    .replace(/\[(?:stu|usr|tch|per):([^\]]+)\]/gi, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, label?: string) => label || target)
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/[>*_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function makeSnippet(content: string, terms: string[]): string {
  const text = plainSnippet(content)
  const lower = text.toLocaleLowerCase()
  let at = -1

  for (const term of terms) {
    const index = lower.indexOf(term.toLocaleLowerCase())
    if (index >= 0 && (at < 0 || index < at)) at = index
  }

  if (at < 0) return text.slice(0, 150) + (text.length > 150 ? '…' : '')
  const start = Math.max(0, at - 58)
  const end = Math.min(text.length, at + 112)
  return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

export function searchWikiPages(
  rawQuery: string,
  pages: WikiPageDocument[],
  registry: PersonRegistry,
): WikiSearchResult[] {
  const query = rawQuery.trim()
  if (!query) return []

  const parsed = parseSearchQuery(query)
  const value = parsed.value
  const normalized = value.toLocaleLowerCase()
  const {people,titleSlugMap,linkIndex} = prepareWikiDiscovery(pages,registry)
  const matchedPeople = parsed.type === 'per'
    ? []
    : people.filter(person =>
        (!parsed.type || parsed.type === person.type) &&
        person.aliases.some(alias => alias.toLocaleLowerCase() === normalized),
      )

  const targetSlugs = new Set(
    matchedPeople.flatMap(person => person.slug ? [person.slug] : []),
  )

  // If a registered person matched, trust that mapping rather than resolving a
  // potentially ambiguous short slug to an unrelated page.
  if (matchedPeople.length === 0 && !parsed.type) {
    const resolvedTarget = resolveWikiLinkTarget(value, linkIndex)
    if (resolvedTarget) targetSlugs.add(canonicalSlug(resolvedTarget, registry))
  }

  const searchTerms = matchedPeople.length
    ? uniqueStrings([value, ...matchedPeople.flatMap(person => person.aliases)])
    : [value]
  const results: WikiSearchResult[] = []

  for (const page of pages) {
    const title = resolveText(page.title, registry)
    const titleLower = (page.title + ' ' + title).toLocaleLowerCase()
    const slugLower = page.slug.toLocaleLowerCase()
    const metadataText = searchableContent(JSON.stringify(page.frontmatter ?? {}))
    const directTitle = titleLower.includes(normalized) ||
      searchTerms.some(term => titleLower.includes(term.toLocaleLowerCase()))
    const directSlug = slugLower.includes(normalized) ||
      searchTerms.some(term => slugLower.includes(term.toLocaleLowerCase()))
    const directContent = searchTerms.some(term => containsAlias(searchableContent(page.content), term))
    const directMetadata = searchTerms.some(term => containsAlias(metadataText, term))
    const pageSlug = canonicalSlug(page.slug, registry)
    const linked = targetSlugs.size > 0 && !targetSlugs.has(pageSlug)
      ? [...extractWikiLinkTargets(page, titleSlugMap, registry)].some(target => targetSlugs.has(target))
      : false

    if (!directTitle && !directSlug && !directContent && !directMetadata && !targetSlugs.has(pageSlug) && !linked) continue

    const score =
      (targetSlugs.has(pageSlug) ? 180 : 0) +
      (directTitle ? 100 : 0) +
      (directSlug ? 80 : 0) +
      (directContent ? 40 : 0) +
      (linked ? 30 : 0)

    results.push({
      slug: page.slug,
      title,
      snippet: makeSnippet(page.content, searchTerms),
      score,
    })
  }

  return results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'zh-Hans-CN'))
}
