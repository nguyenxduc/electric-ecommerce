// Adapter GHN: tra id quan/ma phuong bang danh muc v3 (tinh -> phuong), bao phi va
// tao van don gui ca diem lay hang. GHN gia lap bang cach thay globalThis.fetch,
// khong goi mang that. Ten tinh/phuong gia de cache master 24h cua module khong
// dung du lieu cua test khac.
import test from 'node:test'
import assert from 'node:assert/strict'

const KEYS = ['GHN_TOKEN', 'GHN_SHOP_ID', 'GHN_API_BASE']
const PROV_A = { _id: 9101, name: 'Thành phố Test Sáu Tư', extension_names: ['TP Test 64'] }
const PROV_B = { _id: 9102, name: 'Tỉnh Mạng Lỗi Sáu Tư' }
const PROV_C = { ProvinceID: 9103, ProvinceName: 'Tỉnh Cũ Sáu Tư' }
// Tinh D/E/F cho cac test phan trang bat thuong va ten chi khac dau. Phai co san
// trong danh sach tinh ngay tu dau vi danh sach tinh bi cache 24h.
const PROV_D = { _id: 9104, name: 'Tỉnh Bỏ Offset Sáu Tư' }
const PROV_E = { _id: 9105, name: 'Tỉnh Giới Hạn Trang Sáu Tư' }
const PROV_F = { _id: 9106, name: 'Tỉnh Trùng Dấu Sáu Tư' }
const PROVINCES_V3 = [PROV_A, PROV_B, PROV_D, PROV_E, PROV_F]

// Tinh A: trang dau 200 phuong dem de kiem phan trang, trang sau moi co phuong can tim
const filler = Array.from({ length: 200 }, (_, i) => ({ _id: 1000 + i, name: `Phường Đệm ${i}` }))
const wardsA = [
  { _id: 1, name: 'Phường Một Sáu Tư' },
  { _id: 2, name: 'Phường Hai Sáu Tư' },
  { _id: 3, name: 'Phường Tên Mới Sáu Tư', extension_names: ['Phường Tên Cũ Sáu Tư'] }
]

const withGhn = async (handler, fn) => {
  const realFetch = globalThis.fetch
  const saved = Object.fromEntries(KEYS.map(k => [k, process.env[k]]))
  process.env.GHN_TOKEN = 'test-token'
  process.env.GHN_SHOP_ID = '64'
  delete process.env.GHN_API_BASE
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined
    calls.push({ url: String(url), body })
    const out = await handler(String(url), body)
    return new Response(JSON.stringify(out), { status: 200 })
  }
  try {
    const mod = await import('../services/shipping/providers/ghn.js')
    await fn(mod, calls)
  } finally {
    globalThis.fetch = realFetch
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  }
}

// Mock v3 (tinh A, B) + v2 (tinh C, cho dia chi cu)
const v3Handler = (fee = { total: 32000 }) => (url, body) => {
  if (url.includes('v3/master-data/province/all')) return { code: 200, data: PROVINCES_V3 }
  if (url.includes('v3/master-data/ward/all-by-province-id')) {
    if (body.province_id !== PROV_A._id) return { code: 200, data: [] }
    const all = [...filler, ...wardsA]
    return { code: 200, data: all.slice(body.offset, body.offset + body.limit) }
  }
  if (url.includes('master-data/province')) return { code: 200, data: [PROV_C] }
  if (url.includes('master-data/district')) return { code: 200, data: [{ DistrictID: 55, DistrictName: 'Quận Cũ Sáu Tư' }] }
  if (url.includes('master-data/ward')) return { code: 200, data: [{ WardCode: 'OLD1', WardName: 'Phường Xưa Sáu Tư' }] }
  if (url.includes('shipping-order/fee')) return { code: 200, data: fee }
  if (url.includes('shipping-order/create')) return { code: 200, data: { order_code: 'GHN64', total_fee: 32000 } }
  throw new Error(`URL chua mock: ${url}`)
}

test('resolveAddress v3: tinh -> phuong, phan trang, khop ca extension_names', async () => {
  await withGhn(v3Handler(), async ({ resolveAddress }, calls) => {
    assert.deepEqual(
      await resolveAddress({ province: PROV_A.name, ward: 'Phường Một Sáu Tư' }),
      { wardId: 1 }
    )
    // Khong dau, khong tien to, ten tinh theo extension_names
    assert.deepEqual(
      await resolveAddress({ province: 'TP Test 64', ward: 'hai sau tu' }),
      { wardId: 2 }
    )
    // Ten phuong chi trung extension_names
    assert.deepEqual(
      await resolveAddress({ province: PROV_A.name, ward: 'Phường Tên Cũ Sáu Tư', ward_code: '99999' }),
      { wardId: 3 }
    )
    const pages = calls.filter(c => c.url.includes('ward/all-by-province-id')).map(c => c.body.offset)
    // Trang thu 3 rong -> dung; lan sau dung cache
    assert.deepEqual(pages, [0, 200, 203], 'lay 200/lan toi trang rong, sau do dung cache')
  })
})

test('ghn quote: body fee co to_* va from_* (diem lay hang)', async () => {
  await withGhn(v3Handler(), async ({ default: ghn }, calls) => {
    const r = await ghn.quote({
      from: { province: PROV_A.name, ward: 'Phường Hai Sáu Tư', province_code: '01', ward_code: '00001' },
      to: { province: PROV_A.name, ward: 'Phường Một Sáu Tư' },
      weightGrams: 500
    })
    assert.equal(r.feeVnd, 32000)
    const fee = calls.find(c => c.url.includes('v2/shipping-order/fee'))
    assert.deepEqual([fee.body.to_ward_id_v2, fee.body.is_new_to_address], [1, true])
    assert.deepEqual([fee.body.from_ward_id_v2, fee.body.is_new_from_address], [2, true])
    assert.ok(!('to_district_id' in fee.body) && !('from_district_id' in fee.body))
  })
})

test('ghn createShipment: gui them id quan/ma phuong ben canh ten', async () => {
  await withGhn(v3Handler(), async ({ default: ghn }, calls) => {
    const r = await ghn.createShipment({
      order: { id: 1, order_number: 'ORD-64' },
      shop: { name: 'Shop 64', contact_phone: '0900000064' },
      from: { province: PROV_A.name, ward: 'Phường Hai Sáu Tư', address: '1 Pho' },
      to: { province: PROV_A.name, ward: 'Phường Một Sáu Tư', address: '2 Pho' },
      receiver: { name: 'Khach', phone: '0911111164' },
      weightGrams: 300,
      codVnd: 0,
      items: [{ name: 'Hang', quantity: 1, weight: 300 }]
    })
    assert.equal(r.trackingCode, 'GHN64')
    const body = calls.find(c => c.url.includes('v2/shipping-order/create')).body
    assert.deepEqual([body.to_ward_id_v2, body.is_new_to_address], [1, true])
    assert.deepEqual([body.from_ward_id_v2, body.is_new_from_address], [2, true])
    assert.equal(body.to_ward_name, 'Phường Một Sáu Tư')
    assert.equal(body.from_province_name, PROV_A.name)
  })
})

test('ghn quote loi thi nem AppError', async () => {
  const to = { province: PROV_A.name, ward: 'Phường Một Sáu Tư' }
  const from = { province: PROV_A.name, ward: 'Phường Hai Sáu Tư' }
  await withGhn(v3Handler(), async ({ default: ghn, resolveAddress }) => {
    // Tinh khong ton tai
    await assert.rejects(() => ghn.quote({ from, to: { province: 'Tỉnh Không Có Sáu Tư', ward: 'X' }, weightGrams: 1 }), /GHN/)
    // Phuong khong ton tai / thieu phuong (duong v3)
    await assert.rejects(() => resolveAddress({ province: PROV_A.name, ward: 'Phường Ma Sáu Tư' }), /GHN/)
    await assert.rejects(() => resolveAddress({ province: PROV_A.name }), /GHN/)
  })
  // Loi mang khi lay phuong (tinh B chua co trong cache) va khi bao phi
  await withGhn(
    (url, body) => {
      if (url.includes('v3/master-data/province/all')) return v3Handler()(url, body)
      if (url.includes('ward/all-by-province-id') && body.province_id === PROV_A._id) return v3Handler()(url, body)
      throw new TypeError('fetch failed')
    },
    async ({ default: ghn }) => {
      await assert.rejects(
        () => ghn.quote({ from, to: { province: PROV_B.name, ward: 'Phường Bất Kỳ' }, weightGrams: 1 }),
        /GHN/
      )
      await assert.rejects(() => ghn.quote({ from, to, weightGrams: 1 }), /GHN/)
    }
  )
})

test('dia chi cu (co district, khong ward_code) van di duong v2, ke ca thieu phuong', async () => {
  await withGhn(v3Handler(), async ({ default: ghn, resolveAddress }, calls) => {
    assert.deepEqual(
      await resolveAddress({ province: PROV_C.ProvinceName, district: 'Quận Cũ Sáu Tư', ward: 'Phường Xưa Sáu Tư' }),
      { districtId: 55, wardCode: 'OLD1' }
    )
    const noWard = await resolveAddress({ province: PROV_C.ProvinceName, district: 'Quận Cũ Sáu Tư' })
    assert.equal(noWard.districtId, 55)
    assert.equal(noWard.wardCode, undefined)
    assert.ok(calls.some(c => /public-api\/master-data\/district/.test(c.url)), 'goi API v2 quan/huyen')
    assert.equal((await ghn.quote({
      from: { province: PROV_C.ProvinceName, district: 'Quận Cũ Sáu Tư' },
      to: { province: PROV_C.ProvinceName, district: 'Quận Cũ Sáu Tư', ward: 'Phường Xưa Sáu Tư' },
      weightGrams: 500
    })).feeVnd, 32000)
    const fee = calls.find(c => c.url.includes('v2/shipping-order/fee'))
    assert.equal(fee.body.to_district_id, 55)
    assert.equal(fee.body.from_district_id, 55)
    assert.ok(!fee.body.is_new_to_address && !fee.body.is_new_from_address)
    // A new address of the buyer with an old one of the shop: each side keeps its own scheme
    calls.length = 0
    await ghn.quote({
      from: { province: PROV_C.ProvinceName, district: 'Quận Cũ Sáu Tư', ward: 'Phường Xưa Sáu Tư' },
      to: { province: PROV_A.name, ward: 'Phường Một Sáu Tư' },
      weightGrams: 500
    })
    const mixed = calls.find(c => c.url.includes('v2/shipping-order/fee')).body
    assert.deepEqual([mixed.to_ward_id_v2, mixed.is_new_to_address], [1, true])
    assert.deepEqual([mixed.from_district_id, mixed.from_ward_code, mixed.is_new_from_address], [55, 'OLD1', undefined])
  })
})

// Handler v3 dung chung cho cac test duoi: tinh tu chon, phuong do wardsFor tra ve
const v3WardsHandler = wardsFor => (url, body) => {
  if (url.includes('v3/master-data/province/all')) return { code: 200, data: PROVINCES_V3 }
  if (url.includes('v3/master-data/ward/all-by-province-id')) return { code: 200, data: wardsFor(body) }
  throw new Error(`URL chua mock: ${url}`)
}
const manyWards = (prefix, n) =>
  Array.from({ length: n }, (_, i) => ({ _id: i, name: `Phường ${prefix} Số ${i}` }))

test('v3 phuong: GHN bo qua offset (trang nao cung giong nhau) -> khong nhan ban, so lan goi co han', async () => {
  const rows = manyWards('D', 250)
  await withGhn(
    v3WardsHandler(() => rows),
    async ({ resolveAddress }, calls) => {
      assert.deepEqual(
        await resolveAddress({ province: PROV_D.name, ward: 'Phường D Số 230' }),
        { wardId: 230 }
      )
      const n = calls.filter(c => c.url.includes('ward/all-by-province-id')).length
      assert.ok(n <= 3, `so lan goi phuong phai co han, thuc te ${n}`)
    }
  )
})

test('v3 phuong: GHN gioi han 100 dong/trang -> van lay du phuong sau 100 dong dau', async () => {
  const rows = manyWards('E', 260)
  await withGhn(
    v3WardsHandler(body => rows.slice(body.offset, body.offset + Math.min(body.limit, 100))),
    async ({ resolveAddress }) => {
      assert.deepEqual(
        await resolveAddress({ province: PROV_E.name, ward: 'Phường E Số 150' }),
        { wardId: 150 }
      )
      assert.equal((await resolveAddress({ province: PROV_E.name, ward: 'Phường E Số 259' })).wardId, 259)
    }
  )
})

test('v3 phuong: hai ten chi khac dau ("Tân Thành"/"Tân Thạnh") chon dung theo dau', async () => {
  const rows = [
    // extension_names ngan khong duoc coi la trung nguyen van voi "Xã Tân Thạnh"
    { _id: 61, name: 'Xã Tân Thành', extension_names: ['Thạnh'] },
    { _id: 62, name: 'Xã Tân Thạnh' }
  ]
  await withGhn(
    v3WardsHandler(body => (body.offset === 0 ? rows : [])),
    async ({ resolveAddress }) => {
      const at = ward => resolveAddress({ province: PROV_F.name, ward })
      assert.equal((await at('Xã Tân Thạnh')).wardId, 62)
      assert.equal((await at('Xã Tân Thành')).wardId, 61)
      // Khong tien to / co dau cau van so theo dau
      assert.equal((await at('Tân Thạnh')).wardId, 62)
      assert.equal((await at('Xã Tân Thạnh.')).wardId, 62)
      // Go khong dau thi mo ho -> bao loi, khong doan
      await assert.rejects(() => at('tan thanh'), /mo ho/)
    }
  )
})
