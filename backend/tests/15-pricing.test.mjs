import test from 'node:test'
import assert from 'node:assert/strict'
import {
  round2,
  groupItemsByShop,
  applyShopShipping,
  computeTierDiscount,
  resolveCouponDiscount,
  resolveCheckoutCoupons,
  pickBestCoupons,
  allocateMerchandise,
  merchandiseTotalAfterDiscounts,
  getTierFromPoints
} from '../services/pricing.service.js'

// Quy tac tinh tien cua mot lan thanh toan da gian hang.
//
// Truoc dot tach service, toan bo phan nay nam trong createOrder nen muon cham
// vao no phai dat mot don hang that qua HTTP. Bat bien dong tien - thu quan
// trong nhat cua ca he thong - chi duoc kiem tra gian tiep qua mot vai kich ban
// co san trong seed.
//
// Gio no la ham thuan, nen kiem tra duoc bang hang tram bo so ngau nhien trong
// vai mili giay, ke ca cac to hop khong bao gio xuat hien trong du lieu mau.

const shop = (id, fee = null, threshold = null) => ({
  id: BigInt(id),
  name: 'Shop ' + id,
  owner_id: BigInt(id * 10),
  shipping_fee_override: fee,
  free_shipping_threshold_override: threshold
})

const item = (shopObj, price) => ({
  shop: shopObj,
  data: { total_price: price }
})

test('gom hang theo gian hang, cong dung tong tung shop', () => {
  const s1 = shop(1)
  const s2 = shop(2)
  const groups = groupItemsByShop([
    item(s1, 100),
    item(s2, 50),
    item(s1, 25.5)
  ])
  assert.equal(groups.size, 2)
  assert.equal(groups.get('1').subtotal, 125.5)
  assert.equal(groups.get('2').subtotal, 50)
  assert.equal(groups.get('1').items.length, 2)
})

test('phi ship: shop tu dat thi dung muc cua shop, khong thi lay cua san', () => {
  const groups = groupItemsByShop([
    item(shop(1), 50),
    item(shop(2, 4.99, 150), 50)
  ])
  const total = applyShopShipping(groups, {
    platformShippingFee: 9.99,
    platformFreeThreshold: 199
  })
  assert.equal(groups.get('1').shipping, 9.99, 'shop 1 phai dung muc cua san')
  assert.equal(groups.get('2').shipping, 4.99, 'shop 2 co muc rieng')
  assert.equal(round2(total), 14.98)
})

test('phi ship: dat nguong thi mien phi', () => {
  const groups = groupItemsByShop([item(shop(1), 250)])
  applyShopShipping(groups, { platformShippingFee: 9.99, platformFreeThreshold: 199 })
  assert.equal(groups.get('1').shipping, 0)
})

test('nguong mien phi cua shop duoc ton trong rieng', () => {
  const groups = groupItemsByShop([item(shop(2, 4.99, 150), 160)])
  applyShopShipping(groups, { platformShippingFee: 9.99, platformFreeThreshold: 199 })
  assert.equal(groups.get('2').shipping, 0, 'da vuot nguong 150 cua shop')
})

test('hang thanh vien suy ra dung tu diem', () => {
  assert.equal(getTierFromPoints(0), 'BRONZE')
  assert.equal(getTierFromPoints(499), 'BRONZE')
  assert.equal(getTierFromPoints(500), 'SILVER')
  assert.equal(getTierFromPoints(2000), 'GOLD')
  assert.equal(getTierFromPoints(5000), 'PLATINUM')
})

test('uu dai theo hang tru dung ti le', () => {
  const r = computeTierDiscount(groupItemsByShop([item(shop(1), 1000)]), 0.05)
  assert.equal(r.totalAmount, 1000)
  assert.equal(r.tierDiscount, 50)
  assert.equal(r.amountAfterTierDiscount, 950)
})

test('member discount: each shop is rounded once and the checkout is the sum of its shops', () => {
  // 5% off 10.10 is 9.595, half a cent for every shop
  const groups = groupItemsByShop([1, 2, 3].map(id => item(shop(id), 10.1)))
  const r = computeTierDiscount(groups, 0.05)
  const shops = [...groups.values()].map(g => g.afterTier)
  for (const amount of shops) assert.equal(amount, round2(10.1 * 0.95))
  assert.equal(r.amountAfterTierDiscount, round2(shops.reduce((sum, n) => sum + n, 0)))
  assert.equal(r.tierDiscount, round2(r.totalAmount - r.amountAfterTierDiscount))
})

// --- Voucher ---------------------------------------------------------------

const coupon = (over = {}) => ({
  id: 1n,
  code: 'TEST',
  discount_type: 'percent',
  discount_value: 10,
  min_order: null,
  usage_limit: null,
  used_count: 0,
  shop_id: null,
  expires_at: null,
  users: [],
  shop: null,
  ...over
})

const twoShopCart = () =>
  groupItemsByShop([item(shop(1), 200), item(shop(2), 100)])

test('voucher het han bi tu choi', () => {
  const r = resolveCouponDiscount({
    coupon: coupon({ expires_at: new Date('2020-01-01') }),
    shopGroups: twoShopCart(),
    tierDiscountRate: 0,
    amountAfterTierDiscount: 300,
    userId: '1'
  })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'COUPON_EXPIRED')
})

test('voucher het luot bi tu choi', () => {
  const r = resolveCouponDiscount({
    coupon: coupon({ usage_limit: 1, used_count: 1 }),
    shopGroups: twoShopCart(),
    tierDiscountRate: 0,
    amountAfterTierDiscount: 300,
    userId: '1'
  })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'COUPON_LIMIT_REACHED')
})

test('voucher ca nhan cua nguoi khac bi tu choi', () => {
  const r = resolveCouponDiscount({
    coupon: coupon({ users: [{ id: 99n }] }),
    shopGroups: twoShopCart(),
    tierDiscountRate: 0,
    amountAfterTierDiscount: 300,
    userId: '1'
  })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'COUPON_NOT_OWNED')
})

test('voucher cua shop khong co trong gio bi tu choi', () => {
  const r = resolveCouponDiscount({
    coupon: coupon({ shop_id: 77n, shop: { id: 77n, name: 'Vang mat' } }),
    shopGroups: twoShopCart(),
    tierDiscountRate: 0,
    amountAfterTierDiscount: 300,
    userId: '1'
  })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'COUPON_SHOP_MISSING')
})

test('voucher cua shop chi giam tren phan hang cua chinh shop do', () => {
  const r = resolveCouponDiscount({
    coupon: coupon({ shop_id: 1n, discount_value: 10 }),
    shopGroups: twoShopCart(),
    tierDiscountRate: 0,
    amountAfterTierDiscount: 300,
    userId: '1'
  })
  assert.equal(r.ok, true)
  // 10% cua 200 (rieng shop 1), khong phai 10% cua 300.
  assert.equal(r.couponDiscount, 20)
  assert.equal(r.couponShopKey, '1')
})

test('voucher cua san giam tren toan gio', () => {
  const r = resolveCouponDiscount({
    coupon: coupon({ discount_value: 10 }),
    shopGroups: twoShopCart(),
    tierDiscountRate: 0,
    amountAfterTierDiscount: 300,
    userId: '1'
  })
  assert.equal(r.ok, true)
  assert.equal(r.couponDiscount, 30)
  assert.equal(r.couponShopKey, null)
})

test('muc giam khong bao gio vuot qua gia tri hang', () => {
  const r = resolveCouponDiscount({
    coupon: coupon({ discount_type: 'fixed', discount_value: 9999 }),
    shopGroups: twoShopCart(),
    tierDiscountRate: 0,
    amountAfterTierDiscount: 300,
    userId: '1'
  })
  assert.equal(r.ok, true)
  assert.equal(r.couponDiscount, 300, 'giam toi da bang dung tien hang')
})

// --- One platform voucher plus one voucher per shop ------------------------

const cartOf = (shopGroups, tierDiscountRate = 0) => ({
  shopGroups,
  tierDiscountRate,
  amountAfterTierDiscount: computeTierDiscount(shopGroups, tierDiscountRate).amountAfterTierDiscount,
  userId: '1'
})
const codesOf = list => list.map(x => x.coupon.code)

test('shop vouchers come off first, the platform voucher applies to what is left', () => {
  const r = resolveCheckoutCoupons({
    ...cartOf(twoShopCart()),
    coupons: [
      coupon({ code: 'PLATFORM', discount_value: 10 }),
      coupon({ code: 'SHOP1', shop_id: 1n, discount_value: 25 }),
      coupon({ code: 'SHOP2', shop_id: 2n, discount_type: 'fixed', discount_value: 30 })
    ]
  })
  assert.deepEqual(r.rejected, [])
  assert.deepEqual(codesOf(r.applied), ['SHOP1', 'SHOP2', 'PLATFORM'])
  assert.deepEqual([...r.shopDiscounts], [['1', 50], ['2', 30]])
  assert.equal(r.platformDiscount, 22, '10% of 300 - 50 - 30, not 10% of 300')
  assert.equal(r.couponDiscount, 102)
})

test('a shop voucher never pushes the platform voucher below its minimum', () => {
  const r = resolveCheckoutCoupons({
    ...cartOf(twoShopCart()),
    coupons: [
      coupon({ code: 'MIN300', discount_type: 'fixed', discount_value: 20, min_order: 300 }),
      coupon({ code: 'SHOP1', shop_id: 1n, discount_value: 25 })
    ]
  })
  assert.deepEqual(r.rejected, [])
  assert.equal(r.couponDiscount, 70)
})

test('only one voucher per level: the second platform or same-shop voucher is rejected', () => {
  const r = resolveCheckoutCoupons({
    ...cartOf(twoShopCart()),
    coupons: [
      coupon({ code: 'P1' }),
      coupon({ code: 'P2' }),
      coupon({ code: 'S1', shop_id: 1n, shop: { id: 1n, name: 'Shop 1' } }),
      coupon({ code: 'S2', shop_id: 1n, shop: { id: 1n, name: 'Shop 1' } })
    ]
  })
  assert.deepEqual(codesOf(r.applied), ['S1', 'P1'])
  assert.deepEqual(codesOf(r.rejected), ['S2', 'P2'])
  assert.ok(r.rejected.every(x => x.code === 'COUPON_LEVEL_TAKEN'))
  assert.match(r.rejected[0].message, /Shop 1/)
})

test('each voucher is judged on its own rules, a bad one does not remove the others', () => {
  const r = resolveCheckoutCoupons({
    ...cartOf(twoShopCart()),
    usesOf: c => (c.code === 'ONCE' ? 1 : 0),
    coupons: [
      coupon({ code: 'ONCE', per_user_limit: 1 }),
      coupon({ code: 'ELSEWHERE', shop_id: 77n }),
      coupon({ code: 'SHOP2', shop_id: 2n })
    ]
  })
  assert.deepEqual(codesOf(r.applied), ['SHOP2'])
  assert.deepEqual(
    r.rejected.map(x => [x.coupon.code, x.code]),
    [['ELSEWHERE', 'COUPON_SHOP_MISSING'], ['ONCE', 'COUPON_ALREADY_USED']]
  )
})

test('vouchers together never take off more than the goods are worth', () => {
  const big = { discount_type: 'fixed', discount_value: 9999 }
  const r = resolveCheckoutCoupons({
    ...cartOf(twoShopCart(), 0.05),
    coupons: [coupon({ code: 'P', ...big }), coupon({ code: 'S1', shop_id: 1n, ...big })]
  })
  assert.deepEqual([...r.shopDiscounts], [['1', 190]])
  assert.equal(r.platformDiscount, 95)
})

// --- Bat bien dong tien ----------------------------------------------------
//
// Day la thu quan trong nhat trong ca file. Neu tong cac don con khong bang
// dung so tien nguoi mua tra thi doi soat voi cong thanh toan sai, va so tien
// thuc nhan cua tung nguoi ban cung sai theo.

const rand = (min, max) => Math.random() * (max - min) + min
const randInt = (min, max) => Math.floor(rand(min, max + 1))

// Percent, percent with a cap, or a fixed amount that is sometimes worth more than the goods
const randomCoupon = (over = {}) =>
  coupon({
    ...[
      { discount_value: randInt(5, 60) },
      { discount_value: randInt(5, 60), max_discount: round2(rand(1, 200)) },
      { discount_type: 'fixed', discount_value: round2(rand(1, 3000)) }
    ][randInt(0, 2)],
    ...over
  })

/** Dung mot gio hang ngau nhien roi chay het duong tinh tien. */
const runCheckout = () => {
  const shopCount = randInt(1, 5)
  const items = []
  const shops = []
  for (let s = 1; s <= shopCount; s++) {
    const useOverride = Math.random() < 0.4
    const sh = shop(
      s,
      useOverride ? round2(rand(2, 8)) : null,
      useOverride ? round2(rand(80, 200)) : null
    )
    shops.push(sh)
    const itemCount = randInt(1, 4)
    for (let i = 0; i < itemCount; i++) {
      // Gia tan cung .99 va .95 la nhung cho de sinh nua xu nhat.
      const base = randInt(5, 2000)
      const cents = [0.99, 0.95, 0.5, 0.33, 0][randInt(0, 4)]
      items.push(item(sh, round2(base + cents) * randInt(1, 5)))
    }
  }

  const shopGroups = groupItemsByShop(items)
  const totalRaw = [...shopGroups.values()].reduce((s, g) => s + g.subtotal, 0)

  const shippingTotal = applyShopShipping(shopGroups, {
    platformShippingFee: 9.99,
    platformFreeThreshold: 199
  })

  const cart = cartOf(shopGroups, [0, 0.02, 0.05, 0.08][randInt(0, 3)])
  const vouchers = shops.filter(() => Math.random() < 0.6).map(sh => randomCoupon({ shop_id: sh.id }))
  if (Math.random() < 0.7) vouchers.push(randomCoupon())
  const used = resolveCheckoutCoupons({ ...cart, coupons: vouchers })

  const merchandiseTotal = merchandiseTotalAfterDiscounts(
    cart.amountAfterTierDiscount,
    used.couponDiscount
  )
  const finalAmount = round2(merchandiseTotal + shippingTotal)
  const groups = allocateMerchandise(shopGroups, used)

  return { groups, finalAmount, merchandiseTotal, used }
}

test('bat bien: tong cac don con bang dung so tien thanh toan, 500 gio hang ngau nhien', () => {
  for (let n = 0; n < 500; n++) {
    const { groups, finalAmount } = runCheckout()
    const sum = round2(groups.reduce((s, g) => s + g.finalTotal, 0))
    assert.equal(
      sum,
      finalAmount,
      `lech ${round2(sum - finalAmount)} o vong lap ${n}, ${groups.length} shop`
    )
  }
})

test('bat bien: tien hang cac don con bang dung tien hang toan don', () => {
  for (let n = 0; n < 300; n++) {
    const { groups, merchandiseTotal } = runCheckout()
    const sum = round2(groups.reduce((s, g) => s + g.merchTotal, 0))
    assert.equal(sum, round2(merchandiseTotal), `lech o vong lap ${n}`)
  }
})

test('bat bien: khong don con nao am tien', () => {
  for (let n = 0; n < 300; n++) {
    const { groups } = runCheckout()
    for (const g of groups) {
      assert.ok(g.merchTotal >= 0, `tien hang am: ${g.merchTotal}`)
      assert.ok(g.finalTotal >= 0, `tong don am: ${g.finalTotal}`)
    }
  }
})

test('every order explains its own total, and the platform voucher is shared out to the last cent', () => {
  const sum = (list, key) => round2(list.reduce((total, g) => total + g[key], 0))
  for (let n = 0; n < 2000; n++) {
    const { groups, used } = runCheckout()
    for (const g of groups) {
      assert.equal(round2(g.merchTotal + g.shopDiscount + g.platformDiscount), g.afterTier, `cart ${n}`)
      assert.equal(g.shopDiscount, used.shopDiscounts.get(g.shopId.toString()) ?? 0)
      assert.ok(g.platformDiscount >= 0, `cart ${n}: negative share ${g.platformDiscount}`)
    }
    assert.equal(sum(groups, 'platformDiscount'), used.platformDiscount, `cart ${n}`)
    assert.equal(round2(sum(groups, 'shopDiscount') + used.platformDiscount), used.couponDiscount)
  }
})

test('the automatic pick saves as much as the best of all combinations', () => {
  for (let n = 0; n < 300; n++) {
    const shops = Array.from({ length: randInt(1, 3) }, (_, i) => shop(i + 1))
    const cart = cartOf(
      groupItemsByShop(shops.map(sh => item(sh, round2(rand(5, 800))))),
      [0, 0.05][randInt(0, 1)]
    )
    const some = over =>
      Array.from({ length: randInt(0, 3) }, () => randomCoupon({ min_order: randInt(0, 600), ...over }))
    const levels = [...shops.map(sh => some({ shop_id: sh.id })), some()]
    const saved = coupons => resolveCheckoutCoupons({ ...cart, coupons })

    let best = 0
    const tryAll = (level, chosen) => {
      if (level === levels.length) {
        const r = saved(chosen)
        if (!r.rejected.length) best = Math.max(best, r.couponDiscount)
        return
      }
      for (const c of [null, ...levels[level]]) tryAll(level + 1, c ? [...chosen, c] : chosen)
    }
    tryAll(0, [])

    const picked = saved(pickBestCoupons({ ...cart, coupons: levels.flat() }))
    assert.deepEqual(picked.rejected, [])
    assert.equal(picked.couponDiscount, best, `cart ${n}`)
  }
})

test('don cuoi hap thu sai so lam tron: to hop tung lam lech nua xu', () => {
  // 610 splits into half cents: rounding every order on its own would miss the total
  const groups = groupItemsByShop([
    item(shop(1), 6099.95),
    item(shop(2), 3050.05)
  ])
  applyShopShipping(groups, { platformShippingFee: 9.99, platformFreeThreshold: 199 })
  const tier = computeTierDiscount(groups, 0.05)
  const finalAmount = merchandiseTotalAfterDiscounts(tier.amountAfterTierDiscount, 610)
  const out = allocateMerchandise(groups, { platformDiscount: 610 })
  assert.equal(round2(out.reduce((s, g) => s + g.finalTotal, 0)), finalAmount)
})

test('gio hang mot shop: don duy nhat nhan tron so tien', () => {
  const groups = groupItemsByShop([item(shop(1), 100)])
  applyShopShipping(groups, { platformShippingFee: 9.99, platformFreeThreshold: 199 })
  computeTierDiscount(groups, 0)
  const out = allocateMerchandise(groups)
  assert.equal(out.length, 1)
  assert.equal(out[0].merchTotal, 100)
  assert.equal(out[0].finalTotal, 109.99)
})
