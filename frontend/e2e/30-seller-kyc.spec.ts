import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { API, loginAs, PASSWORD, shot } from './helpers'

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

// Uploads to the Cloudinary account of the server, so it only runs when somebody starts it with
// KYC_PROVIDER=documents and gives three photos: E2E_KYC_PHOTOS=front.jpg,back.jpg,selfie.jpg
test('applicant sends identity photos and an admin approves the shop', async ({ browser }) => {
  const photos = (process.env.E2E_KYC_PHOTOS ?? '').split(',').filter(Boolean)
  test.skip(photos.length !== 3, 'set E2E_KYC_PHOTOS and start the server with KYC_PROVIDER=documents')
  test.setTimeout(120_000)
  const email = execFileSync('node', [path.join(process.cwd(), 'e2e', 'make-applicant.mjs'), String(Date.now())], {
    encoding: 'utf8'
  }).trim()
  const open = async (who: string) => {
    const page = await (await browser.newContext()).newPage()
    await loginAs(page, who)
    return page
  }
  const owner = await open(email)
  const admin = await open('admin@example.com')

  const sendPhotos = async () => {
    await owner.goto('/profile?tab=seller')
    await owner.getByLabel('ID card or passport, front').setInputFiles(photos[0])
    await owner.getByLabel(/ID card, back/).setInputFiles(photos[1])
    await owner.getByLabel('Selfie holding the document').setInputFiles(photos[2])
    await shot(owner, 'kyc-photos-form')
    await owner.getByRole('button', { name: 'Send photos' }).click()
    await expect(owner.getByText('We have your photos.')).toBeVisible({ timeout: 40_000 })
  }
  await sendPhotos()

  await admin.goto(`/admin/shops?status=kyc-review&q=${encodeURIComponent(email)}`)
  const row = admin.getByRole('row').filter({ hasText: email })
  await row.getByRole('button', { name: 'Review' }).click()
  await admin.getByRole('button', { name: 'Show identity photos' }).click()
  for (const name of ['Document, front', 'Document, back', 'Selfie']) {
    const img = admin.getByRole('img', { name })
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(0)
  }
  await shot(admin, 'kyc-admin-photos')
  const link = (await admin.getByRole('img', { name: 'Selfie' }).getAttribute('src'))!
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve' }).click()
  await admin.getByRole('button', { name: 'Approve', exact: true }).last().click()
  await expect(admin.getByText('Shop approved')).toBeVisible()
  await owner.reload()
  await expect(owner.getByText('Your shop is live!')).toBeVisible()
  // Printed for the person who cleans up the Cloudinary folder
  console.log(new URL(link).searchParams.get('public_id'))
})
