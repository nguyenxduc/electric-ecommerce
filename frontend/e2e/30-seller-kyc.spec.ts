import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { API, loginAs, PASSWORD } from './helpers'

// Nguoi nop don mo shop xac minh danh tinh (che do gia lap) -> shop tu duoc duyet
test('applicant verifies identity in simulation mode and the shop goes live', async ({ page, request }) => {
  // With KYC_PROVIDER=shufti the button sends a real Shufti request that uses up
  // the trial quota. Check the mode first, before an applicant is created.
  const auth = await request.post(`${API}/auth/login`, {
    data: { email: 'seller1@example.com', password: PASSWORD }
  })
  const current = await request.get(`${API}/shops/me/verification`, {
    headers: { Authorization: `Bearer ${(await auth.json()).data.accessToken}` }
  })
  const { mode } = (await current.json()).data
  test.skip(mode !== 'mock', `server runs with KYC mode "${mode}": start it with KYC_PROVIDER=mock`)

  const email = execFileSync('node', [path.join(process.cwd(), 'e2e', 'make-applicant.mjs'), String(Date.now())], {
    encoding: 'utf8'
  }).trim()
  await loginAs(page, email)

  await page.goto('/profile?tab=seller')
  await expect(page.getByText('Application under review')).toBeVisible()
  await page.getByRole('button', { name: 'Verify identity' }).click()

  await expect(page).toHaveURL(/\/kyc\/mock\/KYC/)
  await expect(page.getByText('Simulation mode')).toBeVisible()
  await page.getByLabel(/Pass/).check()
  await page.getByRole('button', { name: 'Submit verification' }).click()

  await expect(page).toHaveURL(/tab=seller/)
  await expect(page.getByText('Your shop is live!')).toBeVisible()
})
