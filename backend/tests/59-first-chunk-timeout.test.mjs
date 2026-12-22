// Chatbot va so sanh AI khi Gemini qua tai: treo khong noi gi, hoac chen loi vao giua luong.
// Goi lai bang model du phong, van hong thi quay lai model chinh; khong lap chu; khong lam sap server.
// Dung model gia (khong goi Gemini), nen test chay nhanh va on dinh.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HumanMessage } from '@langchain/core/messages'
import { runModelTurn } from '../ai/agent.js'
import { createGeminiChatModel, hasGeminiApiKey } from '../ai/geminiConfig.js'
import { compareProductsWithAi } from '../ai/productComparison.js'
import { retrieveHybrid } from '../ai/retrieval.js'
import { prisma } from '../lib/db.js'

test.after(() => prisma.$disconnect())

const chunk = content => ({ content, concat(other) { return chunk(content + other.content) } })
const TREO = Symbol('treo toi khi bi huy')
const DUT = Symbol('dut giua luong')

// attempts: moi phan tu la mot luot goi, gom cac manh chu, TREO hoac DUT
const fakeModel = attempts => {
  let call = 0
  return {
    calls: () => call,
    async stream(_messages, { signal } = {}) {
      const plan = attempts[call++]
      return (async function* () {
        for (const piece of plan) {
          if (piece === DUT) throw new Error('503 giua luong')
          if (piece === TREO) {
            await new Promise((_, reject) => {
              signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
            })
          }
          yield chunk(piece)
        }
      })()
    }
  }
}

test('treo truoc chunk dau: huy va goi lai mot lan, tra ve ket qua lan hai', async () => {
  const model = fakeModel([[TREO], ['Xin ', 'chao']])
  const tokens = []
  const res = await runModelTurn(model, [], t => tokens.push(t), { timeoutMs: 50 })
  assert.equal(model.calls(), 2)
  assert.equal(res.content, 'Xin chao')
  assert.deepEqual(tokens, ['Xin ', 'chao'])
})

test('treo ca ba lan: nem loi, khong goi mai', async () => {
  const model = fakeModel([[TREO], [TREO], [TREO]])
  await assert.rejects(runModelTurn(model, [], () => {}, { timeoutMs: 30 }), /Gemini silent/)
  assert.equal(model.calls(), 3)
})

// 2026-12-22, ngay truoc luc quay demo: model chinh im 8 giay, model du phong dut luong, nguoi dung nhan loi 500
test('hai model hong lien tiep: quay lai model chinh, van tra loi duoc', async () => {
  const model = fakeModel([[TREO], ['Chao ban']])
  let shown = ''
  const res = await runModelTurn(model, [], t => (shown += t), {
    timeoutMs: 50,
    createBackup: () => fakeModel([['Xin ', DUT]]),
    onReset: () => (shown = '')
  })
  assert.equal(res.content, 'Chao ban')
  assert.equal(shown, 'Chao ban')
})

test('co chunk ngay: khong goi lai', async () => {
  const model = fakeModel([['ok']])
  const res = await runModelTurn(model, [], () => {}, { timeoutMs: 50 })
  assert.equal(res.content, 'ok')
  assert.equal(model.calls(), 1)
})

test('luot goi lai dung model du phong, model chinh khoe thi khong dung toi', async () => {
  const backup = fakeModel([['tu model du phong']])
  const opts = { timeoutMs: 50, createBackup: () => backup }
  const ok = await runModelTurn(fakeModel([['tu model chinh']]), [], () => {}, opts)
  assert.equal(ok.content, 'tu model chinh')
  assert.equal(backup.calls(), 0)

  const res = await runModelTurn(fakeModel([[DUT]]), [], () => {}, opts)
  assert.equal(res.content, 'tu model du phong')
})

// Duong /messages va so sanh khong day chu ra man hinh: truoc day goi thang, treo thi cho mai
test('khong co nguoi xem chu: treo hoac dut luc nao cung lam lai bang model du phong', async () => {
  for (const hong of [[TREO], ['Xin ', DUT]]) {
    const model = { ...fakeModel([hong]), invoke: () => new Promise(() => {}) }
    const res = await Promise.race([
      runModelTurn(model, [], null, { timeoutMs: 50, createBackup: () => fakeModel([['Chao ban']]) }),
      new Promise(r => setTimeout(r, 1000, { content: 'van treo sau 1 s' }))
    ])
    assert.equal(res.content, 'Chao ban')
  }
})

// Nhung cau hoi truoc khi tra loi cung goi Google: treo thi tra loi bang tim tu khoa
test('luot nhung cau hoi treo: van tra san pham tim theo tu khoa, dung han', async () => {
  const errors = []
  const started = Date.now()
  const rows = await Promise.race([
    retrieveHybrid(prisma, 'dien thoai chup anh dep pin trau', {
      embedQuery: () => new Promise(() => {}),
      embedTimeoutMs: 100,
      onError: (branch, err) => errors.push(`${branch}: ${err.message}`)
    }),
    new Promise(r => setTimeout(r, 2000, null))
  ])
  assert.ok(rows, `van treo sau ${Date.now() - started} ms`)
  assert.ok(rows.length > 0, 'hai nhanh tu khoa van phai co ket qua')
  assert.match(errors.join(), /^vector: /)
})

test('dut khi da hien chu: xoa phan do roi tra loi lai; khong xoa duoc thi nem loi', async () => {
  for (const hong of [DUT, TREO]) {
    let shown = ''
    const res = await runModelTurn(fakeModel([['Xin ', hong], ['Chao ban']]), [], t => (shown += t), {
      timeoutMs: 50,
      onReset: () => (shown = '')
    })
    assert.equal(shown, 'Chao ban')
    assert.equal(res.content, 'Chao ban')
  }

  const model = fakeModel([['Xin ', DUT], ['Chao ban']])
  await assert.rejects(runModelTurn(model, [], () => {}, { timeoutMs: 50 }), /503 giua luong/)
  assert.equal(model.calls(), 1)
})

test('so sanh AI: model chinh treo hoac dut giua luong thi model du phong tra loi thay', async () => {
  const rows = [{ feature: 'Chip', values: [{ product_id: 1, value: 'A18' }, { product_id: 2, value: 'M4' }] }]
  const answer = JSON.stringify({ summary: 'A re hon B', rows })
  for (const hong of [[TREO], [answer.slice(0, 20), DUT]]) {
    const plans = [[hong], [[answer.slice(0, 20), answer.slice(20)]]]
    const used = []
    const result = await compareProductsWithAi(
      [{ id: 1n, name: 'A', price: 9 }, { id: 2n, name: 'B', price: 10 }],
      { timeoutMs: 50, createModel: name => (used.push(name), fakeModel(plans[used.length - 1])) }
    )
    assert.equal(result.summary, 'A re hon B')
    assert.equal(used.length, 2)
    assert.notEqual(used[0], used[1], 'luot hai phai la model khac')
  }
})

// Thu vien Google nem them mot loi khong ai bat khi luong dut, Node dung ca server
// (2026-12-22: mot lan so sanh lam sap backend).
test(
  'luong Gemini dut giua chung: goi lai, va khong lam sap server',
  { skip: !hasGeminiApiKey() && 'thieu GEMINI_API_KEY' },
  async t => {
    const stray = []
    const onStray = err => stray.push(err.message)
    process.on('unhandledRejection', onStray)
    t.after(() => process.off('unhandledRejection', onStray))
    const goi = text =>
      `data: ${JSON.stringify({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text }] } }] })}\r\n\r\n`
    // Dung kieu Gemini gui that: HTTP 200, vai goi tot, roi mot cuc JSON bao loi
    const bodies = [`${goi('Xin')}{"error":{"code":503,"status":"UNAVAILABLE"}}\n`, goi('Chao ') + goi('ban')]
    let calls = 0
    t.mock.method(globalThis, 'fetch', async () => new Response(bodies[calls++]))

    let shown = ''
    const res = await runModelTurn(createGeminiChatModel(), [new HumanMessage('hi')], x => (shown += x), {
      timeoutMs: 500,
      onReset: () => (shown = '')
    })
    await new Promise(r => setTimeout(r, 20))

    assert.deepEqual(stray, [], 'loi khong ai bat: Node se dung ca server')
    assert.equal(calls, 2)
    assert.equal(shown, 'Chao ban')
    assert.equal(res.content, 'Chao ban')
  }
)
