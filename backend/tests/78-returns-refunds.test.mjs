// Returns: a time limit, photos, a reason for every refusal and a second opinion
// from the marketplace. Refunds: money owed to a buyer is a row an admin closes.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { API, req, login, ACCOUNTS, firstProductOf } from './helpers.mjs'
import { prisma } from '../lib/db.js'
import { settleGatewayPayment } from '../services/payment.service.js'
import { transitionOrderStatus } from '../services/orderLifecycle.service.js'

const buyer = await login(ACCOUNTS.buyer)
const other = await login(ACCOUNTS.buyer2)
const seller = await login(ACCOUNTS.seller1)
const foreignSeller = await login(ACCOUNTS.seller2)
const admin = await login(ACCOUNTS.admin)
const product = await firstProductOf('tech-world')
const DAY = 86_400_000

after(() => prisma.$disconnect())

const place = async (payment_method = 'cod') => {
  const res = await req('/orders', {
    method: 'POST',
    token: buyer,
    body: {
      items: [{ product_id: product.id, quantity: 1, color: product.available_colors?.[0] || null }],
      shipping_address: { name: 'Return Test', phone: '0900000078', address: '1 Return St' },
      payment_method
    }
  })
  assert.equal(res.status, 201, JSON.stringify(res.json).slice(0, 200))
  return res.json.orders[0]
}
// What a verified gateway callback leaves behind
const pay = order =>
  prisma.$transaction([
    prisma.payment.create({
      data: { order_group_id: BigInt(order.order_group_id), provider: 'vnpay', amount: order.total_amount, status: 'paid', paid_at: new Date() }
    }),
    prisma.order.update({ where: { id: BigInt(order.id) }, data: { status: 'processing' } })
  ])
const deliver = async order => {
  const res = await req(`/orders/${order.id}/update_status`, { method: 'PATCH', token: admin, body: { status: 'delivered' } })
  assert.equal(res.status, 200, JSON.stringify(res.json))
}
const delivered = async (method, paid) => {
  const order = await place(method)
  if (paid) await pay(order)
  await deliver(order)
  return order
}
const ask = (order, token = buyer) =>
  req('/returns', { method: 'POST', token, body: { order_id: order.id, reason: 'Arrived broken' } })
const resolve = (id, token, body) => req(`/returns/${id}/resolve`, { method: 'PATCH', token, body })
const dispute = (id, token, reason) => req(`/returns/${id}/dispute`, { method: 'POST', token, body: { reason } })
const refundOf = order => prisma.refund.findUnique({ where: { order_id: BigInt(order.id) } })
const mine = async order =>
  (await req('/orders/user/orders', { token: buyer })).json.find(o => String(o.id) === String(order.id))

test('a return is accepted for 15 days after delivery, not later', async () => {
  const late = await delivered()
  const setDelivered = ms => prisma.order.update({ where: { id: BigInt(late.id) }, data: { delivered_at: new Date(Date.now() - ms) } })
  await setDelivered(15 * DAY + 60_000)
  const refused = await ask(late)
  assert.equal(refused.status, 400)
  assert.match(refused.json.message, /15 days/)
  assert.ok(new Date((await mine(late)).return_until) < new Date())

  await setDelivered(15 * DAY - 60_000)
  assert.equal((await ask(late)).status, 201)
})

test('return photos: only images are accepted', async () => {
  const order = await delivered()
  const send = async file => {
    const form = new FormData()
    form.append('order_id', String(order.id))
    form.append('reason', 'Arrived broken')
    if (file) form.append('images', file)
    return (await fetch(`${API}/returns`, { method: 'POST', headers: { Authorization: `Bearer ${buyer}` }, body: form })).status
  }
  assert.equal(await send(new File(['#!/bin/sh'], 'x.sh', { type: 'text/x-sh' })), 400)
  assert.equal(await send(new File([new Uint8Array(3 * 1024 * 1024)], 'big.png', { type: 'image/png' })), 400)
  assert.equal(await prisma.returnRequest.count({ where: { order_id: BigInt(order.id) } }), 0)
  assert.equal(await send(), 201, 'multipart without photos')
})

test('a refusal needs a reason; the buyer can take it to the marketplace once', async () => {
  const order = await delivered()
  const id = (await ask(order)).json.data.id
  assert.equal((await dispute(id, buyer, 'Please look again')).status, 409, 'not refused yet')
  assert.equal((await resolve(id, seller, { action: 'reject' })).status, 400, 'no reason')
  assert.equal((await resolve(id, seller, { action: 'reject', note: '   ' })).status, 400, 'blank reason')
  assert.equal((await resolve(id, seller, { action: 'reject', note: 'Box was opened' })).status, 200)

  assert.equal((await dispute(id, other, 'Not mine')).status, 404, 'someone else')
  assert.equal((await dispute(id, buyer, ' ')).status, 400, 'no explanation')
  assert.equal((await dispute(id, buyer, 'It was broken on arrival')).status, 200)
  assert.equal((await dispute(id, buyer, 'Again')).status, 409, 'only once')

  // From here only the marketplace decides
  assert.equal((await resolve(id, seller, { action: 'reject', note: 'No again' })).status, 403)
  assert.equal((await resolve(id, foreignSeller, { action: 'approve' })).status, 403)
  const list = await req('/returns?status=disputed', { token: admin })
  assert.equal(list.status, 200)
  const row = list.json.data.requests.find(r => String(r.id) === String(id))
  assert.equal(row.dispute_reason, 'It was broken on arrival')
  assert.equal(row.resolution_note, 'Box was opened', 'the admin sees why the shop refused')

  assert.equal((await resolve(id, admin, { action: 'approve', note: 'Photos show damage' })).status, 200)
  assert.equal((await mine(order)).status, 'returned')
  assert.equal((await resolve(id, admin, { action: 'reject', note: 'Changed my mind' })).status, 400, 'final')
})

test('a marketplace refusal is final, and a shop refusal can only be disputed for 7 days', async () => {
  const order = await delivered()
  const id = (await ask(order)).json.data.id
  await resolve(id, seller, { action: 'reject', note: 'Box was opened' })
  const refusedAt = ms => prisma.returnRequest.update({ where: { id: BigInt(id) }, data: { resolved_at: new Date(Date.now() - ms) } })
  await refusedAt(7 * DAY + 60_000)
  assert.equal((await dispute(id, buyer, 'Too late')).status, 409)
  await refusedAt(DAY)
  assert.equal((await dispute(id, buyer, 'In time')).status, 200)
  assert.equal((await resolve(id, admin, { action: 'reject', note: 'No damage visible' })).status, 200)
  assert.equal((await dispute(id, buyer, 'Once more')).status, 409)
  assert.equal(await refundOf(order), null, 'nothing owed')
})

test('only admins list every return and every refund', async () => {
  for (const path of ['/returns', '/refunds']) {
    assert.equal((await req(path)).status, 401)
    assert.equal((await req(path, { token: buyer })).status, 403)
    assert.equal((await req(path, { token: seller })).status, 403)
  }
})

test('an approved return owes the buyer what they paid, online or cash', async () => {
  for (const [method, paid] of [['vnpay', true], ['cod', false]]) {
    const order = await delivered(method, paid)
    const id = (await ask(order)).json.data.id
    const both = await Promise.all([resolve(id, seller, { action: 'approve' }), resolve(id, seller, { action: 'approve' })])
    assert.deepEqual(both.map(r => r.status === 200).sort(), [false, true], 'one approval wins')
    const refund = await refundOf(order)
    assert.equal(Number(refund.amount), Number(order.total_amount), method)
    assert.equal(refund.status, 'pending')
  }
})

test('cancelling a paid order owes a refund; an unpaid one does not', async () => {
  const cancel = order => req(`/orders/${order.id}/cancel`, { method: 'PATCH', token: buyer, body: {} })
  const unpaid = await place('vnpay')
  assert.equal((await cancel(unpaid)).status, 200)
  assert.equal(await refundOf(unpaid), null)

  const paid = await place('vnpay')
  await pay(paid)
  assert.equal((await cancel(paid)).status, 200)
  assert.equal(Number((await refundOf(paid)).amount), Number(paid.total_amount))
  assert.equal((await mine(paid)).refund.status, 'pending', 'the buyer sees it')
})

test('an admin closes a refund once, with the transfer reference', async () => {
  const order = await place('vnpay')
  await pay(order)
  await req(`/orders/${order.id}/cancel`, { method: 'PATCH', token: buyer, body: {} })
  const { id } = await refundOf(order)
  const close = (token, reference) => req(`/refunds/${id}/complete`, { method: 'PATCH', token, body: { reference } })

  const pending = (await req('/refunds?status=pending&limit=100', { token: admin })).json.data.refunds
  const row = pending.find(r => String(r.id) === String(id))
  assert.equal(row.order.order_number, order.order_number)
  assert.equal(row.payment.provider, 'vnpay')

  assert.equal((await close(buyer, 'FT1')).status, 403)
  assert.equal((await close(admin, ' ')).status, 400)
  const both = await Promise.all([close(admin, 'FT27001'), close(admin, 'FT27001')])
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409])

  const done = await refundOf(order)
  assert.equal(done.status, 'done')
  assert.equal(done.reference, 'FT27001')
  assert.ok(done.completed_by && done.completed_at)
  assert.equal((await mine(order)).refund.reference, 'FT27001')
  const inbox = (await req('/notifications?limit=10', { token: buyer })).json.data.notifications
  assert.ok(inbox.some(n => n.title === 'Refund sent' && n.message.includes(order.order_number)))
})

// Every dong the gateways collected is either covered by a live order or owed back
const ledgerGap = async groupId => {
  const where = { order_group_id: BigInt(groupId) }
  const sum = async (model, filter, field) =>
    Number((await model.aggregate({ where: { ...where, ...filter }, _sum: { [field]: true } }))._sum[field] ?? 0)
  const paid = await sum(prisma.payment, { status: 'paid' }, 'amount')
  const live = await sum(prisma.order, { status: { not: 'cancelled' } }, 'total_amount')
  const owed = await sum(prisma.refund, {}, 'amount')
  return Math.round((paid - live - owed) * 100) / 100
}
const pendingPayment = (groupId, amount, provider = 'vnpay') =>
  prisma.payment.create({ data: { order_group_id: BigInt(groupId), provider, amount, status: 'pending' } })

test('paying one checkout twice owes the second payment back', async () => {
  const order = await place('vnpay')
  const links = [
    await pendingPayment(order.order_group_id, order.total_amount, 'momo'),
    await pendingPayment(order.order_group_id, order.total_amount, 'vnpay')
  ]
  for (const link of links) await settleGatewayPayment(link, { isPaid: true })
  assert.equal(await ledgerGap(order.order_group_id), 0)
  const [refund] = await prisma.refund.findMany({ where: { order_group_id: BigInt(order.order_group_id) } })
  assert.equal(refund.reason, 'late_payment')
  assert.equal(Number(refund.amount), Number(order.total_amount))
})

test('money that arrives while the order is being cancelled is always owed back', async () => {
  for (let i = 0; i < 15; i++) {
    const order = await place('vnpay')
    const link = await pendingPayment(order.order_group_id, order.total_amount)
    const cancel = () => transitionOrderStatus({ orderId: order.id, status: 'cancelled', notifyBuyer: false })
    const [cancelled] = await Promise.all([
      cancel(),
      new Promise(r => setTimeout(r, i * 2)).then(() => settleGatewayPayment(link, { isPaid: true }))
    ])
    assert.equal(cancelled.ok, true, JSON.stringify(cancelled.message))
    assert.equal(await ledgerGap(order.order_group_id), 0, `round ${i}`)
  }
})
