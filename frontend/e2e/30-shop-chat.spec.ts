import { test, expect, type Locator } from '@playwright/test'
import { loginAs } from './helpers'

// Chat voi shop: tin nguoi ban tra loi phai hien ngay (khong tai lai trang), dung ben cua
// "ben kia" kem ten nguoi gui. Truoc day khung chat chi coi vai tro admin la ben kia, nen tin
// cua nguoi ban hien nhu tin cua chinh nguoi mua.
test('seller reply shows up live in the buyer chat as the other party', async ({ page }) => {
  const stamp = Date.now()
  const question = `Is it in stock? ${stamp}`
  const reply = `Yes, ships today. ${stamp}`

  await loginAs(page, 'jane@example.com')
  await page.goto('/shop/tech-world')
  await page.getByRole('button', { name: 'Chat with shop' }).click()
  const panel = page.getByRole('dialog', { name: 'Tech World' })
  await panel.getByPlaceholder(/^Message/).fill(question)
  await panel.getByRole('button', { name: 'Send message' }).click()

  // Bong tin = the div trong cung chua ca noi dung lan ten nguoi gui (neu co)
  const row = (text: string): Locator => panel.locator('[data-from]', { hasText: text })
  await expect(row(question)).toHaveAttribute('data-from', 'me')

  // Nguoi ban tra loi tu trinh duyet khac
  const seller = await page.context().browser()!.newPage({ baseURL: test.info().project.use.baseURL })
  await loginAs(seller, 'seller1@example.com')
  await seller.goto('/seller/chat')
  await seller.getByText(question).first().click()
  await seller.getByPlaceholder(/message/i).last().fill(reply)
  await seller.keyboard.press('Enter')
  // Khong co tin chua doc thi danh sach chat khong duoc in ra so "0" tran (React in ra gia tri 0)
  await expect(seller.getByRole('button', { name: question })).not.toHaveAccessibleName(/ 0$/)

  await expect(row(reply)).toHaveAttribute('data-from', 'other')
  await expect(row(reply)).toContainText('Tech World Seller')
  await seller.close()
})
