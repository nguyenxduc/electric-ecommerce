import test from 'node:test'
import assert from 'node:assert/strict'
import { buildComparisonCatalog, compareProductsWithAi } from '../ai/productComparison.js'
import { sanitizeAssistantText } from '../ai/imageSearch.js'
import { contentToText } from '../ai/geminiConfig.js'

// So lieu gui cho Gemini va cach doc cau tra loi. Ham thuan, khong goi Gemini.

// Controller dua thang ban ghi DB: gia la USD, `discount` la SO TIEN giam (khong phai %)
test('so sanh AI: model nhan gia sau giam bang VND va % giam', () => {
  const [item] = buildComparisonCatalog([
    { id: 1n, name: 'Galaxy S25 Edge', price: '1178', discount: '458.4' }
  ])
  assert.equal(item.final_price_vnd, 17_990_000)
  assert.equal(item.discount_percent, 39)
})

// Trang so sanh tu ve gia, sao, so da ban, giam gia, mau tu DB; AI hay viet lai cac dong do
test('so sanh AI: bo dong trung voi dong co san tren trang, giu thong so that', async () => {
  const features = ['Price', 'Final price (VND)', 'User rating', 'Units sold', 'Discount', 'Colors', 'IP rating', 'Color gamut', 'RAM']
  const values = [{ product_id: 1, value: 'x' }, { product_id: 2, value: 'y' }]
  const content = JSON.stringify({ summary: 's', rows: features.map(feature => ({ feature, values })) })
  const model = { stream: async () => (async function* () { yield { content } })() }
  const { rows } = await compareProductsWithAi([{ id: 1n, name: 'A' }, { id: 2n, name: 'B' }], { createModel: () => model })
  assert.deepEqual(rows.map(r => r.feature), ['IP rating', 'Color gamut', 'RAM'])
})

test('nhan xet tim bang anh: cat o ranh gioi tu, khong cat giua chu', () => {
  assert.equal(sanitizeAssistantText('ngan gon'), 'ngan gon')
  const out = sanitizeAssistantText('Man hinh sac net, thiet ke dang cap va ben bi', 30)
  assert.equal(out, 'Man hinh sac net, thiet ke…')
  assert.ok(out.length <= 31)
})

// Gemini 3.5 co luc tra cau tra loi thanh nhieu phan; ghep sai thi JSON hong:
// so sanh AI bao 502, kiem duyet an nham danh gia sach.
test('cau tra loi nhieu phan cua Gemini van doc duoc JSON', () => {
  const parts = [
    { type: 'text', text: '```json\n{"allowed": true,' },
    { type: 'text', text: ' "reason": ""}\n```' }
  ]
  const text = contentToText(parts)
  assert.deepEqual(JSON.parse(text.match(/\{[\s\S]*\}/)[0]), { allowed: true, reason: '' })
  assert.equal(contentToText('chuoi thuong'), 'chuoi thuong')
  assert.equal(contentToText(undefined), '')
})
