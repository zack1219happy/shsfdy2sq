/**
 * Community requests must tolerate at least 15 seconds of round-trip latency.
 * Leave room for server work, DNS/TLS setup and response transfer.
 * Public-IP lookup and its security policy are intentionally independent.
 */
export const COMMUNITY_REQUEST_TIMEOUT_MS = 45_000
export const COMMUNITY_REALTIME_TIMEOUT_MS = 45_000
