/** A filter belongs to the current list entry, not a new browser history entry. */
export function replaceListQuery(changes: Record<string, string | null>) {
  const url = new URL(window.location.href)
  for (const [name, value] of Object.entries(changes)) {
    if (value === null || value === '') url.searchParams.delete(name)
    else url.searchParams.set(name, value)
  }
  const next = url.pathname + url.search + url.hash
  if (next !== location.pathname + location.search + location.hash) {
    // Next's native-history integration preserves its router state.
    window.history.replaceState(null, '', next)
  }
}

/** Keep a bounded number of recent, account-scoped list views in memory. */
const revisions = new Map<string, number>()
export function listRevision(scope: string) { return revisions.get(scope) ?? 0 }
export function invalidateListView(scope: string) { revisions.set(scope, listRevision(scope)+1) }

export class ListViewCache<T> {
  private entries = new Map<string, {value:T;at:number;revision:number}>()
  constructor(private limit = 12, private scope = '') {}
  clear() { this.entries.clear() }
  get(key: string) { return this.entries.get(key)?.value }
  fresh(key: string, ttl = 30_000) {
    const entry = this.entries.get(key)
    return !!entry && Date.now()-entry.at < ttl && entry.revision === listRevision(this.scope)
  }
  set(key: string, value: T, revision = listRevision(this.scope), preserveAge = false) {
    const at = preserveAge ? this.entries.get(key)?.at ?? Date.now() : Date.now()
    this.entries.delete(key)
    this.entries.set(key, {value,at,revision})
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }
}

export function mergeListRows<T>(previous: T[], batch: T[], idOf: (row: T) => string): T[] {
  return [...new Map([...previous, ...batch].map(row => [idOf(row), row])).values()]
}
