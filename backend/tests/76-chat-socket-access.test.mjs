// The chat socket must apply the same access rule as the HTTP API: only the buyer, the shop owner
// and the platform admin may read or write a chat. Speaks the Socket.IO protocol over the built-in
// WebSocket, so the backend needs no client package.
import assert from 'node:assert/strict'
import test from 'node:test'
import { ACCOUNTS, API, login, req } from './helpers.mjs'

const SOCKET_URL = `${API.replace(/^http/, 'ws').replace(/\/api$/, '')}/socket.io/?EIO=4&transport=websocket`

const connect = token =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(SOCKET_URL)
    const events = []
    const emit = (name, data) => ws.send('42' + JSON.stringify([name, data]))
    const next = async name => {
      for (let i = 0; i < 50; i++) {
        const found = events.find(e => e[0] === name)
        if (found) return found[1]
        await new Promise(r => setTimeout(r, 50))
      }
      throw new Error(`no "${name}" event within 2.5 s`)
    }
    ws.onerror = () => reject(new Error(`cannot open ${SOCKET_URL}`))
    ws.onmessage = ({ data }) => {
      if (data[0] === '0') ws.send('40' + JSON.stringify({ token }))
      else if (data === '2') ws.send('3')
      else if (data.startsWith('40')) resolve({ emit, next, events, close: () => ws.close() })
      else if (data.startsWith('44')) reject(new Error(data))
      else if (data.startsWith('42')) events.push(JSON.parse(data.slice(2)))
    }
  })

const messagesOf = async (chatId, token) =>
  (await req(`/chat/${chatId}`, { token })).json.data.messages.map(m => m.content)

const openChat = async (t, query = '') => {
  const token = await login(ACCOUNTS.buyer)
  const chat = (await req(`/chat${query}`, { token })).json.data
  const buyer = await connect(token)
  t.after(() => buyer.close())
  return { chat, token, buyer }
}

const join = async (t, email, chatId) => {
  const client = await connect(await login(email))
  t.after(() => client.close())
  client.emit('join_chat', chatId)
  return client
}

test('a stranger cannot read a chat through the socket', async t => {
  const { chat, buyer } = await openChat(t)
  const stranger = await join(t, ACCOUNTS.applicant, chat.id)
  await stranger.next('error')

  buyer.emit('join_chat', chat.id)
  buyer.emit('send_message', { chatId: chat.id, content: 'private' })
  await buyer.next('new_message')
  assert.equal(stranger.events.some(e => e[0] === 'new_message'), false)
})

test('a stranger cannot write into a chat through the socket', async t => {
  const { chat, token } = await openChat(t)
  const stranger = await connect(await login(ACCOUNTS.applicant))
  t.after(() => stranger.close())

  const text = `injected ${Date.now()}`
  stranger.emit('send_message', { chatId: chat.id, content: text })
  await stranger.next('error')
  assert.equal((await messagesOf(chat.id, token)).includes(text), false)
})

test('the shop owner and the buyer still chat through the socket, another seller does not', async t => {
  const shop = (await req('/shops/me', { token: await login(ACCOUNTS.seller1) })).json.data
  const { chat, buyer, token } = await openChat(t, `?shop_id=${shop.id}`)
  buyer.emit('join_chat', chat.id)
  const other = await join(t, ACCOUNTS.seller2, chat.id)
  await other.next('error')

  const owner = await join(t, ACCOUNTS.seller1, chat.id)
  const text = `hello from the shop ${Date.now()}`
  owner.emit('send_message', { chatId: chat.id, content: text })
  assert.equal((await buyer.next('new_message')).content, text)
  assert.ok((await messagesOf(chat.id, token)).includes(text))
})

test('the admin reads and answers a support chat through the socket', async t => {
  const { chat, buyer } = await openChat(t)
  buyer.emit('join_chat', chat.id)
  const admin = await join(t, ACCOUNTS.admin, chat.id)
  const text = `support answer ${Date.now()}`
  admin.emit('send_message', { chatId: chat.id, content: text })
  assert.equal((await buyer.next('new_message')).content, text)
})

test('a malformed chat id is refused and the server stays up', async t => {
  const client = await join(t, ACCOUNTS.buyer, 'not-a-number')
  await client.next('error')
  assert.equal((await req('/products?limit=1')).status, 200)
})
