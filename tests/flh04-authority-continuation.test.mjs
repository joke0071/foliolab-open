import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startAuthorityReview } from './fixtures/flh04-authority-continuation.mjs';

function fixtures(length, overrides = new Map()) {
  const verified = new Map();
  const objects = Array.from({ length }, (_, index) => {
    const version = index + 1;
    const state = { id: `state-${version}`, version, previousId: index ? `state-${index}` : null,
      root: 'root', portfolio: 'portfolio', authority: 'root', writers: ['writer'], ...overrides.get(version) };
    const object = JSON.stringify(state);
    verified.set(object, state);
    return object;
  });
  const context = { root: 'root', portfolio: 'portfolio', purpose: 'fresh-enrollment-review',
    target: { version: length, id: `state-${length}` } };
  return { objects, context, verify: object => verified.get(object) };
}

async function complete(session, objects) {
  let status;
  for (let offset = 0; offset < objects.length; offset += 128) {
    status = await session.verifySegment(objects.slice(offset, offset + 128));
    if (status !== 'pending') break;
  }
  return status;
}

function deferredFixture() {
  let resolve;
  let reject;
  const result = new Promise((resolveResult, rejectResult) => {
    resolve = resolveResult;
    reject = rejectResult;
  });
  return { result, resolve, reject };
}

for (const length of [127, 128, 129, 130, 385, 16_384]) {
  test(`checks all ${length} authority states before reporting structural completion`, async () => {
    const { context, objects, verify } = fixtures(length);
    const versions = [];
    const session = startAuthorityReview(context, (object, previous) => {
      const state = verify(object);
      assert.equal(previous?.version ?? 0, state.version - 1);
      versions.push(state.version);
      return state;
    });
    for (let offset = 0; offset < length; offset += 128) {
      assert.equal(await session.verifySegment(objects.slice(offset, offset + 128)),
        offset + 128 < length ? 'pending' : 'verified-chain-only');
    }
    assert.deepEqual(versions, Array.from({ length }, (_, index) => index + 1));
    await assert.rejects(session.verifySegment(objects.slice(0, 128)), /closed/);
  });
}

test('missing, duplicate, reordered, mutated or replayed input closes the attempt', async () => {
  const { context, objects, verify } = fixtures(130);
  const last = objects.slice(128);
  for (const invalid of [[], last.slice(1), [last[0], last[0]], last.toReversed(),
    [last[0], last[1] + ' '], objects.slice(0, 128)]) {
    const session = startAuthorityReview(context, verify);
    assert.equal(await session.verifySegment(objects.slice(0, 128)), 'pending');
    assert.equal(await session.verifySegment(invalid), 'rejected');
    await assert.rejects(session.verifySegment(last), /closed/);
  }
});

test('rejects wrong pin, portfolio, purpose, or a fixture verifier rejecting a signature', async () => {
  const { context, objects, verify } = fixtures(130);
  for (const change of [{ root: 'untrusted' }, { portfolio: 'other' }]) {
    assert.equal(await complete(startAuthorityReview({ ...context, ...change }, verify), objects), 'rejected');
  }
  assert.throws(() => startAuthorityReview({ ...context, purpose: 'send' }, verify), /context/);
  assert.equal(await complete(startAuthorityReview(context, object => {
    const state = verify(object);
    return state.version === 129 ? null : state;
  }), objects), 'rejected');
});

test('rejects rollback and a mismatched pinned predecessor on either side of the budget boundary', async () => {
  const { context, objects, verify } = fixtures(130);
  for (const version of [127, 128, 129, 130]) {
    const floor = { id: `state-${version}`, version };
    assert.equal(await complete(startAuthorityReview({ ...context, floor }, verify), objects), 'verified-chain-only');
    const conflicting = { ...context, floor: { ...floor, id: 'observed-sibling' } };
    if (version < 130) {
      assert.equal(await complete(startAuthorityReview(conflicting, verify), objects), 'rejected');
    } else {
      assert.throws(() => startAuthorityReview(conflicting, verify), /context/);
    }
  }
  assert.throws(() => startAuthorityReview({
    ...context, target: { version: 129, id: 'state-129' }, floor: context.target
  }, verify), /context/);
  const fork = fixtures(130, new Map([[129, { id: 'sibling' }]]));
  assert.equal(await complete(startAuthorityReview(context, fork.verify), fork.objects), 'rejected');
});

test('retains role separation after a writer has been removed, and after authority rotation', async () => {
  for (const overrides of [
    new Map([[128, { writers: ['replacement'] }], [129, { authority: 'writer', writers: ['replacement'] }]]),
    new Map([[129, { authority: 'new-authority', writers: ['writer'] }],
      [130, { authority: 'new-authority', writers: ['root'] }]])
  ]) {
    const { context, objects, verify } = fixtures(130, overrides);
    assert.equal(await complete(startAuthorityReview(context, verify), objects), 'rejected');
  }
  const valid = fixtures(130, new Map([[128, { writers: ['replacement'] }],
    [129, { authority: 'new-authority', writers: ['replacement'] }],
    [130, { authority: 'new-authority', writers: ['replacement'] }]]));
  assert.equal(await complete(startAuthorityReview(valid.context, valid.verify), valid.objects), 'verified-chain-only');
});

test('interruption preserves only in-memory progress or requires replay from genesis', async () => {
  const { context, objects, verify } = fixtures(130);
  const session = startAuthorityReview(context, verify);
  assert.equal(await session.verifySegment(objects.slice(0, 128)), 'pending');
  const forged = { version: 128, id: 'state-128', verified: true };
  assert.equal(await startAuthorityReview(context, verify).verifySegment(forged), 'rejected');
  assert.equal(await startAuthorityReview(context, verify).verifySegment(objects.slice(128)), 'rejected');
  assert.equal(await session.verifySegment(objects.slice(128)), 'verified-chain-only');

  const cancelled = startAuthorityReview(context, verify);
  assert.equal(await cancelled.verifySegment(objects.slice(0, 128)), 'pending');
  assert.equal(cancelled.cancel(), 'cancelled');
  await assert.rejects(cancelled.verifySegment(objects.slice(128)), /closed/);
  assert.equal(await complete(startAuthorityReview(context, verify), objects), 'verified-chain-only');
});

test('pins the context at start and preflights limits before invoking the verifier', async () => {
  const { context, objects, verify } = fixtures(130);
  const session = startAuthorityReview(context, verify);
  context.target.id = 'different';
  assert.equal(await complete(session, objects), 'verified-chain-only');
  let calls = 0;
  const count = object => { calls++; return verify(object); };
  for (const input of [objects.slice(0, 129), [...objects.slice(0, 127), 'x'.repeat(65_537)],
    [...objects.slice(0, 127), '€'.repeat(22_000)]]) {
    assert.equal(await startAuthorityReview(context, count).verifySegment(input), 'rejected');
  }
  assert.equal(calls, 0);
  assert.throws(() => startAuthorityReview({
    ...context, target: { version: 16_385, id: 'too-long' }
  }, count), /context/);
});

test('bounds aggregate bytes across segments and rejects verifier failure', async () => {
  const { context } = fixtures(1_025);
  const object = 'x'.repeat(65_536);
  let calls = 0;
  const session = startAuthorityReview(context, () => {
    const version = ++calls;
    return { id: `state-${version}`, version, previousId: version === 1 ? null : `state-${version - 1}`,
      portfolio: 'portfolio', root: 'root', authority: 'root', writers: ['writer'] };
  });
  for (let index = 0; index < 8; index++) {
    assert.equal(await session.verifySegment(Array(128).fill(object)), 'pending');
  }
  assert.equal(await session.verifySegment([object]), 'rejected');
  assert.equal(calls, 1_024);
  const short = fixtures(1);
  const throwing = startAuthorityReview(short.context, () => { throw new Error('fixture failure'); });
  assert.equal(await throwing.verifySegment(short.objects), 'rejected');
});

test('keeps a removed writer out of all post-boundary fixture memberships', async () => {
  const { context, objects, verify } = fixtures(130, new Map([
    [129, { writers: ['replacement'] }],
    [130, { writers: ['replacement'] }]
  ]));
  const previousMembership = [];
  const session = startAuthorityReview(context, (object, previous) => {
    const state = verify(object);
    if (state.version >= 129) previousMembership.push(previous.writers.includes('writer'));
    return state;
  });
  assert.equal(await complete(session, objects), 'verified-chain-only');
  assert.deepEqual(previousMembership, [true, false]);
});

test('rejects an overlapping segment and discards a verifier result after cancellation', async () => {
  const { context, objects, verify } = fixtures(1);
  let overlap;
  const session = startAuthorityReview(context, object => {
    overlap = assert.rejects(session.verifySegment(objects), /already being checked/);
    assert.equal(session.cancel(), 'cancelled');
    return verify(object);
  });
  assert.equal(await session.verifySegment(objects), 'cancelled');
  await overlap;
  await assert.rejects(session.verifySegment(objects), /closed/);
});

test('keeps the pending attempt bound to its segment until the async fixture resolves', async () => {
  const { context, objects, verify } = fixtures(129);
  const delayed = deferredFixture();
  const calls = [];
  const session = startAuthorityReview(context, (object, previous) => {
    const state = verify(object);
    if (state.version < 129) return state;
    calls.push(previous.id);
    return delayed.result;
  });
  assert.equal(await session.verifySegment(objects.slice(0, 128)), 'pending');

  const last = objects.slice(128);
  const checking = session.verifySegment(last);
  assert.equal(session.status, 'pending');
  await assert.rejects(session.verifySegment([objects[0]]), /already being checked/);
  assert.equal(session.status, 'pending');
  assert.deepEqual(calls, ['state-128']);

  delayed.resolve(verify(last[0]));
  assert.equal(await checking, 'verified-chain-only');
  assert.equal(session.status, 'verified-chain-only');
  await assert.rejects(session.verifySegment(last), /closed/);
});

test('ignores a valid async fixture result after cancellation', async () => {
  const { context, objects, verify } = fixtures(1);
  const delayed = deferredFixture();
  const session = startAuthorityReview(context, () => delayed.result);
  const checking = session.verifySegment(objects);
  assert.equal(session.status, 'pending');
  assert.equal(session.cancel(), 'cancelled');

  delayed.resolve(verify(objects[0]));
  assert.equal(await checking, 'cancelled');
  assert.equal(session.status, 'cancelled');
  await assert.rejects(session.verifySegment(objects), /closed/);
});

test('keeps a late success in the superseded attempt while the replacement verifies Genesis', async () => {
  const { context, objects, verify } = fixtures(129);
  const originalResult = deferredFixture();
  const replacementResult = deferredFixture();
  const predecessors = [];
  const original = startAuthorityReview(context, (object, previous) => {
    const state = verify(object);
    if (state.version === 1) predecessors.push(previous);
    if (state.version === 129) {
      return predecessors.length === 1 ? originalResult.result : replacementResult.result;
    }
    return state;
  });
  const first = objects.slice(0, 128);
  const last = objects.slice(128);
  assert.equal(await original.verifySegment(first), 'pending');
  const originalCheck = original.verifySegment(last);
  const replacement = original.restart();
  assert.equal(await replacement.verifySegment(first), 'pending');
  const replacementCheck = replacement.verifySegment(last);
  assert.deepEqual(predecessors, [null, null]);
  assert.equal(original.status, 'superseded');
  assert.equal(replacement.status, 'pending');

  originalResult.resolve(verify(last[0]));
  assert.equal(await originalCheck, 'superseded');
  assert.equal(replacement.status, 'pending');

  replacementResult.resolve(verify(last[0]));
  assert.equal(await replacementCheck, 'verified-chain-only');
  assert.equal(original.status, 'superseded');
});

for (const [label, settle] of [
  ['a rejected promise', delayed => delayed.reject(new Error('synthetic failure'))],
  ['an empty result', delayed => delayed.resolve(null)],
  ['an outdated fixture state', (delayed, previousState) => delayed.resolve(previousState)]
]) {
  test(`closes the attempt after ${label} from the async fixture`, async () => {
    const { context, objects, verify } = fixtures(129);
    const delayed = deferredFixture();
    const session = startAuthorityReview(context, object =>
      object === objects[128] ? delayed.result : verify(object));
    assert.equal(await session.verifySegment(objects.slice(0, 128)), 'pending');
    const last = objects.slice(128);
    const checking = session.verifySegment(last);
    assert.equal(session.status, 'pending');

    settle(delayed, verify(objects[127]));
    assert.equal(await checking, 'rejected');
    assert.equal(session.status, 'rejected');
    await assert.rejects(session.verifySegment(last), /closed/);
  });
}

test('verifies the same segment strings that it preflighted', async () => {
  const { context, objects, verify } = fixtures(2);
  const verified = [];
  const session = startAuthorityReview(context, object => {
    verified.push(object);
    if (verified.length === 1) objects[1] = 'x'.repeat(65_537);
    return verify(object);
  });
  const expected = objects.slice();
  assert.equal(await session.verifySegment(objects), 'verified-chain-only');
  assert.deepEqual(verified, expected);
});

test('rejects malformed verifier results before retaining the next predecessor', async () => {
  const { context, objects, verify } = fixtures(2);
  for (const invalid of [
    { id: '' },
    { authority: 1 },
    { writers: [] },
    { writers: ['writer', 'writer'] },
    { writers: new Array(1) },
    { writers: Array.from({ length: 65 }, (_, index) => `writer-${index}`) }
  ]) {
    const checked = [];
    const session = startAuthorityReview(context, object => {
      const state = verify(object);
      checked.push(state.version);
      return { ...state, ...invalid };
    });
    assert.equal(await session.verifySegment(objects), 'rejected');
    assert.deepEqual(checked, [1]);
    await assert.rejects(session.verifySegment(objects), /closed/);
  }
});

test('rejects missing target or verifier and invalid pinned identifiers at session setup', () => {
  const { context, verify } = fixtures(1);
  for (const change of [{ target: null }, { root: {} }, { portfolio: 1 }]) {
    assert.throws(() => startAuthorityReview({ ...context, ...change }, verify), /Invalid review context/);
  }
  assert.throws(() => startAuthorityReview(context, null), /Fixture verifier required/);
});
