// Chep video cua lan quay vua xong trong demo-output sang demo-videos/<yyyyMMdd-HHmm>/
// Moi man (moi test) la mot file: man-1.webm, man-2.webm ...
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, 'demo-output')
const find = dir =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? find(p) : p.endsWith('.webm') ? [p] : []
  })
const videos = fs.existsSync(out) ? find(out) : []
if (!videos.length) {
  console.error('Khong tim thay video trong demo-output/')
  process.exit(1)
}
const d = new Date()
const pad = n => String(n).padStart(2, '0')
const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
const destDir = path.join(root, 'demo-videos', stamp)
fs.mkdirSync(destDir, { recursive: true })
for (const v of videos) {
  // Thu muc cha do Playwright dat theo ten test: "demo-tour-Màn-2-—-Trợ-lý-AI..." -> "man-2"
  const dir = path.basename(path.dirname(v))
  const n = dir.match(/M[aà]n-(\d)/i)?.[1]
  // Tab phu (vd. trang in nhan) co video rieng "video-1.webm": giu lai voi hau to
  const extra = path.basename(v, '.webm').match(/-(\d+)$/)?.[1]
  const base = n ? `man-${n}` : dir
  const name = extra ? `${base}-tab${extra}.webm` : `${base}.webm`
  fs.copyFileSync(v, path.join(destDir, name))
  console.log(`Video: ${path.join(destDir, name)}`)
}
