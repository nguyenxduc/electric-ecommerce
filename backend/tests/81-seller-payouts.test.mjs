// Seller payouts: only money nobody can claim back is paid out, and only once.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { req, login, ACCOUNTS } from './helpers.mjs'
import { prisma } from '../lib/db.js'

const admin = await login(ACCOUNTS.admin)
const buyer = await prisma.user.findUnique({ where: { email: ACCOUNTS.buyer } })
const RUN = Date.now()
const DAY = 86_400_000
const BANK = { bank_bin: '970416', bank_account_no: '00112233', bank_account_name: 'TEST SELLER' }
after(() => prisma.$disconnect())

let n = 0
const newShop = async (status = 'active') => {
  const key = `payout-${RUN}-${++n}`
  const owner = await prisma.user.create({
    data: { name: key, email: `${key}@example.com`, password_digest: buyer.password_digest, email_verified: true, role: 'seller' }
  })
  const shop = await prisma.shop.create({ data: { owner_id: owner.id, name: key, slug: key, status } })
  return { shop, token: await login(owner.email) }
}
/** A delivered order: the shop nets total + voucher share - fee - tax. */
const sale = async (shop, { daysAgo = 20, total = 100, voucher = 0, fee = 5, tax = 0, status = 'delivered', request, shipment } = {}) => {
  const number = `PO${RUN}${++n}`
  const group = await prisma.orderGroup.create({ data: { user_id: buyer.id, group_number: number, payment_method: 'cod', subtotal_amount: total, total_amount: total } })
  const order = await prisma.order.create({
    data: {
      user_id: buyer.id, shop_id: shop.id, order_group_id: group.id, order_number: number, total_amount: total, platform_discount: voucher,
      platform_fee: fee, status, payment_method: 'cod', delivered_at: new Date(Date.now() - daysAgo * DAY)
    }
  })
  if (tax) {
    await prisma.taxWithholding.create({
      data: { order_id: order.id, shop_id: shop.id, period: '2026-12', base_amount: total, vat_rate: 0.01, vat_amount: tax, pit_rate: 0, pit_amount: 0 }
    })
  }
  if (shipment) {
    const { settled, report, cod_amount_vnd } = shipment
    const settlement = settled && await prisma.codSettlement.create({
      data: { carrier: 'mock', expected_amount_vnd: cod_amount_vnd, received_amount_vnd: cod_amount_vnd, difference_vnd: 0 }
    })
    const { id } = await prisma.shipment.create({
      data: { order_id: order.id, carrier: 'mock', tracking_code: number, status: 'delivered', cod_amount_vnd, cod_settlement_id: settlement?.id }
    })
    if (report) {
      await prisma.fraudFlag.create({
        data: { type: 'SHIPPER_SUSPECT', subject: 'shipment', subject_id: id, reasons: ['OTHER', 'BUYER_NOT_RECEIVED'], status: report }
      })
    }
  }
  if (request) {
    await prisma.returnRequest.create({ data: { order_id: order.id, user_id: buyer.id, shop_id: shop.id, reason: 'x', ...request } })
  }
  return order
}
const mine = async token => (await req('/payouts/mine', { token })).json.data
const ask = (token, body = BANK) => req('/payouts/mine', { method: 'POST', token, body })
const close = (id, action, body, token = admin) => req(`/payouts/${id}/${action}`, { method: 'PATCH', token, body })

test('the balance counts net income whose return and dispute windows are over', async () => {
  const { shop, token } = await newShop()
  const ago = d => new Date(Date.now() - d * DAY)
  await sale(shop, { total: 90, voucher: 10, fee: 5, tax: 2 }) // 93
  await sale(shop, { request: { status: 'rejected', resolved_at: ago(9) } }) // 95, too late to dispute
  await sale(shop, { request: { status: 'rejected', disputed_at: ago(9), resolved_at: ago(1) } }) // 95, the marketplace decided
  const held = [
    { daysAgo: 15 },
    { request: { status: 'pending' } },
    { request: { status: 'disputed', disputed_at: ago(1), resolved_at: ago(2) } },
    { request: { status: 'rejected', resolved_at: ago(6) } }
  ]
  for (const h of held) await sale(shop, h)
  await sale(shop, { status: 'returned', request: { status: 'approved', resolved_at: ago(3) } })
  await sale(shop, { status: 'shipped' })

  const { balance } = await mine(token)
  assert.deepEqual(balance, { available: 283, on_hold: 95 * held.length, requested: 0, paid: 0 })
})

test('cash still with the carrier and parcels reported missing stay on hold', async () => {
  const { shop, token } = await newShop()
  await sale(shop, { shipment: { cod_amount_vnd: 2500000, settled: true } })
  await sale(shop, { shipment: { cod_amount_vnd: 0 } }) // prepaid
  await sale(shop, { shipment: { cod_amount_vnd: 0, report: 'dismissed' } })
  await sale(shop, { shipment: { cod_amount_vnd: 2500000 } })
  await sale(shop, { shipment: { cod_amount_vnd: 0, report: 'open' } })
  const { balance } = await mine(token)
  assert.deepEqual([balance.available, balance.on_hold], [285, 190])
})

test('a withdrawal takes the whole balance once, even when asked for twice at the same time', async () => {
  const { shop, token } = await newShop()
  assert.equal((await ask(token)).status, 409, 'nothing to withdraw')
  await sale(shop)
  const answers = await Promise.all([ask(token), ask(token), ask(token)])
  assert.deepEqual(answers.map(r => r.status).sort(), [201, 409, 409])
  const created = answers.find(r => r.status === 201).json.data
  assert.equal(Number(created.amount), 95)
  let state = await mine(token)
  assert.deepEqual(state.balance, { available: 0, on_hold: 0, requested: 95, paid: 0 })
  assert.equal(state.last_bank.bank_account_no, BANK.bank_account_no)

  const row = (await req('/payouts?status=pending&limit=100', { token: admin })).json.data.payouts.find(p => p.id === created.id)
  assert.equal(row.shop.name, shop.name)
  assert.equal((await close(created.id, 'complete', { reference: ' ' })).status, 400)
  const both = await Promise.all([close(created.id, 'complete', { reference: 'FT1' }), close(created.id, 'reject', { note: 'no' })])
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409], 'paid or refused, never both')
})

test('a paid withdrawal stays spent; a refused one gives the money back', async () => {
  const { shop, token } = await newShop()
  await sale(shop)
  const first = (await ask(token)).json.data
  assert.equal((await close(first.id, 'reject', {})).status, 400, 'a refusal needs a reason')
  assert.equal((await close(first.id, 'reject', { note: 'Wrong account name' })).status, 200)
  assert.equal((await mine(token)).balance.available, 95)

  const second = (await ask(token)).json.data
  assert.equal((await close(second.id, 'complete', { reference: 'FT2' })).status, 200)
  await sale(shop, { total: 50 })
  const state = await mine(token)
  assert.deepEqual(state.balance, { available: 45, on_hold: 0, requested: 0, paid: 95 })
  assert.deepEqual(state.payouts.map(p => p.status), ['paid', 'rejected'])
  const note = await prisma.notification.findFirst({ where: { user_id: shop.owner_id, title: 'Withdrawal sent' } })
  assert.match(note.message, /FT2/)
})

test('who may do what', async () => {
  const { shop, token } = await newShop('suspended')
  await sale(shop)
  assert.equal((await ask(token)).status, 403, 'a suspended shop cannot withdraw')
  const buyerToken = await login(ACCOUNTS.buyer)
  assert.equal((await req('/payouts/mine')).status, 401)
  assert.equal((await req('/payouts/mine', { token: buyerToken })).status, 403)
  assert.equal((await req('/payouts/mine', { token: admin })).status, 400)
  assert.equal((await req('/payouts', { token })).status, 403)

  const active = await newShop()
  await sale(active.shop)
  assert.equal((await ask(active.token, { ...BANK, bank_account_no: 'DROP' })).status, 400)
  const { id } = (await ask(active.token)).json.data
  assert.equal((await close(id, 'complete', { reference: 'mine' }, active.token)).status, 403)
  assert.equal((await mine(token)).payouts.length, 0, 'another shop never sees it')
})
