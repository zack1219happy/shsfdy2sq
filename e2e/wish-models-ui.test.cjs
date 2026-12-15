const { test } = require('node:test')
const assert = require('node:assert/strict')
const { chromium } = require('@playwright/test')

// Run against a local dev server via TEST_BASE_URL. All community calls are mocked.
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000'
const uid = '00000000-0000-4000-8000-000000000001'
const modelRows = [
  { model_key: 'gpt-6.2-sol', label: '6.2 Sol', emoji: '☀️', description: '限时开放', cost_note: '限时 0.1×', billing_type: 'weekly-quota', quota_multiplier: 0.1 },
  { model_key: 'gpt-6.1-terra', label: '6.1 Terra', emoji: '🌍', description: '标准额度消耗', cost_note: '1×', billing_type: 'weekly-quota', quota_multiplier: 1 },
]
const snapshot = { version: 1, syncedAt: new Date().toISOString(), ...Object.fromEntries(['users','profiles','posts','articles','wiki','wishes','comments','categories','tags','benben','agreements','emojiLibraries','wikiAssets','collections','wikiVersions'].map(key => [key, []])) }

async function fixture({ failModels = false, emptyModels = false, history = false } = {}) {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME || undefined, headless: true, args: ['--no-sandbox'] })
  const context = await browser.newContext({ viewport: { width: 1024, height: 900 } })
  await context.addInitScript(({ uid, snapshot }) => {
    Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true })
    localStorage.setItem('wiki_session', JSON.stringify({ userId: uid, username: '测试用户', studentId: 'mock', name: '测试', role: 'super_admin', loginTime: new Date().toISOString() }))
    sessionStorage.setItem(`community_draft_v2:${uid}:wish_new`, JSON.stringify({ data: { q1Idx: 0, q2Idx: 0, description: '测试草稿', contactType: 'dm', contactDetail: '', modelPref: 'luna', extraMoney: '', budgetCap: '' } }))
    window.electronAPI = { isElectron: true, offlineRead: async () => ({ enabled: true, snapshot }), offlineAssetsRead: async () => ({ entries: [], total: 0, skipped: 0 }) }
  }, { uid, snapshot: history ? { ...snapshot, wishes: [{ id: uid, request_number: 42, description: '历史愿望', title: '历史愿望', content: '测试', contact_type: 'dm', model_preference: 'luna', extra_money: 0, estimated_tier: 'small', user_id: uid, status: 'pending_review', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), points_paid: 0 }] } : snapshot })
  let failure = failModels
  let submitted
  const requests = []
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin === base) return route.continue()
    if (url.pathname === '/rest/v1/wish_model_options') {
      requests.push(url.searchParams.toString())
      return failure ? route.fulfill({ status: 503, json: { message: 'offline' } }) : route.fulfill({ json: emptyModels ? [] : url.searchParams.has('is_active') ? modelRows : [...modelRows, { model_key: 'luna', label: '旧 Luna 来自数据库', emoji: '🌙', description: '', cost_note: null, billing_type: 'weekly-quota', quota_multiplier: 1 }] })
    }
    if (url.pathname === '/rest/v1/rpc/submit_wish') {
      submitted = request.postDataJSON()
      return route.fulfill({ json: { id: uid, request_number: 42 } })
    }
    return route.abort()
  })
  const page = await context.newPage()
  await page.goto(base + '/wishes/new/', { waitUntil: 'domcontentloaded' })
  return { page, browser, requests, getSubmitted: () => submitted, recover: () => { failure = false } }
}

test('旧模型草稿改用有效数据库模型，保留正文并提交选择的模型', async () => {
  const f = await fixture()
  try {
    await f.page.getByText('草稿中选择的模型已停用', { exact: false }).waitFor({ timeout: 30000 })
    assert.match(await f.page.locator('.cm-content').first().innerText(), /测试草稿/)
    assert.ok(f.requests.some(q => q.includes('is_active=eq.true')))
    await f.page.getByRole('button', { name: /6\.2 Sol/ }).click()
    await f.page.getByRole('button', { name: /6\.1 Terra/ }).click()
    assert.equal(await f.page.getByText('草稿中选择的模型已停用', { exact: false }).count(), 0)
    await f.page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => true, configurable: true }))
    await f.page.getByRole('button', { name: '提交需求', exact: true }).click()
    await f.page.getByText('你的需求编号', { exact: false }).first().waitFor({ timeout: 15000 })
    assert.equal(f.getSubmitted().p_model_preference, 'gpt-6.1-terra')
    assert.equal(f.getSubmitted().p_description, '测试草稿')
    assert.match(await f.page.locator('body').innerText(), /按实际用量结算/)
  } finally { await f.browser.close() }
})

test('模型加载失败时禁止提交，重试成功后恢复', async () => {
  const f = await fixture({ failModels: true })
  try {
    await f.page.getByText('模型列表加载失败', { exact: false }).waitFor({ timeout: 30000 })
    assert.equal(await f.page.getByRole('button', { name: '提交需求', exact: true }).isDisabled(), true)
    f.recover()
    await f.page.getByRole('alert').filter({ hasText: '模型列表加载失败' }).getByRole('button', { name: '重试' }).click()
    await f.page.getByRole('button', { name: /6\.2 Sol/ }).waitFor()
    assert.equal(await f.page.getByRole('button', { name: '提交需求', exact: true }).isEnabled(), true)
  } finally { await f.browser.close() }
})

test('没有启用模型时禁止提交', async () => {
  const f = await fixture({ emptyModels: true })
  try {
    await f.page.getByText('目前没有可选模型', { exact: false }).waitFor({ timeout: 30000 })
    assert.equal(await f.page.getByRole('button', { name: '提交需求', exact: true }).isDisabled(), true)
  } finally { await f.browser.close() }
})


test('许愿详情从数据库显示已停用的历史模型', async () => {
  const f = await fixture({ history: true })
  try {
    await f.page.goto(base + '/wishes/post/?id=' + uid, { waitUntil: 'domcontentloaded' })
    await f.page.getByText('旧 Luna 来自数据库', { exact: false }).waitFor({ timeout: 30000 })
    assert.ok(f.requests.some(q => !q.includes('is_active=')))
  } finally { await f.browser.close() }
})
