import test from 'node:test'
import assert from 'node:assert/strict'
import { req } from './helpers.mjs'
import { tokenize } from '../lib/productSearch.js'

// Catalog seed co nhieu doi may cung ten (Apple Watch Series 9 / 12 / SE 3 /
// Ultra 4). Hai loi chi lo ra khi catalog lon:
//  - tokenize bo moi token 1 ky tu, mat so doi may "9";
//  - nhanh trigram xep theo max(word_similarity): moi ten chua "apple" hoa 1.0,
//    LIMIT cat ngau nhien nen ten khop du ca cau co the rot ra ngoai.

const search = async q => {
  const res = await req(`/products/search?query=${encodeURIComponent(q)}&limit=10`)
  assert.equal(res.status, 200)
  return (res.json.products ?? []).map(p => p.name)
}

test('tokenize giu so don, van bo chu cai le', () => {
  assert.deepEqual(tokenize('Apple Watch Series 9'), ['apple', 'watch', 'series', '9'])
  assert.deepEqual(tokenize('x 7 ab'), ['7', 'ab'])
})

test('go dung ten "Apple Watch Series 9" thi ra dung may o vi tri dau', async () => {
  const names = await search('Apple Watch Series 9')
  assert.equal(names[0], 'Apple Watch Series 9', names.join(', '))
})

test('hoi bang tieng Viet "chuot khong day" ra chuot, khong ra laptop', async () => {
  const names = await search('chuột không dây')
  assert.ok(names.length > 0, 'khong co ket qua')
  assert.match(names[0], /mouse/i, names.join(', '))
})
