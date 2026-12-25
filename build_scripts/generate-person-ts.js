// The person registry is fetched only after authentication, never at build time.
const fs = require('node:fs')
const path = require('node:path')
fs.writeFileSync(path.join(__dirname, '..', 'src/data/person-registry.ts'), `// No private directory data is included in a static build.
import type { PersonRegistry } from '@/lib/people'
export const registry: PersonRegistry = { version: 0, students: [], teachers: [], oldToNewSlug: {} }
export const titleSlugMap: Record<string, string> = {}
`)
