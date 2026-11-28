/**
 * FLH04 PR427 model-scope probes; no cryptographic implementation or authorization.
 * Run against exact reviewed commit:
 * REVIEW_ROOT=/absolute/path/to/84ef0b37-worktree node drive-counterexamples.mjs
 * When stored in docs/release-evidence, REVIEW_ROOT defaults to repository root.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const defaultRoot = fileURLToPath(new URL('../../../', import.meta.url));
const reviewRoot = resolve(process.env.REVIEW_ROOT || defaultRoot);
const modelPath = resolve(reviewRoot, 'tests/fixtures/flh04-authority-continuation.mjs');
const modelSha256 = createHash('sha256').update(await readFile(modelPath)).digest('hex');
assert.equal(modelSha256, '21811fae5527935330a93eaa38020553a6e6cf02805a8a2dd7c73f7592b75cda',
  'The model bytes differ from reviewed commit 84ef0b37; reassess this probe before reuse.');
const { startAuthorityReview } = await import(pathToFileURL(modelPath).href);

const states = Array.from({ length: 130 }, (_, index) => ({
  id: `state-${index + 1}`,
  version: index + 1,
  previousId: index ? `state-${index}` : null,
  portfolio: 'synthetic-portfolio',
  root: 'synthetic-authority',
  authority: 'synthetic-authority',
  writers: ['synthetic-writer']
}));
const objects = states.map(state => JSON.stringify(state));
const byObject = new Map(objects.map((object, index) => [object, states[index]]));
const verifyFixture = object => byObject.get(object);
const context = {
  portfolio: 'synthetic-portfolio',
  root: 'synthetic-authority',
  purpose: 'fresh-enrollment-review',
  target: { version: 130, id: 'state-130' }
};

// R1: supplied linear-chain discrepancies/floors are checked, but no API for
// independently observed siblings is modeled. Extra context fields are ignored.
const knownSibling = startAuthorityReview({
  ...context,
  observedConflicts: [{ version: 129, left: 'state-129', right: 'sibling-129' }]
}, verifyFixture);
assert.equal(knownSibling.verifySegment(objects.slice(0, 128)), 'pending');
const siblingResult = knownSibling.verifySegment(objects.slice(128));
assert.equal(siblingResult, 'verified-chain-only');

// Control: the existing floor API rejects a sibling on the same linear path.
const floorControl = startAuthorityReview({
  ...context, floor: { version: 129, id: 'sibling-129' }
}, verifyFixture);
assert.equal(floorControl.verifySegment(objects.slice(0, 128)), 'pending');
assert.equal(floorControl.verifySegment(objects.slice(128)), 'rejected');

// R2: an async verifier returns a Promise, which is rejected as a malformed
// synthetic state. There is no await in verifySegment, so this cannot be a
// test of cancellation during pending WebCrypto work or stale async completion.
let asyncCompleted = false;
const asynchronous = startAuthorityReview({
  ...context, target: { version: 1, id: 'state-1' }
}, async object => {
  await Promise.resolve();
  asyncCompleted = true;
  return verifyFixture(object);
});
const asyncResult = asynchronous.verifySegment(objects.slice(0, 1));
assert.equal(asyncResult, 'rejected');
assert.equal(asyncCompleted, false);
await Promise.resolve();
assert.equal(asyncCompleted, true);
assert.throws(() => asynchronous.verifySegment(objects.slice(0, 1)), /closed/);

console.log(JSON.stringify({
  reviewedCommit: '84ef0b3746d48f24a7b130ecce80c6409f579463',
  modelSha256,
  scope: 'synthetic-model-only; no production vulnerability or security approval asserted',
  probes: [
    { id: 'R1', result: siblingResult, floorControl: 'rejected',
      conclusion: 'separately observed sibling context is not modeled' },
    { id: 'R2', result: asyncResult, asyncCompletedAfterReturn: asyncCompleted,
      conclusion: 'async verifier unsupported; synchronous reentrancy test is not an async cancellation proof' }
  ]
}, null, 2));
