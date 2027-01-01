// Trung tam thong bao: link sau khi dat hang, loc theo tab, danh dau da doc.
import 'dotenv/config'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../lib/db.js'
import { req, login, ACCOUNTS, firstProductOf, waitFor } from './helpers.mjs'

after(() => prisma.$disconnect())

const buyer = await login(ACCOUNTS.buyer2)
const seller = await login(ACCOUNTS.seller1) // Tech World
const other = await login(ACCOUNTS.buyer)

let order

test('placing an order notifies buyer and seller with deep links', async () => {
  const p = await firstProductOf('tech-world')
  const res = await req('/orders', {
    method: 'POST',
    token: buyer,
    body: {
      items: [{ product_id: p.id, quantity: 1, color: p.available_colors?.[0] || null }],
      shipping_address: { name: 'John', phone: '0900000042', address: 'Demo St' },
      payment_method: 'cod'
    }
  })
  assert.equal(res.status, 201, JSON.stringify(res.json).slice(0, 200))
  order = res.json.orders[0]

  // notifyUser ghi sau khi response tra ve: cho thong bao xuat hien roi moi kiem
  const linksOf = async (token) =>
    (await req('/notifications?type=ORDER&limit=20', { token })).json.data.notifications.map(n => n.link)
  const buyerWant = `/profile?tab=orders&order=${order.id}`
  const buyerLinks = (await waitFor(async () => { const l = await linksOf(buyer); return l.includes(buyerWant) && l })) || (await linksOf(buyer))
  assert.ok(buyerLinks.includes(buyerWant), `buyer links: ${buyerLinks.join(' | ')}`)

  const sellerWant = `/seller/orders/${order.id}`
  const sellerLinks = (await waitFor(async () => { const l = await linksOf(seller); return l.includes(sellerWant) && l })) || (await linksOf(seller))
  assert.ok(sellerLinks.includes(sellerWant), `seller links: ${sellerLinks.join(' | ')}`)
})

test('type filter only returns that tab and unread counts add up', async () => {
  const res = await req('/notifications?type=ORDER&limit=50', { token: buyer })
  assert.equal(res.status, 200)
  assert.ok(res.json.data.notifications.every(n => n.type === 'ORDER'))
  const u = res.json.data.unread
  assert.ok(u.ORDER >= 1)
  assert.equal(u.total, u.ORDER + u.PROMO + u.SYSTEM)

  const sys = await req('/notifications?type=SYSTEM&limit=50', { token: buyer })
  assert.ok(sys.json.data.notifications.every(n => n.type !== 'ORDER' && n.type !== 'PROMO'))
})

test("a user cannot mark another user's notifications", async () => {
  const mine = await req('/notifications?type=ORDER&unreadOnly=true&limit=5', { token: buyer })
  const ids = mine.json.data.notifications.filter(n => n.user_id !== null).map(n => n.id)
  assert.ok(ids.length > 0)
  const res = await req('/notifications/mark-read', { method: 'POST', token: other, body: { ids } })
  assert.equal(res.status, 200)
  assert.equal(res.json.data.updated, 0)
  const after = await req('/notifications?type=ORDER&unreadOnly=true&limit=5', { token: buyer })
  assert.equal(after.json.data.pagination.total, mine.json.data.pagination.total)
})

test('mark all as read zeroes the unread count', async () => {
  const res = await req('/notifications/mark-read', { method: 'POST', token: buyer, body: { all: true } })
  assert.equal(res.status, 200)
  const after = await req('/notifications?limit=1', { token: buyer })
  assert.equal(after.json.data.unread.total, 0)
})

// Broadcast kieu cu (user_id null, truoc khi tach rieng tung nguoi) khong danh dau
// duoc cho rieng ai: tung lam badge ket mai, nut "Mark all as read" khong bien mat.
test('a legacy broadcast row never keeps the unread count above zero', async () => {
  const legacy = await prisma.notification.create({
    data: { user_id: null, title: `Legacy ${Date.now()}`, message: 'old broadcast', type: 'SYSTEM' }
  })
  try {
    const res = await req('/notifications/mark-read', { method: 'POST', token: buyer, body: { all: true } })
    assert.equal(res.status, 200)
    const after = (await req('/notifications?limit=50', { token: buyer })).json.data
    assert.equal(after.unread.total, 0, JSON.stringify(after.unread))
    assert.ok(!after.notifications.some(n => n.id === legacy.id.toString() || n.id === Number(legacy.id)))
  } finally {
    await prisma.notification.delete({ where: { id: legacy.id } })
  }
})

test('mark-read without ids or all is rejected', async () => {
  const res = await req('/notifications/mark-read', { method: 'POST', token: buyer, body: {} })
  assert.equal(res.status, 400)
})

// Broadcast cua admin: moi nguoi doc rieng. Truoc day mot nguoi "mark all" la
// thong bao chung thanh da doc voi tat ca.
test('a broadcast is read per user', async () => {
  const admin = await login(ACCOUNTS.admin)
  const a = await login(ACCOUNTS.buyer)
  const b = await login(ACCOUNTS.buyer2)
  const title = `Broadcast ${Date.now()}`
  const sent = await req('/notifications', { method: 'POST', token: admin, body: { title, message: 'Hello all' } })
  assert.equal(sent.status, 201, JSON.stringify(sent.json))
  await req('/notifications/mark-read', { method: 'POST', token: a, body: { all: true } })
  const listB = (await req('/notifications?limit=50', { token: b })).json.data
  const mine = (listB.notifications || listB.items || []).find(n => n.title === title)
  assert.ok(mine, 'buyer2 received the broadcast')
  assert.equal(mine.is_read, false, 'still unread for buyer2')
})
