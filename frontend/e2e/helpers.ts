import fs from 'node:fs'
import path from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'

export const API = process.env.E2E_API_URL || 'http://localhost:3000/api'
export const PASSWORD = 'password123'
const STATE_FILE = path.join(process.cwd(), 'e2e', '.state.json')
const SHOTS = process.env.E2E_SHOTS_DIR

// Anh de xem bang mat, chi chup khi dat E2E_SHOTS_DIR=<thu muc>
export const shot = async (page: Page, name: string, fullPage = true) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage })
}

// Don hang tao o test 1 duoc cac spec sau dung lai
export const saveState = (s: Record<string, unknown>) =>
  fs.writeFileSync(STATE_FILE, JSON.stringify({ ...loadState(), ...s }))
export const loadState = (): Record<string, unknown> => {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return {}
  }
}

// Token dung lai trong mot lan chay (workers: 1). Moi lan POST /auth/login ton
// mot luot authLimiter (300/15 phut/IP); kiem lai bang GET /auth/me (khong ton
// luot) vi token co the bi thu hoi (reset mat khau, tai khoan bi khoa).
const tokenCache = new Map<string, string>()

// Dang nhap bang API roi nhet token vao localStorage truoc khi app load (nhanh, on dinh)
export async function loginAs(page: Page, email: string) {
  let token = tokenCache.get(email)
  if (token) {
    const me = await page.request.get(`${API}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    if (!me.ok()) token = undefined
  }
  if (!token) {
    const res = await page.request.post(`${API}/auth/login`, {
      data: { email, password: PASSWORD }
    })
    expect(res.ok()).toBeTruthy()
    token = (await res.json()).data.accessToken as string
    tokenCache.set(email, token)
  }
  await page.addInitScript(t => localStorage.setItem('accessToken', t), token)
  return token
}

export async function clearCart(page: Page, token: string) {
  await page.request.delete(`${API}/cart/clear`, {
    headers: { Authorization: `Bearer ${token}` }
  })
}

// Chon Tinh -> Phuong tu o combobox: go de loc roi bam dung lua chon trong danh sach
export async function pickAdminUnit(
  scope: Page | Locator,
  a: { province: string; ward: string; provinceQuery?: string; wardQuery?: string }
) {
  await scope.getByRole('combobox', { name: 'Province / City' }).fill(a.provinceQuery ?? a.province)
  await scope.getByRole('option', { name: a.province, exact: true }).click()
  await scope.getByRole('combobox', { name: 'Ward / Commune' }).fill(a.wardQuery ?? a.ward)
  await scope.getByRole('option', { name: a.ward, exact: true }).click()
}
