// The menu bar icon: a small wallet outline, drawn here as a PNG so the repo needs no image file
// (PNGs go through Git LFS). It's a macOS "template" image: black with transparency, which macOS
// tints to match the menu bar.
const zlib = require('node:zlib')

const SIZE = 32 // drawn at 2x for Retina; shown at 16×16 points

/** Distance from (x, y) to a rounded rectangle's edge; negative inside. */
function roundedRect(x, y, left, top, right, bottom, radius) {
  const cx = Math.max(left + radius - x, 0, x - (right - radius))
  const cy = Math.max(top + radius - y, 0, y - (bottom - radius))
  const outside = Math.hypot(cx, cy) - radius
  if (cx > 0 || cy > 0) return outside
  return -Math.min(x - left, right - x, y - top, bottom - y)
}

/** How much of the pixel the wallet covers, 0–1 (4×4 samples per pixel). */
function coverage(px, py) {
  let hits = 0
  for (let sy = 0; sy < 4; sy++) {
    for (let sx = 0; sx < 4; sx++) {
      const x = px + (sx + 0.5) / 4
      const y = py + (sy + 0.5) / 4
      const body = Math.abs(roundedRect(x, y, 3, 8, 29, 27, 4)) <= 1.25 // the wallet's outline
      const flap = Math.abs(roundedRect(x, y, 6, 4, 24, 12, 2.5)) <= 1.25 && y <= 8 // card peeking out
      const clasp = Math.abs(roundedRect(x, y, 19, 14, 29, 21, 2)) <= 1.25 && x >= 19 // the clasp
      const dot = Math.hypot(x - 23.5, y - 17.5) <= 1.5
      if (body || flap || clasp || dot) hits++
    }
  }
  return hits / 16
}

let crcTable = null
function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

/** The icon as PNG bytes (32×32 RGBA). */
function trayIconPNG() {
  const rows = []
  for (let y = 0; y < SIZE; y++) {
    const row = Buffer.alloc(1 + SIZE * 4) // filter byte 0, then black pixels with alpha
    for (let x = 0; x < SIZE; x++) row[1 + x * 4 + 3] = Math.round(coverage(x, y) * 255)
    rows.push(row)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(SIZE, 0)
  header.writeUInt32BE(SIZE, 4)
  header.set([8, 6, 0, 0, 0], 8) // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

module.exports = { trayIconPNG }
