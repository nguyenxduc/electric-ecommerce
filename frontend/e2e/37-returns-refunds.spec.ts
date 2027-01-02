import { expect, test, type Page } from '@playwright/test'
import { API, loginAs, shot } from './helpers'

// Return refused by the shop, disputed by the buyer, approved by the marketplace, refund recorded.
test('return: refuse, dispute, approve, refund', async ({ browser }) => {
  const open = async (email: string) => {
    const page = await (await browser.newContext()).newPage()
    return { page, token: await loginAs(page, email) }
  }
  const buyer = await open('bob@example.com')
  const seller = await open('seller1@example.com')
  const admin = await open('admin@example.com')

  const list = await (await buyer.page.request.get(`${API}/shops/tech-world/products?limit=20`)).json()
  const p = list.products.find((x: { variants?: unknown[] }) => !x.variants?.length)
  const created = await buyer.page.request.post(`${API}/orders`, {
    headers: { Authorization: `Bearer ${buyer.token}` },
    data: {
      items: [{ product_id: p.id, quantity: 1, color: p.available_colors?.[0] || null }],
      shipping_address: { name: 'Bob', phone: '0900000037', address: '1 Return St' },
      payment_method: 'cod'
    }
  })
  expect(created.status()).toBe(201)
  const order = (await created.json()).orders[0]
  const done = await admin.page.request.patch(`${API}/orders/${order.id}/update_status`, {
    headers: { Authorization: `Bearer ${admin.token}` },
    data: { status: 'delivered' }
  })
  expect(done.status()).toBe(200)

  const openOrder = (page: Page) => page.goto(`/profile?tab=orders&order=${order.id}`)
  const send = buyer.page.getByRole('button', { name: 'Send request' })

  await openOrder(buyer.page)
  await buyer.page.getByRole('button', { name: 'Request Return' }).click()
  await buyer.page.getByLabel('Why do you want to return this order?').fill('Screen is cracked')
  await expect(buyer.page.getByLabel(/Photos of the problem/)).toBeVisible()
  await shot(buyer.page, 'return-form')
  await send.click()
  await expect(buyer.page.getByText('Return request sent to the shop')).toBeVisible()

  // The shop must say why it refuses
  await seller.page.goto('/seller/returns?status=pending')
  const row = seller.page.getByRole('row').filter({ hasText: order.order_number })
  await row.getByRole('button', { name: 'Reject' }).click()
  const reject = seller.page.getByRole('button', { name: 'Reject', exact: true }).last()
  await expect(reject).toBeDisabled()
  await seller.page.getByLabel('Reason').fill('Box was opened')
  await reject.click()
  await expect(seller.page.getByText('Return rejected')).toBeVisible()

  await openOrder(buyer.page)
  await expect(buyer.page.getByText('Shop note: Box was opened')).toBeVisible()
  await buyer.page.getByRole('button', { name: 'Ask the marketplace to review' }).click()
  await buyer.page.getByLabel(/decision wrong/).fill('It arrived cracked')
  await send.click()
  await expect(buyer.page.getByText('Sent to the marketplace for review')).toBeVisible()

  await admin.page.goto('/admin/returns')
  const dispute = admin.page.getByRole('row').filter({ hasText: order.order_number })
  await expect(dispute).toContainText('It arrived cracked')
  await shot(admin.page, 'admin-returns')
  await dispute.getByRole('button', { name: 'Approve' }).click()
  await admin.page.getByRole('button', { name: 'Approve return' }).click()
  await expect(admin.page.getByText('Return approved, refund added')).toBeVisible()

  await openOrder(buyer.page)
  await expect(buyer.page.getByText('This order was returned.')).toBeVisible()
  await expect(buyer.page.getByText(/being processed/)).toBeVisible()
  // Cash order: the buyer says where the money should go
  await buyer.page.getByRole('combobox', { name: 'Bank', exact: true }).selectOption({ label: 'Vietcombank' })
  await buyer.page.getByLabel('Account number').fill('0123456789')
  await buyer.page.getByLabel('Account holder').fill('BOB TRAN')
  await shot(buyer.page, 'buyer-refund-bank')
  await buyer.page.getByRole('button', { name: 'Save bank account' }).click()
  await expect(buyer.page.getByText('Bank account saved')).toBeVisible()

  await admin.page.goto('/admin/refunds')
  const refund = admin.page.getByRole('row').filter({ hasText: order.order_number })
  await expect(refund).toContainText('Send to 0123456789, Vietcombank, BOB TRAN')
  await expect(refund.getByRole('button', { name: /Refund with/ })).toHaveCount(0)
  await refund.getByRole('button', { name: 'Pay by QR' }).click()
  await expect(admin.page.getByRole('img', { name: 'VietQR code of this transfer' })).toBeVisible()
  await admin.page.getByLabel(/Transfer reference/).fill('FT-E2E-37')
  await shot(admin.page, 'admin-refunds')
  await admin.page.getByRole('button', { name: 'Confirm' }).click()
  await expect(admin.page.getByText('Refund recorded, the buyer is notified')).toBeVisible()
  await expect(refund).toBeHidden()

  await openOrder(buyer.page)
  await expect(buyer.page.getByText(/Transfer reference: FT-E2E-37/)).toBeVisible()
  await shot(buyer.page, 'buyer-refund-sent')
})
