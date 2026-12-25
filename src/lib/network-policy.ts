/**
 * Community requests must tolerate at least 15 seconds of round-trip latency.
 * Leave room for server work, DNS/TLS setup and response transfer.
 * Public-IP lookup and its security policy are intentionally independent.
 */
export const COMMUNITY_REQUEST_TIMEOUT_MS = 45_000
export const COMMUNITY_REALTIME_TIMEOUT_MS = 45_000

/** Cross-device inbox updates not covered by Realtime are reconciled once a minute. */
export const INBOX_RECONCILIATION_INTERVAL_MS = 60_000

/** Bound SDK work as well as fetch: a queued auth refresh can delay fetch itself.
 * The signal also reaches PostgREST, so timed-out HTTP work is cancelled. */
export function awaitCommunitySignal<T>(work:PromiseLike<T>,signal:AbortSignal):Promise<T> {
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason)}
    signal.addEventListener('abort',abort,{once:true})
    if(signal.aborted)abort()
    // Always attach both handlers, even if already cancelled.
    void Promise.resolve(work).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort))
  })
}
