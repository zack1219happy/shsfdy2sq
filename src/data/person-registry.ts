// No private directory data is included in a static build.
import type { PersonRegistry } from '@/lib/people'
export const registry: PersonRegistry = { version: 0, students: [], teachers: [], oldToNewSlug: {} }
export const titleSlugMap: Record<string, string> = {}
