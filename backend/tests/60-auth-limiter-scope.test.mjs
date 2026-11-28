// authLimiter chong do mat khau chi duoc dem request ghi (dang nhap, dang ky,
// quen mat khau...). GET /auth/me chay moi lan tai trang; neu bi dem thi nhieu
// nguoi chung mot IP (NAT, CGNAT di dong) het 300 luot va bi coi nhu dang xuat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { API, ACCOUNTS, login } from './helpers.mjs'

// Header cua POST /auth/login la cua authLimiter (gan sau apiLimiter nen ghi de)
const badLogin = () =>
  fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'nobody@example.com', password: 'x' })
  })
const authRemaining = res => {
  const limit = res.headers.get('ratelimit-limit')
  return limit === null ? null : Number(res.headers.get('ratelimit-remaining'))
}

test('GET /auth/me khong ton luot cua authLimiter, POST login van bi dem', async t => {
  const token = await login(ACCOUNTS.buyer)
  const before = authRemaining(await badLogin())
  if (before === null) {
    t.skip('rate limit dang tat (RATE_LIMIT_ENABLED=0)')
    return
  }
  for (let i = 0; i < 3; i++) {
    const me = await fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(me.status, 200)
  }
  const after = authRemaining(await badLogin())
  // Chi lan login sai thu hai bi tru; 3 lan GET /auth/me khong tinh
  assert.equal(before - after, 1)
})
