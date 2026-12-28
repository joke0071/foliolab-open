import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { Ledger } from '../src/ledger.js';

export const { cases, reject } = JSON.parse(readFileSync(new URL('./screenshot-v1.json', import.meta.url)));
// #709 pins 1×1 RGB8 with filter None. For one pixel Sub has identical RGB bytes.
for (const { request } of cases) {
  const b = Buffer.from(request.png, 'base64');
  assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20), b[24], b[25]], [1, 1, 8, 2]);
  const row = inflateSync(b.subarray(41, -16));
  assert.deepEqual([row.length, row[0]], [4, 0]);
  row[0] = 1;
  const data = deflateSync(row);
  const png = Buffer.concat([b.subarray(0, 41), data, b.subarray(-16)]);
  png.writeUInt32BE(data.length, 33);
  png.writeUInt32BE(crc32(png.subarray(37, -16)), png.length - 16);
  request.png = png.toString('base64');
}
export const url = 'https://folio.example.invalid/api/v1/screenshots';
export const native = { authorization: 'Bearer device-test' };
export const web = {
  origin: new URL(url).origin, 'x-foliolab-csrf': '1',
  'cf-access-jwt-assertion': 'session-test', cookie: 'CF_Authorization=session-test'
};

export function post({ auth = web, target = url, headers, id = randomUUID(),
  data = cases[0].request, body = JSON.stringify(data), signal, method = 'POST' } = {}) {
  return new Request(target, {
    method, signal, body, duplex: 'half',
    headers: { ...auth, 'x-foliolab-attempt': id, 'content-type': 'application/json', ...headers }
  });
}

export function message(text) {
  return { status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed',
    content: [{ type: 'output_text', text }] }] };
}

function sqlite(db) {
  return {
    sql: {
      exec(query, ...args) {
        const rows = db.prepare(query).all(...args);
        return { toArray: () => rows, one() {
          if (rows.length !== 1) throw new Error();
          return rows[0];
        } };
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async setAlarm(time) { this.alarmAt = time; },
    async sync() {}
  };
}

export function sandbox(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const state = {
    time: Date.UTC(2026, 0, 1, 12), calls: 0,
    web: { iss: 'https://team.example.invalid', aud: 'screenshot-test' },
    apk: { instance: 'folio.example.invalid', device: 'A', pairedDevice: 'A',
      scope: 'screenshots:read', revoked: false },
    rows: () => db.prepare('SELECT * FROM attempts').all()
  };
  const now = () => state.time;
  const verdict = extra => ({ verified: true, subject: 'owner', iat: Math.floor(now() / 1000),
    exp: Math.floor(now() / 1000) + 900, ...extra });
  state.services = {
    now, secretReady: true,
    verifyAccess: async token => token === 'session-test' && verdict(state.web),
    verifyDevice: async token => token === 'device-test' && verdict(state.apk),
    estimate: async () => ({ model: 'gpt-5.4-mini-2026-03-17', detail: 'high', complete: true,
      inputTokens: 20000, inputNanoUSD: 1000, outputTokens: 4096, outputNanoUSD: 6000 }),
    ledger: new Ledger(sqlite(db), now),
    send: async (...args) => {
      state.calls++;
      return state.respond(...args);
    }
  };
  state.respond = () => Response.json(message(JSON.stringify(cases[0].response)));
  return state;
}
