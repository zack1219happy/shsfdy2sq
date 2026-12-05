import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated' }
    localStorage.setItem('sb-iiiyoafpzfqxpaqheojg-auth-token', JSON.stringify({
      access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer',
      expires_at: Math.floor(Date.now() / 1000) + 3600, user,
    }))
  })
  await page.route('**/auth/v1/user', (route) => route.fulfill({ json: { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated' } }))
  await page.route('**/rest/v1/rpc/get_current_session_state', (route) => route.fulfill({ json: [{ id: '00000000-0000-0000-0000-000000000001', username: 'test', student_id: 'test', name: 'test', role: 'user', banned_until: null }] }))
})

test('文章广场加载下一页，并在更换搜索条件时重置', async ({ page }) => {
  const offsets: number[] = []
  await page.route('**/rest/v1/rpc/get_plaza_feed_options', async (route) => {
    const request = route.request().postDataJSON()
    offsets.push(request.p_offset)
    const count = request.p_search ? 1 : request.p_offset === 0 ? 50 : 1
    const rows = Array.from({ length: count }, (_, index) => ({
      result_type: 'article', id: `article-${request.p_offset + index}`, title: `文章 ${request.p_offset + index}`,
      slug: `article-${request.p_offset + index}`, category_id: 'category', author_id: 'author', author_username: '作者',
      is_public: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    }))
    await route.fulfill({ json: rows })
  })
  await page.goto('http://localhost:3000/plaza')
  await expect(page.locator('[data-plaza-result-type="article"]')).toHaveCount(50)
  await page.getByRole('button', { name: '加载更多' }).click()
  await expect(page.locator('[data-plaza-result-type="article"]')).toHaveCount(51)
  await expect(page.getByRole('button', { name: '加载更多' })).toHaveCount(0)
  await page.getByTitle('搜索文章').click()
  await page.getByPlaceholder('搜索标题、内容或作者…').fill('关键词')
  await expect(page.locator('[data-plaza-result-type="article"]')).toHaveCount(1)
  expect(offsets).toEqual([0, 50, 0])
})

test('私信加载更早消息时使用时间和消息编号', async ({ page }) => {
  const requests: Record<string, string>[] = []
  await page.route('**/rest/v1/rpc/get_conversations', (route) => route.fulfill({ json: [] }))
  await page.route('**/rest/v1/rpc/get_messages_page', async (route) => {
    const request = route.request().postDataJSON()
    requests.push(request)
    const count = request.p_before ? 1 : 50
    const rows = Array.from({ length: count }, (_, index) => ({
      id: request.p_before ? 'older' : `message-${index}`,
      sender_id: '00000000-0000-0000-0000-000000000001', sender_username: 'test',
      content: request.p_before ? '更早的消息' : `消息 ${index}`, created_at: '2026-01-01T00:00:00Z',
      recalled_at: null, is_mine: true,
    }))
    await route.fulfill({ json: rows })
  })
  await page.goto('http://localhost:3000/dm?conv=test-conversation')
  await expect(page.getByText('消息 49', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '加载更早的消息' }).click()
  await expect(page.getByText('更早的消息', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '加载更早的消息' })).toHaveCount(0)
  expect(requests.find((request) => request.p_before)).toMatchObject({ p_before: '2026-01-01T00:00:00Z', p_before_id: 'message-49' })
})
