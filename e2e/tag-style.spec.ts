import { test, expect } from '@playwright/test'
import { tagStyle } from '../src/lib/tag-style'

test('标签颜色兼容普通颜色和完整 CSS 渐变声明', () => {
  expect(tagStyle('#f472b6')).toEqual({ color: '#f472b6', border: '1px solid #f472b6' })
  expect(tagStyle('background: #020024; background: linear-gradient(90deg, rgba(2, 0, 36, 1) 0%, rgba(0, 149, 255, 1) 100%);')).toEqual({
    background: 'linear-gradient(90deg, rgba(2, 0, 36, 1) 0%, rgba(0, 149, 255, 1) 100%)', color: '#fff', border: 'none',
  })
  expect(tagStyle('color: red; invalid: blue;')).toBeUndefined()
})
