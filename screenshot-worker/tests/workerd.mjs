// Optional local runtime check. No real bindings, network or deployment.
import { Miniflare } from 'miniflare';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pkg = root + 'screenshot-worker/';
const fixture = JSON.parse(readFileSync(pkg + 'tests/screenshot-v1.json')).cases[0];
const source = `
import { DurableObject } from 'cloudflare:workers';
import worker, { createWorker } from './src/index.js';
import { Ledger } from './src/ledger.js';

export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ledger = new Ledger(ctx.storage);
  }
  reserve(...args) { return this.ledger.reserve(...args); }
  finish(receipt, outcome) { return this.ledger.finish(receipt, outcome); }
  alarm() { return this.ledger.alarm(); }
}

export default {
  async fetch(_, env) {
    const origin = 'https://folio.example.invalid';
    const web = { 'cf-access-jwt-assertion': 'web', 'x-foliolab-csrf': '1', origin };
    const apk = { authorization: 'Bearer apk' };
    const id = crypto.randomUUID();
    function post(auth, attempt = id, host = 'folio.example.invalid') {
      return new Request(origin + '/api/v1/screenshots', {
        method: 'POST', headers: { ...auth, host, 'content-type': 'application/json', 'x-foliolab-attempt': attempt },
        body: JSON.stringify(${JSON.stringify(fixture.request)})
      });
    }
    const now = Math.floor(Date.now() / 1000);
    const base = { verified: true, iat: now, exp: now + 60, subject: 'owner' };
    let calls = 0;
    const services = {
      now: Date.now, secretReady: true,
      verifyAccess: async token => token === 'web' && {
        ...base, iss: 'https://team.example.invalid', aud: 'screenshot-test'
      },
      verifyDevice: async token => token === 'apk' && {
        ...base, instance: 'folio.example.invalid', scope: 'screenshots:read',
        device: 'A', pairedDevice: 'A', revoked: false
      },
      ledger: env.GATE.getByName('instance'),
      estimate: async () => ({ model: 'gpt-5.4-mini-2026-03-17', detail: 'high', complete: true,
        inputTokens: 20000, inputNanoUSD: 1000, outputTokens: 4096, outputNanoUSD: 6000 }),
      send: async () => {
        calls++;
        return Response.json({ status: 'completed', output: [{
          type: 'message', role: 'assistant', status: 'completed', content: [{
            type: 'output_text', text: '{"version":1,"image":1,"coverage":"unknown","rows":[]}'
          }]
        }] });
      }
    };
    const run = async req => (await createWorker(services).fetch(req)).status;
    const off = (await worker.fetch(post(web), env)).status;
    const alias = await run(post(web, id, 'alias.example.invalid'));
    const concurrent = await Promise.all([run(post(web)), run(post(apk))]);
    const second = await run(post(apk, crypto.randomUUID()));
    return Response.json({ off, alias, concurrent: concurrent.sort(), second, calls });
  }
}`;

const mf = new Miniflare({
  modulesRoot: root, modules: [
    { type: 'ESModule', path: pkg + 'smoke.js', contents: source },
    ...[root + 'src/strict-json.js', ...readdirSync(pkg + 'src').map(n => pkg + 'src/' + n)]
      .map(path => ({ path, type: 'ESModule' }))
  ],
  durableObjects: { GATE: { className: 'Gate', useSQLite: true } },
  compatibilityDate: '2026-07-01', compatibilityFlags: ['nodejs_compat', 'enable_request_signal'],
  outboundService: () => { throw new Error('No network'); }
});
try {
  const res = await mf.dispatchFetch('https://harness.invalid/');
  assert.deepEqual(await res.json(), { off: 503, alias: 403, concurrent: [200,409], second: 200, calls: 2 });
  console.log('workerd + SQLite Durable Object passed');
} finally {
  await mf.dispose();
}
