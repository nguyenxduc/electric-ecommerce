import { test, expect } from '@playwright/test'
import { API } from './helpers'

// Bang thong so cua trang so sanh: dong Discount phai la % giam. `discount` cua API la SO TIEN
// giam (USD), truoc day trang nay gan dau % vao so do nen may giam 11,5 trieu hien "458.4%".
test('compare table shows the discount as a percentage, not the amount', async ({ page }) => {
  const res = await page.request.get(`${API}/products?limit=50`)
  type Item = { id: number; category_id: number; discount: number; discount_percentage: number }
  const products = (await res.json()).products as Item[]
  // May nay phai co so tien giam khac voi % giam thi test moi phan biet duoc
  const target = products.find(p => p.discount_percentage > 0 && p.discount !== p.discount_percentage)!
  const other = products.find(p => p.id !== target.id && p.category_id === target.category_id)!

  // Khong goi Gemini: chi kiem phan so lieu do trang tu ve
  await page.route('**/api/products/compare-ai', route =>
    route.fulfill({
      json: {
        success: true,
        data: {
          form_version: 'e2e',
          summary: 'E2E',
          recommendation: '',
          best_choice: { product_id: target.id, reason: '' },
          product_assessments: [],
          rows: []
        }
      }
    })
  )
  await page.goto(`/compare?ids=${target.id},${other.id}`)

  const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Discount', exact: true }) })
  await expect(row.getByRole('cell').first()).toHaveText(`${target.discount_percentage}%`)
})
