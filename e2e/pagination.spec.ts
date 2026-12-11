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
  await page.route('**/rest/v1/rpc/get_current_session_state_v2', (route) => route.fulfill({ json: [{ id: '00000000-0000-0000-0000-000000000001', username: 'test', student_id: 'test', name: 'test', role: 'user', banned_until: null }] }))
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

test('文章广场返回时恢复位置，并可回到顶部', async ({ page }) => {
  await page.route('**/rest/v1/rpc/get_plaza_feed_options', (route) => route.fulfill({ json: Array.from({ length: 50 }, (_, index) => ({
    result_type: 'article', id: `article-${index}`, title: `文章 ${index}`, slug: `article-${index}`,
    category_id: 'category', author_id: 'author', author_username: '作者', is_public: true,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  })) }))
  await page.goto('http://localhost:3000/plaza')
  await expect(page.locator('[data-plaza-result-type="article"]')).toHaveCount(50)
  await page.evaluate(() => window.scrollTo({ top: 1800, behavior: 'instant' }))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
  await page.waitForTimeout(100)
  await page.locator('[data-plaza-result-type="article"]').nth(15).evaluate((el: HTMLElement) => el.click())
  await expect(page).toHaveURL(/\/plaza\/post/)
  await page.goBack()
  await expect(page).toHaveURL(/\/plaza\/?$/)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
  await page.waitForTimeout(500)
  await page.mouse.move(900, 400)
  await page.mouse.wheel(0, -150)
  await expect(page.getByRole('button', { name: '回到顶部' })).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(page.getByRole('button', { name: '回到顶部' })).toBeVisible()
  await expect(page.getByRole('button', { name: '回到顶部' })).toBeHidden({ timeout: 6000 })
  await page.mouse.wheel(0, -150)
  await page.getByRole('button', { name: '回到顶部' }).click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(10)
})

test('许愿详情返回来时筛选后的列表', async ({ page }) => {
  const wish = { id: 'wish-1', request_number: 1, description: '测试许愿', title: '测试许愿', estimated_tier: 'small', status: 'pending_review', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', model_preference: 'luna', extra_money: 0, points_paid: 0 }
  await page.route('**/rest/v1/rpc/get_all_wishes', (route) => route.fulfill({ json: [wish] }))
  await page.route('**/rest/v1/rpc/get_wish_by_id', (route) => route.fulfill({ json: [wish] }))
  await page.goto('http://localhost:3000/wishes?tier=small')
  await page.getByText('测试许愿').first().click()
  await expect(page).toHaveURL(/\/wishes\/post/)
  await page.getByTitle('返回', { exact: true }).click()
  await expect(page).toHaveURL(/\/wishes\/?\?tier=small/)
})

test('从帖子返回讨论区时保留阅读位置', async ({ page }) => {
  await page.route('**/rest/v1/rpc/get_forum_post', (route) => route.fulfill({ json: [{ id: 'post-15', title: '帖子 15', content: '正文', author_id: 'author', author_username: '作者', created_at: '2026-01-01T00:00:00Z', upvotes: 0, downvotes: 0, comment_count: 0, excluded_visibility: [] }] }))
  await page.route('**/rest/v1/rpc/get_forum_posts', (route) => route.fulfill({ json: Array.from({ length: 50 }, (_, index) => ({
    id: `post-${index}`, title: `帖子 ${index}`, content: '正文', author_id: 'author', author_username: '作者',
    created_at: '2026-01-01T00:00:00Z', upvotes: 0, downvotes: 0, comment_count: 0, is_pinned: false,
  })) }))
  await page.goto('http://localhost:3000/forum')
  await expect(page.getByText('帖子 15', { exact: true })).toBeVisible()
  await page.evaluate(() => window.scrollTo({ top: 1800, behavior: 'instant' }))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
  await page.waitForTimeout(100)
  await page.getByText('帖子 15', { exact: true }).evaluate((el: HTMLElement) => el.click())
  await expect(page).toHaveURL(/\/forum\/post/)
  await page.getByTitle('返回', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
})

test('返回讨论区时先展示缓存，再后台刷新', async ({ page }) => {
  let requests = 0
  const post = { id: 'post-1', title: '缓存帖子', content: '正文', author_id: 'author', author_username: '作者', created_at: '2026-01-01T00:00:00Z', upvotes: 0, downvotes: 0, comment_count: 0, is_pinned: false, excluded_visibility: [] }
  await page.route('**/rest/v1/rpc/get_forum_posts', async (route) => {
    requests++
    if (requests > 1) await new Promise(resolve => setTimeout(resolve, 1500))
    await route.fulfill({ json: [post] }).catch(() => {})
  })
  await page.route('**/rest/v1/rpc/get_forum_post', (route) => route.fulfill({ json: [post] }))
  await page.goto('http://localhost:3000/forum')
  await page.getByText('缓存帖子', { exact: true }).click()
  await expect(page.getByTitle('返回', { exact: true })).toBeVisible()
  const elapsed = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const started = performance.now()
    const timer = setTimeout(() => { observer.disconnect(); reject(new Error('缓存列表未及时出现')) }, 1000)
    const observer = new MutationObserver(() => {
      if (location.pathname.replace(/\/$/, '') === '/forum' && Array.from(document.querySelectorAll('[class*="postCard"]')).some(card => card.textContent?.includes('缓存帖子'))) {
        clearTimeout(timer)
        observer.disconnect()
        resolve(performance.now() - started)
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    document.querySelector<HTMLButtonElement>('button[title="返回"]')?.click()
  }))
  console.log(`缓存返回首屏：${elapsed.toFixed(1)} ms`)
  await expect(page.getByText('缓存帖子', { exact: true })).toBeVisible()
})

test('从首页帖子返回时恢复动态列表位置', async ({ page }) => {
  const posts = Array.from({ length: 20 }, (_, index) => ({
    id: `post-${index}`, title: `首页帖子 ${index}`, content: '正文', author_id: 'author', author_username: '作者',
    created_at: '2026-01-01T00:00:00Z', upvotes: 0, downvotes: 0, comment_count: 0, is_pinned: false,
  }))
  await page.route('**/rest/v1/rpc/get_forum_posts', (route) => route.fulfill({ json: posts }))
  await page.route('**/rest/v1/rpc/get_forum_post', (route) => route.fulfill({ json: [{ ...posts[14], excluded_visibility: [] }] }))
  await page.route('**/rest/v1/rpc/get_plaza_feed_options', (route) => route.fulfill({ json: [] }))
  await page.route('**/rest/v1/rpc/get_benben_feed_page', (route) => route.fulfill({ json: [] }))
  await page.route('**/rest/v1/rpc/get_user_following', (route) => route.fulfill({ json: [] }))
  await page.goto('http://localhost:3000/')
  await expect(page.getByRole('link', { name: '首页帖子 14' })).toBeVisible()
  await page.getByRole('link', { name: '首页帖子 14' }).scrollIntoViewIfNeeded()
  const position = await page.evaluate(() => window.scrollY)
  expect(position).toBeGreaterThan(100)
  await page.getByRole('link', { name: '首页帖子 14' }).click()
  await expect.poll(() => page.evaluate(() => Number(sessionStorage.getItem('scroll:home')))).toBeGreaterThan(position - 100)
  await page.getByTitle('返回', { exact: true }).click()
  await expect(page).toHaveURL('http://localhost:3000/')
  await expect.poll(() => page.evaluate(() => Number(sessionStorage.getItem('scroll:home')))).toBeGreaterThan(position - 100)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(position - 100)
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
