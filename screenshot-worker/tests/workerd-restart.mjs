// Local only. Same optional Miniflare version as tests/workerd.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const dir = await mkdtemp(join(tmpdir(), 'gate-restart-'));
async function run(check) {
  const mf = new Miniflare({
    host: '127.0.0.1', port: 0, compatibilityDate: '2026-07-01',
    modulesRoot: root, modules: [
      { type: 'ESModule', path: join(root, 'probe.js'),
        contents: "export default {}; export { Gate } from './gate.js';" },
      ...['gate.js', 'ledger.js'].map(name => ({ type: 'ESModule', path: join(root, name) }))
    ],
    durableObjects: { GATE: { className: 'Gate', useSQLite: true } },
    durableObjectsPersist: dir, unsafeInspectDurableObjects: true,
    outboundService: () => { throw new Error('No network'); }
  });
  try {
    const ns = await mf.getDurableObjectNamespace('GATE');
    const db = await mf.unsafeGetDurableObjectStorage('', 'Gate', { name: 'instance' });
    return await check(ns.getByName('instance'), db);
  } finally {
    await mf.dispose();
  }
}

const done = randomUUID(), pending = randomUUID(), old = randomUUID();
const rows = db => db.exec('SELECT * FROM attempts ORDER BY attempt');
try {
  const { before, due } = await run(async (gate, db) => {
    const receipt = await gate.reserve('owner', done);
    await gate.finish(receipt, 'attempted');
    // Only the synthetic fixture is backdated. reserve schedules the normal 24h alarm.
    const due = Date.now() + 4000;
    const at = due - 86_400_000;
    await db.exec('INSERT INTO attempts(subject,attempt,at,cost,active,finished) VALUES (?,?,?,0,0,?)',
      'owner', old, at, at);
    const open = await gate.reserve('owner', pending); // no finish before shutdown
    assert.equal(open.cost, 50_000);
    const before = await rows(db);
    assert.equal(before.length, 3);
    assert.deepEqual(before.find(r => r.attempt === pending), { ...open, finished: null });
    const closed = before.find(r => r.attempt === done);
    assert.deepEqual([closed.cost, closed.active, open.active], [50_000, 0, 1]);
    assert.ok(Number.isSafeInteger(closed.finished));
    return { before, due };
  });

  await run(async (gate, db) => {
    assert.deepEqual(await rows(db), before);
    assert.ok(Date.now() < due, 'restart missed the observation window');
    console.log('Restart restored all three rows, including the unfinished reservation.');
    // Read-only observation. No reserve/finish or direct alarm call until cleanup.
    const keep = before.filter(r => r.attempt !== old);
    let after = before;
    await sleep(Math.max(0, due - Date.now() - 100));
    while (after.length === before.length && Date.now() < due + 5000) {
      await sleep(100);
      after = await rows(db);
    }
    assert.ok(Date.now() >= due, 'early cleanup');
    assert.deepEqual(after, keep);
    console.log('Only the expired fixture disappeared after restart, without a reservation or finish.');
    for (const id of [done, pending]) {
      assert.equal((await gate.reserve('owner', id)).error, 'duplicate');
    }
    assert.equal((await gate.reserve('owner', randomUUID())).error, 'limited');
    assert.deepEqual(await rows(db), keep);
    console.log('Restart + automatic alarm passed. Two retained debits, pending slot blocked.');
  });
} finally {
  await rm(dir, { recursive: true, force: true });
}
