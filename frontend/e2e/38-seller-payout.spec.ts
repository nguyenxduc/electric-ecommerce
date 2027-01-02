import { expect, test } from '@playwright/test'
import { loginAs, shot } from './helpers'

// The shop asks for its balance, the marketplace refuses, the shop asks again and is paid.
test('seller withdraws the available balance', async ({ browser }) => {
  const open = async (email: string) => {
    const page = await (await browser.newContext()).newPage()
    await loginAs(page, email)
    return page
  }
  const seller = await open('seller1@example.com')
  const admin = await open('admin@example.com')

  await seller.goto('/seller/finance')
  const available = seller.getByTestId('payout-available')
  await expect(available).toHaveText(/₫[1-9]/)
  const amount = (await available.textContent())!

  const ask = async () => {
    await seller.getByRole('button', { name: 'Withdraw', exact: true }).click()
    await seller.getByRole('button', { name: `Withdraw ${amount}` }).click()
    await expect(seller.getByText('Withdrawal requested').last()).toBeVisible()
  }
  await seller.getByRole('button', { name: 'Withdraw', exact: true }).click()
  await seller.getByRole('combobox', { name: 'Bank', exact: true }).selectOption({ label: 'ACB' })
  await seller.getByLabel('Account number').fill('0011223344')
  await seller.getByLabel('Account holder').fill('TECH WORLD')
  await shot(seller, 'seller-payout-form')
  await seller.getByRole('button', { name: `Withdraw ${amount}` }).click()
  await expect(seller.getByText(/requested, waiting for the marketplace/)).toBeVisible()
  await expect(available).toHaveText('₫0')
  await expect(seller.getByRole('button', { name: 'Withdraw', exact: true })).toBeDisabled()

  await admin.goto('/admin/payouts')
  const row = admin.getByRole('row').filter({ hasText: '0011223344' })
  await expect(row).toContainText(amount)
  await shot(admin, 'admin-payouts')
  await row.getByRole('button', { name: 'Refuse' }).click()
  await admin.getByLabel('Reason').fill('Account holder does not match')
  await admin.getByRole('button', { name: 'Refuse', exact: true }).last().click()
  await expect(admin.getByText('Payout refused, the shop is notified')).toBeVisible()

  await seller.reload()
  await expect(available).toHaveText(amount)
  await expect(seller.getByText('Reason: Account holder does not match')).toBeVisible()
  await ask()

  await admin.reload()
  await row.getByRole('button', { name: 'Pay by QR' }).click()
  await expect(admin.getByText(/^NGX PAYOUT \d+$/)).toBeVisible()
  await shot(admin, 'admin-payout-qr')
  await admin.getByLabel(/Transfer reference/).fill('FT-E2E-38')
  await admin.getByRole('button', { name: 'Confirm' }).click()
  await expect(admin.getByText('Payout recorded, the shop is notified')).toBeVisible()

  await seller.reload()
  await expect(seller.getByText('Transfer reference: FT-E2E-38')).toBeVisible()
  await shot(seller, 'seller-payout-paid')
})
