import { expect, test } from '@playwright/test'
import { API, PASSWORD, clearCart, shot } from './helpers'

// A guest who buys keeps the chosen variant and quantity through the login,
// and the checkout says which field is wrong.
test('guest: Buy Now survives the login, checkout marks the wrong fields', async ({ page }) => {
  const email = 'charlie@example.com'
  const res = await page.request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } })
  await clearCart(page, (await res.json()).data.accessToken)

  const list = await (await page.request.get(`${API}/products?search=Xiaomi%2014&limit=5`)).json()
  const product = list.products.find((p: { name: string }) => p.name === 'Xiaomi 14')
  await page.goto(`/product/xiaomi-14-p${product.id}`)
  await page.getByRole('button', { name: '512GB', exact: true }).click()
  await page.getByRole('button', { name: 'Buy Now' }).first().click()

  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click()

  await expect(page).toHaveURL(/\/checkout/)
  const summary = page.getByRole('heading', { name: 'Order summary' }).locator('..')
  await expect(summary.getByText(/512GB/)).toBeVisible()

  const phone = page.getByPlaceholder('Phone number')
  await page.getByPlaceholder('Full name').fill('Charlie')
  await page.getByPlaceholder('Street, city, district...').fill('')
  await phone.fill('abc')
  await page.getByRole('button', { name: 'Place order (COD)' }).click()
  await expect(page.getByText(/Enter a valid phone number/)).toBeVisible()
  await expect(page.getByText('Enter the street address')).toBeVisible()
  await expect(page.getByText('Enter the receiver name')).toBeHidden()
  await expect(phone).toBeFocused()
  await shot(page, 'checkout-errors')
  await phone.fill('0900 000 036')
  await expect(page.getByText(/Enter a valid phone number/)).toBeHidden()
  await expect(page).toHaveURL(/\/checkout/)
})

test('guest: closing the login drops the pending purchase', async ({ page }) => {
  const res = await page.request.post(`${API}/auth/login`, { data: { email: 'bob@example.com', password: PASSWORD } })
  const token = (await res.json()).data.accessToken as string
  await clearCart(page, token)

  const list = await (await page.request.get(`${API}/products?search=Xiaomi%2014&limit=5`)).json()
  const product = list.products.find((p: { name: string }) => p.name === 'Xiaomi 14')
  await page.goto(`/product/xiaomi-14-p${product.id}`)
  await page.getByRole('button', { name: '512GB', exact: true }).click()
  await page.getByRole('button', { name: 'Add to Cart' }).first().click()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Login / Sign Up' }).click()
  await page.getByLabel('Email', { exact: true }).fill('bob@example.com')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click()
  await expect(page.getByRole('button', { name: 'Login / Sign Up' })).toBeHidden()
  const cart = await page.request.get(`${API}/cart`, { headers: { Authorization: `Bearer ${token}` } })
  expect((await cart.json()).cart?.items ?? []).toHaveLength(0)
})
