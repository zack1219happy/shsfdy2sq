/** Private drafts and messages must not outlive the local authenticated session. */
export const PRIVATE_DATA_CLEARED = 'community-private-data-cleared'
export function clearPrivateClientData() {
  if (typeof window === 'undefined') return
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key === 'community_registry_session_v1' || key.startsWith('community_dm_outbox_v1:') || key.startsWith('community_draft_v2:')) sessionStorage.removeItem(key)
    }
  } catch { /* disabled storage */ }
  window.dispatchEvent(new Event(PRIVATE_DATA_CLEARED))
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== 'wiki_session') return
    const owner = (value: string|null) => {
      try { const session=JSON.parse(value || 'null'); return session ? JSON.stringify([session.userId,session.sessionEpoch??session.loginTime]) : null } catch { return null }
    }
    if (owner(event.oldValue) !== owner(event.newValue)) clearPrivateClientData()
  })
}
