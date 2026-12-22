// Do thoi gian tai trang (LCP: luc phan noi dung lon nhat hien ra) tren ban build that.
// Truoc khi chay: backend dang chay, va `npm run build && npm run preview -- --port 5173`.
// Chay: npm run eval:page-load   (khoang 1 phut) -> ghi docs/page-load.md
// Bien: BASE_URL, E2E_API_URL, RUNS (so lan moi trang, mac dinh 3)
import fs from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const BASE = process.env.BASE_URL || 'http://localhost:5173'
const API = process.env.E2E_API_URL || 'http://localhost:3000/api'
const RUNS = Number(process.env.RUNS || 3)
const LIMIT_MS = 3000
const OUT = fileURLToPath(new URL('../../docs/page-load.md', import.meta.url))

// 4G nhanh cua Chrome DevTools: 9 Mbps xuong, 1.5 Mbps len, tre 165 ms
const NETWORKS = [
  { name: 'Mạng nội bộ', conditions: null },
  { name: '4G giả lập', conditions: { offline: false, latency: 165, downloadThroughput: (9e6 / 8) * 0.9, uploadThroughput: (1.5e6 / 8) * 0.9 } }
]

const api = async (path, init) => {
  const res = await fetch(API + path, init)
  if (!res.ok) throw new Error(`${path}: ${res.status}`)
  return res.json()
}
const login = async email =>
  (
    await api('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123' })
    })
  ).data.accessToken

const product = (await api('/products?limit=1')).products[0]
const PAGES = [
  { name: 'Trang chủ', path: '/' },
  { name: 'Danh sách sản phẩm', path: '/collection/all' },
  { name: 'Kết quả tìm kiếm "lap"', path: '/collection/all?search=lap' },
  { name: 'Chi tiết sản phẩm', path: `/product/x-p${product.id}` },
  { name: 'Trang shop', path: '/shop/tech-world' },
  { name: 'Đơn hàng của tôi', path: '/profile?tab=orders', as: 'john@example.com' },
  { name: 'Dashboard người bán', path: '/seller', as: 'seller1@example.com' },
  { name: 'Dashboard quản trị', path: '/admin', as: 'admin@example.com' }
]
const tokens = {}
for (const email of new Set(PAGES.map(p => p.as).filter(Boolean))) tokens[email] = await login(email)

const browser = await chromium.launch()

// Moi lan do la mot phien moi (chua co gi trong cache), nhu nguoi vao lan dau
async function measure(page, conditions) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    if (page.as) await context.addInitScript(t => localStorage.setItem('accessToken', t), tokens[page.as])
    const tab = await context.newPage()
    if (conditions) {
      const cdp = await context.newCDPSession(tab)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', conditions)
    }
    await tab.addInitScript(() => {
      window.__lcp = 0
      new PerformanceObserver(list => {
        window.__lcp = list.getEntries().at(-1).startTime
      }).observe({ type: 'largest-contentful-paint', buffered: true })
    })
    await tab.goto(BASE + page.path)
    // Xong khi LCP khong doi trong 1 giay va anh trong man hinh dau da ve du (toi da 12 giay)
    let last = -1
    let since = Date.now()
    const deadline = Date.now() + 12_000
    while (Date.now() < deadline) {
      const now = await tab.evaluate(() => ({
        lcp: window.__lcp,
        waiting: [...document.images].filter(i => {
          const r = i.getBoundingClientRect()
          return !i.complete && r.width > 0 && r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0
        }).length
      }))
      if (now.lcp !== last || now.waiting) {
        last = now.lcp
        since = Date.now()
      }
      if (last > 0 && Date.now() - since > 1000) break
      await tab.waitForTimeout(100)
    }
    // Trang phai co noi dung that, khong phai khung cho hay trang dang nhap
    const text = await tab.evaluate(() => document.querySelector('#root')?.innerText.length ?? 0)
    if (text < 150) throw new Error(`${page.path}: trang gan nhu trong (${text} ky tu)`)
    return last
  } finally {
    await context.close()
  }
}

// Hai mang do song song (moi mang mot trang tai mot luc) cho nhanh, khong tranh CPU cua nhau
const rows = PAGES.map(page => ({ page, cells: [] }))
await Promise.all(
  NETWORKS.map(async (net, n) => {
    for (const { page, cells } of rows) {
      const times = []
      for (let i = 0; i < RUNS; i++) times.push(await measure(page, net.conditions))
      times.sort((a, b) => a - b)
      cells[n] = { median: times[Math.floor(times.length / 2)], max: times.at(-1) }
      console.log(net.name.padEnd(14), page.name.padEnd(26), `${Math.round(cells[n].median)} / ${Math.round(cells[n].max)} ms`)
    }
  })
)
await browser.close()

const sec = ms => `${(ms / 1000).toFixed(2)} s`
const worst = NETWORKS.map((_, i) => Math.max(...rows.map(r => r.cells[i].max)))
const verdict = NETWORKS.map((n, i) => `- ${n.name}: trang chậm nhất ${sec(worst[i])} — ${worst[i] < LIMIT_MS ? 'đạt' : '**chưa đạt**'} < 3 s`)
fs.writeFileSync(
  OUT,
  `# Thời gian tải trang

> Sinh từ \`npm run eval:page-load\` (trong \`frontend/\`) lúc ${new Date().toLocaleString('sv-SE').slice(0, 16)}.

Đo **LCP** (lúc phần nội dung lớn nhất hiện ra) trên bản build thật, mỗi trang ${RUNS} lần, mỗi lần là một
phiên mới chưa có cache. Ảnh sản phẩm tải từ CDN bên ngoài.

| Trang | ${NETWORKS.map(n => `${n.name}: giữa / chậm nhất`).join(' | ')} |
|---|${NETWORKS.map(() => '---').join('|')}|
${rows.map(r => `| ${r.page.name} | ${r.cells.map(c => `${sec(c.median)} / ${sec(c.max)}`).join(' | ')} |`).join('\n')}

${verdict.join('\n')}

Đo trên máy dev (${os.platform()}, ${os.cpus().length} CPU), frontend và backend cùng máy, chưa phải môi trường deploy: đo lại sau khi
deploy. "4G giả lập" là mức Fast 4G của Chrome (9 Mbps, trễ 165 ms).
`
)
console.log(verdict.join('\n'))
console.log('Da ghi', OUT)
