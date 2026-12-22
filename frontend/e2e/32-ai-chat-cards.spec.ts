import { test, expect } from '@playwright/test'
import { loginAs } from './helpers'

// Tin cu cua tro ly co the tro toi san pham da go hoac cua shop bi dinh chi (API tra 404). The
// san pham phai bao khong con ban; truoc day no hien "₫0" va 0.0 sao nhu dang ban gia 0 dong.
// Dong chi co link do dang (chu dang chay toi "http://") cung khong duoc hien ra.
test('AI chat: removed product is not priced ₫0 and half-streamed links stay hidden', async ({ page }) => {
  await loginAs(page, 'jane@example.com')
  const at = new Date().toISOString()
  const pagination = { page: 1, limit: 50, total: 1, pages: 1 }
  const say = (id: string, content: string) => ({ id, ai_chat_id: '1', role: 'assistant', content, created_at: at })
  // Khong goi Gemini: dung san mot doan chat cu
  await page.route(/\/api\/ai-assistant(\?.*)?$/, route =>
    route.fulfill({
      json: {
        success: true,
        data: { chats: [{ id: '1', title: 'E2E', thread_key: 'e2e', created_at: at, updated_at: at }], pagination }
      }
    })
  )
  await page.route(/\/api\/ai-assistant\/1\/messages/, route =>
    route.fulfill({
      json: {
        success: true,
        data: {
          messages: [
            say('1', '- PS5 Slim: 7 left\nhttp://localhost:5173/product/ps5-slim-p999999999'),
            say('2', '- Sold by Apple Corner\nhttp://')
          ],
          pagination
        }
      }
    })
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Open AI assistant' }).click()
  const panel = page.locator('div.fixed', { hasText: 'Live prices, stock' })
  await expect(panel.getByText('Sold by Apple Corner')).toBeVisible()
  await expect(panel.getByText('No longer available')).toBeVisible()
  await expect(panel.getByText('₫0')).toHaveCount(0)
  await expect(panel.getByText('http')).toHaveCount(0)
})
