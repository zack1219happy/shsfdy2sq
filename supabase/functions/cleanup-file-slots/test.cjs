const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

async function run({ queryError = false, removeError = false } = {}) {
  const queries = []
  const removed = []
  let handler
  const client = {
    from() {
      const query = {
        select() { return this },
        in(column, values) { queries.push([column, values]); return this },
        eq() { return this }, is() { return this }, not() { return this }, lte() { return this },
        update() { return this },
        limit() { return Promise.resolve({ data: queryError ? null : [{ id: '1', storage_path: 'expired', status: 'expired' }], error: queryError ? {} : null }) },
        then(resolve) { return Promise.resolve({ error: null }).then(resolve) },
      }
      return query
    },
    storage: { from: () => ({ remove: async (paths) => { removed.push(...paths); return { error: removeError ? {} : null } } }) },
    schema() { throw new Error('Unregistered objects must not be deleted') },
  }
  const source = fs.readFileSync(require.resolve('./index.ts'), 'utf8').replace(/^import .*\n/, '')
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(compiled, { createClient: () => client, Deno: { env: { get: () => 'key' }, serve: (fn) => { handler = fn } }, Response, Date, Promise })
  const response = await handler({ method: 'POST', headers: new Headers({ authorization: 'Bearer key' }) })
  return { response, removed, queries }
}

test('expired files are included and abandoned uploads are not removed', async () => {
  const { response, removed, queries } = await run()
  assert.equal(response.status, 200)
  assert.ok(queries.some(([key, values]) => key === 'status' && values.includes('expired')))
  assert.deepEqual(removed, ['expired', 'expired'])
})

test('query and storage failures report failure', async () => {
  const failedQuery = await run({ queryError: true })
  assert.equal(failedQuery.response.status, 500)
  assert.deepEqual(failedQuery.removed, [])
  assert.equal((await run({ removeError: true })).response.status, 500)
})
