/**
 * Generates the ReelForge PNG icons and social card without image libraries.
 * The mark is a rounded "forge" tile with an ember gradient and a play glyph.
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function crc32(buffer) {
  let crc = -1
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i]
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride)
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const smooth = (edge0, edge1, x) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by)
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy)
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay)
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNeg && hasPos)
}

function render(size, { padding = 0, background = false } = {}) {
  const buffer = Buffer.alloc(size * size * 4)
  const inset = size * padding
  const tileSize = size - inset * 2
  const radius = tileSize * 0.24
  const center = size / 2

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0

      if (background) {
        // Warm paper backdrop for the social card.
        const t = y / size
        r = 251 - t * 6
        g = 250 - t * 8
        b = 248 - t * 10
        a = 255
      }

      const coverage = (() => {
        let hits = 0
        for (const [dx, dy] of [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.25, 0.75],
          [0.75, 0.75],
        ]) {
          const px = x + dx
          const py = y + dy
          const left = inset + radius
          const right = inset + tileSize - radius
          const top = inset + radius
          const bottom = inset + tileSize - radius
          const cx = Math.min(Math.max(px, left), right)
          const cy = Math.min(Math.max(py, top), bottom)
          const inside = (px - cx) ** 2 + (py - cy) ** 2 <= radius ** 2
          if (inside) hits += 1
        }
        return hits / 4
      })()

      if (coverage > 0) {
        const t = (x - inset) / tileSize
        const u = (y - inset) / tileSize
        const mixed = (t + u) / 2
        const tileR = 249 - mixed * 33
        const tileG = 119 - mixed * 66
        const tileB = 66 - mixed * 35

        // Play glyph occupies the middle of the tile.
        const glyph = (() => {
          let hits = 0
          for (const [dx, dy] of [
            [0.25, 0.25],
            [0.75, 0.25],
            [0.25, 0.75],
            [0.75, 0.75],
          ]) {
            const px = x + dx
            const py = y + dy
            if (
              pointInTriangle(
                px,
                py,
                center - tileSize * 0.11,
                center - tileSize * 0.19,
                center - tileSize * 0.11,
                center + tileSize * 0.19,
                center + tileSize * 0.19,
                center,
              )
            ) {
              hits += 1
            }
          }
          return hits / 4
        })()

        const shade = smooth(0.0, 1.0, 1 - Math.abs(t - 0.3) * 0.4)
        const base = [tileR * shade, tileG * shade, tileB * shade]
        r = base[0] * (1 - glyph) + 255 * glyph
        g = base[1] * (1 - glyph) + 253 * glyph
        b = base[2] * (1 - glyph) + 250 * glyph
        a = Math.round(255 * coverage)
        if (background) {
          // Composite the tile over the backdrop.
          const bg = [251, 250, 248]
          r = r * coverage + bg[0] * (1 - coverage)
          g = g * coverage + bg[1] * (1 - coverage)
          b = b * coverage + bg[2] * (1 - coverage)
          a = 255
        }
      }

      const offset = (y * size + x) * 4
      buffer[offset] = Math.round(r)
      buffer[offset + 1] = Math.round(g)
      buffer[offset + 2] = Math.round(b)
      buffer[offset + 3] = Math.round(a)
    }
  }
  return encodePng(size, size, buffer)
}

const targets = [
  ['public/icons/icon-192.png', 192, {}],
  ['public/icons/icon-512.png', 512, {}],
  ['public/icons/maskable-512.png', 512, { padding: 0.16 }],
  ['public/icons/apple-touch-icon.png', 180, {}],
  ['public/icons/favicon-32.png', 32, {}],
  ['public/meta/og.png', 1024, { background: true, padding: 0.34 }],
]

for (const [path, size, options] of targets) {
  const full = resolve(ROOT, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, render(size, options))
  console.log(`generated ${path} (${size}px)`)
}
