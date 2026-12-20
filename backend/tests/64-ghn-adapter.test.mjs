// Adapter GHN: tra id quan/ma phuong bang danh muc v3 (tinh -> phuong), bao phi va
// tao van don gui ca diem lay hang. GHN gia lap bang cach thay globalThis.fetch,
// khong goi mang that. Ten tinh/phuong gia de cache master 24h cua module khong
// dung du lieu cua test khac.
import test from 'node:test'
import assert from 'node:assert/strict'

const KEYS = ['GHN_TOKEN', 'GHN_SHOP_ID', 'GHN_API_BASE']
const PROV_A = { ProvinceID: 9101, ProvinceName: 'Thành phố Test Sáu Tư', NameExtension: ['TP Test 64'] }
const PROV_B = { ProvinceID: 9102, ProvinceName: 'Tỉnh Mạng Lỗi Sáu Tư' }
const PROV_C = { ProvinceID: 9103, ProvinceName: 'Tỉnh Cũ Sáu Tư' }
// Tinh D/E/F cho cac test phan trang bat thuong va ten chi khac dau. Phai co san
// trong danh sach tinh ngay tu dau vi danh sach tinh bi cache 24h.
const PROV_D = { ProvinceID: 9104, ProvinceName: 'Tỉnh Bỏ Offset Sáu Tư' }
const PROV_E = { ProvinceID: 9105, ProvinceName: 'Tỉnh Giới Hạn Trang Sáu Tư' }
const PROV_F = { ProvinceID: 9106, ProvinceName: 'Tỉnh Trùng Dấu Sáu Tư' }
const PROVINCES_V3 = [PROV_A, PROV_B, PROV_D, PROV_E, PROV_F]

// Tinh A: trang dau 200 phuong dem de kiem phan trang, trang sau moi co phuong can tim
const filler = Array.from({ length: 200 }, (_, i) => ({ WardCode: `F${i}`, WardName: `Phường Đệm ${i}`, DistrictID: 1 }))
const wardsA = [
  { WardCode: 'W1', WardName: 'Phường Một Sáu Tư', DistrictID: 7 },
  { WardCode: 'W2', WardName: 'Phường Hai Sáu Tư', DistrictID: 8 },
  { WardCode: 'W3', WardName: 'Phường Tên Mới Sáu Tư', DistrictID: 9, NameExtension: ['Phường Tên Cũ Sáu Tư'] },
  { WardCode: 'W4', WardName: 'Phường Không Quận Sáu Tư' }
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
    if (body.province_id !== PROV_A.ProvinceID) return { code: 200, data: [] }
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

test('resolveAddress v3: tinh -> phuong, phan trang, khop ca NameExtension', async () => {
  await withGhn(v3Handler(), async ({ resolveAddress }, calls) => {
    assert.deepEqual(
      await resolveAddress({ province: PROV_A.ProvinceName, ward: 'Phường Một Sáu Tư' }),
      { provinceId: 9101, districtId: 7, wardCode: 'W1' }
    )
    // Khong dau, khong tien to, ten tinh theo NameExtension
    assert.deepEqual(
      await resolveAddress({ province: 'TP Test 64', ward: 'hai sau tu' }),
      { provinceId: 9101, districtId: 8, wardCode: 'W2' }
    )
    // Ten phuong chi trung NameExtension
    assert.deepEqual(
      await resolveAddress({ province: PROV_A.ProvinceName, ward: 'Phường Tên Cũ Sáu Tư', ward_code: '99999' }),
      { provinceId: 9101, districtId: 9, wardCode: 'W3' }
    )
    const pages = calls.filter(c => c.url.includes('ward/all-by-province-id')).map(c => c.body.offset)
    // Trang thu 3 rong -> dung; lan sau dung cache
    assert.deepEqual(pages, [0, 200, 204], 'lay 200/lan toi trang rong, sau do dung cache')
  })
})

test('ghn quote: body fee co to_* va from_* (diem lay hang)', async () => {
  await withGhn(v3Handler(), async ({ default: ghn }, calls) => {
    const r = await ghn.quote({
      from: { province: PROV_A.ProvinceName, ward: 'Phường Hai Sáu Tư', province_code: '01', ward_code: '00001' },
      to: { province: PROV_A.ProvinceName, ward: 'Phường Một Sáu Tư' },
      weightGrams: 500
    })
    assert.equal(r.feeVnd, 32000)
    const fee = calls.find(c => c.url.includes('v2/shipping-order/fee'))
    assert.equal(fee.body.to_district_id, 7)
    assert.equal(fee.body.to_ward_code, 'W1')
    assert.equal(fee.body.from_district_id, 8)
    assert.equal(fee.body.from_ward_code, 'W2')
  })
})

test('ghn createShipment: gui them id quan/ma phuong ben canh ten', async () => {
  await withGhn(v3Handler(), async ({ default: ghn }, calls) => {
    const r = await ghn.createShipment({
      order: { id: 1, order_number: 'ORD-64' },
      shop: { name: 'Shop 64', contact_phone: '0900000064' },
      from: { province: PROV_A.ProvinceName, ward: 'Phường Hai Sáu Tư', address: '1 Pho' },
      to: { province: PROV_A.ProvinceName, ward: 'Phường Một Sáu Tư', address: '2 Pho' },
      receiver: { name: 'Khach', phone: '0911111164' },
      weightGrams: 300,
      codVnd: 0,
      items: [{ name: 'Hang', quantity: 1, weight: 300 }]
    })
    assert.equal(r.trackingCode, 'GHN64')
    const body = calls.find(c => c.url.includes('v2/shipping-order/create')).body
    assert.equal(body.from_district_id, 8)
    assert.equal(body.from_ward_code, 'W2')
    assert.equal(body.to_district_id, 7)
    assert.equal(body.to_ward_code, 'W1')
    assert.equal(body.to_ward_name, 'Phường Một Sáu Tư')
    assert.equal(body.from_province_name, PROV_A.ProvinceName)
  })
})

test('ghn quote loi thi nem AppError', async () => {
  const to = { province: PROV_A.ProvinceName, ward: 'Phường Một Sáu Tư' }
  const from = { province: PROV_A.ProvinceName, ward: 'Phường Hai Sáu Tư' }
  await withGhn(v3Handler(), async ({ default: ghn, resolveAddress }) => {
    // Phuong khong co DistrictID
    await assert.rejects(() => ghn.quote({ from, to: { ...to, ward: 'Phường Không Quận Sáu Tư' }, weightGrams: 1 }), /GHN/)
    // Tinh khong ton tai
    await assert.rejects(() => ghn.quote({ from, to: { province: 'Tỉnh Không Có Sáu Tư', ward: 'X' }, weightGrams: 1 }), /GHN/)
    // Phuong khong ton tai / thieu phuong (duong v3)
    await assert.rejects(() => resolveAddress({ province: PROV_A.ProvinceName, ward: 'Phường Ma Sáu Tư' }), /GHN/)
    await assert.rejects(() => resolveAddress({ province: PROV_A.ProvinceName }), /GHN/)
  })
  // Loi mang khi lay phuong (tinh B chua co trong cache) va khi bao phi
  await withGhn(
    (url, body) => {
      if (url.includes('v3/master-data/province/all')) return v3Handler()(url, body)
      if (url.includes('ward/all-by-province-id') && body.province_id === PROV_A.ProvinceID) return v3Handler()(url, body)
      throw new TypeError('fetch failed')
    },
    async ({ default: ghn }) => {
      await assert.rejects(
        () => ghn.quote({ from, to: { province: PROV_B.ProvinceName, ward: 'Phường Bất Kỳ' }, weightGrams: 1 }),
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
      { provinceId: 9103, districtId: 55, wardCode: 'OLD1' }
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
  })
})

// Handler v3 dung chung cho cac test duoi: tinh tu chon, phuong do wardsFor tra ve
const v3WardsHandler = wardsFor => (url, body) => {
  if (url.includes('v3/master-data/province/all')) return { code: 200, data: PROVINCES_V3 }
  if (url.includes('v3/master-data/ward/all-by-province-id')) return { code: 200, data: wardsFor(body) }
  throw new Error(`URL chua mock: ${url}`)
}
const manyWards = (prefix, n) =>
  Array.from({ length: n }, (_, i) => ({ WardCode: `${prefix}${i}`, WardName: `Phường ${prefix} Số ${i}`, DistrictID: 100 + i }))

test('v3 phuong: GHN bo qua offset (trang nao cung giong nhau) -> khong nhan ban, so lan goi co han', async () => {
  const rows = manyWards('D', 250)
  await withGhn(
    v3WardsHandler(() => rows),
    async ({ resolveAddress }, calls) => {
      assert.deepEqual(
        await resolveAddress({ province: PROV_D.ProvinceName, ward: 'Phường D Số 230' }),
        { provinceId: 9104, districtId: 330, wardCode: 'D230' }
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
        await resolveAddress({ province: PROV_E.ProvinceName, ward: 'Phường E Số 150' }),
        { provinceId: 9105, districtId: 250, wardCode: 'E150' }
      )
      assert.equal((await resolveAddress({ province: PROV_E.ProvinceName, ward: 'Phường E Số 259' })).wardCode, 'E259')
    }
  )
})

test('v3 phuong: hai ten chi khac dau ("Tân Thành"/"Tân Thạnh") chon dung theo dau', async () => {
  const rows = [
    // NameExtension ngan khong duoc coi la trung nguyen van voi "Xã Tân Thạnh"
    { WardCode: 'F1', WardName: 'Xã Tân Thành', DistrictID: 61, NameExtension: ['Thạnh'] },
    { WardCode: 'F2', WardName: 'Xã Tân Thạnh', DistrictID: 62 }
  ]
  await withGhn(
    v3WardsHandler(body => (body.offset === 0 ? rows : [])),
    async ({ resolveAddress }) => {
      const at = ward => resolveAddress({ province: PROV_F.ProvinceName, ward })
      assert.equal((await at('Xã Tân Thạnh')).wardCode, 'F2')
      assert.equal((await at('Xã Tân Thành')).wardCode, 'F1')
      // Khong tien to / co dau cau van so theo dau
      assert.equal((await at('Tân Thạnh')).wardCode, 'F2')
      assert.equal((await at('Xã Tân Thạnh.')).wardCode, 'F2')
      // Go khong dau thi mo ho -> bao loi, khong doan
      await assert.rejects(() => at('tan thanh'), /mo ho/)
    }
  )
})
