import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

export default defineConfig([
  globalIgnores([
    '.next/**',
    'out/**',
    'release/**',
    '.claude/**',
    '.remember/**',
    '.opencode/**',
    '.letta/**',
    'agents/**',
    'scripts/**',
  ]),
  ...nextVitals,
  ...nextTs,
  {
    // Node test harnesses use CommonJS to stub Electron and VM modules.
    files: ['e2e/**/*.test.cjs', 'supabase/functions/**/*.test.cjs', 'supabase/functions/**/test.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['e2e/desktop-main.test.cjs'],
    rules: { '@typescript-eslint/no-this-alias': 'off' },
  },
  {
    files: ['build_scripts/**/*.js', 'electron/**/*.js', 'notify.js', 'playwright.config.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
])
