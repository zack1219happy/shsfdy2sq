import { test, expect } from '@playwright/test'

test('桌面版正确打开省略协议的外部链接', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'electronAPI', { value: { isElectron: true, openExternal: (url: string) => { (window as unknown as { opened: string }).opened = url } } })
  })
  await page.goto('http://localhost:3000/')
  await page.evaluate(() => {
    const link = document.createElement('a')
    link.href = '//example.com/desktop-test'
    link.textContent = '桌面链接测试'
    Object.assign(link.style, { position: 'fixed', top: '10px', left: '10px', zIndex: '2147483647' })
    document.body.appendChild(link)
  })
  await page.getByText('桌面链接测试').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { opened?: string }).opened)).toBe('http://example.com/desktop-test')
})
