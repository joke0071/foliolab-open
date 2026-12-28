import { Buffer } from 'node:buffer';
import { crc32, inflateSync, deflateSync } from 'node:zlib';
import { Failure, requireThat } from './http.js';

const MAX = 2_097_152;
const check = ok => requireThat(ok, 'media');

export function sanitize(png) {
  requireThat(typeof png === 'string' && png.length >= 4, 'invalid');
  requireThat(png.length <= 2_796_204, 'too_large');
  const bytes = Buffer.from(png, 'base64');
  requireThat(bytes.length <= MAX, 'too_large');
  requireThat(bytes.toString('base64') === png, 'invalid');
  check(bytes.length >= 57 && bytes.toString('hex', 0, 8) === '89504e470d0a1a0a');
  let compressed, offset = 8, stride, height;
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
      check(bytes[24] === 8 && bytes[25] === 2 && !bytes[26] && !bytes[27] && !bytes[28]);
      stride = 1 + width * 3;
    } else if (type === 'IDAT') {
      check(!compressed && length);
      compressed = bytes.subarray(offset + 8, end);
    } else {
      check(type === 'IEND' && !length && compressed && end + 4 === bytes.length);
      break;
    }
    offset = end + 4;
  }
  try {
    const expected = stride * height;
    const { buffer, engine } = inflateSync(compressed, {
      info: true, maxOutputLength: expected
    });
    check(engine.bytesWritten === compressed.length && buffer.length === expected);
    // Every RGB8 Sub row is already canonical. No alpha, palette or padding
    // can hide samples. Never pass through the supplied DEFLATE stream.
    for (let y = 0; y < expected; y += stride) check(buffer[y] === 1);
    let data = deflateSync(buffer, { level: 1 });
    // Keep the previous output budget even at the compression boundary.
    if (data.length + 57 > MAX) data = deflateSync(buffer);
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
