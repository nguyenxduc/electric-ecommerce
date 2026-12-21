// VNPay: tao link luu payment (ma giao dich + so tien VND), IPN va trang return
// kiem chu ky HMAC-SHA512, doi chieu so tien VND, chi ghi mot lan.
// Callback duoc ky tai cho bang VNP_HASH_SECRET cua backend (giong cach VNPay ky).
import 'dotenv/config'
import crypto from 'node:crypto'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { req, login, ACCOUNTS, firstProductOf } from './helpers.mjs'
import { prisma } from '../lib/db.js'

const SECRET = process.env.VNP_HASH_SECRET || ''
const TMN = process.env.VNP_TMN_CODE || ''
const skip = !(SECRET && TMN) && 'can VNP_TMN_CODE + VNP_HASH_SECRET trong backend/.env'

after(() => prisma.$disconnect())

const buyer = await login(ACCOUNTS.buyer)
const other = await login(ACCOUNTS.buyer2)
const p = await firstProductOf('gadget-hub')

// Cung thuat toan VNPay: sap xep khoa, urlencode (khoang trang -> +), HMAC-SHA512
const sign = params => {
  const data = Object.keys(params)
    .sort()
    .map(k => `${k}=${encodeURIComponent(params[k]).replace(/%20/g, '+')}`)
    .join('&')
  return crypto.createHmac('sha512', SECRET).update(Buffer.from(data, 'utf-8')).digest('hex')
}

const callbackQuery = (payment, over = {}) => {
  const params = {
    vnp_Amount: String(payment.amount_vnd * 100),
    vnp_BankCode: 'NCB',
    vnp_OrderInfo: 'Thanh toan don hang',
    vnp_PayDate: '20261221100000',
    vnp_ResponseCode: '00',
    vnp_TmnCode: TMN,
    vnp_TransactionNo: '14000001',
    vnp_TransactionStatus: '00',
    vnp_TxnRef: payment.txn_ref,
    ...over
  }
  return new URLSearchParams({ ...params, vnp_SecureHash: sign(params) }).toString()
}

const ipn = qs => req(`/payments/vnpay-ipn?${qs}`)
const ret = qs => req(`/payments/vnpay-return?${qs}`)

const placeVnpay = async () => {
  const res = await req('/orders', {
    method: 'POST',
    token: buyer,
    body: {
      items: [{ product_id: p.id, quantity: 1, color: p.available_colors?.[0] || null }],
      shipping_address: { name: 'Jane', phone: '0912345678', address: 'Demo St' },
      payment_method: 'vnpay'
    }
  })
  assert.equal(res.status, 201, JSON.stringify(res.json).slice(0, 200))
  const order = res.json.orders[0]
  return { orderId: order.id, groupId: String(order.order_group_id ?? res.json.order_group.id) }
}

const createLink = (groupId, token = buyer) =>
  req('/payments/vnpay', { method: 'POST', token, body: { order_group_id: groupId } })

const placeAndLink = async () => {
  const placed = await placeVnpay()
  const link = await createLink(placed.groupId)
  assert.equal(link.status, 200, JSON.stringify(link.json))
  const payment = await prisma.payment.findFirst({
    where: { order_group_id: BigInt(placed.groupId), provider: 'vnpay' },
    orderBy: { id: 'desc' }
  })
  return { ...placed, link: link.json, payment }
}

const orderStatus = async id => (await prisma.order.findUnique({ where: { id: BigInt(id) } })).status
const cancel = id => req(`/orders/${id}/cancel`, { method: 'PATCH', token: buyer, body: { reason: 'test' } })

test('tao link: luu payment pending voi ma giao dich va so tien VND khop URL', { skip }, async () => {
  const { orderId, link, payment } = await placeAndLink()
  try {
    assert.ok(payment, 'khong luu payment vnpay')
    assert.equal(payment.status, 'pending')
    assert.ok(payment.txn_ref)
    assert.ok(payment.amount_vnd > 0)
    const url = new URL(link.paymentUrl)
    assert.equal(url.searchParams.get('vnp_TxnRef'), payment.txn_ref)
    assert.equal(Number(url.searchParams.get('vnp_Amount')), payment.amount_vnd * 100)
  } finally {
    await cancel(orderId)
  }
})

test('tao link: checkout cua nguoi khac -> 403', { skip }, async () => {
  const { orderId, groupId } = await placeVnpay()
  try {
    assert.equal((await createLink(groupId, other)).status, 403)
  } finally {
    await cancel(orderId)
  }
})

test('IPN thieu hoac sai chu ky -> 97, khong doi gi', { skip }, async () => {
  const { orderId, payment } = await placeAndLink()
  try {
    const qs = new URLSearchParams(callbackQuery(payment))
    qs.set('vnp_SecureHash', 'deadbeef')
    assert.equal((await ipn(qs.toString())).json?.RspCode, '97')
    qs.delete('vnp_SecureHash')
    assert.equal((await ipn(qs.toString())).json?.RspCode, '97')
    // Sua ma ket qua sau khi ky: chu ky het hop le
    const tampered = new URLSearchParams(callbackQuery(payment, { vnp_ResponseCode: '24' }))
    tampered.set('vnp_ResponseCode', '00')
    assert.equal((await ipn(tampered.toString())).json?.RspCode, '97')
    assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, 'pending')
    assert.equal(await orderStatus(orderId), 'pending')
  } finally {
    await cancel(orderId)
  }
})

test('IPN ma giao dich khong ton tai -> 01', { skip }, async () => {
  const fake = { txn_ref: `NOPE${Date.now()}`, amount_vnd: 10000 }
  assert.equal((await ipn(callbackQuery(fake))).json?.RspCode, '01')
})

test('IPN ky dung nhung so tien lech -> 04, payment van pending', { skip }, async () => {
  const { orderId, payment } = await placeAndLink()
  try {
    const res = await ipn(callbackQuery(payment, { vnp_Amount: String((payment.amount_vnd - 1000) * 100) }))
    assert.equal(res.json?.RspCode, '04')
    assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, 'pending')
    assert.equal(await orderStatus(orderId), 'pending')
  } finally {
    await cancel(orderId)
  }
})

test('IPN thanh cong -> 00, payment paid, don sang processing; phat lai -> 02 khong ghi de', { skip }, async () => {
  const { orderId, payment } = await placeAndLink()
  const first = await ipn(callbackQuery(payment))
  assert.equal(first.json?.RspCode, '00', JSON.stringify(first.json))
  const paid = await prisma.payment.findUnique({ where: { id: payment.id } })
  assert.equal(paid.status, 'paid')
  assert.ok(paid.paid_at)
  assert.equal(await orderStatus(orderId), 'processing')

  const replay = await ipn(callbackQuery(payment, { vnp_TransactionNo: '14000002' }))
  assert.equal(replay.json?.RspCode, '02')
  const after = await prisma.payment.findUnique({ where: { id: payment.id } })
  assert.equal(after.paid_at.getTime(), paid.paid_at.getTime())

  // Da tra roi thi khong tao link lan hai
  const again = await createLink(String(payment.order_group_id))
  assert.equal(again.status, 400)
})

test('IPN khach huy giao dich (24) -> 00, payment failed, don van cho thanh toan', { skip }, async () => {
  const { orderId, payment } = await placeAndLink()
  try {
    const res = await ipn(callbackQuery(payment, { vnp_ResponseCode: '24', vnp_TransactionStatus: '02' }))
    assert.equal(res.json?.RspCode, '00')
    assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, 'failed')
    assert.equal(await orderStatus(orderId), 'pending')
  } finally {
    await cancel(orderId)
  }
})

test('return: chu ky dung thi xac nhan (dev khong co IPN), sai chu ky -> 400', { skip }, async () => {
  const { orderId, payment } = await placeAndLink()
  const bad = new URLSearchParams(callbackQuery(payment))
  bad.set('vnp_Amount', '100')
  assert.equal((await ret(bad.toString())).status, 400)
  assert.equal((await prisma.payment.findUnique({ where: { id: payment.id } })).status, 'pending')

  const ok = await ret(callbackQuery(payment))
  assert.equal(ok.status, 200, JSON.stringify(ok.json))
  assert.equal(ok.json?.data?.status, 'paid')
  assert.equal(await orderStatus(orderId), 'processing')
  // IPN toi sau return: da xac nhan roi
  assert.equal((await ipn(callbackQuery(payment))).json?.RspCode, '02')
})
