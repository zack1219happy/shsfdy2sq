import { fetchAllWikiPageContents, type WikiPageDocument } from './wiki-api'

let cached: WikiPageDocument[] | null = null
let cachedAt = 0
let inflight: Promise<WikiPageDocument[]> | null = null
const CACHE_TTL_MS = 60_000

/** One small public Wiki index shared by search and backlinks. */
export function fetchWikiPageIndex(force = false): Promise<WikiPageDocument[]> {
  if (!force && cached && Date.now() - cachedAt < CACHE_TTL_MS) {
    return Promise.resolve(cached)
  }
  if (inflight) return inflight

  inflight = fetchAllWikiPageContents()
    .then((pages) => {
      cached = pages
      cachedAt = Date.now()
      return pages
    })
    .catch((error) => {
      if (cached) return cached
      throw error
    })
    .finally(() => {
      inflight = null
    })

  return inflight
}
