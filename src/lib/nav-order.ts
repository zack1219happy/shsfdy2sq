import type { NavNode } from './navigation'

/** Home remains the root entry; folders precede individual pages. */
export function compareNavNodes(a: NavNode, b: NavNode): number {
  if (a.id === 'home' && b.id !== 'home') return -1
  if (b.id === 'home' && a.id !== 'home') return 1
  if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
  return a.id.localeCompare(b.id)
}
