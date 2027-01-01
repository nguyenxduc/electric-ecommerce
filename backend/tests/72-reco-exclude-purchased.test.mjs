// Goi y ca nhan hoa khong duoc dua lai mon khach da mua: "mua kem" la quan he hai chieu, nen mua
// A kem B thi A keo theo B va B keo theo A, danh sach goi y cua nguoi mua toan la do ho vua mua.
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import test, { after } from 'node:test'
import { prisma } from '../lib/db.js'
import { ACCOUNTS, login, req } from './helpers.mjs'

after(() => prisma.$disconnect())

test('goi y trang chu cua john khong co mon john da mua', async () => {
  // Through a shell: on Windows npm is npm.cmd, which cannot be spawned directly.
  execSync('npm run reco:compute', { stdio: 'pipe' })

  const bought = await prisma.orderItem.findMany({
    where: { order: { user: { email: ACCOUNTS.buyer2 }, status: { not: 'cancelled' } } },
    select: { product_id: true }
  })
  assert.ok(bought.length > 0, 'seed phai co don cua john')

  const res = await req('/recommendations/home?limit=12', { token: await login(ACCOUNTS.buyer2) })
  assert.equal(res.status, 200)
  assert.match(res.json.data.strategy, /personalized|hybrid/, 'john co lich su mua thi phai co goi y rieng')

  const boughtIds = new Set(bought.map((row) => String(row.product_id)))
  const repeated = res.json.data.products.filter((p) => boughtIds.has(String(p.id))).map((p) => p.name)
  assert.deepEqual(repeated, [], 'goi y lai hang da mua')
})
