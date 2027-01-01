// An order needs a reachable receiver and a payment method the shop can settle.
// "Shipped" and "delivered" come from the carrier, not from the seller.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { req, login, ACCOUNTS, firstProductOf } from './helpers.mjs'
import { prisma } from '../lib/db.js'

const buyer = await login(ACCOUNTS.buyer)
const seller = await login(ACCOUNTS.seller1)
const admin = await login(ACCOUNTS.admin)
const product = await firstProductOf('tech-world')
const receiver = { name: 'Order Input', phone: '0900000077', address: '1 Input St' }
const open = new Set()

const place = async (shipping_address, payment_method = 'cod') => {
  const res = await req('/orders', {
    method: 'POST',
    token: buyer,
    body: {
      items: [{ product_id: product.id, quantity: 1, color: product.available_colors?.[0] || null }],
      shipping_address,
      payment_method
    }
  })
  for (const o of res.json?.orders ?? []) open.add(o.id)
  return res
}
const setStatus = (id, status, token) =>
  req(`/orders/${id}/update_status`, { method: 'PATCH', token, body: { status } })

after(async () => {
  for (const id of open) await req(`/orders/${id}/cancel`, { method: 'PATCH', token: admin, body: {} })
  await prisma.$disconnect()
})

test('an order without a usable receiver is refused', async () => {
  const bad = {
    'no address': undefined,
    'plain text address': '1 Input St',
    'no name': { ...receiver, name: '  ' },
    'no street': { ...receiver, address: '' },
    'no phone': { ...receiver, phone: undefined },
    'phone that is not a number': { ...receiver, phone: 'abc' },
    'name that is not text': { ...receiver, name: { first: 'Jane' } }
  }
  for (const [label, address] of Object.entries(bad)) {
    const res = await place(address)
    assert.equal(res.status, 400, `${label}: ${JSON.stringify(res.json).slice(0, 120)}`)
    assert.ok(res.json.message, label)
  }
})

test('an unknown or missing payment method is refused', async () => {
  for (const method of ['bitcoin', '', null, { cod: true }]) {
    const res = await place(receiver, method)
    assert.equal(res.status, 400, `${JSON.stringify(method)} -> ${res.status}`)
  }
})

test('the phone is stored in one format', async () => {
  const res = await place({ ...receiver, phone: '+84 900 000 077' })
  assert.equal(res.status, 201, JSON.stringify(res.json).slice(0, 200))
  assert.equal(res.json.orders[0].receiver_phone, '0900000077')
  assert.equal(res.json.orders[0].shipping_address.phone, '0900000077')
})

test('a seller confirms an order but cannot mark it shipped or delivered', async () => {
  const id = (await place(receiver)).json.orders[0].id
  for (const status of ['shipped', 'delivered']) {
    assert.equal((await setStatus(id, status, seller)).status, 409, `pending -> ${status}`)
  }
  assert.equal((await setStatus(id, 'processing', seller)).status, 200)
  assert.equal((await setStatus(id, 'delivered', seller)).status, 409, 'processing -> delivered')
  assert.equal(await prisma.invoice.count({ where: { order_id: BigInt(id) } }), 0, 'no invoice')

  // The carrier moves it: admins may simulate the mock carrier
  const shipment = await req(`/shipments/orders/${id}`, { method: 'POST', token: seller, body: {} })
  assert.equal(shipment.status, 201, JSON.stringify(shipment.json))
  for (const status of ['in_transit', 'delivered']) {
    const res = await req(`/shipments/${shipment.json.data.id}/simulate`, { method: 'POST', token: admin, body: { status } })
    assert.equal(res.status, 200, JSON.stringify(res.json))
  }
  const order = await prisma.order.findUnique({ where: { id: BigInt(id) } })
  assert.equal(order.status, 'delivered')
  assert.ok(Math.abs(Date.now() - order.delivered_at) < 60_000, 'delivery time is recorded')
  open.delete(id)
})
