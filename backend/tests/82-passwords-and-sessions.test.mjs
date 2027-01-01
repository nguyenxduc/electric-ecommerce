// Weak passwords are refused everywhere one is set, and an open socket does not outlive the
// rights it was opened with.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { ACCOUNTS, connectSocket, login, req } from './helpers.mjs'
import { prisma } from '../lib/db.js'
import { passwordProblem } from '../lib/password.js'
import { disconnectStaleSockets } from '../lib/socketSessions.js'

const RUN = Date.now()
const template = await prisma.user.findUnique({ where: { email: ACCOUNTS.buyer } })
after(() => prisma.$disconnect())
let n = 0
const newUser = (role = 'user') => {
  const email = `session-${RUN}-${++n}@example.com`
  return prisma.user.create({ data: { name: email, email, password_digest: template.password_digest, email_verified: true, role } })
}
const within = (promise, ms) => Promise.race([promise, new Promise(r => setTimeout(r, ms, false))])

test('password rule', () => {
  const weak = ['123456', '1234567', '12345678', '0123456789', '87654321', 'password', 'Password123!', 'P@ssw0rd', 'qwerty123', 'Matkhau@2026',
    'aaaaaaaa', 'abababab', 'abcdefgh', '1q2w3e4r', 'nguyenvana', 'nguyenvana1999', '', null, 12345678, 'x'.repeat(73)]
  for (const p of weak) assert.ok(passwordProblem(p, 'nguyenvana@example.com'), `accepted ${p}`)
  for (const p of ['n3w-Secret!', 'correct horse battery', 'Zx9vKq2m', 'mèo con đi học']) {
    assert.equal(passwordProblem(p, 'nguyenvana@example.com'), null, `refused ${p}`)
  }
})

test('sign-up and password change refuse a weak password', async () => {
  const email = `weak-${RUN}@example.com`
  const signup = password => req('/auth/signup', { method: 'POST', body: { name: 'Weak', email, password } })
  for (const p of ['123456', '12345678', 'password123']) assert.equal((await signup(p)).status, 400, p)
  assert.equal(await prisma.user.count({ where: { email } }), 0)

  const user = await newUser()
  const token = await login(user.email)
  const changed = await req('/auth/change_password', { method: 'POST', token, body: { current_password: 'password123', new_password: '12345678' } })
  assert.equal(changed.status, 400)
  assert.match(changed.json.error, /too easy/)
})

test('changing the password closes the open chat sockets of that user only', async t => {
  const user = await newUser()
  const token = await login(user.email)
  const [mine, other] = [await connectSocket(token), await connectSocket(await login(ACCOUNTS.buyer))]
  t.after(() => { mine.close(); other.close() })
  await new Promise(r => setTimeout(r, 1100)) // tokens count in seconds
  const changed = await req('/auth/change_password', { method: 'POST', token, body: { current_password: 'password123', new_password: 'n3w-Secret!' } })
  assert.equal(changed.status, 200, JSON.stringify(changed.json))
  assert.equal(await within(mine.closed, 2000), true, 'still open')
  assert.equal(await within(other.closed, 300), false, 'someone else was cut off')

  await assert.rejects(connectSocket(token), /revoked/, 'the old token cannot come back')
  const again = await connectSocket(changed.json.data.accessToken)
  again.close()
})

test('the recheck closes sockets of demoted, suspended, deleted and revoked accounts', async () => {
  const iat = Math.floor(Date.now() / 1000)
  const change = [
    [{}, false],
    [{ role: 'user' }, true],
    [{ suspended_at: new Date() }, true],
    [{ deleted_at: new Date() }, true],
    [{ password_changed_at: new Date(Date.now() + 5000) }, true]
  ]
  const sockets = []
  for (const [data] of change) {
    const user = await newUser('admin')
    sockets.push({ userId: user.id.toString(), userRole: 'admin', tokenPayload: { iat }, cut: false, disconnect() { this.cut = true } })
    await prisma.user.update({ where: { id: user.id }, data })
  }
  const io = { of: () => ({ sockets: new Map(sockets.map((s, i) => [i, s])) }) }
  assert.equal(await disconnectStaleSockets(io), 4)
  assert.deepEqual(sockets.map(s => s.cut), change.map(([, cut]) => cut))
  // No admin accounts left behind for other tests
  await prisma.user.updateMany({ where: { email: { startsWith: `session-${RUN}` } }, data: { role: 'user' } })
})
