// Mã tỉnh/phường ở sổ địa chỉ (/api/addresses) và địa chỉ lấy hàng của shop
// (/api/shops/me): có mã → tên chuẩn theo danh mục; mã sai → 400; chỉ tên → mã null.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { req, login, ACCOUNTS } from './helpers.mjs'
import { prisma } from '../lib/db.js'
import { listWards } from '../services/location.service.js'

const buyer = await login(ACCOUNTS.buyer)
const seller = await login(ACCOUNTS.seller1)
const createdIds = []

const twShop = await prisma.shop.findUnique({ where: { slug: 'tech-world' } })
// Chup trang thai seed truoc khi cac test ben duoi sua dia chi lay hang
const seededShops = await prisma.shop.findMany({ where: { slug: { in: ['tech-world', 'gadget-hub'] } } })
const shopBackup = {
  pickup_province: twShop.pickup_province,
  pickup_district: twShop.pickup_district,
  pickup_ward: twShop.pickup_ward,
  pickup_address: twShop.pickup_address,
  pickup_province_code: twShop.pickup_province_code,
  pickup_ward_code: twShop.pickup_ward_code
}

after(async () => {
  await prisma.userAddress.deleteMany({ where: { id: { in: createdIds.map(BigInt) } } })
  await prisma.shop.update({ where: { id: twShop.id }, data: shopBackup })
  await prisma.$disconnect()
})

const create = async body => {
  const r = await req('/addresses', { method: 'POST', token: buyer, body })
  if (r.json?.data?.id) createdIds.push(r.json.data.id)
  return r
}
const base = { name: 'Jane', phone: '0912345678', street: '1 Le Loi' }

test('tao dia chi co ma -> ten chuan theo danh muc, luu ma', async () => {
  const r = await create({ ...base, province_code: '01', ward_code: '00004' })
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.json))
  assert.equal(r.json.data.province, 'Thành phố Hà Nội')
  assert.equal(r.json.data.ward, 'Phường Ba Đình')
  assert.equal(r.json.data.province_code, '01')
  assert.equal(r.json.data.ward_code, '00004')
})

test('phuong khong thuoc tinh -> 400', async () => {
  const r = await create({ ...base, province_code: '79', ward_code: '00004' })
  assert.equal(r.status, 400, JSON.stringify(r.json))
})

test('ma khong phai chuoi hoac qua dai -> 400', async () => {
  assert.equal((await create({ ...base, province_code: 1 })).status, 400)
  assert.equal((await create({ ...base, ward_code: 'x'.repeat(11) })).status, 400)
})

test('chi gui ten -> hanh vi cu, ma null', async () => {
  const r = await create({ ...base, province: 'Ha Noi' })
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.json))
  assert.equal(r.json.data.province, 'Ha Noi')
  assert.equal(r.json.data.province_code, null)
  assert.equal(r.json.data.ward_code, null)
})

test('PATCH doi ten khong kem ma thi xoa ma cu', async () => {
  const a = await create({ ...base, province_code: '01', ward_code: '00004' })
  const id = a.json.data.id
  // PATCH khong dung toi dia chi hanh chinh -> giu ma
  const keep = await req(`/addresses/${id}`, { method: 'PATCH', token: buyer, body: { name: 'Jane 2' } })
  assert.equal(keep.status, 200)
  assert.equal(keep.json.data.province_code, '01')
  assert.equal(keep.json.data.ward_code, '00004')

  const r = await req(`/addresses/${id}`, { method: 'PATCH', token: buyer, body: { province: 'Ha Noi' } })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.equal(r.json.data.province, 'Ha Noi')
  assert.equal(r.json.data.province_code, null)
  assert.equal(r.json.data.ward_code, null)

  const bad = await req(`/addresses/${id}`, { method: 'PATCH', token: buyer, body: { ward_code: '99999' } })
  assert.equal(bad.status, 400)
})

test('shop PATCH /shops/me nhan ma dia chi lay hang', async () => {
  const ward = listWards('79')[0]
  const r = await req('/shops/me', {
    method: 'PATCH',
    token: seller,
    body: { pickup_province: 'hcm', pickup_province_code: '79', pickup_ward_code: ward.code }
  })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.equal(r.json.data.pickup_province, 'Thành phố Hồ Chí Minh')
  assert.equal(r.json.data.pickup_ward, ward.name)
  assert.equal(r.json.data.pickup_province_code, '79')
  assert.equal(r.json.data.pickup_ward_code, ward.code)

  const bad = await req('/shops/me', {
    method: 'PATCH',
    token: seller,
    body: { pickup_province_code: '79', pickup_ward_code: '00004' }
  })
  assert.equal(bad.status, 400, JSON.stringify(bad.json))
  assert.equal(bad.json.success, false)
  assert.ok(bad.json.error)

  // Sua truong khac khong dong toi dia chi lay hang -> giu ma
  const other = await req('/shops/me', { method: 'PATCH', token: seller, body: { description: twShop.description ?? '' } })
  assert.equal(other.status, 200)
  assert.equal(other.json.data.pickup_ward_code, ward.code)
})

test('xoa ten tinh/phuong (null) thi cung bo ma', async () => {
  const a = await create({ ...base, province_code: '01', ward_code: '00004' })
  const r = await req(`/addresses/${a.json.data.id}`, {
    method: 'PATCH',
    token: buyer,
    body: { province: null, ward: null }
  })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.equal(r.json.data.province, null)
  assert.equal(r.json.data.province_code, null)
  assert.equal(r.json.data.ward_code, null)
})

test('seed: shop demo (tech-world, gadget-hub) co ma tinh/phuong lay hang hop le', async () => {
  for (const slug of ['tech-world', 'gadget-hub']) {
    const shop = seededShops.find(s => s.slug === slug)
    assert.ok(shop, `thieu shop ${slug}`)
    assert.ok(shop.pickup_ward_code, `${slug} chua co pickup_ward_code`)
    const wards = listWards(shop.pickup_province_code)
    assert.ok(wards, `${slug}: ma tinh ${shop.pickup_province_code} khong ton tai`)
    const ward = wards.find(w => w.code === shop.pickup_ward_code)
    assert.ok(ward, `${slug}: phuong ${shop.pickup_ward_code} khong thuoc tinh ${shop.pickup_province_code}`)
    assert.equal(shop.pickup_ward, ward.name)
    assert.ok(shop.pickup_address, `${slug} chua co pickup_address`)
  }
})
