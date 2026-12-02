/**
 * Minimal ICO → PNG conversion, dependency-free.
 *
 * A sidebar row paints icons as a background image. Chromium's `<img>`/CSS
 * background support for `.ico` is unreliable (it often works for `link
 * rel=icon` but not for a fetched blob), so when the best available icon is a
 * `.ico` this module turns it into a PNG the row can always paint.
 *
 * Strategy, by preference:
 *   1. If any entry inside the ICO is already a PNG ("Vista" icons embed whole
 *      PNGs), return its bytes verbatim after checking the PNG signature.
 *   2. Otherwise decode the largest BMP-image entry (the classic DIB layout with
 *      an AND mask) and encode a fresh RGBA PNG with Node's own zlib.
 *
 * Only standard-library modules are used, so this runs in the Host with no
 * build step. Malformed input throws, and the caller falls back to serving the
 * original bytes.
 */
import zlib from 'node:zlib';

/** PNG file signature. */
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** CRC-32 table for PNG chunk checksums. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 of a buffer. */
function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Build one PNG chunk (length, type, data, CRC). */
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

/**
 * Encode RGBA pixels as a PNG.
 * @param width - image width.
 * @param height - image height.
 * @param rgba - `width*height*4` bytes, top row first.
 * @returns PNG bytes.
 */
function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // colour type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  // Each scanline gets a leading filter-type byte (0 = none).
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([PNG_SIG, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

/** List the directory entries of an ICO buffer. */
function listEntries(buf) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return [];
  const count = buf.readUInt16LE(4);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    if (off + 16 > buf.length) break;
    const width = buf[off] === 0 ? 256 : buf[off];
    const height = buf[off + 1] === 0 ? 256 : buf[off + 1];
    const size = buf.readUInt32LE(off + 8);
    const offset = buf.readUInt32LE(off + 12);
    entries.push({ width, height, size, offset });
  }
  return entries;
}

/** Decode one BMP-image ICO entry to RGBA. */
function decodeBmpEntry(buf, entry) {
  const start = entry.offset;
  const headerSize = buf.readUInt32LE(start);
  const width = buf.readInt32LE(start + 4);
  // The stored height is double the real height (colour bitmap + AND mask).
  const height2 = buf.readInt32LE(start + 8);
  const height = Math.abs(height2) >> 1 || entry.height;
  const bpp = buf.readUInt16LE(start + 14);
  const compression = buf.readUInt32LE(start + 16);

  // Only uncompressed 32/24/8-bit DIB icons are handled here.
  if (compression !== 0 || (bpp !== 32 && bpp !== 24 && bpp !== 8)) return null;
  if (width <= 0 || height <= 0 || width > 512 || height > 512) return null;

  const palette = [];
  if (bpp === 8) {
    const paletteCount = buf.readUInt32LE(start + 32) || 256;
    const paletteStart = start + headerSize;
    for (let i = 0; i < paletteCount; i += 1) {
      const p = paletteStart + i * 4;
      if (p + 3 > buf.length) break;
      palette.push([buf[p + 2], buf[p + 1], buf[p]]); // BGRA → RGB
    }
  }

  const xorOffset = start + headerSize + (bpp === 8 ? palette.length * 4 : 0);
  const xorStride = Math.ceil((width * bpp) / 32) * 4;
  const maskStride = Math.ceil(width / 32) * 4;
  const maskOffset = start + headerSize + (bpp === 8 ? (buf.readUInt32LE(start + 32) || 256) * 4 : 0)
    + xorStride * height;

  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const srcRow = height2 >= 0 ? height - 1 - y : y; // bottom-up rows for positive height
    const rowStart = xorOffset + srcRow * xorStride;
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 255;
      if (bpp === 32) {
        const p = rowStart + x * 4;
        b = buf[p];
        g = buf[p + 1];
        r = buf[p + 2];
        a = buf[p + 3];
      } else if (bpp === 24) {
        const p = rowStart + x * 3;
        b = buf[p];
        g = buf[p + 1];
        r = buf[p + 2];
      } else {
        const idx = buf[rowStart + x];
        const colour = palette[idx] ?? [0, 0, 0];
        [r, g, b] = colour;
      }
      // Apply the AND mask when the alpha channel is fully opaque (24/8-bit).
      if (bpp !== 32 || a === 0) {
        const maskByte = buf[maskOffset + srcRow * maskStride + (x >> 3)];
        const maskBit = (maskByte >> (7 - (x & 7))) & 1;
        if (maskBit === 1) a = 0;
        else if (bpp !== 32) a = 255;
      }
      rgba[dst] = r;
      rgba[dst + 1] = g;
      rgba[dst + 2] = b;
      rgba[dst + 3] = a;
    }
  }
  return { width, height, rgba };
}

/**
 * Convert ICO bytes to PNG bytes when possible.
 * @param buf - ICO file bytes.
 * @returns PNG bytes, or null when this ICO cannot be converted.
 */
export function icoToPng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 6) return null;
  const entries = listEntries(buf);
  if (entries.length === 0) return null;

  // Prefer an embedded PNG, largest first — zero conversion work and exact.
  const byArea = [...entries].sort((a, b) => b.width * b.height - a.width * a.height);
  for (const entry of byArea) {
    if (entry.offset + 8 <= buf.length && buf.subarray(entry.offset, entry.offset + 8).equals(PNG_SIG)) {
      const png = buf.subarray(entry.offset, entry.offset + entry.size);
      if (png.length > 8) return Buffer.from(png);
    }
  }

  // Otherwise decode the largest DIB entry and re-encode as PNG.
  for (const entry of byArea) {
    try {
      const decoded = decodeBmpEntry(buf, entry);
      if (decoded !== null) return encodePng(decoded.width, decoded.height, decoded.rgba);
    } catch {
      // try the next entry
    }
  }
  return null;
}
