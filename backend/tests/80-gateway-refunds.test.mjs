// Refunds through MoMo and VNPay: money goes out at most once, whatever the gateway answers.
// The gateways are faked in this process, so nothing leaves the machine.
import test, { after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { req, login, ACCOUNTS } from './helpers.mjs'
import { prisma } from '../lib/db.js'
import { completeRefund, refundThroughGateway, reopenRefund } from '../services/refund.service.js'

const SECRET = 'gateway-test-secret'
Object.assign(process.env, {
  MOMO_PARTNER_CODE: 'TESTMOMO', MOMO_ACCESS_KEY: 'access', MOMO_SECRET_KEY: SECRET,
  MOMO_ENDPOINT: 'https://momo.test:8443/v2/gateway/api/create',
  VNP_TMN_CODE: 'TESTTMN', VNP_HASH_SECRET: SECRET, VNP_HOST: 'https://vnpay.test'
})
const hmac = (alg, raw) => crypto.createHmac(alg, SECRET).update(raw).digest('hex')

const buyer = await prisma.user.findUnique({ where: { email: ACCOUNTS.buyer } })
const adminUser = await prisma.user.findUnique({ where: { email: ACCOUNTS.admin } })
const shop = await prisma.shop.findUnique({ where: { slug: 'tech-world' } })
const adminId = adminUser.id.toString()
const realFetch = globalThis.fetch
let calls = []
const gateway = reply => {
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push({ url: String(url), body })
    return { json: async () => reply(body) }
  }
}
// The HTTP helpers need the real one
const http = (...args) => {
  globalThis.fetch = realFetch
  return req(...args)
}
beforeEach(() => { calls = [] })
after(async () => {
  globalThis.fetch = realFetch
  await prisma.$disconnect()
})

let n = 0
/** A refund of `amount` USD owed for a checkout of `paid` USD (25,000 VND each). */
const owed = async ({ provider = 'momo', paid = 20, amount = paid } = {}) => {
  const ref = `RT${Date.now()}${++n}`
  const group = await prisma.orderGroup.create({ data: { user_id: buyer.id, group_number: ref, payment_method: provider, subtotal_amount: paid, total_amount: paid } })
  const order = await prisma.order.create({
    data: { user_id: buyer.id, shop_id: shop.id, order_group_id: group.id, order_number: ref, total_amount: amount, status: 'cancelled', payment_method: provider }
  })
  const payment = provider === 'cod' ? null : await prisma.payment.create({
    data: {
      order_group_id: group.id, provider, amount: paid, amount_vnd: paid * 25000, status: 'paid', paid_at: new Date(),
      ...(provider === 'momo'
        ? { momo_trans_id: '4014083433' }
        : { txn_ref: ref, pay_url: 'https://vnpay.test/pay?vnp_CreateDate=20270101101112', raw_response: { vnp_TransactionNo: '14422574' } })
    }
  })
  return prisma.refund.create({
    data: { order_group_id: group.id, order_id: order.id, payment_id: payment?.id, user_id: buyer.id, amount, reason: 'cancelled' }
  })
}
const send = refund => refundThroughGateway({ id: refund.id, adminId })
const fresh = refund => prisma.refund.findUnique({ where: { id: refund.id } })
const age = (refund, ms) => prisma.$executeRaw`UPDATE refunds SET updated_at = ${new Date(Date.now() - ms)} WHERE id = ${refund.id}`

test('MoMo: a signed request for the paid amount; success closes the refund and tells the buyer', async () => {
  const refund = await owed()
  gateway(() => ({ resultCode: 0, message: 'Successful.', transId: 777001 }))
  assert.equal((await send(refund)).outcome, 'done')

  const [{ url, body }] = calls
  assert.equal(url, 'https://momo.test:8443/v2/gateway/api/refund')
  assert.equal(body.amount, 500000)
  assert.equal(body.transId, 4014083433)
  assert.equal(body.signature, hmac('sha256',
    `accessKey=access&amount=500000&description=${body.description}&orderId=${body.orderId}&partnerCode=TESTMOMO&requestId=${body.requestId}&transId=4014083433`))
  const row = await fresh(refund)
  assert.equal(row.status, 'done')
  assert.equal(row.reference, '777001')
  assert.equal(row.completed_by, adminUser.id)
  assert.ok(await prisma.notification.findFirst({ where: { user_id: buyer.id, title: 'Refund sent', message: { contains: '777001' } } }))
})

test('two admins at once send the money once', async () => {
  const refund = await owed()
  gateway(() => ({ resultCode: 0, transId: 777002 }))
  const both = await Promise.allSettled([send(refund), send(refund)])
  assert.deepEqual(both.map(r => r.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(calls.length, 1)
  await assert.rejects(send(refund), /already/)
  assert.equal(calls.length, 1, 'a closed refund is never sent again')
})

test('a clear no, or a gateway that was never reached, puts the refund back on the list', async () => {
  const refund = await owed()
  gateway(() => ({ resultCode: 1088, message: 'Not eligible' }))
  assert.equal((await send(refund)).outcome, 'refused')
  let row = await fresh(refund)
  assert.equal(row.status, 'pending')
  assert.match(row.gateway_error, /1088/)

  globalThis.fetch = async () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }) }
  assert.equal((await send(refund)).outcome, 'refused')
  row = await fresh(refund)
  assert.equal(row.status, 'pending')
  assert.match(row.gateway_error, /Nothing was sent/)
})

test('no clear answer: the refund is locked until an admin has looked in the portal', async () => {
  const replies = [
    () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') },
    async () => ({ json: async () => { throw new SyntaxError('Unexpected token <') } }),
    // May mean "already refunded"
    async () => ({ json: async () => ({ resultCode: 1081, message: 'Refund rejected' }) }),
    async () => ({ json: async () => ({ resultCode: 7002, message: 'Being processed' }) }),
    async () => ({ json: async () => ({}) })
  ]
  for (const reply of replies) {
    const refund = await owed()
    globalThis.fetch = async () => reply()
    assert.equal((await send(refund)).outcome, 'unknown')
    assert.equal((await fresh(refund)).status, 'processing')
    await assert.rejects(send(refund), /already/)
    await assert.rejects(reopenRefund(refund.id), /2 minutes/)
    assert.equal(await completeRefund({ id: refund.id, reference: 'FT', adminId }), null, 'not while the request may still run')

    await age(refund, 121_000)
    await reopenRefund(refund.id)
    assert.equal((await fresh(refund)).status, 'pending')
  }
  const refund = await owed()
  globalThis.fetch = async () => replies[0]()
  await send(refund)
  await age(refund, 121_000)
  assert.equal((await completeRefund({ id: refund.id, reference: 'seen in portal', adminId })).status, 'done')
})

// The fields VNPay signs in its answer, in its order
const vnpaySign = a => hmac('sha512', [a.vnp_ResponseId, a.vnp_Command, a.vnp_ResponseCode, a.vnp_Message, a.vnp_TmnCode, a.vnp_TxnRef,
  a.vnp_Amount, a.vnp_BankCode, a.vnp_PayDate, a.vnp_TransactionNo, a.vnp_TransactionType, a.vnp_TransactionStatus, a.vnp_OrderInfo].join('|'))
const vnpayAnswer = (b, over = {}) => {
  const a = {
    vnp_ResponseId: 'r1', vnp_Command: 'refund', vnp_ResponseCode: '00', vnp_Message: 'Success', vnp_TmnCode: b.vnp_TmnCode, vnp_TxnRef: b.vnp_TxnRef,
    vnp_Amount: b.vnp_Amount, vnp_BankCode: 'NCB', vnp_PayDate: '20270102', vnp_TransactionNo: '999001', vnp_TransactionType: b.vnp_TransactionType,
    vnp_TransactionStatus: '05', vnp_OrderInfo: b.vnp_OrderInfo, ...over
  }
  return { ...a, vnp_SecureHash: vnpaySign(a) }
}

test('VNPay: part of a checkout is a partial refund, signed both ways', async () => {
  const refund = await owed({ provider: 'vnpay', paid: 30, amount: 10 })
  gateway(b => vnpayAnswer(b))
  assert.equal((await send(refund)).outcome, 'done')
  const [{ url, body: b }] = calls
  assert.equal(url, 'https://vnpay.test/merchant_webapi/api/transaction')
  assert.equal(b.vnp_Amount, 250000 * 100)
  assert.equal(b.vnp_TransactionType, '03')
  assert.equal(b.vnp_TransactionDate, '20270101101112')
  assert.equal(b.vnp_SecureHash, hmac('sha512', [b.vnp_RequestId, '2.1.0', 'refund', 'TESTTMN', '03', b.vnp_TxnRef, b.vnp_Amount, '14422574',
    '20270101101112', b.vnp_CreateBy, b.vnp_CreateDate, b.vnp_IpAddr, b.vnp_OrderInfo].join('|')))
  assert.equal((await fresh(refund)).reference, '999001')
})

test('VNPay: a success with a wrong signature is not believed; a known refusal is', async () => {
  const forged = await owed({ provider: 'vnpay' })
  gateway(b => ({ ...vnpayAnswer(b), vnp_Amount: 1 }))
  assert.equal((await send(forged)).outcome, 'unknown')
  assert.equal((await fresh(forged)).status, 'processing')

  const refused = await owed({ provider: 'vnpay' })
  gateway(b => vnpayAnswer(b, { vnp_ResponseCode: '91', vnp_Message: 'Not found' }))
  assert.equal((await send(refused)).outcome, 'refused')

  // VNPay took the request but rejected the refund itself
  const rejected = await owed({ provider: 'vnpay' })
  gateway(b => vnpayAnswer(b, { vnp_TransactionStatus: '09' }))
  assert.equal((await send(rejected)).outcome, 'refused')
  assert.equal((await fresh(rejected)).status, 'pending')
  assert.equal(calls.find(c => c.body.vnp_TransactionType === '02').body.vnp_Amount, 500000 * 100, 'the whole payment is a full refund')
})

test('cash orders: no gateway, the buyer gives a bank account only the admin reads', async () => {
  const refund = await owed({ provider: 'cod' })
  await assert.rejects(send(refund), /not paid online/)

  const bank = { bank_name: ' Vietcombank ', bank_account_no: '0123 456-789', bank_account_name: 'JANE SMITH' }
  const put = (token, body) => http(`/refunds/${refund.id}/bank-account`, { method: 'PUT', token, body })
  const mine = await http('/auth/login', { method: 'POST', body: { email: ACCOUNTS.buyer, password: 'password123' } })
  const token = mine.json.data.accessToken
  assert.equal((await put(undefined, bank)).status, 401)
  assert.equal((await put(await login(ACCOUNTS.buyer2), bank)).status, 404, 'someone else')
  assert.equal((await put(token, { ...bank, bank_account_no: '12x' })).status, 400)
  assert.equal((await put(token, { ...bank, bank_name: { a: 1 } })).status, 400)
  assert.equal((await put(token, bank)).status, 200)
  const row = await fresh(refund)
  assert.equal(row.bank_account_no, '0123456789')
  assert.equal(row.bank_name, 'Vietcombank')

  const seen = await http(`/orders/${refund.order_id}`, { token: await login(ACCOUNTS.seller1) })
  assert.equal(seen.status, 200)
  assert.doesNotMatch(JSON.stringify(seen.json), /0123456789/, 'the shop never sees the account')

  const needsBank = async id =>
    (await http('/orders/user/orders', { token })).json.find(o => o.refund && String(o.refund.id) === String(id)).refund.needs_bank
  assert.equal(await needsBank(refund.id), true)
  const online = await owed()
  assert.equal(await needsBank(online.id), false, 'the gateway sends it')
  gateway(() => ({ resultCode: 1088, message: 'Not eligible' }))
  await send(online)
  assert.equal(await needsBank(online.id), true, 'the gateway refused, so a transfer is needed')

  await completeRefund({ id: refund.id, reference: 'FT1', adminId })
  assert.equal((await put(token, bank)).status, 404, 'too late once sent')
})

test('only an admin sends, reopens or lists refunds', async () => {
  const refund = await owed()
  for (const email of [ACCOUNTS.buyer, ACCOUNTS.seller1]) {
    globalThis.fetch = realFetch
    const token = await login(email)
    assert.equal((await http(`/refunds/${refund.id}/gateway`, { method: 'POST', token })).status, 403)
    assert.equal((await http(`/refunds/${refund.id}/reopen`, { method: 'PATCH', token })).status, 403)
    assert.equal((await http('/refunds', { token })).status, 403)
  }
  assert.equal((await fresh(refund)).status, 'pending')
})
