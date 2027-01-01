// The chat socket must apply the same access rule as the HTTP API: only the buyer, the shop owner
// and the platform admin may read or write a chat.
import assert from 'node:assert/strict'
import test from 'node:test'
import { ACCOUNTS, connectSocket as connect, login, req } from './helpers.mjs'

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
