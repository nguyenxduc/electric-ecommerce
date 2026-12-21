// Loc va sap xep theo gia dung gia nguoi mua thay (final_price, tinh ca giam gia
// thuong va flash sale dang chay), khong dung gia goc luu trong DB.
import 'dotenv/config'
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { req } from './helpers.mjs'
import { prisma } from '../lib/db.js'

let cheapLooking // gia goc cao nhung flash sale lam gia ban thap nhat danh muc
let backup
let categoryId

before(async () => {
  // Danh muc co it nhat 3 san pham dang ban
  const groups = await prisma.product.groupBy({
    by: ['category_id'],
    where: { deleted_at: null, is_active: true, taken_down_at: null },
    _count: { _all: true },
    orderBy: { _count: { category_id: 'desc' } },
    take: 1
  })
  categoryId = groups[0].category_id
  const list = await req(`/products?category_id=${categoryId}&limit=200`)
  const products = list.json.products
  assert.ok(products.length >= 3, 'danh muc qua it san pham')
  const minFinal = Math.min(...products.map(p => p.final_price))
  // San pham gia goc cao nhat: dat flash sale cho gia ban thap hon moi san pham khac
  const top = [...products].sort((a, b) => b.price - a.price)[0]
  cheapLooking = top
  backup = await prisma.product.findUnique({
    where: { id: BigInt(top.id) },
    select: { flash_discount: true, flash_starts_at: true, flash_ends_at: true }
  })
  const targetFinal = Math.max(1, Math.floor(minFinal / 2))
  await prisma.product.update({
    where: { id: BigInt(top.id) },
    data: {
      flash_discount: Number(top.price) - targetFinal,
      flash_starts_at: new Date(Date.now() - 60_000),
      flash_ends_at: new Date(Date.now() + 3_600_000)
    }
  })
})

after(async () => {
  if (cheapLooking) {
    await prisma.product.update({ where: { id: BigInt(cheapLooking.id) }, data: backup })
  }
  await prisma.$disconnect()
})

const list = qs => req(`/products?category_id=${categoryId}&limit=200&${qs}`)

test('sap xep gia tang dan theo gia ban (final_price), san pham flash sale len dau', async () => {
  const res = await list('sort=price-asc')
  assert.equal(res.status, 200)
  const finals = res.json.products.map(p => p.final_price)
  for (let i = 1; i < finals.length; i++) assert.ok(finals[i - 1] <= finals[i], `lech thu tu tai ${i}: ${finals}`)
  assert.equal(String(res.json.products[0].id), String(cheapLooking.id))
})

test('sap xep gia giam dan theo gia ban, san pham flash sale xuong cuoi', async () => {
  const res = await list('sort=price-desc')
  const finals = res.json.products.map(p => p.final_price)
  for (let i = 1; i < finals.length; i++) assert.ok(finals[i - 1] >= finals[i])
  assert.equal(String(res.json.products.at(-1).id), String(cheapLooking.id))
})

test('loc khoang gia theo gia ban: gom san pham flash sale, bo san pham gia ban ngoai khoang', async () => {
  const all = (await list('')).json.products
  const flashFinal = all.find(p => String(p.id) === String(cheapLooking.id)).final_price
  const res = await list(`price_min=${Math.max(0, flashFinal - 0.5)}&price_max=${flashFinal + 0.5}`)
  const ids = res.json.products.map(p => String(p.id))
  assert.ok(ids.includes(String(cheapLooking.id)), 'thieu san pham flash sale co gia ban trong khoang')
  for (const p of res.json.products) {
    assert.ok(p.final_price >= flashFinal - 0.5 && p.final_price <= flashFinal + 0.5, `${p.name} ${p.final_price} ngoai khoang`)
  }
  assert.equal(res.json.pagination.total_count, ids.length)
})

test('loc gia ket hop phan trang: tong so khop, khong lap san pham giua cac trang', async () => {
  const all = (await list('sort=price-asc')).json.products
  const max = all[Math.floor(all.length / 2)].final_price
  const expected = all.filter(p => p.final_price <= max).map(p => String(p.id))
  const p1 = await req(`/products?category_id=${categoryId}&price_max=${max}&sort=price-asc&limit=2&page=1`)
  const p2 = await req(`/products?category_id=${categoryId}&price_max=${max}&sort=price-asc&limit=2&page=2`)
  const got = [...p1.json.products, ...p2.json.products].map(p => String(p.id))
  assert.deepEqual(got, expected.slice(0, 4))
  const total = p1.json.pagination.total_count
  assert.equal(total, expected.length, JSON.stringify(p1.json.pagination))
})

test('cac danh sach khac (tim kiem, trang shop) cung sap theo gia ban', async () => {
  const product = await prisma.product.findUnique({
    where: { id: BigInt(cheapLooking.id) },
    select: { shop: { select: { slug: true } } }
  })
  const assertAscending = (products, label) => {
    const finals = products.map(p => p.final_price)
    for (let i = 1; i < finals.length; i++) assert.ok(finals[i - 1] <= finals[i], `${label} lech thu tu: ${finals}`)
  }
  const search = await req(`/products/search?category_id=${categoryId}&sort=price-asc&limit=200`)
  assert.equal(search.status, 200)
  assertAscending(search.json.products, 'search')
  assert.equal(String(search.json.products[0].id), String(cheapLooking.id))

  const shop = await req(`/shops/${product.shop.slug}/products?sort=price-asc&limit=200`)
  assert.equal(shop.status, 200)
  assertAscending(shop.json.products, 'shop')
})
