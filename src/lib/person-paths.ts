// Shared route helpers. The runtime directory is cleared with its owning session.
let aliases: Record<string,string> = {}
let teacherPages = new Set<string>()
export function setPersonAliases(value: Record<string,string>) { aliases = value }
export function setKnownTeacherPages(slugs: Iterable<string>) { teacherPages = new Set(slugs) }
export function canonicalPersonSlug(slug: string): string {
  return Object.hasOwn(aliases, slug) ? aliases[slug] : slug
}
export function knownTeacherPage(initials: string): string | undefined {
  const slug = 'people/teachers/' + initials
  return /^[a-z]+$/.test(initials) && teacherPages.has(slug) ? slug : undefined
}
export function teacherReferencePath(initials: string): string {
  return knownTeacherPage(initials) ?? 'people/teachers#' + encodeURIComponent(initials)
}
