import { expect, test, type Page } from '@playwright/test'
import { API, loginAs, shot } from './helpers'

// The admin sets the platform fee and sees what the platform earns
const KEY = 'platform_commission_rate'

const feeRow = (page: Page) => page.getByLabel('Platform fee (%)')
const save = async (page: Page, percent: string) => {
  await feeRow(page).fill(percent)
  await feeRow(page).locator('xpath=following-sibling::button').click()
}

test('admin: change the platform fee and see the platform income', async ({ page }) => {
  const token = await loginAs(page, 'admin@example.com')
  const headers = { Authorization: `Bearer ${token}` }
  const stored = async () =>
    Number((await (await page.request.get(`${API}/settings/${KEY}`, { headers })).json()).value)
  const before = await stored()

  try {
    await page.goto('/admin/settings')
    await expect(feeRow(page)).toHaveValue(String(before * 100))

    await save(page, '500')
    await expect(page.getByText('Platform fee (%) must be between 0 and 50')).toBeVisible()
    expect(await stored()).toBe(before)

    await save(page, '7')
    await expect(page.getByText('Platform fee (%) saved')).toBeVisible()
    expect(await stored()).toBe(0.07)
    await page.reload()
    await expect(feeRow(page)).toHaveValue('7')
    await shot(page, 'admin-platform-fee')

    await page.goto('/admin')
    const income = page.getByRole('region', { name: 'Platform income' })
    await expect(income.getByText('Fee for new orders: 7%')).toBeVisible()
    for (const label of ['Fees from shops', 'Platform vouchers', 'Platform profit']) {
      await expect(income.getByText(label, { exact: true })).toBeVisible()
    }
    await shot(page, 'admin-platform-income')
  } finally {
    await page.request.post(`${API}/settings`, {
      headers,
      data: { key: KEY, value: before, data_type: 'number', category: 'payment' }
    })
  }
})
