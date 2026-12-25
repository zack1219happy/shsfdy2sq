// The agreement sidebar is fixed. Static export must not depend on a network
// request or an authenticated database session to produce these route shells.
export const AGREEMENT_SLUGS = ['index', 'user-agreement', 'community-guidelines', 'notice', 'markdown-helper'] as const
export function agreementStaticParams(): { slug: string[] }[] {
  return [{ slug: [] }, ...AGREEMENT_SLUGS.map(slug => ({ slug: [slug] }))]
}
