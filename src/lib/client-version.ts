// The version is injected at build time from package.json, not a
// manually maintained second version. x-client-info is the SDK's standard
// CORS-allowed identification header. It is not an authentication token.
export const COMMUNITY_CLIENT_VERSION = process.env.NEXT_PUBLIC_COMMUNITY_CLIENT_VERSION ?? 'development'

export function communityClientHeaders(kind: 'desktop' | 'web' | 'build'): Record<string, string> {
  return { 'X-Client-Info': `shsfdy2sq/${COMMUNITY_CLIENT_VERSION} ${kind}` }
}

export function browserClientKind(): 'desktop' | 'web' {
  if (typeof window !== 'undefined' && (window as unknown as {electronAPI?: unknown}).electronAPI) return 'desktop'
  return 'web'
}
