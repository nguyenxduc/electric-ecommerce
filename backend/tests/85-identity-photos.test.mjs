// Identity check by photos: private storage, an admin decides, the photos do not outlive their use.
// Cloudinary is a small server in this process, so nothing leaves the machine.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { API, req, login, ACCOUNTS } from './helpers.mjs'
import { prisma } from '../lib/db.js'

const stored = new Set()
const uploads = []
let refuse = null
let down = false // deletions fail
let onUpload = null
const server = http.createServer((request, res) => {
  const chunks = []
  request.on('data', c => chunks.push(c))
  request.on('end', async () => {
    const body = Buffer.concat(chunks).toString('latin1')
    const reply = (status, json) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
    if (request.url.endsWith('/destroy')) {
      if (down) return reply(500, { error: { message: 'down' } })
      const id = new URLSearchParams(body).get('public_id') ?? body.match(/name="public_id"\r\n\r\n([^\r]+)/)?.[1]
      return reply(200, { result: stored.delete(id) ? 'ok' : 'not found' })
    }
    if (refuse) return reply(refuse, { error: { message: 'Invalid image file' } })
    const public_id = body.match(/name="public_id"\r\n\r\n([^\r]+)/)[1]
    uploads.push({ public_id, type: body.match(/name="type"\r\n\r\n([^\r]+)/)?.[1] })
    await onUpload?.()
    stored.add(public_id)
    reply(200, { public_id, format: 'jpg' })
  })
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
// The uploader picks http or https when it is first loaded
process.env.CLOUDINARY_URL = `cloudinary://key:secret@demo?upload_prefix=http://127.0.0.1:${server.address().port}`
Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'secret' })
const { getKycMode, submitMyDocuments } = await import('../services/kyc/index.js')
const { closeDocumentReview, forgetOwnerDocuments, getShopDocuments, sweepPhotos } = await import('../services/kyc/documents.js')
process.env.KYC_PROVIDER = 'documents'

const photo = path.join(os.tmpdir(), `kyc-test-${process.pid}.jpg`)
fs.writeFileSync(photo, 'not a real photo')
after(async () => {
  fs.unlinkSync(photo)
  server.close()
  await prisma.$disconnect()
})

const template = await prisma.user.findUnique({ where: { email: ACCOUNTS.applicant } })
let n = 0
const applicant = async () => {
  const key = `photos-${Date.now()}-${++n}`
  const user = await prisma.user.create({
    data: { name: key, email: `${key}@example.com`, password_digest: template.password_digest, email_verified: true, role: 'user' }
  })
  const shop = await prisma.shop.create({ data: { owner_id: user.id, name: key, slug: key, status: 'pending' } })
  return { user, shop }
}
const ALL = { front: photo, back: photo, selfie: photo }
const rows = shop => prisma.shopVerification.findMany({ where: { shop_id: shop.id }, orderBy: { id: 'asc' } })

test('the photos are stored privately and wait for an admin', async () => {
  assert.equal(getKycMode(), 'documents')
  const { user, shop } = await applicant()
  await assert.rejects(submitMyDocuments(user, { front: photo }), /Missing photo: selfie/)
  const { verification } = await submitMyDocuments(user, ALL)
  assert.equal(verification.status, 'review')
  assert.doesNotMatch(JSON.stringify(verification), /kyc\//, 'the applicant gets no link')
  assert.equal(uploads.length, 3)
  assert.ok(uploads.every(u => u.type === 'authenticated'), 'never a public image')
  assert.equal((await prisma.shop.findUnique({ where: { id: shop.id } })).status, 'pending')

  const { documents } = await getShopDocuments(shop.id, { userId: template.id })
  assert.deepEqual(documents.map(d => d.kind), ['front', 'back', 'selfie'])
  for (const d of documents) {
    const url = new URL(d.url)
    const left = Number(url.searchParams.get('expires_at')) - Date.now() / 1000
    assert.ok(left > 200 && left <= 301, 'the link stops working after 5 minutes')
    assert.ok(url.searchParams.get('signature'))
  }
  // The audit entry is written in the background
  await new Promise(r => setTimeout(r, 300))
  assert.ok(await prisma.auditLog.findFirst({ where: { action: 'SHOP_KYC_VIEW', resource_id: shop.id, user_id: template.id } }))
})

test('new photos replace the old ones; at most 3 times a day', async () => {
  const { user, shop } = await applicant()
  const before = stored.size
  for (let i = 0; i < 3; i++) await submitMyDocuments(user, ALL)
  assert.equal(stored.size, before + 3, 'only the last set is kept')
  assert.deepEqual((await rows(shop)).map(r => r.status), ['expired', 'expired', 'review'])
  await assert.rejects(submitMyDocuments(user, ALL), err => err.statusCode === 429)
})

test('approved keeps the photos, rejected or a deleted account removes them', async () => {
  const kept = await applicant()
  const before = stored.size
  await submitMyDocuments(kept.user, ALL)
  await closeDocumentReview(kept.shop.id, { approved: true })
  assert.equal((await rows(kept.shop))[0].status, 'accepted')
  assert.equal((await getShopDocuments(kept.shop.id, {})).documents.length, 3)
  assert.equal(stored.size, before + 3)
  await forgetOwnerDocuments(kept.user.id)
  assert.equal(stored.size, before)

  const refused = await applicant()
  await submitMyDocuments(refused.user, ALL)
  await closeDocumentReview(refused.shop.id, { approved: false, reason: 'Faces differ' })
  const [row] = await rows(refused.shop)
  assert.deepEqual([row.status, row.decision_reason, row.raw_response.documents], ['declined', 'Faces differ', []])
  assert.equal(stored.size, before)
  assert.equal((await getShopDocuments(refused.shop.id, {})).documents.length, 0)
})

test('a failed upload leaves nothing behind and does not use up an attempt', async () => {
  const { user, shop } = await applicant()
  const before = stored.size
  refuse = 400
  await assert.rejects(submitMyDocuments(user, ALL), err => err.statusCode === 400 && /could not be read/.test(err.message))
  refuse = 500
  await assert.rejects(submitMyDocuments(user, ALL), err => err.statusCode === 503 && err.details.code === 'KYC_UNAVAILABLE')
  refuse = null
  assert.equal(stored.size, before)
  assert.equal((await rows(shop)).length, 0)
})

test('photos that could not be deleted are deleted by the daily job', async () => {
  const before = stored.size
  const refused = await applicant()
  await submitMyDocuments(refused.user, ALL)
  const gone = await applicant()
  await submitMyDocuments(gone.user, ALL)
  const broken = await applicant()

  down = true
  await closeDocumentReview(refused.shop.id, { approved: false })
  await prisma.user.update({ where: { id: gone.user.id }, data: { deleted_at: new Date() } })
  await forgetOwnerDocuments(gone.user.id)
  // The server stops between the upload and the answer: only the pending row knows the photos
  await submitMyDocuments(broken.user, ALL)
  await prisma.shopVerification.updateMany({
    where: { shop_id: broken.shop.id },
    data: { status: 'pending', created_at: new Date(Date.now() - 2 * 3_600_000) }
  })
  await sweepPhotos()
  assert.equal(stored.size, before + 9)
  down = false
  assert.equal(await sweepPhotos(), 9)
  assert.equal(stored.size, before)
  assert.equal(await sweepPhotos(), 0)
})

test('an application decided, or an account deleted, during the upload keeps no photos', async () => {
  const before = stored.size
  const decided = await applicant()
  const removed = await applicant()
  const during = async ({ user }, change) => {
    let changed
    onUpload = () => (changed ??= change().then(() => {})) // each upload answers after the change is in
    await assert.rejects(submitMyDocuments(user, ALL), err => err.statusCode === 409)
    onUpload = null
  }
  await during(decided, () => prisma.shop.update({ where: { id: decided.shop.id }, data: { status: 'rejected' } }))
  await during(removed, () => prisma.user.update({ where: { id: removed.user.id }, data: { deleted_at: new Date() } }))
  assert.equal(stored.size, before)
})

test('only the owner sends photos and only an admin sees them', async () => {
  const { user, shop } = await applicant()
  const form = (type = 'image/jpeg') => {
    const f = new FormData()
    for (const k of ['front', 'selfie']) f.append(k, new Blob(['x'], { type }), `${k}.jpg`)
    return f
  }
  const post = (token, body) =>
    fetch(`${API}/shops/me/verification/documents`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body })
  const token = await login(user.email)
  assert.equal((await post(null, form())).status, 401)
  assert.equal((await post(token, form('application/pdf'))).status, 400)
  assert.equal((await post(token, form())).status, 409, 'the test server runs another KYC mode')

  const url = `/shops/admin/${shop.id}/identity`
  assert.equal((await req(url)).status, 401)
  for (const t of [token, await login(ACCOUNTS.seller1)]) assert.equal((await req(url, { token: t })).status, 403)
  const seen = await req(url, { token: await login(ACCOUNTS.admin) })
  assert.deepEqual(seen.json.data, { submitted_at: null, documents: [] })
})
