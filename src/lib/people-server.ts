// Static prerendering never has an authenticated person directory.
import { registry } from '@/data/person-registry'
import type { PersonRegistry } from './people'
export function loadRegistry(): PersonRegistry { return registry }
