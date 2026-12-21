import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { req, login, ACCOUNTS } from './helpers.mjs'

// Bao phi + dat hang: dia chi co ma tinh/phuong thi kiem va chuan hoa ten;
// dia chi kieu cu (chi co ten) van chay nhu truoc.

const buyer = await login(ACCOUNTS.buyer)
const orderIds = new Set()

after(async () => {
  for (const id of orderIds) await req(`/orders/${id}/cancel`, { method: 'PATCH', token: buyer })
})

const orderableItem = async () => {
  const list = await req('/shops/tech-world/products?limit=20')
  const p = [...(list.json?.products ?? [])].filter(x => !(x.variants?.length)).sort((a, b) => (b.quantity ?? 0) - (a.quantity ?? 0))[0]
  assert.ok(p && p.quantity >= 1, 'tech-world het hang')
  const detail = await req(`/products/${p.id}`)
  // Chon mau con nhieu hang nhat: mau dau tien co the da het do test khac dat
  const colors = [...((detail.json?.data ?? detail.json)?.available_colors ?? [])].sort((a, b) => (b.quantity ?? 0) - (a.quantity ?? 0))
  return {
    product_id: p.id,
    quantity: 1,
    ...(colors.length && { color: { name: colors[0].name, code: colors[0].code } })
  }
}

const quote = async (shipping_address) =>
  req('/shipping/quote', { method: 'POST', token: buyer, body: { items: [await orderableItem()], shipping_address } })

const placeOrder = async (shipping_address) => {
  const r = await req('/orders', {
    method: 'POST',
    token: buyer,
    body: { items: [await orderableItem()], shipping_address, payment_method: 'cod' }
  })
  for (const o of r.json?.orders ?? []) orderIds.add(o.id)
  return r
}

const base = { name: 'Code Test', phone: '0900000063', address: '1 Code St' }
const valid = { ...base, province_code: '01', ward_code: '00004' }
// 00004 thuoc Ha Noi (01), khong thuoc TP Ho Chi Minh (79)
const mismatched = { ...base, province_code: '79', ward_code: '00004' }

test('bao phi voi ma tinh/phuong hop le tra 200', async () => {
  const r = await quote(valid)
  assert.equal(r.status, 200, JSON.stringify(r.json))
})

test('bao phi voi phuong thuoc tinh khac tra 400', async () => {
  const r = await quote(mismatched)
  assert.equal(r.status, 400, JSON.stringify(r.json))
})

test('dat hang voi phuong thuoc tinh khac tra 400', async () => {
  const r = await placeOrder(mismatched)
  assert.equal(r.status, 400, JSON.stringify(r.json))
  assert.equal(r.json?.orders, undefined)
})

test('dat don COD voi ma hop le luu ten tinh chuan va ma phuong', async () => {
  const r = await placeOrder(valid)
  assert.equal(r.status, 201, JSON.stringify(r.json).slice(0, 300))
  const addr = r.json.orders[0].shipping_address
  assert.equal(addr.province, 'Thành phố Hà Nội')
  assert.equal(addr.ward_code, '00004')
  assert.equal(addr.province_code, '01')
})

test('dat hang voi chuoi JSON co ma cung duoc chuan hoa', async () => {
  const r = await placeOrder(JSON.stringify(valid))
  assert.equal(r.status, 201, JSON.stringify(r.json).slice(0, 300))
  assert.equal(r.json.orders[0].shipping_address.province, 'Thành phố Hà Nội')
})

test('don voi dia chi cu khong ma van dat duoc', async () => {
  const legacy = { ...base, province: 'Ha Noi', district: 'Ba Dinh', ward: 'Phuc Xa' }
  const q = await quote(legacy)
  assert.equal(q.status, 200, JSON.stringify(q.json))
  const r = await placeOrder(legacy)
  assert.equal(r.status, 201, JSON.stringify(r.json).slice(0, 300))
  const addr = r.json.orders[0].shipping_address
  assert.equal(addr.province, 'Ha Noi')
  assert.equal(addr.ward, 'Phuc Xa')
  // Dia chi cu khong co ma thi khong them khoa ma
  assert.equal('province_code' in addr, false)
  assert.equal('ward_code' in addr, false)
})
