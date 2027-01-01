import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../lib/db.js'
import { req, login, ACCOUNTS, round2, noVariants } from './helpers.mjs'

// The platform earns a fee on what a shop sells and pays for its own vouchers:
//   shop income     = order total + platform voucher share - platform fee
//   platform profit = platform fees - platform vouchers
// The fee is stored with the order, so a new rate only counts for new orders.

const KEY = 'platform_commission_rate'
const [admin, seller1, buyer] = await Promise.all(
  [ACCOUNTS.admin, ACCOUNTS.seller1, ACCOUNTS.buyer].map(login)
)
const original = await prisma.setting.findUnique({ where: { key: KEY } })
const vouchers = []
const open = []

after(async () => {
  await prisma.setting.update({ where: { key: KEY }, data: { value: original.value, deleted_at: original.deleted_at } })
  for (const id of open) await req(`/orders/${id}/cancel`, { method: 'PATCH', token: buyer })
  await prisma.coupon.updateMany({ where: { id: { in: vouchers } }, data: { deleted_at: new Date() } })
})

const setRate = value =>
  req('/settings', { method: 'POST', token: admin, body: { key: KEY, value, data_type: 'number', category: 'payment' } })

const createVoucher = async (token, path, body) => {
  const res = await req(path, {
    method: 'POST',
    token,
    body: { code: `INC${vouchers.length}${Date.now()}`, discount_type: 'percent', min_order: 0, usage_limit: 100, ...body }
  })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  vouchers.push(BigInt(res.json.coupon.id))
  return res.json.coupon.code
}

const product = (await req('/shops/tech-world/products?limit=50')).json.products
  .filter(noVariants)
  .sort((a, b) => b.quantity - a.quantity)[0]
const detail = (await req(`/products/${product.id}`)).json
const color = ((detail.data ?? detail).available_colors ?? []).find(c => (c.quantity ?? 1) > 0)

const place = async (codes = []) => {
  const res = await req('/orders', {
    method: 'POST',
    token: buyer,
    body: {
      items: [{ product_id: product.id, quantity: 1, ...(color && { color: { name: color.name, code: color.code } }) }],
      shipping_address: { name: 'Platform Income', phone: '0905000001', address: 'HN' },
      payment_method: 'cod',
      coupon_codes: codes
    }
  })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  const id = res.json.orders[0].id
  open.push(id)
  return prisma.order.findUnique({ where: { id: BigInt(id) } })
}
const deliver = async order => {
  for (const status of ['processing', 'delivered']) {
    const res = await req(`/orders/${order.id}/update_status`, {
      method: 'PATCH',
      token: status === 'processing' ? seller1 : admin,
      body: { status }
    })
    assert.equal(res.status, 200, JSON.stringify(res.json))
  }
  open.splice(open.indexOf(Number(order.id)), 1)
}
const read = async () => {
  const [platform, shop, dashboard] = await Promise.all([
    req('/dashboard/stats', { token: admin }),
    req('/dashboard/shop/finance', { token: seller1 }),
    req('/dashboard/shop/stats', { token: seller1 })
  ])
  return { platform: platform.json.data.platform, shop: shop.json.data, dashboard: dashboard.json.data }
}
const grew = (after, before) => round2(after - before)

test('the platform pays for its own voucher, the shop only for the shop voucher', async () => {
  assert.equal((await setRate(0.05)).status, 200)
  const platformCode = await createVoucher(admin, '/coupons', { discount_value: 20 })
  const shopCode = await createVoucher(seller1, '/coupons/shop', { discount_value: 10 })
  const before = await read()

  const order = await place([platformCode, shopCode])
  const paid = Number(order.total_amount)
  const voucher = Number(order.platform_discount)
  assert.ok(voucher > 0 && Number(order.shop_discount) > 0)
  const gross = round2(paid + voucher)
  const fee = round2(gross * 0.05)
  assert.equal(Number(order.platform_fee), fee)

  // Nothing is earned before the order is delivered
  const waiting = await read()
  assert.equal(grew(waiting.platform.fees, before.platform.fees), 0)
  assert.equal(grew(waiting.platform.pending.fees, before.platform.pending.fees), 0, 'a new order is not confirmed yet')
  // The seller dashboard counts every order that is not cancelled
  assert.equal(grew(waiting.dashboard.revenue.total, before.dashboard.revenue.total), gross)
  assert.equal(grew(waiting.dashboard.commission.fee, before.dashboard.commission.fee), fee)

  await deliver(order)
  const done = await read()
  assert.equal(grew(done.shop.released.amount, before.shop.released.amount), gross)
  assert.equal(grew(done.shop.fee, before.shop.fee), fee)
  assert.equal(grew(done.shop.net, before.shop.net), round2(gross - fee))
  const row = done.shop.orders.find(o => String(o.id) === String(order.id))
  assert.deepEqual([row.gross, row.fee, row.net, row.platform_voucher], [gross, fee, round2(gross - fee), voucher])

  assert.equal(grew(done.platform.fees, before.platform.fees), fee)
  assert.equal(grew(done.platform.vouchers, before.platform.vouchers), voucher)
  assert.equal(grew(done.platform.profit, before.platform.profit), round2(fee - voucher))
  // Every amount the buyer paid ends up with the shop or the platform
  assert.equal(round2(row.net + fee - voucher), paid)

  // Tax is held back on what the shop earned, the invoice shows what the buyer paid
  const tax = await prisma.taxWithholding.findUnique({ where: { order_id: order.id } })
  assert.equal(Number(tax.base_amount), round2(gross - Number(order.shipping_fee)))
  const invoice = await prisma.invoice.findUnique({ where: { order_id: order.id } })
  assert.equal(Number(invoice.total), paid)
})

test('a new rate only counts for new orders', async () => {
  const old = await place()
  assert.equal(Number(old.platform_fee), round2(Number(old.total_amount) * 0.05))
  const before = await read()

  assert.equal((await setRate(0.08)).status, 200)
  const changed = await read()
  assert.equal(changed.platform.rate, 0.08)
  assert.equal(changed.shop.rate, 0.08)
  assert.equal(changed.platform.fees, before.platform.fees)
  assert.equal(changed.shop.fee, before.shop.fee)
  assert.equal(changed.dashboard.commission.fee, before.dashboard.commission.fee)

  const fresh = await place()
  assert.equal(Number(fresh.platform_fee), round2(Number(fresh.total_amount) * 0.08))
  const kept = await prisma.order.findUnique({ where: { id: old.id } })
  assert.equal(Number(kept.platform_fee), Number(old.platform_fee))
})

test('the rate must be between 0% and 50%', async () => {
  for (const bad of [5, 0.51, -0.01, '', ' ', 'abc', null, true]) {
    for (const [method, path] of [['POST', '/settings'], ['PUT', `/settings/${KEY}`]]) {
      const res = await req(path, { method, token: admin, body: { key: KEY, value: bad, data_type: 'number' } })
      assert.equal(res.status, 400, `${method} ${JSON.stringify(bad)}`)
    }
  }
  assert.equal(Number((await prisma.setting.findUnique({ where: { key: KEY } })).value), 0.08)
  for (const good of [0, 0.5, 0.05]) assert.equal((await setRate(good)).status, 200, String(good))
})

test('only the admin sees the income of the platform or changes the rate', async () => {
  assert.equal((await req('/dashboard/shop/stats', { token: seller1 })).json.data.platform, undefined)
  assert.equal((await req('/dashboard/stats', { token: seller1 })).status, 403)
  assert.equal((await req('/settings', { method: 'POST', token: seller1, body: { key: KEY, value: 0 } })).status, 403)
})
