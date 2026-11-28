import { expect, test } from '@playwright/test'
import { API, loginAs } from './helpers'

// Seller nhap gia VND; DB van luu USD (ty gia mac dinh 25000)
const RATE = 25000

test('seller: product price form uses VND and saves USD', async ({ page }) => {
  await loginAs(page, 'seller1@example.com')
  await page.goto('/seller/products')
  await page.locator('table a[title="Edit"]').first().click()
  await expect(
    page.getByRole('heading', { name: 'Edit Product' })
  ).toBeVisible()
  const id = page.url().match(/\/products\/(\d+)/)![1]

  const readUsd = async () => {
    const res = await page.request.get(`${API}/products/${id}`)
    const body = await res.json()
    return Number((body.data ?? body).price)
  }
  const usd = await readUsd()
  const priceInput = page.locator('#pf-price')
  await expect(priceInput).toHaveValue(String(Math.round(usd * RATE)))

  const original = await priceInput.inputValue()
  const next = Number(original) + 1_000_000
  await priceInput.fill(String(next))
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Product updated')).toBeVisible()
  await expect.poll(readUsd).toBe(Math.round((next / RATE) * 100) / 100)

  // Tra lai gia cu de khong anh huong spec khac
  await page.goto(`/seller/products/${id}`)
  await expect(page.locator('#pf-price')).toHaveValue(String(next))
  await page.locator('#pf-price').fill(original)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Product updated')).toBeVisible()
  await expect.poll(readUsd).toBe(usd)
})
