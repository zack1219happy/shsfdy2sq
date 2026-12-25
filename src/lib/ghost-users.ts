/** Fixed account identities; display names are not authorization identifiers. */
const GHOST_IDS = new Set([
  '05299a80-e35e-434d-bcfb-395307ba8b58',
  '2fa0ec40-d409-41d9-9ce3-fc420bf2ce4b',
])
export function isGhostUser(id: unknown): boolean {
  return typeof id === 'string' && GHOST_IDS.has(id.toLowerCase())
}
export function communityUsers<T extends { id?: unknown }>(rows: T[]): T[] {
  return rows.filter(row => !isGhostUser(row.id))
}
