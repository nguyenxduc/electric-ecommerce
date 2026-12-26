// What the assistant gets to read for one chat turn: the right products and the
// earlier messages. No Gemini call: only the two keyword branches run.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../lib/db.js'
import { normalizeText, slugifyText } from '../lib/vietnamese.js'
import { findSearchCandidateIds } from '../lib/productSearch.js'
import { retrieveHybrid } from '../ai/retrieval.js'
import { resolveTurn } from '../ai/turnContext.js'

after(() => prisma.$disconnect())

const products = await prisma.product.findMany({
  where: { deleted_at: null, is_active: true, shop: { status: 'active', deleted_at: null } },
  select: { id: true, name: true, category: { select: { name: true } } }
})
const fullNames = [...new Set(products.map(p => p.name))]
const byId = new Map(products.map(p => [String(p.id), p]))
const named = name => products.find(p => p.name === name) ?? assert.fail(`the seed has no "${name}"`)
const sameName = (a, b) => normalizeText(a) === normalizeText(b)

const user = content => ({ role: 'user', content })
const answerWith = (...items) => ({
  role: 'assistant',
  content: items.map(p => `${p.name}\nhttp://localhost:5173/product/${slugifyText(`${p.name}-p${p.id}`)}`).join('\n')
})
const turn = (...history) => resolveTurn(prisma, history, { topK: 5 })
const rowNames = t => t.rows.map(r => r.name)
const categories = t => [...new Set(t.rows.map(r => byId.get(String(r.id)).category.name))]

const LOQ = named('Lenovo LOQ 15IRX9')
const LEGION = products.find(p => /^Lenovo Legion/.test(p.name) && p.category.name === 'Laptops') ?? named('Dell 14 DC14250')
const gamingChat = [user('Tư vấn giúp tôi laptop chơi game tầm 30 triệu'), answerWith(LOQ, LEGION)]

test('search box: typing a full product name lists that product first', async () => {
  const wrong = []
  for (const name of fullNames) {
    const [first] = await findSearchCandidateIds(prisma, name, { limit: 5 })
    const got = byId.get(String(first))?.name ?? '(nothing)'
    if (!sameName(got, name)) wrong.push(`${name} -> ${got}`)
  }
  assert.deepEqual(wrong, [])
})

test('assistant: asking the price of a full product name reads that product first', async () => {
  const wrong = []
  for (const name of fullNames) {
    const [first] = await retrieveHybrid(prisma, `${name} giá bao nhiêu?`, { topK: 5 })
    if (!sameName(first?.name ?? '', name)) wrong.push(`${name} -> ${first?.name}`)
  }
  assert.deepEqual(wrong, [])
})

for (const [question, first, second] of [
  ['So sánh iPhone 16 với Samsung Galaxy S25 Edge', 'iPhone 16', 'Samsung Galaxy S25 Edge'],
  ['iPhone 16 Pro Max và Samsung Galaxy S25 Ultra máy nào pin tốt hơn?', 'iPhone 16 Pro Max', 'Samsung Galaxy S25 Ultra'],
  ['Galaxy S25 Edge với MacBook Air M5, cái nào nhẹ hơn?', 'Samsung Galaxy S25 Edge', /^MacBook Air M5/],
  ['MacBook hay iPad hợp để đi học?', /^MacBook/, /^iPad/],
  ['Xiaomi Mi Band 11 hay Huawei Band 11 rẻ hơn?', 'Xiaomi Mi Band 11', 'Huawei Band 11']
]) {
  test(`two products in one question both reach the assistant: ${question}`, async () => {
    const got = rowNames(await turn(user(question)))
    for (const wanted of [first, second]) {
      assert.ok(got.some(n => (wanted instanceof RegExp ? wanted.test(n) : n === wanted)), `${wanted} missing from ${got.join(' | ')}`)
    }
  })
}

for (const question of ['Máy đầu tiên còn mấy cái?', 'Máy này còn mấy cái?', 'Chơi game được không?', 'Bảo hành bao lâu?', 'Bản 16GB 512GB giá bao nhiêu?', 'Laptop này nặng bao nhiêu kg?']) {
  test(`a question about the products just shown keeps them and the history: ${question}`, async () => {
    const t = await turn(...gamingChat, user(question))
    assert.equal(t.topicShift, false)
    assert.deepEqual(rowNames(t).slice(0, 2), [LOQ.name, LEGION.name])
    assert.deepEqual(t.shownIds, [String(LOQ.id), String(LEGION.id)])
  })
}

test('the products shown two answers ago are still known when the last answer had no link', async () => {
  const t = await turn(...gamingChat, user('Máy này còn mấy cái?'), { role: 'assistant', content: 'Còn 47 máy.' }, user('Có màu gì?'))
  assert.equal(t.topicShift, false)
  assert.equal(rowNames(t)[0], LOQ.name)
})

test('an answer to "what will you use it for?" is searched together with the first request', async () => {
  const chat = [user('Tôi muốn mua laptop'), { role: 'assistant', content: 'Bạn cần máy để làm gì, ngân sách bao nhiêu?' }, user('Chơi game, tầm 30 triệu')]
  const searched = []
  const embedQuery = async text => {
    searched.push(text)
    throw new Error('no embedding in this test')
  }
  const t = await resolveTurn(prisma, chat, { topK: 5, embedQuery, onError: () => {} })
  assert.equal(t.topicShift, false)
  assert.deepEqual(searched, ['Tôi muốn mua laptop Chơi game, tầm 30 triệu'])
})

test('a long list in the last answer still leaves room for new results', async () => {
  const macbooks = products.filter(p => /^MacBook/.test(p.name)).slice(0, 5)
  const t = await turn(user('Tôi muốn mua laptop'), answerWith(...macbooks), user('Chơi game, tầm 30 triệu'))
  assert.deepEqual(rowNames(t).slice(0, 5), macbooks.map(p => p.name))
  assert.ok(t.rows.length > 5, 'no new product in the context')
})

test('comparing the shown product with a new one reads both', async () => {
  const t = await turn(...gamingChat, user('So với MacBook Air M5 thì sao?'))
  assert.equal(t.topicShift, false)
  assert.equal(rowNames(t)[0], LOQ.name)
  assert.ok(rowNames(t).some(n => /^MacBook Air M5/.test(n)), rowNames(t).join(' | '))
})

for (const [question, category] of [
  ['Có tai nghe chống ồn không?', 'Headphones'],
  ['iPhone nào rẻ nhất?', 'Smartphones']
]) {
  test(`a new subject drops the earlier products and history: ${question}`, async () => {
    const t = await turn(...gamingChat, user(question))
    assert.equal(t.topicShift, true)
    assert.deepEqual(t.shownIds, [])
    assert.deepEqual(categories(t), [category])
  })
}
