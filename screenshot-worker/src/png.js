import { Buffer } from 'node:buffer';
import { crc32, inflateSync, deflateSync } from 'node:zlib';
import { Failure, requireThat } from './http.js';

const MAX = 2_097_152;
const check = ok => requireThat(ok, 'media');

function paeth(a, b, c) {
  const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// Reconstruct the scanlines before removing hidden RGB. Encode with the Sub filter.
function pixels(raw, stride, channels) {
  for (let y = 0; y < raw.length; y += stride) {
    const filter = raw[y];
    check(filter <= 4);
    for (let i = y + 1; i < y + stride; i++) {
      const left = i > y + channels ? raw[i - channels] : 0;
      const up = y ? raw[i - stride] : 0;
      const corner = y && i > y + channels ? raw[i - stride - channels] : 0;
      if (filter === 1) raw[i] += left;
      if (filter === 2) raw[i] += up;
      if (filter === 3) raw[i] += (left + up) >> 1;
      if (filter === 4) raw[i] += paeth(left, up, corner);
    }
  }
  for (let y = 0; y < raw.length; y += stride) {
    if (channels === 4 || channels === 2) {
      for (let i = y + channels; i < y + stride; i += channels) {
        if (!raw[i]) raw.fill(0, i - channels + 1, i);
      }
    }
    raw[y] = 1;
    for (let i = y + stride - 1; i > y + channels; i--) raw[i] -= raw[i - channels];
  }
}

export function sanitize(png) {
  requireThat(typeof png === 'string' && png.length >= 4, 'invalid');
  requireThat(png.length <= 2_796_204, 'too_large');
  const bytes = Buffer.from(png, 'base64');
  requireThat(bytes.length <= MAX, 'too_large');
  requireThat(bytes.toString('base64') === png, 'invalid');
  check(bytes.length >= 57 && bytes.toString('hex', 0, 8) === '89504e470d0a1a0a');
  const compressed = Buffer.alloc(bytes.length);
  let used = 0, offset = 8, stride, channels, height;
  while (true) {
    check(offset + 12 <= bytes.length);
    const length = bytes.readUInt32BE(offset);
    const end = offset + 8 + length;
    check(end + 4 <= bytes.length);
    check(crc32(bytes.subarray(offset + 4, end)) === bytes.readUInt32BE(end));
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (offset === 8) {
      check(type === 'IHDR' && length === 13);
      const width = bytes.readUInt32BE(16);
      height = bytes.readUInt32BE(20);
      check(width && height);
      requireThat(width <= 2048 && height <= 2048 && width * height <= 4_000_000, 'too_large');
      channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 })[bytes[25]];
      check(channels && bytes[24] === 8 && !bytes[26] && !bytes[27] && !bytes[28]);
      stride = 1 + width * channels;
    } else if (type === 'IDAT') {
      used += bytes.copy(compressed, used, offset + 8, end);
    } else {
      check(type === 'IEND' && !length && used && end + 4 === bytes.length);
      break;
    }
    offset = end + 4;
  }
  try {
    const expected = stride * height;
    const { buffer, engine } = inflateSync(compressed.subarray(0, used), {
      info: true, maxOutputLength: expected
    });
    check(engine.bytesWritten === used && buffer.length === expected);
    pixels(buffer, stride, channels);
    const data = deflateSync(buffer);
    requireThat(data.length + 57 <= MAX, 'too_large');
    const chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length);
    chunk.write('IDAT', 4);
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return Buffer.concat([bytes.subarray(0, 33), chunk, bytes.subarray(offset)]).toString('base64');
  } catch (error) {
    throw error instanceof Failure ? error : new Failure('media');
  }
}
