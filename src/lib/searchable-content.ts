import { SUPABASE_URL } from './constants'

/** Exclude resource addresses while keeping link labels and ordinary links searchable. */
export function searchableContent(text: string): string {
  let projectOrigin = ''
  try { projectOrigin = new URL(SUPABASE_URL).origin } catch { /* No configured project. */ }
  return text.replace(/https?:\/\/[^\s<>"')\]]+/gi, candidate => {
    try {
      const url = new URL(candidate)
      if (url.origin === projectOrigin &&
        (url.pathname.startsWith('/storage/v1/object/') || url.pathname.startsWith('/functions/v1/file-gateway/download/'))) return ''
    } catch { /* Leave malformed addresses searchable. */ }
    return candidate
  }).replace(/(?:\.\/)?_assets\/[^\s<>"')\]]+/gi, '')
}
