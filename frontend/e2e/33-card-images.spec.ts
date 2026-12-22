import { test, expect } from '@playwright/test'

const FULL = '/rs:fill:0:960/'
const SMALL = '/rs:fill:0:358/'

// O san pham chi rong ~250px: tai ban 960px lam trang chu nang gap 6 lan, mang yeu cho ca chuc giay
test('product cards load small images and fall back to the original', async ({ page }) => {
  const asked: string[] = []
  const failOnce = { url: '' }
  await page.route(/cdn2\.cellphones\.com\.vn/, route => {
    const url = route.request().url()
    asked.push(url)
    if (url.includes(SMALL) && !failOnce.url) {
      failOnce.url = url
      return route.abort()
    }
    // Khong can anh that: 1 diem anh la du
    return route.fulfill({
      contentType: 'image/gif',
      body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
    })
  })

  await page.goto('/collection/all')
  await expect.poll(() => asked.filter(u => u.includes(SMALL)).length).toBeGreaterThan(5)

  // Ban nho loi -> dung anh goc, khong hien anh thay the
  await expect.poll(() => asked.includes(failOnce.url.replace(SMALL, FULL))).toBe(true)
  // Ngoai tam vua loi, khong o nao xin ban lon
  expect(asked.filter(u => u.includes(FULL))).toHaveLength(1)
})
