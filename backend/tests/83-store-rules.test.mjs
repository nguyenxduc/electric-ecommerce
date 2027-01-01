// Rules a buyer or a shop runs into every day: who may still sign in, when points arrive, what
// happens to an order nobody confirms, which payment methods are offered, and order mail.
import 'dotenv/config'
import net from 'node:net'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { ACCOUNTS, firstProductOf, login, loyaltyPointsOf, req } from './helpers.mjs'
import { prisma } from '../lib/db.js'
import { emailBuyer } from '../lib/mailer.js'
import { cancelUnconfirmedOrders } from '../jobs/expireUnpaidOrders.js'

const DAY = 86_400_000
const template = await prisma.user.findUnique({ where: { email: ACCOUNTS.buyer } })
const [admin, buyer, seller2] = [await login(ACCOUNTS.admin), await login(ACCOUNTS.buyer), await login(ACCOUNTS.seller2)]
const product = await firstProductOf('gadget-hub')

const setSetting = async (key, value) => {
  const res = await req('/settings', { method: 'POST', token: admin, body: { key, value, category: 'general', data_type: typeof value } })
  assert.ok(res.status < 300, JSON.stringify(res.json))
}
after(async () => {
  await prisma.setting.deleteMany({ where: { key: 'order_confirm_timeout_days' } })
  await prisma.$disconnect()
})

const order = (payment_method, quantity = 1) =>
  req('/orders', {
    method: 'POST',
    token: buyer,
    body: {
      items: [{ product_id: product.id, quantity, color: product.available_colors?.[0] || null }],
      shipping_address: { name: 'Jane', phone: '0912345678', address: 'Demo St' },
      payment_method
    }
  })
const placeCod = async quantity => {
  const res = await order('cod', quantity)
  assert.equal(res.status, 201, JSON.stringify(res.json).slice(0, 200))
  return BigInt(res.json.orders[0].id)
}
const statusOf = async id => (await prisma.order.findUnique({ where: { id } })).status

test('the token of a deleted account stops working', async () => {
  const email = `deleted-${Date.now()}@example.com`
  const user = await prisma.user.create({ data: { name: 'Gone', email, password_digest: template.password_digest, email_verified: true } })
  const token = await login(email)
  assert.equal((await req('/orders/user/orders', { token })).status, 200)
  await prisma.user.update({ where: { id: user.id }, data: { deleted_at: new Date() } })
  assert.equal((await req('/orders/user/orders', { token })).status, 401)
})

test('a private setting is only readable by an admin', async () => {
  await setSetting('order_confirm_timeout_days', 3)
  const read = token => req('/settings/order_confirm_timeout_days', { token })
  assert.equal((await read()).status, 404)
  assert.equal((await read(buyer)).status, 404)
  assert.equal((await read(admin)).json?.parsedValue, 3)
})

test('points arrive once, when the order is delivered, and leave with a return', async () => {
  // Enough goods for at least one point
  const quantity = Math.max(1, Math.ceil(100 / Number(product.final_price ?? product.price)))
  const before = await loyaltyPointsOf(buyer)
  const id = await placeCod(quantity)
  assert.equal(await loyaltyPointsOf(buyer), before, 'nothing at checkout')
  const delivered = await req(`/orders/${id}/update_status`, { method: 'PATCH', token: admin, body: { status: 'delivered' } })
  assert.equal(delivered.status, 200, JSON.stringify(delivered.json))
  assert.ok((await loyaltyPointsOf(buyer)) > before)
  assert.equal(await prisma.loyaltyPointTransaction.count({ where: { order_id: id, type: 'EARN' } }), 1)

  const asked = await req('/returns', { method: 'POST', token: buyer, body: { order_id: String(id), reason: 'Product arrived damaged' } })
  assert.equal(asked.status, 201, JSON.stringify(asked.json))
  const { id: returnId } = await prisma.returnRequest.findUnique({ where: { order_id: id } })
  const approved = await req(`/returns/${returnId}/resolve`, { method: 'PATCH', token: seller2, body: { action: 'approve' } })
  assert.equal(approved.status, 200, JSON.stringify(approved.json))
  assert.equal(await loyaltyPointsOf(buyer), before)

  // An order from before this rule already has its points
  const old = await placeCod(quantity)
  await prisma.loyaltyPointTransaction.create({ data: { user_id: template.id, order_id: old, points: 5, type: 'EARN', description: 'checkout' } })
  const points = await loyaltyPointsOf(buyer)
  await req(`/orders/${old}/update_status`, { method: 'PATCH', token: admin, body: { status: 'delivered' } })
  assert.equal(await statusOf(old), 'delivered')
  assert.equal(await loyaltyPointsOf(buyer), points)
})

test('a cash order the shop never confirms is cancelled, a fresh or confirmed one is not', async () => {
  const [ignored, fresh, confirmed] = [await placeCod(), await placeCod(), await placeCod()]
  await req(`/orders/${confirmed}/update_status`, { method: 'PATCH', token: seller2, body: { status: 'processing' } })
  await prisma.order.updateMany({ where: { id: { in: [ignored, confirmed] } }, data: { created_at: new Date(Date.now() - 3 * DAY - 60_000) } })

  await setSetting('order_confirm_timeout_days', 0)
  assert.equal(await cancelUnconfirmedOrders(), 0, '0 switches it off')
  await setSetting('order_confirm_timeout_days', 3)
  assert.ok((await cancelUnconfirmedOrders()) >= 1)
  assert.deepEqual([await statusOf(ignored), await statusOf(fresh), await statusOf(confirmed)], ['cancelled', 'pending', 'processing'])

  const { order_number } = await prisma.order.findUnique({ where: { id: ignored } })
  const note = await prisma.notification.findFirst({ where: { title: 'Order cancelled', message: { contains: order_number } } })
  assert.ok(note, 'the shop is told')
})

test('a payment method an admin switched off is neither offered nor accepted', async t => {
  t.after(() => setSetting('enable_momo', true))
  const offered = async () => (await req('/payments/methods')).json.data.methods
  assert.ok((await offered()).includes('momo'))
  await setSetting('enable_momo', false)
  const now = await offered()
  assert.ok(now.includes('cod') && !now.includes('momo'), now.join())
  const res = await order('momo')
  assert.equal(res.status, 400)
  assert.equal(res.json.code, 'PAYMENT_METHOD_UNAVAILABLE')
  await setSetting('enable_momo', true)
  assert.ok((await offered()).includes('momo'))
})

test('order mail escapes names and never goes to the sample accounts', async t => {
  const mails = []
  const smtp = net.createServer(socket => {
    let body = null
    socket.write('220 test\r\n')
    socket.on('data', chunk => {
      for (const line of String(chunk).split('\r\n')) {
        if (body !== null) {
          if (line === '.') { mails.push(body); body = null; socket.write('250 ok\r\n') } else body += `${line}\n`
        } else if (/^DATA/i.test(line)) { body = ''; socket.write('354 go\r\n') }
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n')
        else if (line) socket.write('250 ok\r\n')
      }
    })
  })
  await new Promise(r => smtp.listen(0, '127.0.0.1', r))
  t.after(() => smtp.close())
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_SECURE: 'false', MAIL_FROM: 'shop@shop.example' })
  delete process.env.SMTP_USER

  const mail = { subject: 'Order placed', lines: ['From <b>Shop</b>'], path: '/profile' }
  await emailBuyer({ ...mail, user: { name: 'Jane', email: 'jane@example.com' } })
  assert.equal(mails.length, 0)
  await emailBuyer({ ...mail, user: { name: '<img src=x>', email: 'buyer@mail-check.vn' } })
  assert.equal(mails.length, 1)
  const html = mails[0].replace(/=\n/g, '').replace(/=3D/g, '=')
  assert.match(html, /To: buyer@mail-check\.vn/)
  assert.ok(!html.includes('<img') && !html.includes('<b>'), html)

  smtp.close()
  process.env.SMTP_HOST = ''
  await emailBuyer({ ...mail, user: { name: 'Jane', email: 'buyer@mail-check.vn' } }) // not configured: no throw
  assert.equal(mails.length, 1)
})
