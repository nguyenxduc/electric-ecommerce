import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../lib/db.js'
import { req, login, ACCOUNTS, round2, noVariants } from './helpers.mjs'

// One checkout can use one platform voucher and one voucher per shop:
//   platform voucher -> order_groups.coupon_id, shared between the orders (orders.platform_discount)
//   shop voucher     -> orders.coupon_id of that shop's order (orders.shop_discount)

const [admin, seller1, seller2, jane, john, charlie] = await Promise.all(
  [
    ACCOUNTS.admin,
    ACCOUNTS.seller1,
    ACCOUNTS.seller2,
    ACCOUNTS.buyer,
    ACCOUNTS.buyer2,
    ACCOUNTS.applicant
  ].map(login)
)

const stamp = Date.now()
const vouchers = []
const placed = []

after(async () => {
  for (const [token, id] of placed) await req(`/orders/${id}/cancel`, { method: 'PATCH', token })
  const ids = vouchers.map(v => BigInt(v.id))
  await prisma.couponClaim.deleteMany({ where: { coupon_id: { in: ids } } })
  await prisma.coupon.updateMany({ where: { id: { in: ids } }, data: { deleted_at: new Date() } })
})

const createVoucher = async (token, name, body) => {
  const res = await req(token === admin ? '/coupons' : '/coupons/shop', {
    method: 'POST',
    token,
    body: { code: `${name}${stamp}`, discount_type: 'percent', min_order: 0, usage_limit: 100, ...body }
  })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  vouchers.push(res.json.coupon)
  return res.json.coupon
}

const usedCount = async voucher =>
  (await prisma.coupon.findUnique({ where: { id: BigInt(voucher.id) } })).used_count
const usedCounts = (...list) => Promise.all(list.map(usedCount))

// The best stocked product without variants, so other test files cannot sell it out
const orderable = async slug => {
  const list = (await req(`/shops/${slug}/products?limit=50`)).json?.products ?? []
  const p = list.filter(noVariants).sort((a, b) => (b.quantity ?? 0) - (a.quantity ?? 0))[0]
  assert.ok(p?.quantity >= 5, `${slug} has no product to order`)
  const detail = (await req(`/products/${p.id}`)).json
  const color = ((detail?.data ?? detail)?.available_colors ?? []).find(c => (c.quantity ?? 1) > 0)
  return {
    id: p.id,
    price: Number(p.final_price),
    shopId: String((await req(`/shops/${slug}`)).json.data.id),
    line: { product_id: p.id, quantity: 1, ...(color && { color: { name: color.name, code: color.code } }) }
  }
}
const [tw, gh] = await Promise.all([orderable('tech-world'), orderable('gadget-hub')])

const place = async (token, products, codes, { phone = '0901000001', ...body } = {}) => {
  const res = await req('/orders', {
    method: 'POST',
    token,
    body: {
      items: products.map(p => p.line),
      shipping_address: { name: 'Two Vouchers', phone, address: 'HN' },
      payment_method: 'cod',
      coupon_codes: codes,
      ...body
    }
  })
  for (const order of res.json?.orders ?? []) placed.push([token, order.id])
  return res
}
const orderOf = (res, slug) => res.json.orders.find(o => o.shop.slug === slug)

const platform = await createVoucher(admin, 'PLAT', { discount_value: 20 })
const twVoucher = await createVoucher(seller1, 'TW', { discount_value: 10 })
const ghVoucher = await createVoucher(seller2, 'GH', { discount_type: 'fixed', discount_value: 3 })

let checkout

test('a platform voucher and a voucher of each shop apply to one checkout', async () => {
  checkout = await place(jane, [tw, gh], [platform.code, twVoucher.code, ghVoucher.code])
  assert.equal(checkout.status, 201, JSON.stringify(checkout.json).slice(0, 300))
  const { order_group: group, orders, ...sum } = checkout.json

  // Earlier test files may have moved the buyer to a tier with a member discount
  const goods = { 'tech-world': tw.price, 'gadget-hub': gh.price }
  for (const slug in goods) goods[slug] = round2(goods[slug] * (1 - sum.tierDiscountRate))
  const twOff = round2(goods['tech-world'] * 0.1)
  const left = goods['tech-world'] + goods['gadget-hub'] - twOff - 3
  const platformOff = round2(left * 0.2)

  assert.equal(sum.shopDiscount, round2(twOff + 3))
  assert.equal(sum.platformDiscount, platformOff, '20% of what the shop vouchers leave')
  assert.equal(sum.discount, round2(twOff + 3 + platformOff))
  assert.deepEqual(
    sum.vouchers.map(v => [v.code, v.shop?.slug ?? null, v.discount]).sort(),
    [
      [platform.code, null, platformOff],
      [twVoucher.code, 'tech-world', twOff],
      [ghVoucher.code, 'gadget-hub', 3]
    ].sort()
  )

  assert.equal(String(group.coupon_id), String(platform.id))
  assert.equal(Number(group.coupon_discount), sum.discount)
  assert.equal(String(orderOf(checkout, 'tech-world').coupon_id), String(twVoucher.id))
  assert.equal(String(orderOf(checkout, 'gadget-hub').coupon_id), String(ghVoucher.id))
  assert.equal(Number(orderOf(checkout, 'tech-world').shop_discount), twOff)
  assert.equal(Number(orderOf(checkout, 'gadget-hub').shop_discount), 3)

  for (const o of orders) {
    const expected = goods[o.shop.slug] - o.shop_discount - o.platform_discount + Number(o.shipping_fee)
    assert.equal(round2(o.total_amount), round2(expected), o.shop.slug)
  }
  const total = key => round2(orders.reduce((s, o) => s + Number(o[key]), 0))
  assert.equal(total('platform_discount'), platformOff)
  assert.equal(total('total_amount'), round2(group.total_amount))
  assert.equal(sum.finalAmount, round2(group.total_amount))
  assert.deepEqual(await usedCounts(platform, twVoucher, ghVoucher), [1, 1, 1])
})

test('buyer and shop see which vouchers an order used', async () => {
  const id = orderOf(checkout, 'tech-world').id
  for (const token of [jane, seller1]) {
    const order = (await req(`/orders/${id}`, { token })).json
    assert.equal(order.coupon.code, twVoucher.code)
    assert.equal(order.order_group.coupon.code, platform.code)
  }
  const mine = (await req('/orders/user/orders', { token: jane })).json.find(o => o.id === id)
  assert.equal(mine.coupon.code, twVoucher.code)
  assert.equal(mine.order_group.coupon.code, platform.code)
})

test('cancelling an order gives back its shop voucher, the last one also the platform voucher', async () => {
  const cancel = async slug => {
    const id = orderOf(checkout, slug).id
    assert.equal((await req(`/orders/${id}/cancel`, { method: 'PATCH', token: jane })).status, 200)
  }
  await cancel('tech-world')
  assert.deepEqual(await usedCounts(platform, twVoucher, ghVoucher), [1, 0, 1])
  await cancel('gadget-hub')
  assert.deepEqual(await usedCounts(platform, twVoucher, ghVoucher), [0, 0, 0])
})

// A free order earns no points, so nothing else makes its two cancellations wait for each other
for (const [name, discount_value] of [['paid', 20], ['free', 100]]) {
  test(`both orders of a ${name} checkout cancelled at the same moment give every voucher back once`, async () => {
    const whole = await createVoucher(admin, `RACE${discount_value}`, { discount_value })
    for (let round = 0; round < 4; round++) {
      const res = await place(jane, [tw, gh], [whole.code, twVoucher.code])
      assert.equal(res.status, 201, JSON.stringify(res.json))
      const cancelled = await Promise.all(
        res.json.orders.map(o => req(`/orders/${o.id}/cancel`, { method: 'PATCH', token: jane }))
      )
      assert.deepEqual(cancelled.map(r => r.status), [200, 200])
      assert.deepEqual(await usedCounts(whole, twVoucher), [0, 0], `round ${round}`)
    }
  })
}

test('two vouchers of the same level are refused and nothing is ordered', async () => {
  const otherPlatform = await createVoucher(admin, 'PLATB', { discount_value: 5 })
  const otherTw = await createVoucher(seller1, 'TWB', { discount_value: 5 })
  const before = await prisma.orderGroup.count()
  for (const codes of [
    [platform.code, otherPlatform.code],
    [twVoucher.code, otherTw.code, platform.code]
  ]) {
    const res = await place(jane, [tw, gh], codes)
    assert.equal(res.status, 400, JSON.stringify(res.json))
    assert.equal(res.json.code, 'COUPON_LEVEL_TAKEN')
    assert.ok(codes.includes(res.json.coupon_code))
  }
  assert.equal(await prisma.orderGroup.count(), before)
  assert.deepEqual(await usedCounts(platform, twVoucher, otherPlatform, otherTw), [0, 0, 0, 0])
})

test('one bad voucher stops the checkout and says which one it is', async () => {
  const unknown = await place(jane, [tw, gh], [platform.code, 'NOSUCHCODE'])
  assert.equal(unknown.status, 400)
  assert.equal(unknown.json.coupon_code, 'NOSUCHCODE')

  const noGadgetHub = await place(jane, [tw], [platform.code, ghVoucher.code])
  assert.equal(noGadgetHub.status, 400)
  assert.equal(noGadgetHub.json.code, 'COUPON_SHOP_MISSING')
  assert.equal(noGadgetHub.json.coupon_code, ghVoucher.code)
  assert.deepEqual(await usedCounts(platform, ghVoucher), [0, 0])
})

test('coupon_codes must be a list of texts', async () => {
  for (const bad of ['TECHWORLD10', { not: '' }, [{ not: '' }], [[platform.code]], Array(60).fill('A')]) {
    const res = await place(jane, [tw], bad)
    assert.equal(res.status, 400, JSON.stringify(bad).slice(0, 60))
    const quote = await req('/coupons/quote', {
      method: 'POST',
      token: jane,
      body: { amount: 100, shop_amounts: {}, codes: bad }
    })
    assert.equal(quote.status, 400, `quote ${JSON.stringify(bad).slice(0, 60)}`)
  }
})

test('buyers racing for the last platform voucher: one wins, the losers use up nothing', async () => {
  const last = await createVoucher(admin, 'LAST', { discount_value: 5, usage_limit: 1 })
  const stockOf = async p => (await prisma.product.findUnique({ where: { id: BigInt(p.id) } })).quantity
  const stock = [await stockOf(tw), await stockOf(gh)]

  const results = await Promise.all(
    [jane, john, charlie].map((token, i) =>
      place(token, i % 2 ? [gh, tw] : [tw, gh], [twVoucher.code, ghVoucher.code, last.code], {
        phone: `090200000${i + 1}`
      })
    )
  )
  assert.deepEqual(results.map(r => r.status).sort(), [201, 400, 400], JSON.stringify(results.map(r => r.json?.message)))
  assert.deepEqual(await usedCounts(last, twVoucher, ghVoucher), [1, 1, 1])
  assert.deepEqual([await stockOf(tw), await stockOf(gh)], stock.map(n => n - 1))
})

test('per_user_limit counts a shop voucher by order and a platform voucher by checkout', async () => {
  const onceTw = await createVoucher(seller1, 'ONCETW', { discount_value: 5, per_user_limit: 1 })
  const oncePlatform = await createVoucher(admin, 'ONCEPL', { discount_value: 5, per_user_limit: 1 })
  const usable = async voucher =>
    (
      await req('/coupons/validate', {
        method: 'POST',
        token: john,
        body: { code: voucher.code, amount: 100, shop_amounts: { [tw.shopId]: 100 } }
      })
    ).status === 200

  const first = await place(john, [tw, gh], [onceTw.code, oncePlatform.code], { phone: '0903000001' })
  assert.equal(first.status, 201, JSON.stringify(first.json))
  assert.deepEqual([await usable(onceTw), await usable(oncePlatform)], [false, false])
  const again = await place(john, [tw], [onceTw.code], { phone: '0903000001' })
  assert.equal(again.status, 400)
  assert.equal(again.json.message, 'You have already used this voucher')

  await req(`/orders/${orderOf(first, 'tech-world').id}/cancel`, { method: 'PATCH', token: john })
  assert.deepEqual([await usable(onceTw), await usable(oncePlatform)], [true, false])
  await req(`/orders/${orderOf(first, 'gadget-hub').id}/cancel`, { method: 'PATCH', token: john })
  assert.deepEqual([await usable(onceTw), await usable(oncePlatform)], [true, true])
})

test('a shop voucher used with the same phone by another account is refused next to a platform one', async () => {
  const fresh = await createVoucher(seller1, 'ABUSE', { discount_value: 5 })
  const phone = '0904000001'
  assert.equal((await place(jane, [tw], [fresh.code], { phone })).status, 201)
  const res = await place(john, [tw, gh], [platform.code, fresh.code], { phone })
  assert.equal(res.status, 403, JSON.stringify(res.json))
  assert.equal(res.json.code, 'COUPON_ABUSE')
  assert.equal(res.json.coupon_code, fresh.code)
})

const quote = async (token, codes, amounts = { [tw.shopId]: 200, [gh.shopId]: 100 }) => {
  const res = await req('/coupons/quote', {
    method: 'POST',
    token,
    body: { amount: Object.values(amounts).reduce((a, b) => a + b, 0), shop_amounts: amounts, codes }
  })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  return res.json.data
}

test('quote: prices the chosen vouchers together, the platform one on what is left', async () => {
  const { selection, coupons } = await quote(jane, [platform.code, twVoucher.code])
  assert.deepEqual(selection.codes, [twVoucher.code, platform.code])
  assert.deepEqual(
    selection.items.map(v => [v.code, v.shop?.slug ?? null, v.discount]),
    [[twVoucher.code, 'tech-world', 20], [platform.code, null, 56]]
  )
  assert.equal(selection.discount, 76)
  assert.equal(selection.shop_discount, 20)
  assert.equal(selection.platform_discount, 56)
  // The list shows what a platform voucher would save next to the chosen shop voucher
  assert.equal(coupons.find(c => c.code === platform.code).discount, 56)
  assert.equal(coupons.find(c => c.code === ghVoucher.code).discount, 3)

  const none = (await quote(jane, [])).selection
  assert.deepEqual([none.codes, none.discount], [[], 0])
})

test('quote: a voucher that cannot be used is reported and left out', async () => {
  const { selection } = await quote(jane, [platform.code, ghVoucher.code, 'NOSUCHCODE'], { [tw.shopId]: 200 })
  assert.deepEqual(selection.codes, [platform.code])
  assert.deepEqual(
    selection.rejected.map(r => [r.code, r.reason_code]).sort(),
    [[ghVoucher.code, 'COUPON_SHOP_MISSING'], ['NOSUCHCODE', 'COUPON_NOT_FOUND']].sort()
  )
})

test('quote without codes picks the best saved voucher of every level', async () => {
  const best = [
    await createVoucher(admin, 'BESTPL', { discount_value: 90 }),
    await createVoucher(seller1, 'BESTTW', { discount_value: 90 }),
    await createVoucher(seller2, 'BESTGH', { discount_value: 90 })
  ]
  const unsaved = await createVoucher(admin, 'UNSAVED', { discount_value: 95 })
  for (const v of best) await req(`/coupons/${v.id}/claim`, { method: 'POST', token: jane })

  const { selection, coupons } = await quote(jane)
  assert.deepEqual([...selection.codes].sort(), best.map(v => v.code).sort())
  assert.equal(selection.discount, 180 + 90 + 27)
  assert.ok(coupons.some(c => c.code === unsaved.code), 'an unsaved voucher is listed but not picked')
})

test('quote needs a signed-in buyer', async () => {
  const res = await req('/coupons/quote', { method: 'POST', body: { amount: 100, codes: [] } })
  assert.equal(res.status, 401)
})
