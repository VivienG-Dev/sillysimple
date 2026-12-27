import { crc32, deflateSync, inflateRawSync, inflateSync } from 'node:zlib'

// The little a trial needs to do with pictures, without a dependency: open the PNG of a
// card, fit it in the frame NovelAI asks for, write it again, and open the answer's zip.

export interface Picture {
  width: number
  height: number
  /** Red, green, blue, one byte each. */
  rgb: Uint8Array
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
/** Bytes per pixel, by colour type: grey, RGB, palette, grey + alpha, RGBA. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

export function readPng(bytes: Buffer): Picture {
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('This card has no PNG picture.')
  let width = 0
  let height = 0
  let type = -1
  let palette: Buffer = Buffer.alloc(0)
  const packed: Buffer[] = []
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at)
    const name = bytes.toString('latin1', at + 4, at + 8)
    const data = bytes.subarray(at + 8, at + 8 + length)
    if (name === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      type = data[9]!
      if (data[8] !== 8 || data[12] !== 0) throw new Error('This PNG is of a rare kind (16 bits, or interlaced). Save it again from an image editor.')
    }
    if (name === 'PLTE') palette = data
    if (name === 'IDAT') packed.push(data)
    at += length + 12
  }
  const channels = CHANNELS[type]
  if (!channels) throw new Error('This PNG cannot be read.')

  const raw = inflateSync(Buffer.concat(packed))
  const line = width * channels
  const pixels = new Uint8Array(line * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)]!
    for (let x = 0; x < line; x++) {
      const here = y * line + x
      const left = x >= channels ? pixels[here - channels]! : 0
      const up = y > 0 ? pixels[here - line]! : 0
      const corner = x >= channels && y > 0 ? pixels[here - line - channels]! : 0
      const guess = filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, corner) : 0
      pixels[here] = raw[y * (line + 1) + 1 + x]! + guess
    }
  }

  const rgb = new Uint8Array(width * height * 3)
  for (let pixel = 0; pixel < width * height; pixel++) {
    const from = pixel * channels
    const alpha = type === 4 || type === 6 ? pixels[from + channels - 1]! / 255 : 1
    for (let part = 0; part < 3; part++) {
      const value = type === 3 ? palette[pixels[from]! * 3 + part]! : pixels[from + (channels >= 3 ? part : 0)]!
      rgb[pixel * 3 + part] = Math.round(value * alpha)
    }
  }
  return { width, height, rgb }
}

function paeth(left: number, up: number, corner: number): number {
  const guess = left + up - corner
  const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)]
  return a <= b && a <= c ? left : b <= c ? up : corner
}

/** The whole picture, as large as it can be in a black frame of this size. */
export function fitInFrame(picture: Picture, width: number, height: number): Picture {
  const scale = Math.min(width / picture.width, height / picture.height)
  const inner = { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) }
  const across = weights(picture.width, inner.width)
  const down = weights(picture.height, inner.height)

  const rows = new Float32Array(inner.width * picture.height * 3)
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < inner.width; x++) {
      for (const { from, share } of across[x]!) {
        for (let part = 0; part < 3; part++) rows[(y * inner.width + x) * 3 + part]! += picture.rgb[(y * picture.width + from) * 3 + part]! * share
      }
    }
  }
  const rgb = new Uint8Array(width * height * 3)
  const left = (width - inner.width) >> 1
  const top = (height - inner.height) >> 1
  for (let y = 0; y < inner.height; y++) {
    for (let x = 0; x < inner.width; x++) {
      for (let part = 0; part < 3; part++) {
        let value = 0
        for (const { from, share } of down[y]!) value += rows[(from * inner.width + x) * 3 + part]! * share
        rgb[((y + top) * width + x + left) * 3 + part] = Math.round(value)
      }
    }
  }
  return { width, height, rgb }
}

/** Which pixels of the old size make each pixel of the new one, and how much each counts. */
function weights(before: number, after: number): { from: number; share: number }[][] {
  const ratio = before / after
  const reach = Math.max(1, ratio)
  return Array.from({ length: after }, (_, index) => {
    const middle = (index + 0.5) * ratio - 0.5
    const near: { from: number; share: number }[] = []
    for (let at = Math.ceil(middle - reach); at <= Math.floor(middle + reach); at++) {
      const share = 1 - Math.abs(at - middle) / reach
      if (share > 0) near.push({ from: Math.min(before - 1, Math.max(0, at)), share })
    }
    const total = near.reduce((sum, { share }) => sum + share, 0)
    return near.map(({ from, share }) => ({ from, share: share / total }))
  })
}

/** A new file with the pixels only: the card written inside the first one does not come along. */
export function writePng({ width, height, rgb }: Picture): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const chunk = (name: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data])
    const ends = Buffer.alloc(8)
    ends.writeUInt32BE(data.length, 0)
    ends.writeUInt32BE(crc32(body), 4)
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)])
  }
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/** The first file of a zip: NovelAI answers with one, the picture alone in it. */
export function firstInZip(zip: Buffer): Buffer {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0) throw new Error('NovelAI did not answer with a zip.')
  const entry = zip.readUInt32LE(end + 16)
  const method = zip.readUInt16LE(entry + 10)
  const size = zip.readUInt32LE(entry + 20)
  const local = zip.readUInt32LE(entry + 42)
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
  const data = zip.subarray(start, start + size)
  return method === 0 ? Buffer.from(data) : inflateRawSync(data)
}
