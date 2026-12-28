import { Buffer } from 'node:buffer';
import { constants, crc32, inflateSync, deflateSync } from 'node:zlib';
import { Failure, requireThat } from './http.js';

const MAX = 2_097_152;
const check = ok => requireThat(ok, 'media');

// Sub-filtered flat areas contain long runs of zeroes. Sample at most
// 4096 positions to choose the encoder, never to validate the image.
// Base the choice solely on decoded rows, not on the input encoding.
function compress(rows) {
  const block = 256 * 1024;
  if (rows.length >= block) {
    const step = Math.ceil(rows.length / 4096);
    let zeroes = 0;
    for (let i = 0; i < rows.length; i += step) if (rows[i] === 0) zeroes++;
    // Only try RLE on sparse rows with room to spare under the PNG limit.
    const count = Math.ceil(rows.length / step);
    const estimatedNonzero = rows.length * (count - zeroes) / count;
    // Short, downscaled screenshots contain more antialiased edges.
    // RLE still wins for these at 70% zeroes. Keep the more conservative
    // estimate on full-sized images and retain the bounded fallback.
    const small = rows.length <= 360_000 * 3 + 960;
    if (zeroes >= count * (small ? 0.70 : 0.80) && estimatedNonzero <= MAX * 0.75) {
      try {
        const fast = deflateSync(rows, {
          level: 1, strategy: constants.Z_RLE, memLevel: 9,
          chunkSize: small ? block / 2 : block, maxOutputLength: MAX - 57
        });
        if (fast.length + 57 <= MAX) return fast;
      } catch (error) {
        if (error.code !== 'ERR_BUFFER_TOO_LARGE') throw error;
      }
    }
  }
  // Retain both previous encoders for dense images and near-limit cases.
  const chunkSize = Math.min(block, rows.length + 16_384);
  const data = deflateSync(rows, { level: 1, chunkSize });
  return data.length + 57 <= MAX ? data : deflateSync(rows, { chunkSize });
}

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
      // One spare byte avoids a second output buffer on an exact fit.
      // Dimensions are checked above. Never accept that spare byte.
      info: true, maxOutputLength: expected, chunkSize: Math.max(64, expected + 1)
    });
    check(engine.bytesWritten === compressed.length && buffer.length === expected);
    // Every RGB8 Sub row is already canonical. No alpha, palette or padding
    // can hide samples. Never pass through the supplied DEFLATE stream.
    for (let y = 0; y < expected; y += stride) check(buffer[y] === 1);
    const data = compress(buffer);
    requireThat(data.length + 57 <= MAX, 'too_large');
    // Reuse only the verified signature, IHDR, IDAT tag and IEND.
    const output = Buffer.alloc(data.length + 57);
    bytes.copy(output, 0, 0, 41);
    output.writeUInt32BE(data.length, 33);
    data.copy(output, 41);
    output.writeUInt32BE(crc32(output.subarray(37, 41 + data.length)), 41 + data.length);
    bytes.copy(output, 45 + data.length, offset);
    return output.toString('base64');
  } catch (error) {
    throw error instanceof Failure ? error : new Failure('media');
  }
}
