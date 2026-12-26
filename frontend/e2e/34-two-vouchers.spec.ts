import { expect, test, type Page } from '@playwright/test'
import { API, clearCart, loginAs, pickAdminUnit, shot } from './helpers'

// One checkout uses a voucher of each shop together with one platform voucher
const BUYER = 'edward@example.com'
const SHOPS = [
  { slug: 'tech-world', name: 'Tech World', voucher: 'TECHWORLD10' },
  { slug: 'gadget-hub', name: 'Gadget Hub', voucher: 'GADGET5' }
]

type Voucher = { id: number; code: string }
type Product = { id: number; quantity: number; variants?: unknown[] }

const getJson = async (page: Page, path: string, headers = {}) =>
  (await page.request.get(`${API}${path}`, { headers })).json()

test('buyer: shop vouchers and a platform voucher in one checkout', async ({ page }) => {
  const token = await loginAs(page, BUYER)
  const headers = { Authorization: `Bearer ${token}` }

  // Start with an empty warehouse
  const vouchers: Voucher[] = (await getJson(page, '/coupons/claimable', headers)).data.coupons
  for (const { slug } of SHOPS) {
    vouchers.push(...(await getJson(page, `/coupons/shop/${slug}`, headers)).data.coupons)
  }
  const emptyWarehouse = async () => {
    for (const v of vouchers) await page.request.delete(`${API}/coupons/${v.id}/claim`, { headers })
  }
  await emptyWarehouse()

  await clearCart(page, token)
  for (const { slug } of SHOPS) {
    const { products } = await getJson(page, `/shops/${slug}/products?limit=50`)
    const p = (products as Product[])
      .filter(x => !x.variants?.length)
      .sort((a, b) => b.quantity - a.quantity)[0]
    const detail = await getJson(page, `/products/${p.id}`)
    const color = (detail.data ?? detail).available_colors?.[0] ?? null
    const r = await page.request.post(`${API}/cart/add_item/${p.id}`, {
      headers,
      data: { quantity: 5, color }
    })
    expect(r.ok(), await r.text()).toBeTruthy()
  }

  await page.goto('/checkout')
  await pickAdminUnit(page, { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Sài Gòn' })
  await page.getByPlaceholder('Street, city, district...').fill('1 Le Loi')

  // The picker has a section per level and stays open while choosing
  await page.getByRole('button', { name: 'Vouchers', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Choose vouchers' })
  const card = (code: string) => picker.getByTestId(`checkout-voucher-${code}`)
  const button = (code: string, name: string) => card(code).getByRole('button', { name })
  await expect(picker.getByText('No voucher chosen')).toBeVisible()
  // Until the buyer chooses, the best saved voucher of every level is used
  for (const { name, voucher } of SHOPS) {
    await expect(
      picker.getByRole('region', { name: `${name} vouchers` }).getByTestId(`checkout-voucher-${voucher}`)
    ).toBeVisible()
    await button(voucher, 'Collect').click()
    await expect(button(voucher, 'Remove')).toBeVisible()
  }
  await button('SUMMER20', 'Collect').click()
  await expect(button('SUMMER20', 'Remove')).toBeVisible()
  await expect(picker.getByText('3 vouchers, you save')).toBeVisible()

  // Choosing another platform voucher replaces the first one, the shop vouchers stay
  await button('STUDENT15', 'Collect').click()
  await button('STUDENT15', 'Choose').click()
  await expect(button('STUDENT15', 'Remove')).toBeVisible()
  await expect(button('SUMMER20', 'Choose')).toBeVisible()
  await expect(picker.getByText('3 vouchers, you save')).toBeVisible()
  await shot(page, 'voucher-picker', false)
  await picker.getByRole('button', { name: 'Done' }).click()

  // Opening the checkout again picks the best saved voucher of every level
  await page.reload()
  for (const code of ['TECHWORLD10', 'GADGET5', 'SUMMER20']) {
    await expect(page.getByTestId(`applied-voucher-${code}`)).toBeVisible()
  }
  await expect(page.getByTestId('applied-voucher-STUDENT15')).toBeHidden()

  // Removing one keeps the others; a typed code puts it back
  await page.getByRole('button', { name: 'Remove GADGET5' }).click()
  await expect(page.getByTestId('applied-voucher-GADGET5')).toBeHidden()
  await expect(page.getByTestId('applied-voucher-TECHWORLD10')).toBeVisible()
  await page.getByPlaceholder('Enter voucher code').fill('GADGET5')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(page.getByTestId('applied-voucher-GADGET5')).toBeVisible()
  for (const { name } of SHOPS) await expect(page.getByText(`Shop voucher (${name})`)).toBeVisible()
  await expect(page.getByText('Platform voucher', { exact: true })).toBeVisible()
  await shot(page, 'checkout-two-vouchers')

  await pickAdminUnit(page, { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Sài Gòn' })
  await page.getByPlaceholder('Street, city, district...').fill('1 Le Loi')
  const placed = page.waitForResponse(
    r => r.url().endsWith('/orders') && r.request().method() === 'POST'
  )
  await page.getByRole('button', { name: 'Place order (COD)' }).click()
  const response = await placed
  expect(response.status(), await response.text()).toBe(201)
  const { orders } = (await response.json()) as { orders: { id: number; shop: { slug: string } }[] }
  expect(orders).toHaveLength(2)

  // The result page and each order say what every voucher took off
  await expect(page).toHaveURL(/payment-result\?method=cod/)
  await expect(page.getByText('Shop vouchers', { exact: true })).toBeVisible()
  await expect(page.getByText('Platform voucher', { exact: true })).toBeVisible()
  await shot(page, 'payment-result-two-vouchers')
  for (const { slug, voucher } of SHOPS) {
    await page.goto(`/profile?tab=orders&order=${orders.find(o => o.shop.slug === slug)!.id}`)
    await expect(page.getByText(`Shop voucher (${voucher})`)).toBeVisible()
    await expect(page.getByText('Platform voucher (SUMMER20)')).toBeVisible()
  }
  await shot(page, 'order-detail-two-vouchers')

  // The seller sees both vouchers on the order of their shop
  await loginAs(page, 'seller1@example.com')
  await page.goto(`/seller/orders/${orders.find(o => o.shop.slug === 'tech-world')!.id}`)
  await expect(page.getByText('Shop voucher (TECHWORLD10)')).toBeVisible()
  await expect(page.getByText('Platform voucher (SUMMER20)')).toBeVisible()
  await shot(page, 'seller-order-two-vouchers')

  for (const o of orders) {
    const r = await page.request.patch(`${API}/orders/${o.id}/cancel`, { headers, data: {} })
    expect(r.ok(), await r.text()).toBeTruthy()
  }
  await emptyWarehouse()
})
