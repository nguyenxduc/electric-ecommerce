import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { loginAs } from './helpers'

// Nguoi nop don mo shop xac minh danh tinh (che do gia lap) -> shop tu duoc duyet
test('applicant verifies identity in simulation mode and the shop goes live', async ({ page }) => {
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
