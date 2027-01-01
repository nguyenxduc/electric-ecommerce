// Shared helpers for the API test suites.
// Requires the backend running (npm run dev / node server.js) against a
// freshly seeded database (npm run seed).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const API = process.env.API_URL || 'http://localhost:3000/api'

export const req = async (path, { method = 'GET', token, body } = {}) => {
  let res
  try {
    res = await fetch(API + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        // Frontend luon gui header nay (lib/axios.ts); thieu no bi cong diem
        // gian lan NO_DEVICE_ID, test khong nen mang diem do.
        'X-Device-Id': token ? `test-${token.slice(-24)}` : 'test-anon',
        ...(token && { Authorization: `Bearer ${token}` })
      },
      ...(body && { body: JSON.stringify(body) })
    })
  } catch (err) {
    throw new Error(
      `Cannot reach backend at ${API} - start it with "npm run dev" first (${err.message})`
    )
  }
  let json = null
  try {
    json = await res.json()
  } catch {}
  return { status: res.status, json }
}

const tokenCache = new Map()

// Moi file test la mot tien trinh rieng: cache trong bo nho khong giu qua file, nen
// moi luot `npm test` tung ton ~200 lan POST /auth/login, chay lai trong 15 phut la
// het luot authLimiter (300) va do hang loat. Luu token ra file tam dung chung, chi
// dung lai khi GET /auth/me (khong ton luot) xac nhan token con hop le va dung nguoi:
// sau khi seed lai hay doi/reset mat khau token cu bi tu choi, se dang nhap lai.
const TOKEN_FILE = path.join(os.tmpdir(), `ngx-test-tokens-${Buffer.from(API).toString('hex').slice(-24)}.json`)
const readTokenFile = () => {
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'))
  } catch {
    return {}
  }
}
const saveToken = (email, token) => {
  try {
    fs.writeFileSync(TOKEN_FILE, JSON.stringify({ ...readTokenFile(), [email]: token }))
  } catch {
    // cache chi de tiet kiem luot dang nhap, ghi loi thi bo qua
  }
}

export const login = async email => {
  if (tokenCache.has(email)) return tokenCache.get(email)
  const saved = readTokenFile()[email]
  if (saved) {
    const me = await req('/auth/me', { token: saved })
    const meEmail = me.json?.data?.user?.email ?? me.json?.user?.email ?? me.json?.data?.email
    if (me.status === 200 && meEmail === email) {
      tokenCache.set(email, saved)
      return saved
    }
  }
  const res = await req('/auth/login', {
    method: 'POST',
    body: { email, password: 'password123' }
  })
  const token = res.json?.data?.accessToken
  if (!token) {
    throw new Error(`Login failed for ${email}: ${JSON.stringify(res.json)}`)
  }
  tokenCache.set(email, token)
  saveToken(email, token)
  return token
}

// Seeded demo accounts
export const ACCOUNTS = {
  admin: 'admin@example.com',
  seller1: 'seller1@example.com', // owns Tech World
  seller2: 'seller2@example.com', // owns Gadget Hub (shipping override 4.99/150)
  buyer: 'jane@example.com',
  buyer2: 'john@example.com',
  applicant: 'charlie@example.com' // plain user used for shop-application tests
}

export const round2 = n => Math.round(Number(n) * 100) / 100

// San pham co bien the (SKU) bat buoc gui variant_id; cac test cu dat hang
// khong kem bien the nen bo qua chung.
export const noVariants = p => !(p?.variants?.length)

export const firstProductOf = async (slug, sort = 'price-asc') => {
  const res = await req(`/shops/${slug}/products?limit=20&sort=${sort}`)
  return (res.json?.products ?? []).find(noVariants)
}

// Thong bao (notifyUser) ghi kieu fire-and-forget, sau khi response da tra ve:
// doc thong bao ngay sau request phai cho, khong thi test chap chon khi may cham.
export const waitFor = async (pred, tries = 20, ms = 100) => {
  for (let i = 0; i < tries; i++) {
    const v = await pred()
    if (v) return v
    await new Promise(r => setTimeout(r, ms))
  }
  return null
}
export const sleep = ms => new Promise(r => setTimeout(r, ms))

export const loyaltyPointsOf = async token =>
  Number((await req('/auth/me', { token })).json?.data?.loyalty_points ?? 0)

// Socket.IO over the built-in WebSocket, so the backend needs no client package.
// `closed` resolves when the connection ends.
const SOCKET_URL = `${API.replace(/^http/, 'ws').replace(/\/api$/, '')}/socket.io/?EIO=4&transport=websocket`

export const connectSocket = token =>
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
    const closed = new Promise(r => (ws.onclose = () => r(true)))
    ws.onerror = () => reject(new Error(`cannot open ${SOCKET_URL}`))
    ws.onmessage = ({ data }) => {
      if (data[0] === '0') ws.send('40' + JSON.stringify({ token }))
      else if (data === '2') ws.send('3')
      else if (data.startsWith('40')) resolve({ emit, next, events, closed, close: () => ws.close() })
      else if (data.startsWith('44')) reject(new Error(data))
      else if (data.startsWith('42')) events.push(JSON.parse(data.slice(2)))
    }
  })
