import type { Snapshot } from './offline'

export const offlineSections = ['users','profiles','posts','articles','wiki','wishes','comments','categories','tags','benben','agreements'] as const
export const deltaSections = [...offlineSections, 'emojiLibraries', 'wikiAssets', 'collections', 'wikiVersions'] as const
type Section = typeof deltaSections[number]
export type RowHashes = Partial<Record<Section, string[]>>
const hash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const record = (s: unknown): s is Record<string, unknown> => !!s && typeof s === 'object' && !Array.isArray(s)

function localRows(previous: Snapshot | null, key: Section) {
  const hashes = previous?.syncRows?.[key]
  const rows = previous?.[key]
  if (!Array.isArray(hashes) || !Array.isArray(rows) || rows.length !== hashes.length || !hashes.every(hash)) return undefined
  return { hashes, rows }
}

export function rowManifest(previous: Snapshot | null, changed?: Set<string>): RowHashes {
  const result: RowHashes = {}
  // Upload manifests only for server-confirmed changes, and bound the total.
  // Omitted sections can still be rebuilt losslessly by the server.
  let budget = 1_000_000
  for (const key of deltaSections) {
    if (changed && !changed.has(key)) continue
    const local = localRows(previous, key)
    if (local && (local.hashes.length * 68 + 64) <= budget) {
      result[key] = local.hashes
      budget -= local.hashes.length * 68 + 64
    }
  }
  return result
}

export function parseRowProbe(value: unknown): { changed: Set<string>; syncedAt: string } {
  if (!record(value) || !Array.isArray(value.c) || !value.c.every(k=>typeof k==='string') ||
      typeof value.t !== 'number' || !Number.isSafeInteger(value.t)) throw new Error('云端记录清单格式不正确')
  return {changed:new Set(value.c),syncedAt:new Date(value.t*1000).toISOString()}
}

const encoder = new TextEncoder()
const digest = async (wire: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(wire)))

export async function snapshotRoot(hashes: Record<string, string>) {
  const keys = [...deltaSections].sort()
  if (!keys.every(k => hash(hashes[k]))) return null
  const bytes = await digest(keys.map(k => k+':'+hashes[k]).join('\n'))
  return btoa(String.fromCharCode(...bytes)).replace(/=+$/,'')
}

async function wireHash(wire: string) {
  const result = await digest(wire)
  return Array.from(result,b=>b.toString(16).padStart(2,'0')).join('')
}

export function rowDeltaHashes(value: unknown, known: Record<string,string>): Record<string,string> {
  if (!record(value) || !record(value.h)) throw new Error('云端记录快照格式不正确')
  const remote = value.h
  const result: Record<string,string> = {}
  for (const k of deltaSections) {
    const h = Object.hasOwn(remote,k) ? remote[k] : known[k]
    if (!hash(h)) throw new Error('云端快照缺少校验清单')
    result[k] = h
  }
  return result
}

export async function mergeRowDelta(previous: Snapshot | null, known: Record<string,string>, value: unknown): Promise<Snapshot> {
  const hashes = rowDeltaHashes(value,known)
  if (!record(value) || !record(value.s) || !record(value.p) || typeof value.t !== 'number' ||
      !Number.isSafeInteger(value.t)) throw new Error('云端快照缺少响应内容')
  const result: Record<string, unknown> = {version:1,syncedAt:new Date(value.t*1000).toISOString(),syncHashes:hashes}
  const rowHashes: RowHashes = {}
  for (const key of deltaSections) {
    const patch = value.p[key]
    const local = localRows(previous,key)
    if (Object.hasOwn(value.s,key)) {
      if (Object.hasOwn(value.p,key) || !Array.isArray(value.s[key])) throw new Error('云端栏目格式不正确')
      result[key] = value.s[key]
    } else if (!Object.hasOwn(value.p,key)) {
      if (known[key] !== hashes[key] || !Array.isArray(previous?.[key])) throw new Error('本地快照不完整')
      result[key] = previous[key]
      if (local) rowHashes[key] = local.hashes
    } else {
      if (!Array.isArray(patch) || typeof patch[0] !== 'number' ||
          !Number.isSafeInteger(patch[0]) || patch[0] < 0) throw new Error('云端记录补丁格式不正确')
      const count: number = patch[0]
      const next: unknown[] = []
      const nextHashes: string[] = []
      for (let j=1;j<patch.length;j++) {
        const op: unknown = patch[j]
        if (typeof op === 'string') {
          if (next.length >= count) throw new Error('记录补丁长度不正确')
          const item: unknown = JSON.parse(op)
          if (!record(item)) throw new Error('云端记录格式不正确')
          next.push(item)
          // Digest the exact canonical PostgreSQL bytes, not a JS reserialization.
          nextHashes.push(await wireHash(op))
          continue
        }
        if (!Array.isArray(op) || op.length !== 2) throw new Error('云端记录补丁格式不正确')
        const [a,b] = op as unknown[]
        if (typeof a === 'number' && typeof b === 'number' && Number.isSafeInteger(a) &&
            Number.isSafeInteger(b) && a >= 0 && b > 0 && local && b <= local.rows.length - a &&
            b <= count - next.length) {
          for (let i=a; i<a+b; i++) {
            next.push(local.rows[i])
            nextHashes.push(local.hashes[i])
          }
        } else throw new Error('记录补丁无法重建本地快照')
      }
      if (next.length !== count) throw new Error('记录补丁不完整')
      result[key] = next
      rowHashes[key] = nextHashes
    }
  }
  result.syncRows = rowHashes
  return result as Snapshot
}
