import { expect, test } from '@playwright/test'
import { API, clearCart, loginAs, pickAdminUnit } from './helpers'

// Bo chon mot dong o gio -> checkout chi dat dong con lai, dong bo chon van nam trong gio
test('buyer: checkout only the selected cart items', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  const headers = { Authorization: `Bearer ${token}` }
  await clearCart(page, token)
  // Ten day du: catalog seed co nhieu MacBook / Apple Watch, "MacBook" tran lay mau khac
  for (const q of ['MacBook Pro 16', 'Apple Watch Series 9']) {
    const p = (await (await page.request.get(`${API}/products?search=${encodeURIComponent(q)}&limit=20`)).json()).products.find((x: { name: string }) => x.name === q)
    const r = await page.request.post(`${API}/cart/add_item/${p.id}`, {
      headers,
      data: { quantity: 1, color: p.available_colors?.[0] ?? null, variant_id: p.variants?.[0]?.id }
    })
    expect(r.ok(), await r.text()).toBeTruthy()
  }

  await page.goto('/cart')
  await page.getByRole('checkbox', { name: /^Select Apple Watch/ }).uncheck()
  await expect(page.getByText('Unselected items stay in your cart.')).toBeVisible()
  await page.getByRole('button', { name: 'Proceed to checkout (1)' }).click()

  await expect(page.getByText('MacBook Pro 16')).toBeVisible()
  await expect(page.getByText('Apple Watch Series 9')).toBeHidden()
  await pickAdminUnit(page, { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Sài Gòn' })
  await page.getByPlaceholder('Street, city, district...').fill('1 Le Loi')
  await page.getByRole('button', { name: 'Place order (COD)' }).click()
  await expect(page).toHaveURL(/payment-result\?method=cod/)

  // Chi con dong da bo chon trong gio
  await expect
    .poll(async () => {
      const cart = (await (await page.request.get(`${API}/cart`, { headers })).json()).cart
      return cart.items.map((i: { name: string }) => i.name)
    })
    .toEqual(['Apple Watch Series 9'])
  await clearCart(page, token)
})

const fillCart = async (page: import('@playwright/test').Page, token: string, queries: string[]) => {
  const headers = { Authorization: `Bearer ${token}` }
  await clearCart(page, token)
  const ids: number[] = []
  for (const q of queries) {
    const p = (await (await page.request.get(`${API}/products?search=${encodeURIComponent(q)}&limit=20`)).json()).products.find((x: { name: string }) => x.name === q)
    const r = await page.request.post(`${API}/cart/add_item/${p.id}`, {
      headers,
      data: { quantity: 1, color: p.available_colors?.[0] ?? null, variant_id: p.variants?.[0]?.id }
    })
    expect(r.ok(), await r.text()).toBeTruthy()
    ids.push(p.id)
  }
  return ids
}

// Bo chon het roi vao thang /checkout: khong duoc tu dat ca gio
test('buyer: nothing selected means nothing to check out', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  await fillCart(page, token, ['MacBook Pro 16'])
  await page.goto('/cart')
  await page.getByRole('checkbox', { name: 'Select all items' }).uncheck()
  await expect(page.getByRole('button', { name: /Proceed to checkout/ })).toBeDisabled()
  await page.goto('/checkout')
  await expect(page.getByText('No items selected for checkout')).toBeVisible()
  await clearCart(page, token)
})

// Mua ngay chi thanh toan dung san pham vua bam, du gio con mon khac
test('buyer: buy now checks out only that product', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  const [, watchId] = await fillCart(page, token, ['MacBook Pro 16', 'Apple Watch Series 9'])
  // Bo chon Watch o gio truoc, mua ngay van phai chon lai no
  await page.goto('/cart')
  await page.getByRole('checkbox', { name: /^Select Apple Watch/ }).uncheck()
  await page.goto(`/product/apple-watch-series-9-p${watchId}`)
  await page.getByRole('button', { name: 'Buy Now' }).click()
  await expect(page).toHaveURL(/\/checkout/)
  // URL doi truoc khi chunk Checkout (lazy) render xong: doi trang checkout hien moi kiem
  await expect(page.getByRole('button', { name: 'Place order (COD)' })).toBeVisible()
  await expect(page.getByText('Apple Watch Series 9')).toBeVisible()
  await expect(page.getByText('MacBook Pro 16')).toBeHidden()
  await clearCart(page, token)
})

// Xoa trang o nhap tay thi phai giu trong, khong bi tu dien lai tu ho so
test('buyer: clearing receiver fields at checkout keeps them empty', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  await fillCart(page, token, ['Apple Watch Series 9'])
  await page.goto('/cart')
  await page.getByRole('button', { name: /Proceed to checkout/ }).click()
  const street = page.getByPlaceholder('Street, city, district...')
  // Ho so john co san dia chi: o duoc dien san mot lan
  await expect(street).not.toHaveValue('')
  await street.fill('')
  const name = page.getByPlaceholder('Full name')
  await name.fill('')
  // Effect cu chay lai ngay khi o trong; doi qua mot nhip render + debounce bao phi
  await page.waitForTimeout(1500)
  await expect(street).toHaveValue('')
  await expect(name).toHaveValue('')
  await clearCart(page, token)
})

// Trang ket qua tung thieu phi ship: tam tinh - giam gia khong ra so phai tra
test('buyer: payment result lists shipping so the amounts add up', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  await fillCart(page, token, ['MagSafe Charger 15W'])
  await page.goto('/cart')
  await page.getByRole('button', { name: /Proceed to checkout/ }).click()
  await pickAdminUnit(page, { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Sài Gòn' })
  await page.getByPlaceholder('Street, city, district...').fill('1 Le Loi')
  await page.getByRole('button', { name: 'Place order (COD)' }).click()
  await expect(page).toHaveURL(/payment-result\?method=cod/)

  const vnd = async (label: string) => {
    const value = page.getByText(label, { exact: true }).locator('xpath=following-sibling::span')
    return Number((await value.textContent({ timeout: 3000 }))?.replace(/\D/g, ''))
  }
  expect(await vnd('Shipping fee')).toBeGreaterThan(0)
  expect(await vnd('Amount')).toBe((await vnd('Subtotal')) + (await vnd('Shipping fee')))
  await clearCart(page, token)
})

test('buyer: checkout only offers the payment methods the server accepts', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  await fillCart(page, token, ['MacBook Pro 16'])
  await page.route('**/api/payments/methods', route => route.fulfill({ json: { success: true, data: { methods: ['cod', 'vnpay'] } } }))
  await page.goto('/cart')
  await page.getByRole('button', { name: 'Proceed to checkout (1)' }).click()
  await expect(page.getByRole('radio', { name: /VNPay/ })).toBeVisible()
  await expect(page.getByRole('radio', { name: /Pay on delivery/ })).toBeChecked()
  await expect(page.getByRole('radio', { name: /MoMo/ })).toHaveCount(0)
  await clearCart(page, token)
})
