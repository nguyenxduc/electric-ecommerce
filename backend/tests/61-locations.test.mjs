// Danh mục địa chỉ 2 cấp (tỉnh → phường/xã) và API /api/locations.
// Số liệu đối chiếu với data/vn-admin-units.json build ngày 2026-12-17.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { req } from './helpers.mjs'
import { deaccent } from '../lib/vietnamese.js'
import {
  listProvinces,
  listWards,
  matchByName,
  applyAddressCodes,
  normalizeAdminName,
  adminNameKeys,
  sameAdminName,
  sameAccentedAdminName
} from '../services/location.service.js'

const KEYS = {
  provinceKey: 'province',
  wardKey: 'ward',
  provinceCodeKey: 'province_code',
  wardCodeKey: 'ward_code'
}

test('listProvinces: 34 tỉnh, tổng 3321 phường/xã', () => {
  const provinces = listProvinces()
  assert.equal(provinces.length, 34)
  assert.deepEqual(provinces.find(p => p.code === '01'), { code: '01', name: 'Thành phố Hà Nội' })
  const total = provinces.reduce((n, p) => n + listWards(p.code).length, 0)
  assert.equal(total, 3321)
})

test('listWards: phường của Hà Nội, tỉnh lạ trả null', () => {
  assert.ok(listWards('01').some(w => w.code === '00004' && w.name === 'Phường Ba Đình'))
  assert.equal(listWards('99'), null)
})

test('normalizeAdminName bỏ dấu và tiền tố hành chính', () => {
  assert.equal(normalizeAdminName('TP. Hồ Chí Minh'), 'ho chi minh')
  assert.equal(normalizeAdminName('Thành phố Hà Nội'), 'ha noi')
  assert.equal(normalizeAdminName('Phường Ba Đình'), 'ba dinh')
  assert.equal(normalizeAdminName('Đặc khu Phú Quốc'), 'phu quoc')
})

test('normalizeAdminName không cắt chữ đầu của tên thật trùng tiền tố khi bỏ dấu', () => {
  assert.equal(normalizeAdminName('Tịnh Biên'), 'tinh bien')
  assert.equal(normalizeAdminName('Phương Liệt'), 'phuong liet')
  assert.equal(normalizeAdminName('Phường Phương Liệt'), 'phuong liet')
  assert.equal(normalizeAdminName('Quan Sơn'), 'quan son')
  assert.equal(normalizeAdminName('Xã Quan Sơn'), 'quan son')
  assert.equal(normalizeAdminName('Xà Phiên'), 'xa phien')
  assert.equal(normalizeAdminName('Tĩnh Túc'), 'tinh tuc')
  // Hoàn toàn không dấu thì vẫn coi là tiền tố (hành vi cũ), adminNameKeys giữ cả hai khả năng
  assert.equal(normalizeAdminName('phuong ba dinh'), 'ba dinh')
  assert.ok(adminNameKeys('phuong liet').includes('phuong liet'))
  assert.ok(sameAdminName('Phường Phương Liệt', 'Phương Liệt'))
  assert.ok(sameAdminName('Phường Phương Liệt', 'phuong liet'))
  assert.ok(sameAdminName('Xã Quan Sơn', 'Quan Son'))
  assert.ok(!sameAdminName('Phường Phương Liệt', 'Phường Ba Đình'))
})

test('sameAccentedAdminName: so theo dấu, bỏ tiền tố và dấu câu', () => {
  assert.ok(sameAccentedAdminName('Xã Tân Thạnh', 'Tân Thạnh'))
  assert.ok(sameAccentedAdminName('Xã Tân Thạnh', 'xã  tân thạnh.'))
  assert.ok(sameAccentedAdminName('Phường Phương Liệt', 'Phương Liệt'))
  assert.ok(!sameAccentedAdminName('Xã Tân Thạnh', 'Xã Tân Thành'))
  // Tên ngắn không được coi là trùng chỉ vì là đuôi của tên dài
  assert.ok(!sameAccentedAdminName('Xã Tân Thạnh', 'Thạnh'))
  assert.ok(!sameAccentedAdminName('', ''))
})

test('matchByName: phường có chữ đầu trùng tiền tố', () => {
  const ward = name => listWards('01').find(w => w.name === name).code
  assert.equal(matchByName({ province: 'Hà Nội', ward: 'Phương Liệt' }).ward_code, ward('Phường Phương Liệt'))
  assert.equal(matchByName({ province: 'Ha Noi', ward: 'phuong liet' }).ward_code, ward('Phường Phương Liệt'))
})

// Mọi phường, gõ bỏ tiền tố "Phường/Xã/Đặc khu" (như địa chỉ cũ và tên GHN), đều khớp đúng
const UNITS = JSON.parse(readFileSync(new URL('../data/vn-admin-units.json', import.meta.url), 'utf8'))
const PREFIX = /^(Phường|Xã|xã|Đặc khu)\s+/

test('matchByName: toàn bộ 3321 phường khớp khi bỏ tiền tố', () => {
  const misses = []
  const ambiguous = []
  for (const p of UNITS) {
    const keyCount = new Map()
    for (const w of p.wards) {
      const k = normalizeAdminName(w.name)
      keyCount.set(k, (keyCount.get(k) ?? 0) + 1)
    }
    for (const w of p.wards) {
      const bare = w.name.replace(PREFIX, '')
      const got = matchByName({ province: p.name, ward: bare })
      // Ngoại lệ duy nhất: tên trần không dấu trùng với phường khác khi bỏ dấu
      // ("Thanh An" vs "Thạnh An") → phải trả null, không đoán
      const expected =
        deaccent(bare) === bare && keyCount.get(normalizeAdminName(w.name)) > 1 ? null : w.code
      if (expected === null) ambiguous.push(w.name)
      if (got.province_code !== p.code || got.ward_code !== expected) misses.push(`${p.code} ${w.name}`)
    }
  }
  assert.deepEqual(misses, [])
  assert.deepEqual(ambiguous, ['Xã Thanh An'])
})

test('matchByName: gõ không dấu thì đúng hoặc null, không bao giờ nhầm phường', () => {
  const wrong = []
  let unresolved = 0
  for (const p of UNITS) {
    for (const w of p.wards) {
      const got = matchByName({ province: deaccent(p.name), ward: deaccent(w.name.replace(PREFIX, '')) })
      if (got.ward_code === null) unresolved++
      else if (got.ward_code !== w.code) wrong.push(`${p.code} ${w.name} -> ${got.ward_code}`)
    }
  }
  assert.deepEqual(wrong, [])
  // Chỉ các cặp trùng tên khi bỏ dấu mới không phân giải được
  assert.ok(unresolved <= 20, `unresolved=${unresolved}`)
})

test('matchByName: khớp theo tên không dấu, tên lạ trả null', () => {
  assert.deepEqual(matchByName({ province: 'Ha Noi', ward: 'ba dinh' }), {
    province_code: '01',
    ward_code: '00004'
  })
  assert.equal(matchByName({ province: 'TP. Hồ Chí Minh' }).province_code, '79')
  assert.equal(matchByName({ province: 'Đà Nẵng' }).province_code, '48')
  assert.deepEqual(matchByName({ province: 'Atlantis', ward: 'Nowhere' }), {
    province_code: null,
    ward_code: null
  })
})

test('matchByName: hai phường trùng khi bỏ dấu được phân biệt bằng dấu', () => {
  // TP.HCM có cả "Xã Thanh An" và "Xã Thạnh An"
  const a = matchByName({ province: 'Hồ Chí Minh', ward: 'Xã Thanh An' }).ward_code
  const b = matchByName({ province: 'Hồ Chí Minh', ward: 'Thạnh An' }).ward_code
  assert.ok(a && b && a !== b)
  // Tây Ninh (80) có "Xã Tân Thành" và "Xã Tân Thạnh": gõ không dấu thì không đoán bừa
  assert.equal(matchByName({ province: 'Tay Ninh', ward: 'tan thanh' }).ward_code, null)
  assert.ok(matchByName({ province: 'Tay Ninh', ward: 'Tân Thạnh' }).ward_code)
})

test('applyAddressCodes: mã hợp lệ ghi đè tên bằng tên chuẩn', () => {
  const r = applyAddressCodes(
    { province_code: '01', ward_code: '00004', province: 'x', ward: 'y', line1: '1 Ngõ A' },
    KEYS
  )
  assert.equal(r.ok, true)
  assert.equal(r.data.province, 'Thành phố Hà Nội')
  assert.equal(r.data.ward, 'Phường Ba Đình')
  assert.equal(r.data.province_code, '01')
  assert.equal(r.data.ward_code, '00004')
  assert.equal(r.data.line1, '1 Ngõ A')
})

test('applyAddressCodes: chỉ có ward_code thì suy ra tỉnh', () => {
  const r = applyAddressCodes({ ward_code: '00004' }, KEYS)
  assert.equal(r.ok, true)
  assert.equal(r.data.province_code, '01')
  assert.equal(r.data.province, 'Thành phố Hà Nội')
})

test('applyAddressCodes: chỉ có province_code thì ward_code null, giữ tên phường', () => {
  const r = applyAddressCodes({ province_code: '48', province: 'dn', ward: 'Phường Tự Do' }, KEYS)
  assert.equal(r.ok, true)
  assert.equal(r.data.province, 'Thành phố Đà Nẵng')
  assert.equal(r.data.ward_code, null)
  assert.equal(r.data.ward, 'Phường Tự Do')
})

test('applyAddressCodes: phường khác tỉnh hoặc mã bịa bị từ chối', () => {
  assert.equal(applyAddressCodes({ province_code: '79', ward_code: '00004' }, KEYS).ok, false)
  assert.equal(applyAddressCodes({ province_code: '01', ward_code: '99999' }, KEYS).ok, false)
  assert.equal(applyAddressCodes({ province_code: '99' }, KEYS).ok, false)
  const r = applyAddressCodes({ ward_code: 'abc' }, KEYS)
  assert.equal(r.ok, false)
  assert.match(r.message, /ward_code/)
})

test('applyAddressCodes: tên không mã thì mã null, không có gì thì trả nguyên', () => {
  const r = applyAddressCodes({ province: 'Ha Noi', ward: 'Ba Dinh' }, KEYS)
  assert.equal(r.ok, true)
  assert.equal(r.data.province_code, null)
  assert.equal(r.data.ward_code, null)
  assert.equal(r.data.province, 'Ha Noi')
  assert.equal(r.data.ward, 'Ba Dinh')

  const input = { line1: 'x' }
  assert.deepEqual(applyAddressCodes(input, KEYS), { ok: true, data: { line1: 'x' } })
})

test('applyAddressCodes: dùng được với khoá pickup_* của Shop', () => {
  const r = applyAddressCodes(
    { pickup_province_code: '01', pickup_ward_code: '00004', province: 'giữ nguyên' },
    {
      provinceKey: 'pickup_province',
      wardKey: 'pickup_ward',
      provinceCodeKey: 'pickup_province_code',
      wardCodeKey: 'pickup_ward_code'
    }
  )
  assert.equal(r.ok, true)
  assert.equal(r.data.pickup_province, 'Thành phố Hà Nội')
  assert.equal(r.data.pickup_ward, 'Phường Ba Đình')
  assert.equal(r.data.province, 'giữ nguyên')
})

test('GET /locations/provinces trả 34 tỉnh, cache 1 ngày', async () => {
  const res = await fetch(`${process.env.API_URL || 'http://localhost:3000/api'}/locations/provinces`)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'public, max-age=86400')
  const json = await res.json()
  assert.equal(json.success, true)
  assert.equal(json.data.length, 34)
})

test('GET /locations/provinces/:code/wards', async () => {
  const ok = await req('/locations/provinces/01/wards')
  assert.equal(ok.status, 200)
  assert.ok(ok.json.data.some(w => w.code === '00004'))

  const missing = await req('/locations/provinces/99/wards')
  assert.equal(missing.status, 404)
  assert.equal(missing.json.success, false)
})
