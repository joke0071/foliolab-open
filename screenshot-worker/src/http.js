import { parseUnambiguousJSON } from '../../src/strict-json.js';

const status = {
  invalid: 400, unauthorized: 401, forbidden: 403, duplicate: 409, too_large: 413,
  media: 415, limited: 429, refused: 502, incomplete: 502, invalid_output: 502,
  upstream: 502, unavailable: 503, timeout: 504
};

export class Failure extends Error {}
export function requireThat(condition, code = 'unavailable') {
  if (!condition) throw new Failure(code);
}

export function reply(value) {
  const error = typeof value === 'string' ? value : null;
  return Response.json(error ? { version: 1, error } : value, {
    status: error ? status[error] : 200,
    headers: {
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export function parse(text, code) {
  try {
    return parseUnambiguousJSON(text, () => new Failure(code));
  } catch {
    throw new Failure(code);
  }
}

export async function boundedJson(message, signal, provider = false) {
  const media = provider ? 'invalid_output' : 'media';
  const invalid = provider ? 'invalid_output' : 'invalid';
  const large = provider ? 'invalid_output' : 'too_large';
  const limit = provider ? 160_000 : 2_800_000;
  const { headers, body } = message;
  requireThat(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers.get('content-type'))
    && !headers.has('content-encoding'), media);
  const size = headers.get('content-length');
  if (size !== null) {
    requireThat(/^\d+$/.test(size), invalid);
    requireThat(Number(size) <= limit, large);
  }
  requireThat(body, invalid);
  const reader = body.getReader();
  const cancel = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      requireThat(length + value.length <= limit, large);
      bytes.set(value, length);
      length += value.length;
    }
    requireThat(size === null || Number(size) === length, invalid);
    return parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)), invalid);
  } catch (error) {
    cancel();
    throw error instanceof Failure ? error : new Failure(invalid);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
