/**
 * Short, session-scoped coalescing for explicitly reviewed read-only RPCs.
 * Never coalesce writes, session checks, explicit abortable requests, or
 * desktop offline fallbacks. Authorization and all request headers are part
 * of the key; entries are memory-only and discarded on session changes.
 */
const DIRECTORY_READS = new Set(['get_all_users','get_person_registry','get_all_wiki_pages','get_public_user_builtin_tags'])
const UNREAD_READS = new Set(['get_unread_count','get_unread_dm_count'])
type Entry = { promise: Promise<Response>; expires: number }
export function createSharedReadFetch(transport: typeof fetch, enabled: () => boolean = () => true) {
  const entries = new Map<string, Entry>()
  const invalidate = () => entries.clear()
  const sharedFetch: typeof fetch = async (input, init) => {
    if (!enabled() || input instanceof Request || init?.signal || init?.method?.toUpperCase() !== 'POST' || typeof init.body !== 'string') return transport(input, init)
    let url: URL
    try { url = new URL(String(input)) } catch { return transport(input, init) }
    const name = /^\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(url.pathname)?.[1] ?? ''
    if (!DIRECTORY_READS.has(name) && !UNREAD_READS.has(name)) return transport(input, init)
    const headers = new Headers(init.headers)
    if (!headers.get('authorization')) return transport(input, init)
    const key = JSON.stringify([url.href, [...headers.entries()], init.body])
    const now = Date.now()
    for (const [k, value] of entries) if (value.expires <= now) entries.delete(k)
    const previous = entries.get(key)
    if (previous) return (await previous.promise).clone()
    // Bound memory. A saturated cache simply bypasses coalescing.
    if (entries.size >= 32) return transport(input, init)
    const entry: Entry = { expires: Infinity, promise: Promise.resolve().then(() => transport(input, init)) }
    entries.set(key, entry)
    entry.promise = entry.promise.then(async response => {
      if (!response.ok || UNREAD_READS.has(name)) {
        if (entries.get(key) === entry) entries.delete(key)
      } else {
        entry.expires = Date.now() + 2000
      }
      return response
    }, error => {
      if (entries.get(key) === entry) entries.delete(key)
      throw error
    })
    return (await entry.promise).clone()
  }
  return { fetch: sharedFetch, invalidate }
}
