// Shared canonical routes for person references, including legacy student slugs.
import { registry, titleSlugMap } from '@/data/person-registry'

export function canonicalPersonSlug(slug: string): string {
  return Object.hasOwn(registry.oldToNewSlug, slug) ? registry.oldToNewSlug[slug] : slug
}

/** Resolve only confirmed individual teacher pages; other teachers retain the index fallback. */
export function knownTeacherPage(initials: string): string | undefined {
  const slug = 'people/teachers/' + initials
  return /^[a-z]+$/.test(initials) && Object.values(titleSlugMap).includes(slug) ? slug : undefined
}

export function teacherReferencePath(initials: string): string {
  return knownTeacherPage(initials) ?? 'people/teachers#' + encodeURIComponent(initials)
}
