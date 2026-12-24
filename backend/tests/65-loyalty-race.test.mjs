// Doi/thu hoi diem loyalty khi nhieu request cung luc: khong tieu diem hai lan,
// khong mat lan tru nao, khong am diem.
import 'dotenv/config'
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../lib/db.js'
import { revertPointsForOrder } from '../services/loyalty.service.js'
import { req, login, ACCOUNTS } from './helpers.mjs'

const token = await login(ACCOUNTS.applicant)
const me = (await req('/auth/me', { token })).json.data
const userId = BigInt(me.id)
// order_id khong co khoa ngoai: dung id gia, khong dung toi don that
const FAKE_ORDER_BASE = 9_000_000_000n + BigInt(Date.now() % 1_000_000) * 10n

let original
const setPoints = points => prisma.user.update({ where: { id: userId }, data: { loyalty_points: points } })
const pointsNow = async () => (await prisma.user.findUnique({ where: { id: userId } })).loyalty_points

before(async () => {
  original = await pointsNow()
})

after(async () => {
  await prisma.loyaltyPointTransaction.deleteMany({
    where: { user_id: userId, order_id: { gte: FAKE_ORDER_BASE, lt: FAKE_ORDER_BASE + 10n } }
  })
  await setPoints(original)
  await prisma.$disconnect()
})

test('5 lan doi 100 diem cung luc khi chi co 100 diem: dung 1 lan thanh cong', async () => {
  await setPoints(100)
  const since = new Date()
  const results = await Promise.all(
    Array.from({ length: 5 }, () => req('/loyalty/redeem', { method: 'POST', token, body: { points: 100 } }))
  )
  const ok = results.filter(r => r.status === 200)
  assert.equal(ok.length, 1, JSON.stringify(results.map(r => [r.status, r.json?.error || r.json?.message])))
  for (const r of results.filter(r => r.status !== 200)) assert.equal(r.status, 400)
  assert.equal(await pointsNow(), 0)

  const redeems = await prisma.loyaltyPointTransaction.findMany({
    where: { user_id: userId, type: 'REDEEM', created_at: { gte: since } }
  })
  assert.equal(redeems.length, 1)
  const vouchers = await prisma.coupon.count({ where: { code: { startsWith: `RD-${me.id}-` }, created_at: { gte: since } } })
  assert.equal(vouchers, 1)
})

test('2 lan thu hoi diem cua 2 don chay song song: tru du ca hai', async () => {
  const [o1, o2] = [FAKE_ORDER_BASE + 1n, FAKE_ORDER_BASE + 2n]
  await prisma.loyaltyPointTransaction.createMany({
    data: [o1, o2].map(order_id => ({ user_id: userId, order_id, points: 100, type: 'EARN', description: 'race test' }))
  })
  await setPoints(200)
  await Promise.all([o1, o2].map(o => prisma.$transaction(tx => revertPointsForOrder(tx, userId, o))))
  assert.equal(await pointsNow(), 0)
})

test('thu hoi khi so du it hon diem da cong: ve 0, khong am', async () => {
  const o3 = FAKE_ORDER_BASE + 3n
  await prisma.loyaltyPointTransaction.create({
    data: { user_id: userId, order_id: o3, points: 300, type: 'EARN', description: 'race test' }
  })
  await setPoints(120)
  await prisma.$transaction(tx => revertPointsForOrder(tx, userId, o3))
  assert.equal(await pointsNow(), 0)
  const adj = await prisma.loyaltyPointTransaction.findFirst({ where: { user_id: userId, order_id: o3, type: 'ADJUST' } })
  assert.equal(adj.points, -120)
})

test('2 lan thu hoi CUNG mot don chay song song: chi tru mot lan', async () => {
  const o4 = FAKE_ORDER_BASE + 4n
  await prisma.loyaltyPointTransaction.create({
    data: { user_id: userId, order_id: o4, points: 100, type: 'EARN', description: 'race test' }
  })
  await setPoints(300)
  await Promise.all([1, 2].map(() => prisma.$transaction(tx => revertPointsForOrder(tx, userId, o4))))
  assert.equal(await pointsNow(), 200)
  assert.equal(await prisma.loyaltyPointTransaction.count({ where: { user_id: userId, order_id: o4, type: 'ADJUST' } }), 1)
})
