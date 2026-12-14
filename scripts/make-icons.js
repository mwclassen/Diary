import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(__dirname, '..', 'public', 'icons')

const TERRA = [184, 74, 98]
const CREAM = [255, 248, 246]
const SAGE = [63, 107, 78]
const SPINE = [242, 214, 220]

function crc32(buf) {
  let c = ~0
  for (const b of buf) {
    c ^= b
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function fillAll(buf, size, [r, g, b, a = 255]) {
  for (let i = 0; i < size * size; i++) {
    buf[i * 4] = r
    buf[i * 4 + 1] = g
    buf[i * 4 + 2] = b
    buf[i * 4 + 3] = a
  }
}

function blend(buf, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size || a <= 0) return
  const i = (y * size + x) * 4
  const sa = a / 255
  const da = buf[i + 3] / 255
  const outA = sa + da * (1 - sa)
  const k = outA === 0 ? 0 : 1 / outA
  buf[i] = Math.round((r * sa + buf[i] * da * (1 - sa)) * k)
  buf[i + 1] = Math.round((g * sa + buf[i + 1] * da * (1 - sa)) * k)
  buf[i + 2] = Math.round((b * sa + buf[i + 2] * da * (1 - sa)) * k)
  buf[i + 3] = Math.round(outA * 255)
}

function paint(buf, size, sdf, [r, g, b]) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = sdf(x + 0.5, y + 0.5)
      const cover = Math.max(0, Math.min(1, 0.5 - d))
      if (cover > 0) blend(buf, size, x, y, r, g, b, Math.round(cover * 255))
    }
  }
}

function roundRect(x, y, w, h, r) {
  return (px, py) => {
    const qx = Math.abs(px - (x + w / 2)) - (w / 2 - r)
    const qy = Math.abs(py - (y + h / 2)) - (h / 2 - r)
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
  }
}

function circle(cx, cy, rad) {
  return (px, py) => Math.hypot(px - cx, py - cy) - rad
}

function drawNotebook(size) {
  const buf = Buffer.alloc(size * size * 4)
  fillAll(buf, size, TERRA)
  const u = size / 512
  const sx = (v) => v * u
  paint(buf, size, roundRect(sx(170), sx(116), sx(172), sx(280), sx(28)), CREAM)
  paint(buf, size, roundRect(sx(254), sx(140), sx(4), sx(232), sx(2)), SPINE)
  paint(buf, size, circle(sx(220), sx(256), sx(16)), TERRA)
  paint(buf, size, circle(sx(292), sx(256), sx(16)), SAGE)
  return buf
}

function drawBadge(size) {
  const buf = Buffer.alloc(size * size * 4)
  const u = size / 96
  paint(buf, size, circle(34 * u, 48 * u, 10 * u), [255, 255, 255])
  paint(buf, size, circle(62 * u, 48 * u, 10 * u), [255, 255, 255])
  return buf
}

fs.mkdirSync(outDir, { recursive: true })
const files = [
  ['icon-192.png', 192, drawNotebook],
  ['icon-512.png', 512, drawNotebook],
  ['icon-maskable-512.png', 512, drawNotebook],
  ['apple-touch-icon.png', 180, drawNotebook],
  ['badge-96.png', 96, drawBadge]
]
for (const [name, size, draw] of files) {
  fs.writeFileSync(path.join(outDir, name), encodePng(size, size, draw(size)))
}
console.log(`Wrote ${files.length} icons to public/icons`)
