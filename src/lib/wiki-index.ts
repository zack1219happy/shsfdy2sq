import { fetchAllWikiPageContents, WIKI_NAV_UPDATED, type WikiPageDocument } from './wiki-api'

let cached: WikiPageDocument[] | null = null
let cachedAt = 0
let inflight: Promise<WikiPageDocument[]> | null = null
const CACHE_TTL_MS = 60_000
let generation = 0
if (typeof window !== 'undefined') {
  for (const event of [WIKI_NAV_UPDATED,'user-session-changed','online','offline']) window.addEventListener(event, () => {
    generation++;cached=null;cachedAt=0;inflight=null
  })
}

/** One small public Wiki index shared by search and backlinks. */
export function fetchWikiPageIndex(force = false): Promise<WikiPageDocument[]> {
  if (!force && cached && Date.now() - cachedAt < CACHE_TTL_MS) {
    return Promise.resolve(cached)
  }
  if (inflight) return inflight

  const stamp = generation
  const task = fetchAllWikiPageContents()
    .then((pages) => {
      if (stamp === generation) { cached = pages; cachedAt = Date.now() }
      return pages
    })
    .catch((error) => {
      if (stamp === generation && cached) return cached
      throw error
    })
    .finally(() => {
      if (inflight === task) inflight = null
    })

  inflight = task
  return task
}
