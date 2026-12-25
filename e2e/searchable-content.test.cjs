const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(require('node:path').join(__dirname, '../src/lib/searchable-content.ts'), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const exportsObject = {}
vm.runInNewContext(js, { exports: exportsObject, require: () => ({ SUPABASE_URL: 'https://community.example' }), URL })
const { searchableContent } = exportsObject

test('search ignores community resource addresses but retains names and other links', () => {
  const text = '![校园](https://community.example/storage/v1/object/public/images/secret-token.webp) [资料](https://community.example/functions/v1/file-gateway/download/file-token) [站外](https://other.example/secret-token) _assets/photo-token.png'
  const result = searchableContent(text)
  assert.match(result, /校园/)
  assert.match(result, /资料/)
  assert.match(result, /https:\/\/other\.example\/secret-token/)
  assert.doesNotMatch(result, /community\.example|file-token|photo-token/)
})
