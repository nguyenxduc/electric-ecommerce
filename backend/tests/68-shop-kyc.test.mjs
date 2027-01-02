// Xac minh danh tinh chu shop (KYC): tu duyet khi Dat, tu choi khi Khong dat,
// giu cho admin khi Nghi ngo. Server test chay KYC_PROVIDER mac dinh (mock).
// Phan Shufti chay trong tien trinh test: goi thang service, gia lap fetch,
// khong goi Shufti that (goi mien phi chi 10 luot/thang).
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { req, login, ACCOUNTS } from './helpers.mjs'
import { prisma } from '../lib/db.js'
import {
  completeMockVerification,
  getKycMode,
  startMyVerification,
  getMyVerification,
  handleShuftiCallback
} from '../services/kyc/index.js'
import { privateImagesReady } from '../lib/cloudinary.js'
import { verifySignature, mapEvent } from '../services/kyc/providers/shufti.js'

const admin = await login(ACCOUNTS.admin)

// The tests below press "Verify identity" on the running server. With
// KYC_PROVIDER=shufti every press is a real Shufti request that uses up the
// trial quota, so run them only when the server is in mock mode. Asking for the
// mode of an active shop does not call the provider.
const modeRes = await req('/shops/me/verification', { token: await login(ACCOUNTS.seller1) })
assert.equal(modeRes.status, 200, JSON.stringify(modeRes.json))
const serverMode = modeRes.json.data.mode
const mockServer = {
  skip:
    serverMode !== 'mock' &&
    `server runs with KYC mode "${serverMode}": start it with KYC_PROVIDER=mock to run this test`
}

const RUN = `${Date.now()}`
const template = await prisma.user.findUnique({ where: { email: ACCOUNTS.applicant } })

// Tai khoan moi + don mo shop pending cho moi ca, khong dung chung voi test khac
let n = 0
const newApplicant = async () => {
  n += 1
  const email = `kyc-${RUN}-${n}@example.com`
  const user = await prisma.user.create({
    data: {
      name: `KYC ${n}`,
      email,
      password_digest: template.password_digest,
      email_verified: true,
      role: 'user'
    }
  })
  const token = await login(email)
  const applied = await req('/shops/apply', {
    method: 'POST',
    token,
    body: { name: `KYC Shop ${RUN} ${n}`, pickup_province: 'Ha Noi', pickup_address: '1 Trang Tien' }
  })
  assert.equal(applied.status, 201, JSON.stringify(applied.json))
  return { user, token, shopId: BigInt(applied.json.data.id) }
}

const start = token => req('/shops/me/verification', { method: 'POST', token })
const complete = (token, body) => req('/kyc/mock/complete', { method: 'POST', token, body })
const shopOf = id => prisma.shop.findUnique({ where: { id } })

after(async () => {
  await prisma.$disconnect()
})

test('che do KYC: mac dinh mock, tat gia lap tren production, thieu key Shufti thi off', () => {
  assert.equal(getKycMode({}), 'mock')
  assert.equal(getKycMode({ KYC_PROVIDER: 'off' }), 'off')
  assert.equal(getKycMode({ KYC_PROVIDER: 'mock', NODE_ENV: 'production' }), 'off')
  assert.equal(getKycMode({ KYC_PROVIDER: 'mock', NODE_ENV: 'production', KYC_MOCK_ALLOWED: '1' }), 'mock')
  assert.equal(getKycMode({ KYC_PROVIDER: 'shufti' }), 'off')
  assert.equal(getKycMode({ KYC_PROVIDER: 'documents' }), privateImagesReady() ? 'documents' : 'off')
  assert.equal(getKycMode({ KYC_PROVIDER: 'shufti', SHUFTI_CLIENT_ID: 'a', SHUFTI_SECRET_KEY: 'b' }), 'shufti')
})

test('chi chu shop pending moi tao duoc xac minh; bam lai tra cung mot lan', mockServer, async () => {
  const buyer = await login(ACCOUNTS.buyer)
  assert.equal((await start(buyer)).status, 404) // chua co shop
  const seller = await login(ACCOUNTS.seller1)
  assert.equal((await start(seller)).status, 409) // shop da active

  const { token } = await newApplicant()
  const first = await start(token)
  assert.equal(first.status, 201, JSON.stringify(first.json))
  const v = first.json.data.verification
  assert.equal(first.json.data.mode, 'mock')
  assert.equal(v.status, 'pending')
  assert.equal(v.verification_url, `/kyc/mock/${v.reference}`)

  const again = await start(token)
  assert.equal(again.json.data.verification.reference, v.reference)

  const mine = await req('/shops/me/verification', { token })
  assert.equal(mine.status, 200)
  assert.equal(mine.json.data.verification.reference, v.reference)
})

test('Dat -> shop tu active, chu shop thanh seller, approved_by null; goi lai khong doi gi', mockServer, async () => {
  const { token, user, shopId } = await newApplicant()
  const ref = (await start(token)).json.data.verification.reference

  const res = await complete(token, { reference: ref, outcome: 'accepted' })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  assert.equal(res.json.data.applied, true)

  const shop = await shopOf(shopId)
  assert.equal(shop.status, 'active')
  assert.equal(shop.approved_by, null)
  assert.ok(shop.approved_at)
  assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).role, 'seller')
  const log = await prisma.auditLog.findFirst({
    where: { action: 'SHOP_AUTO_APPROVE', resource_id: shopId }
  })
  assert.ok(log, 'thieu audit SHOP_AUTO_APPROVE')

  const replay = await complete(token, { reference: ref, outcome: 'declined' })
  assert.equal(replay.json.data.applied, false)
  assert.equal((await shopOf(shopId)).status, 'active')
})

test('on a public server a simulated pass waits for an admin instead of opening the shop', mockServer, async () => {
  const { token, user, shopId } = await newApplicant()
  const reference = (await start(token)).json.data.verification.reference
  const saved = { ...process.env }
  Object.assign(process.env, { NODE_ENV: 'production', KYC_PROVIDER: 'mock', KYC_MOCK_ALLOWED: '1' })
  try {
    await completeMockVerification(user.id, { reference, outcome: 'accepted' })
  } finally {
    process.env = saved
  }
  assert.equal((await shopOf(shopId)).status, 'pending')
  assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).role, 'user')
  const row = await prisma.shopVerification.findUnique({ where: { reference } })
  assert.equal(row.status, 'review')
  const approved = await req(`/shops/admin/${shopId}/approve`, { method: 'PATCH', token: admin })
  assert.equal(approved.status, 200, JSON.stringify(approved.json))
  assert.equal((await shopOf(shopId)).status, 'active')
})

test('nguoi khac khong gui ket qua thay chu shop duoc', mockServer, async () => {
  const a = await newApplicant()
  const b = await newApplicant()
  const ref = (await start(a.token)).json.data.verification.reference
  assert.equal((await complete(b.token, { reference: ref, outcome: 'accepted' })).status, 403)
  assert.equal((await complete(a.token, { reference: ref, outcome: 'bogus' })).status, 400)
  assert.equal((await shopOf(a.shopId)).status, 'pending')
})

test('Khong dat -> rejected kem ly do; nop lai thi xac minh lai duoc', mockServer, async () => {
  const { token, shopId } = await newApplicant()
  const ref = (await start(token)).json.data.verification.reference
  await complete(token, { reference: ref, outcome: 'declined', reason: 'Document expired' })

  const shop = await shopOf(shopId)
  assert.equal(shop.status, 'rejected')
  assert.equal(shop.rejection_reason, 'Identity verification failed: Document expired')
  assert.equal((await start(token)).status, 409) // rejected thi chua xac minh duoc

  const resubmit = await req('/shops/me', { method: 'PATCH', token, body: { description: 'fixed' } })
  assert.equal(resubmit.status, 200, JSON.stringify(resubmit.json))
  assert.equal((await shopOf(shopId)).status, 'pending')
  const again = await start(token)
  assert.equal(again.status, 201)
  assert.notEqual(again.json.data.verification.reference, ref)
})

test('Nghi ngo -> giu pending, admin loc duoc "Needs review" va thay cot Identity', mockServer, async () => {
  const { token, shopId } = await newApplicant()
  const ref = (await start(token)).json.data.verification.reference
  await complete(token, { reference: ref, outcome: 'review' })
  assert.equal((await shopOf(shopId)).status, 'pending')

  const list = await req('/shops/admin/all?kyc=review&limit=100', { token: admin })
  assert.equal(list.status, 200)
  const row = list.json.data.shops.find(s => String(s.id) === String(shopId))
  assert.ok(row, 'shop nghi ngo phai co trong bo loc kyc=review')
  assert.equal(row.verification.status, 'review')
  assert.ok(list.json.data.shops.every(s => s.status === 'pending'))
})

test('admin da tu choi truoc -> ket qua Dat ve sau khong bat shop len', mockServer, async () => {
  const { token, shopId } = await newApplicant()
  const ref = (await start(token)).json.data.verification.reference
  const rej = await req(`/shops/admin/${shopId}/reject`, {
    method: 'PATCH', token: admin, body: { reason: 'Banned items' }
  })
  assert.equal(rej.status, 200)

  const res = await complete(token, { reference: ref, outcome: 'accepted' })
  assert.equal(res.status, 200)
  const shop = await shopOf(shopId)
  assert.equal(shop.status, 'rejected')
  assert.equal(shop.rejection_reason, 'Banned items')
  const v = await prisma.shopVerification.findUnique({ where: { reference: ref } })
  assert.equal(v.status, 'accepted') // van luu ket qua de admin xem
})

test('het han sau 30 phut: ket qua tre bi 409, bam lai tao lan moi; toi da 3 lan/24h', mockServer, async () => {
  const { token, shopId } = await newApplicant()
  const old = (await start(token)).json.data.verification.reference
  await prisma.shopVerification.update({
    where: { reference: old },
    data: { created_at: new Date(Date.now() - 45 * 60_000) }
  })
  assert.equal((await complete(token, { reference: old, outcome: 'accepted' })).status, 409)
  assert.equal((await shopOf(shopId)).status, 'pending')

  const second = await start(token)
  assert.equal(second.status, 201)
  assert.notEqual(second.json.data.verification.reference, old)
  await prisma.shopVerification.updateMany({
    where: { shop_id: shopId, status: 'pending' },
    data: { created_at: new Date(Date.now() - 31 * 60_000) }
  })
  assert.equal((await start(token)).status, 201) // lan thu 3
  await prisma.shopVerification.updateMany({
    where: { shop_id: shopId, status: 'pending' },
    data: { created_at: new Date(Date.now() - 31 * 60_000) }
  })
  const fourth = await start(token)
  assert.equal(fourth.status, 429)
})

// ---- Shufti (trong tien trinh, fetch gia lap) ----

const SECRET = 'test-secret-key'
const sign = body =>
  crypto.createHash('sha256')
    .update(body + crypto.createHash('sha256').update(SECRET).digest('hex'))
    .digest('hex')

const withShufti = async fn => {
  const saved = { ...process.env }
  const realFetch = globalThis.fetch
  Object.assign(process.env, {
    KYC_PROVIDER: 'shufti',
    SHUFTI_CLIENT_ID: 'test-client',
    SHUFTI_SECRET_KEY: SECRET
  })
  try {
    return await fn()
  } finally {
    globalThis.fetch = realFetch
    for (const k of ['KYC_PROVIDER', 'SHUFTI_CLIENT_ID', 'SHUFTI_SECRET_KEY']) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  }
}

const jsonResponse = (obj, { signed = false } = {}) => {
  const text = JSON.stringify(obj)
  return new Response(text, {
    status: 200,
    headers: { 'content-type': 'application/json', ...(signed && { signature: sign(text) }) }
  })
}

test('chu ky Shufti: dung thi nhan, sai hoac sua body thi tu choi; doi su kien dung', () => {
  const body = JSON.stringify({ reference: 'KYC1', event: 'verification.accepted' })
  assert.equal(verifySignature(body, sign(body), SECRET), true)
  assert.equal(verifySignature(body, 'deadbeef', SECRET), false)
  assert.equal(verifySignature(body.replace('accepted', 'declined'), sign(body), SECRET), false)
  assert.equal(verifySignature(body, undefined, SECRET), false)

  assert.equal(mapEvent({ event: 'verification.accepted' }).outcome, 'accepted')
  assert.deepEqual(mapEvent({ event: 'verification.declined', declined_reason: 'Face mismatch' }),
    { outcome: 'declined', reason: 'Face mismatch' })
  assert.equal(mapEvent({ event: 'request.timeout' }).outcome, 'cancelled')
  assert.equal(mapEvent({ event: 'review.pending' }).outcome, 'review')
  assert.equal(mapEvent({ event: 'request.pending' }).outcome, null)
})

test('Shufti sap khi tao: 503 KYC_UNAVAILABLE, khong tao ban ghi, khong tru luot', async () => {
  const { user, shopId } = await newApplicant()
  await withShufti(async () => {
    globalThis.fetch = async () => { throw new Error('connect ECONNREFUSED') }
    await assert.rejects(startMyVerification(user),
      err => err.statusCode === 503 && err.details?.code === 'KYC_UNAVAILABLE')
    assert.equal(await prisma.shopVerification.count({ where: { shop_id: shopId } }), 0)
  })
})

test('Shufti: tao link, callback sai chu ky 401, dung chu ky thi tu duyet', async () => {
  const { user, shopId } = await newApplicant()
  await withShufti(async () => {
    let sent
    globalThis.fetch = async (url, init) => {
      sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization }
      return jsonResponse({ reference: sent.body.reference, event: 'request.pending', verification_url: 'https://app.shuftipro.com/process/verification/abc' })
    }
    const { verification } = await startMyVerification(user)
    assert.equal(sent.url, 'https://api.shuftipro.com/')
    assert.equal(sent.auth, 'Basic ' + Buffer.from(`test-client:${SECRET}`).toString('base64'))
    assert.deepEqual(sent.body.face, { proof: '' })
    assert.equal(sent.body.redirect_url, undefined, 'khong gui redirect khi chua khai bao domain')
    assert.equal(sent.body.sandbox_journey_id, process.env.SHUFTI_SANDBOX_JOURNEY_ID || undefined)
    assert.equal(sent.body.sandbox, process.env.SHUFTI_SANDBOX === '1' ? true : undefined)
    assert.equal(verification.verification_url, 'https://app.shuftipro.com/process/verification/abc')

    const body = JSON.stringify({ reference: verification.reference, event: 'verification.accepted', proofs: { face: { proof: 'https://x/face.jpg' } } })
    await assert.rejects(handleShuftiCallback(Buffer.from(body), 'bad'), err => err.statusCode === 401)
    assert.equal((await shopOf(shopId)).status, 'pending')

    const ok = await handleShuftiCallback(Buffer.from(body), sign(body))
    assert.equal(ok.applied, true)
    assert.equal((await shopOf(shopId)).status, 'active')
    const row = await prisma.shopVerification.findUnique({ where: { reference: verification.reference } })
    assert.equal(row.provider, 'shufti')
    assert.equal(row.raw_response.proofs, undefined, 'khong luu link anh giay to')
  })
})

test('Shufti mat callback: mo lai trang thi hoi /status va ghi ket qua', async () => {
  const { user, shopId } = await newApplicant()
  await withShufti(async () => {
    globalThis.fetch = async (url, init) => {
      const b = JSON.parse(init.body)
      if (url.endsWith('/status')) {
        return jsonResponse({ reference: b.reference, event: 'verification.declined', declined_reason: 'Face mismatch' }, { signed: true })
      }
      return jsonResponse({ reference: b.reference, event: 'request.pending', verification_url: 'https://app.shuftipro.com/p/1' })
    }
    await startMyVerification(user)
    const mine = await getMyVerification(user.id)
    assert.equal(mine.verification.status, 'declined')
    const shop = await shopOf(shopId)
    assert.equal(shop.status, 'rejected')
    assert.equal(shop.rejection_reason, 'Identity verification failed: Face mismatch')
  })
})
