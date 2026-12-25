/** Drafts are local to an account and an editing target. Legacy unowned drafts are deliberately not read. */
export function draftStorageKey(userId: string | null | undefined, target: string): string | null {
  return userId && target ? 'community_draft_v2:' + encodeURIComponent(userId) + ':' + encodeURIComponent(target) : null
}
export function readStoredDraft<T>(storage: Pick<Storage, 'getItem'>, key: string | null): T | null {
  if (!key) return null
  try { return JSON.parse(storage.getItem(key) ?? 'null')?.data ?? null } catch { return null }
}
