// Refunds and payouts by bank transfer: the VietQR code, and payOS orders that never pay twice.
// payOS is faked in this process, so nothing leaves the machine.
import test, { after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { req, login, ACCOUNTS } from './helpers.mjs'
import { prisma } from '../lib/db.js'
import { vietqrPayload } from '../lib/vietqr.js'
import { payosSignature } from '../lib/payos.js'
import { sendBankTransfer, syncBankTransfers } from '../services/bankTransfer.service.js'
import { completeRefund, listRefunds, reopenRefund, setRefundBankAccount } from '../services/refund.service.js'
import { resolvePayout } from '../services/payout.service.js'

const KEY = 'payos-test-checksum'
Object.assign(process.env, { PAYOS_PAYOUT_CLIENT_ID: 'client', PAYOS_PAYOUT_API_KEY: 'api', PAYOS_PAYOUT_CHECKSUM_KEY: KEY })

const buyer = await prisma.user.findUnique({ where: { email: ACCOUNTS.buyer } })
const adminUser = await prisma.user.findUnique({ where: { email: ACCOUNTS.admin } })
const shop = await prisma.shop.findUnique({ where: { slug: 'tech-world' } })
const adminId = adminUser.id.toString()
const BANK = { bank_bin: '970416', bank_name: 'ACB', bank_account_no: '0011223344', bank_account_name: 'JANE SMITH' }
const realFetch = globalThis.fetch

// A payOS that keeps its orders. `orders` maps our id to a transaction state.
let orders, posts, onPost, onGet
const json = (body, status = 200) => ({ status, json: async () => body })
const view = id => ({
  id: `payout_${id}`, referenceId: id, approvalState: 'PROCESSING',
  transactions: [{ state: orders.get(id).state, reference: orders.get(id).reference ?? null, errorMessage: orders.get(id).error ?? null }]
})
const accept = body => {
  orders.set(body.referenceId, { state: 'PROCESSING' })
  return json({ code: '00', desc: 'success', data: view(body.referenceId) })
}
beforeEach(() => {
  orders = new Map()
  posts = []
  onPost = accept
  onGet = id => (orders.has(id) ? [view(id)] : [])
  globalThis.fetch = async (url, init) => {
    assert.ok(String(url).startsWith('https://api-merchant.payos.vn/v1/payouts'))
    if (init.method === 'POST') {
      const body = JSON.parse(init.body)
      posts.push({ body, headers: init.headers })
      return onPost(body)
    }
    return json({ code: '00', desc: 'success', data: { payouts: onGet(new URL(url).searchParams.get('referenceId')) } })
  }
})
after(async () => {
  globalThis.fetch = realFetch
  // The other suites count the payouts of this shop
  await prisma.payout.deleteMany({ where: { shop_id: shop.id, bank_account_name: BANK.bank_account_name } })
  await prisma.$disconnect()
})

let n = 0
const newRefund = async (bank = BANK) => {
  const ref = `BT${Date.now()}${++n}`
  const group = await prisma.orderGroup.create({ data: { user_id: buyer.id, group_number: ref, payment_method: 'cod', subtotal_amount: 20, total_amount: 20 } })
  return prisma.refund.create({ data: { order_group_id: group.id, user_id: buyer.id, amount: 20, reason: 'returned', ...bank } })
}
const newPayout = () => prisma.payout.create({ data: { shop_id: shop.id, amount: 95, ...BANK } })
const send = (kind, row) => sendBankTransfer({ kind, id: row.id, adminId })
const fresh = (kind, row) => prisma[kind].findUnique({ where: { id: row.id } })
const age = (kind, row, ms) => prisma.$executeRawUnsafe(`UPDATE ${kind}s SET updated_at = $1 WHERE id = $2`, new Date(Date.now() - ms), row.id)

test('VietQR: the payload a banking app reads, checksum included', () => {
  // Same text as the code of https://img.vietqr.io for this account, amount and message
  const qr = vietqrPayload({ bin: '970416', accountNo: '0011223344', amountVnd: 500000, content: 'NGX REFUND 7' })
  assert.equal(qr,
    '000201010212' + '38540010A000000727' + '0124' + '0006970416' + '01100011223344' + '0208QRIBFTTA' +
    '5303704' + '5406500000' + '5802VN' + '62160812NGX REFUND 7' + '63041908')
})

test('payOS signature matches the example in its documentation', () => {
  const txn = i => ({
    id: ['batch_txn_fdb348c0570a4cb99009da22f9504898', 'batch_txn_d94d371c079f4fc0ab7154e1576629d8', 'batch_txn_71eb922201f3442d93ec5a3c77347e9f'][i],
    referenceId: `payout_1753061728877_${i}`, amount: 2000, description: 'batch payout', toBin: '970422', toAccountNumber: '0123456789',
    toAccountName: 'NGUYEN VAN A', reference: `10326984${5 + i}`, transactionDatetime: `2025-07-21T08:35:4${[0, 4, 7][i]}+07:00`,
    errorMessage: null, errorCode: null, state: 'SUCCEEDED'
  })
  const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v
  const data = {
    payouts: [{
      id: 'batch_8f9520b9341144f38b9f5fbfa317db8e', referenceId: 'payout_1753061728877', transactions: [0, 1, 2].map(txn),
      category: ['salary'], approvalState: 'COMPLETED', createdAt: '2025-07-21T08:35:34+07:00'
    }],
    pagination: { limit: 10, offset: 0, total: 1, count: 1, hasMore: false }
  }
  assert.equal(payosSignature(sorted(data), '6e91f59952acc8918c49c4a8e380136d66d1fbbf3375926840a8a7e434d4b325'),
    '34d500c4e17feaad8fab528ac3ae089353e276ca9fb4c6654c06ffdfbd88cc5d')
})

test('a transfer is ordered once and closed when the money has arrived', async () => {
  for (const [kind, closed, amount, title] of [['refund', 'done', 500000, 'Refund sent'], ['payout', 'paid', 2375000, 'Withdrawal sent']]) {
    posts = []
    const row = kind === 'refund' ? await newRefund() : await newPayout()
    const both = await Promise.allSettled([send(kind, row), send(kind, row)])
    assert.deepEqual(both.map(r => r.status).sort(), ['fulfilled', 'rejected'], 'two admins at once')
    assert.equal(posts.length, 1)
    const [{ body, headers }] = posts
    assert.deepEqual([body.amount, body.toBin, body.toAccountNumber], [amount, '970416', '0011223344'])
    assert.equal(headers['x-signature'], payosSignature(body, KEY))
    assert.equal(headers['x-idempotency-key'], body.referenceId)
    assert.equal((await fresh(kind, row)).status, 'processing')

    await syncBankTransfers()
    assert.equal((await fresh(kind, row)).status, 'processing', 'still on its way')
    orders.set(body.referenceId, { state: 'SUCCEEDED', reference: `FT${row.id}` })
    await syncBankTransfers()
    const after = await fresh(kind, row)
    assert.deepEqual([after.status, after.reference, after.completed_by], [closed, `FT${row.id}`, adminUser.id])
    const userId = kind === 'refund' ? buyer.id : shop.owner_id
    assert.ok(await prisma.notification.findFirst({ where: { user_id: userId, title, message: { contains: `FT${row.id}` } } }))
  }
})

test('a clear no, or a transfer that bounced, can be sent again with a new id', async () => {
  const row = await newPayout()
  onPost = () => json({ code: '231', desc: 'Not enough balance' })
  assert.match((await send('payout', row)).message, /Not enough balance/)
  await syncBankTransfers()
  let now = await fresh('payout', row)
  assert.equal(now.status, 'processing', 'its "no" is checked before anyone may try again')
  await age('payout', row, 121_000)
  await syncBankTransfers()
  now = await fresh('payout', row)
  assert.deepEqual([now.status, now.gateway_request_id], ['pending', null])
  assert.match(now.gateway_error, /Not enough balance/)

  onPost = accept
  await send('payout', row)
  const id = posts[1].body.referenceId
  assert.notEqual(id, posts[0].body.referenceId)
  orders.set(id, { state: 'FAILED', error: 'Account not found' })
  await syncBankTransfers()
  now = await fresh('payout', row)
  assert.deepEqual([now.status, now.gateway_request_id], ['pending', null])
  assert.match(now.gateway_error, /Account not found/)
  assert.ok(await prisma.notification.findFirst({ where: { user_id: adminUser.id, title: 'Bank transfer failed', message: { contains: `payout ${row.id} ` } } }))
})

test('no answer: nobody can send it again until payOS says it has no such order', async () => {
  const row = await newRefund()
  onPost = () => { throw new DOMException('timeout', 'TimeoutError') }
  assert.equal((await send('refund', row)).outcome, 'unknown')
  await assert.rejects(send('refund', row), /already being sent/)
  await age('refund', row, 9 * 60_000)
  await assert.rejects(reopenRefund(row.id), /Only a refund/, 'a person must not guess')
  await syncBankTransfers()
  assert.equal((await fresh('refund', row)).status, 'processing', 'it may still arrive')

  await age('refund', row, 11 * 60_000)
  await syncBankTransfers()
  assert.equal((await fresh('refund', row)).status, 'pending')
  const other = { ...BANK, bank_account_no: '999999999' }
  await assert.rejects(setRefundBankAccount({ id: row.id, userId: buyer.id, bank: other }), /No refund is waiting/)
  onPost = accept
  await send('refund', row)
  assert.equal(posts[1].body.referenceId, posts[0].body.referenceId, 'same id, so payOS would refuse a second one')

  // Lost again, but this time the first order did arrive in the end
  await age('refund', row, 11 * 60_000)
  const id = posts[0].body.referenceId
  orders.delete(id)
  await syncBankTransfers()
  orders.set(id, { state: 'SUCCEEDED', reference: 'FT-LATE' })
  assert.equal((await send('refund', row)).outcome, 'done')
  assert.equal(posts.length, 2, 'nothing new was ordered')
})

test('payOS said no because it already has the order: the order decides', async () => {
  const row = await newRefund()
  onPost = body => {
    orders.set(body.referenceId, { state: 'SUCCEEDED', reference: 'FT-FIRST' })
    return json({ code: '409', desc: 'Idempotency key exists' }, 409)
  }
  await send('refund', row)
  await syncBankTransfers()
  assert.equal((await fresh('refund', row)).reference, 'FT-FIRST')
})

test('an answer without our order proves nothing when it lists others', async () => {
  const row = await newRefund()
  onPost = () => json({ code: '500', desc: 'Internal server error' }, 500)
  await send('refund', row)
  await age('refund', row, 11 * 60_000)
  orders.set('BTR0', { state: 'SUCCEEDED', reference: 'FT-OTHER' })
  onGet = () => [view('BTR0')]
  await syncBankTransfers()
  assert.equal((await fresh('refund', row)).status, 'processing')
})

test('nobody closes, refuses or pays by hand what payOS is sending', async () => {
  const row = await newPayout()
  onPost = () => json({ code: '500', desc: 'Internal server error' }, 500)
  assert.equal((await send('payout', row)).outcome, 'unknown')
  const refund = await newRefund()
  await send('refund', refund)
  await age('payout', row, 9 * 60_000)
  await age('refund', refund, 9 * 60_000)
  await assert.rejects(resolvePayout({ id: row.id, adminId, note: 'no' }), /being sent/)
  await assert.rejects(resolvePayout({ id: row.id, adminId, reference: 'FT' }), /being sent/)
  assert.equal(await completeRefund({ id: refund.id, adminId, reference: 'FT' }), null)
})

test('a row without a bank from the list gets no code and no transfer', async () => {
  const old = await newRefund({ ...BANK, bank_bin: null })
  await assert.rejects(send('refund', old), /no bank account/)
  assert.equal(posts.length, 0)
  const withBank = await newRefund()
  const { refunds, can_transfer } = await listRefunds({ status: 'pending', limit: 100 })
  assert.equal(can_transfer, true)
  const find = r => refunds.find(x => x.id === r.id)
  assert.equal(find(old).transfer, null)
  assert.equal(find(withBank).transfer.amount_vnd, 500000)
  assert.ok(find(withBank).transfer.qr.includes(`NGX REFUND ${withBank.id}`))
})

test('only an admin may order a transfer, and only when payOS is set up', async () => {
  globalThis.fetch = realFetch
  const refund = await newRefund()
  const payout = await newPayout()
  const seller = await login(ACCOUNTS.seller1)
  for (const path of [`/refunds/${refund.id}/transfer`, `/payouts/${payout.id}/transfer`]) {
    assert.equal((await req(path, { method: 'POST' })).status, 401)
    assert.equal((await req(path, { method: 'POST', token: seller })).status, 403)
  }
  const mine = (await req('/payouts/mine', { token: seller })).json.data.payouts
  assert.ok(mine.length && mine.every(p => !('gateway_error' in p) && !('gateway_request_id' in p)))
  const banks = (await req('/payments/banks')).json.data
  assert.ok(banks.length > 40 && banks.every(b => /^\d{6}$/.test(b.bin) && b.name))

  const saved = process.env.PAYOS_PAYOUT_API_KEY
  delete process.env.PAYOS_PAYOUT_API_KEY
  await assert.rejects(send('refund', refund), /not configured/)
  process.env.PAYOS_PAYOUT_API_KEY = saved
  assert.equal((await fresh('refund', refund)).status, 'pending')
})
