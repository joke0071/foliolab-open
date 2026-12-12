import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {reviewBittrLedgerOffline} from '../tools/bittr-ledger-offline.mjs';
import {BITTR_HEADERS} from '../src/purchase-evidence.js';
import {LEDGER_LIVE_HEADERS} from '../src/ledger-live.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {backup, blankModel, createAccount, createPosition, createProvider, safeImport} from '../src/model.js';
import {canUndoCSV, csvUndoReceipt, undoCSV} from '../src/csv-batch.js';
import {bitcoinHistoryScope, validateHistorySession} from '../src/wallet-history-state.js';
import {event, stream} from './wallet-history-fixtures.mjs';

const hash = label => createHash('sha256').update('rd7-synthetic-' + label).digest('hex');
const txid = hash('combined');
const at = '2024-07-18T08:31:00.000Z';
const account = 'synthetic-scope-rd7-alpha';
const address = 'bc1q' + 'z'.repeat(25); // Deliberately fictional, no valid address checksum.
const encode = text => new TextEncoder().encode(text);
const csv = (headers, rows) => encode([headers.join(','), ...rows.map(row =>
  headers.map(header => '"' + String(row[header] ?? '').replaceAll('"', '""') + '"').join(','),
)].join('\r\n'));
const bittr = (...patches) => csv(BITTR_HEADERS, patches.map(patch => ({
  Currency: 'EUR', 'Fiat Amount': '164.79', 'Bittr Fee': '1.26',
  'Bitcoin Purchased': '0.00464522', 'Mining Fee': '0.00000651', 'Bitcoin Amount': '0.00463871',
  'Bitcoin Transaction ID': txid, Timestamp: '2024-07-18 08:29:48Z', ...patch,
})));
const ledger = (...patches) => csv(LEDGER_LIVE_HEADERS, patches.map(patch => ({
  'Operation Date': at, Status: 'Confirmed', 'Currency Ticker': 'BTC', 'Operation Type': 'IN',
  'Operation Amount': '0.00463871', 'Operation Fees': '0', 'Operation Hash': txid,
  'Account Name': 'Synthetischer Ledger-Export', 'Account xpub': account, ...patch,
})));
const independent = {
  'Operation Date': '2024-07-21T15:46:01Z', 'Operation Hash': hash('separate-out'),
  'Operation Type': 'OUT', 'Operation Amount': '0.00121982', 'Operation Fees': '',
};
const files = (...inputs) => inputs.map((bytes, index) => inspectCSVBytes(bytes, {name: 'test-export-' + index + '.csv'}));
const pickerPlan = (model, ...inputs) =>
  planBookingFileSelection(model, files(...inputs), {accounts: {}, transfers: {}});

test('blocked picker and offline review agree on the purchase while the outgoing fee stays open', () => {
  const model = blankModel(), before = JSON.stringify(model);
  const clean = pickerPlan(model, bittr({}), ledger({}));
  const pair = [bittr({}), ledger({}, independent)];
  const blocked = pickerPlan(model, ...pair);
  assert.equal(clean.count, 4);
  assert.equal(clean.linkedTransfers, 1);
  assert.equal(blocked.count, 0);
  assert.equal(blocked.draft, model);
  assert.deepEqual(blocked.findings.map(f => f.reason), ['Ledger Live: Gebühr oder Nullgebühr nicht belegt.']);

  const result = reviewBittrLedgerOffline(pair);
  const [hint] = blocked.reports.flatMap(report => report.bitcoinReadingHints ?? []);
  assert.deepEqual(result.correspondences, hint.purchases.map(({id}) => ({id, ledgerId: hint.ledgerId, ledgerScopeId: hint.ledgerScopeId})));
  const [purchase] = result.purchases, incoming = result.ledger.find(row => row.operation === 'IN');
  const [bittrFile, ledgerFile] = files(...pair);
  assert.deepEqual(purchase, {
    id: bittrFile.document.receipts[0].id, day: '2024-07-18',
    fiatEUR: '164.79', serviceFeeEUR: '1.26', grossSats: '464522', miningFeeSats: '651', netSats: '463871',
  });
  assert.equal(incoming.id, ledgerFile.document.operations[0].observationId);
  assert.equal(incoming.scopeId, ledgerFile.document.operations[0].scopeId);
  assert.equal(incoming.incomingSats, '463871');
  assert.deepEqual(result.correspondences, [{id: purchase.id, ledgerId: incoming.id, ledgerScopeId: incoming.scopeId}]);
  assert.deepEqual(result.fees, []);
  assert.deepEqual(result.feeFindings.map(f => f.reason), ['outgoing-fee-unresolved']);
  assert.equal(result.writeEnabled, false);
  assert.equal(JSON.stringify(model), before);

  const receipt = csvUndoReceipt(before, clean.draft);
  const restored = safeImport(JSON.parse(backup(clean.draft, {includeHistory: true})));
  assert.deepEqual(restored.bookings, clean.draft.bookings);
  const restoredBefore = JSON.stringify(restored);
  assert.deepEqual(reviewBittrLedgerOffline(pair), result);
  assert.equal(JSON.stringify(restored), restoredBefore);
  assert.equal(canUndoCSV(clean.draft, receipt), true);
  undoCSV(clean.draft, receipt);
  assert.equal(JSON.stringify(clean.draft), before);
  assert.deepEqual(reviewBittrLedgerOffline(pair), result);
  assert.equal(pickerPlan(restored, bittr({}), ledger({})).count, 0);
});

function walletModel() {
  const model = blankModel();
  model.providers.push(createProvider({id: 'fixture-provider', name: 'Fixture'}));
  model.accounts.push(createAccount({
    id: 'fixture-account', providerId: 'fixture-provider', name: 'Fixture wallet', type: 'wallet',
  }, model));
  model.positions.push(createPosition({
    id: 'fixture-wallet', name: 'Fixture BTC', kind: 'crypto', coinId: 'bitcoin', symbol: 'BTC',
    providerId: 'fixture-provider', accountId: 'fixture-account', quantity: '0.00463871',
    wallet: {enabled: true, chain: 'btc', address},
  }, model));
  return model;
}

test('offline results are independent of missing, unbound, bound and stale history in the picker', () => {
  const unbound = walletModel();
  const bound = structuredClone(unbound);
  const bitcoin = {network: 'bitcoin', chainId: 'mainnet', accountId: 'fixture-account', assetId: 'bitcoin', contract: null, decimals: 8};
  const blockHash = hash('block');
  bound.walletHistory = {schema: 1, pending: [], sessions: [validateHistorySession({
    id: 'fixture-session', chain: 'btc', walletKey: 'fixture-wallet', acceptedAt: at,
    walletScopeDigest: bitcoinHistoryScope(bound.positions[0].wallet),
    streams: [stream({...bitcoin, coverage: {status: 'verified', fromBlock: '0', toBlock: '10', tipHash: blockHash, source: 'fixture'}})],
    events: [event({...bitcoin, walletId: 'fixture-account', txid, blockHash, timestamp: at, observedAt: at,
      locator: {kind: 'vout', index: '0', subindex: '0'}, finality: 'confirmed', quantityBaseUnits: '463871'})],
  })]};
  const stale = structuredClone(bound);
  stale.walletHistory.sessions[0].walletScopeDigest = hash('stale-binding');
  const pair = [bittr({}), ledger({'Account xpub': address})];
  const reference = reviewBittrLedgerOffline(pair);
  assert.equal(reference.correspondences.length, 1);
  for (const [model, expected] of [
    [blankModel(), /$^/],
    [unbound, /Bitcoin-Historie abrufen/],
    [bound, /Wallet-Gegenbeleg und Finanzierung/],
    [stale, /Walletkonfiguration geändert/],
  ]) {
    const before = JSON.stringify(model);
    const plan = pickerPlan(model, ...pair);
    assert.match(plan.findings.map(f => f.reason).join('\n'), expected);
    assert.deepEqual(reviewBittrLedgerOffline(pair), reference);
    assert.equal(JSON.stringify(model), before);
  }
});

test('batched purchases keep their identities and the summed net must equal one confirmed receipt', () => {
  const second = {
    'Fiat Amount': '48.23', 'Bittr Fee': '0.64', Timestamp: '2024-07-18 08:30:02Z',
    'Bitcoin Purchased': '0.00118976', 'Mining Fee': '0.00000035', 'Bitcoin Amount': '0.00118941',
    'Bitcoin Transaction ID': txid.toUpperCase(),
  };
  const firstBatch = bittr({}, second);
  const combined = {'Operation Amount': '0.00582812', 'Operation Fees': '0.00000031'};
  const inputs = [firstBatch, ledger(combined)];
  const exact = reviewBittrLedgerOffline(inputs);
  assert.deepEqual(exact.purchases.map(p => p.netSats).sort(), ['118941', '463871']);
  assert.deepEqual(exact.purchases.map(p => [p.grossSats, p.miningFeeSats, p.netSats]).sort(), [
    ['118976', '35', '118941'], ['464522', '651', '463871'],
  ]);
  assert.equal(exact.correspondences.length, 2);
  assert.equal(new Set(exact.correspondences.map(link => link.ledgerId)).size, 1);
  assert.equal(exact.ledger[0].incomingSats, '582812');
  assert.equal(exact.ledger[0].reportedFeeSats, '31');
  assert.deepEqual(exact.fees, []);
  assert.deepEqual(reviewBittrLedgerOffline([inputs[1], inputs[0], ...inputs]), exact);
  assert.deepEqual(reviewBittrLedgerOffline([bittr(second, {}), ledger({...combined, 'Account Name': 'Changed display name'})]), exact);

  const residual = reviewBittrLedgerOffline([firstBatch, ledger({...combined, 'Operation Amount': '0.00582813'})]);
  assert.deepEqual(residual.correspondences, []);
  assert.deepEqual(residual.openPurchases.map(f => f.reason), ['net-satoshis-mismatch', 'net-satoshis-mismatch']);
  const tiny = reviewBittrLedgerOffline([bittr({
    'Bitcoin Purchased': '0.00000005', 'Mining Fee': '0.00000004', 'Bitcoin Amount': '0.00000001',
  }), ledger({'Operation Amount': '0.00000001'})]);
  assert.equal(tiny.correspondences.length, 1);
});

test('no fallback for missing, wrong-network, wrong-hash, dirty, unconfirmed or competing counterparts', () => {
  const cases = [
    [[{'Operation Hash': hash('same-amount-wrong-tx')}], 'missing-ledger-incoming'],
    [[{'Operation Hash': ''}], 'missing-ledger-incoming'],
    [[{'Operation Hash': '0x' + txid}], 'missing-ledger-incoming'],
    [[{'Currency Ticker': 'ETH'}], 'missing-ledger-incoming'],
    [[{'Account xpub': 'tb1-fixture-only'}], 'outside-bitcoin'],
    [[{'Account xpub': ''}], 'missing-source-scope'],
    [[{'Operation Fees': 'unreadable'}], 'ledger-row-issues'],
    [[{'Operation Date': 'bad-date'}], 'ledger-row-issues'],
    [[{Status: 'Failed', 'Operation Fees': '0.00000238'}], 'unconfirmed-incoming'],
    [[{'Operation Amount': '0.004638710000000001'}], 'invalid-incoming-satoshis'],
    [[{}, {'Account xpub': 'synthetic-scope-rd7-beta'}], 'competing-incoming-observations'],
    [[{}, {'Operation Amount': '0.00000001'}], 'competing-incoming-observations'],
    [[{}, {Status: 'Failed'}], 'competing-incoming-observations'],
    [[{}, {}], 'ledger-row-issues'],
  ];
  for (const [rows, reason] of cases) {
    const report = reviewBittrLedgerOffline([bittr({}), ledger(...rows)]);
    assert.deepEqual(report.correspondences, [], reason);
    assert.deepEqual(report.openPurchases.map(f => f.reason), [reason]);
    assert.deepEqual(report.fees, []);
  }
  const missing = reviewBittrLedgerOffline([bittr({'Bitcoin Transaction ID': ''}), ledger({})]);
  assert.deepEqual(missing.correspondences, []);
  assert.equal(missing.fileFindings.length, 1);
});

test('fees need their own Ledger evidence; a failed outgoing operation has no successful principal', () => {
  const reference = hash('failed-out-with-fee');
  const failed = {
    'Operation Type': 'OUT', Status: 'Failed', 'Operation Hash': reference,
    'Operation Amount': '0.00167451', 'Operation Fees': '0.00000238',
  };
  const proved = {
    'Operation Type': 'FEES', 'Operation Hash': reference, 'Operation Amount': '0.00000238', 'Operation Fees': '',
  };
  const alone = reviewBittrLedgerOffline([bittr({}), ledger({}, failed)]);
  assert.equal(alone.correspondences.length, 1);
  assert.equal(alone.ledger.find(r => r.status === 'Failed').incomingSats, null);
  assert.deepEqual(alone.fees, []);
  assert.deepEqual(alone.feeFindings.map(f => f.reason), ['fee-needs-separate-evidence']);

  const both = reviewBittrLedgerOffline([bittr({}), ledger({}, failed, proved)]);
  assert.deepEqual(both.correspondences, alone.correspondences);
  const feeRow = both.ledger.find(row => row.operation === 'FEES');
  assert.deepEqual(both.fees, [{id: feeRow.id, scopeId: feeRow.scopeId, sats: '238', basis: 'fee-row', corroboratedBy: null}]);
  const failedFeeRow = reviewBittrLedgerOffline([ledger({...proved, Status: 'Failed'})]);
  assert.deepEqual(failedFeeRow.fees, []);
  const feeFieldOnly = reviewBittrLedgerOffline([ledger({...proved, 'Operation Amount': '', 'Operation Fees': '0.00000238'})]);
  assert.equal(feeFieldOnly.fees[0].sats, '238');

  const successful = {...failed, Status: 'Confirmed'};
  const successfulOnly = reviewBittrLedgerOffline([ledger(successful)]);
  assert.equal(successfulOnly.fees[0].basis, 'outgoing-fee-field');
  const corroborated = reviewBittrLedgerOffline([ledger(successful, proved)]);
  assert.deepEqual(corroborated.fees, [{...both.fees[0], corroboratedBy: successfulOnly.fees[0].id}]);
  for (const changes of [{'Operation Amount': '0.00000239'}, {'Account xpub': 'synthetic-fee-other-scope'}]) {
    const conflict = reviewBittrLedgerOffline([ledger(successful, {...proved, ...changes})]);
    assert.deepEqual(conflict.fees, []);
    assert.deepEqual(conflict.feeFindings.map(f => f.reason), ['competing-fee-evidence', 'competing-fee-evidence']);
  }
});

test('Vienna window uses the UTC instant before midnight and lists older sources separately', () => {
  const old = hash('old-bittr');
  const oldAt = '2020-12-31T22:59:59.999Z', boundary = '2020-12-31T23:00:00.000Z';
  const report = reviewBittrLedgerOffline([
    bittr({Timestamp: boundary}, {Timestamp: oldAt, 'Bitcoin Transaction ID': old}),
    ledger({'Operation Date': boundary}, {'Operation Date': oldAt, 'Operation Hash': old},
      {'Operation Date': oldAt, 'Operation Type': 'FEES', 'Operation Amount': '0.00000002', 'Operation Hash': hash('old-fee')}),
  ]);
  assert.equal(report.correspondences.length, 1);
  assert.deepEqual(report.outsideWindow.map(row => row.source).sort(), ['bittr', 'ledger', 'ledger']);
  assert.ok(report.outsideWindow.every(row => row.day === '2020-12-31'));
  assert.deepEqual(report.purchases.map(row => row.day), ['2021-01-01']);
  assert.deepEqual(report.ledger.map(row => row.day), ['2021-01-01']);
  assert.deepEqual(report.fees, []);
  const summer = reviewBittrLedgerOffline([bittr({Timestamp: '2024-07-17T22:01:00Z'}), ledger({})]);
  assert.equal(summer.purchases[0].day, '2024-07-18');
});

test('CLI matches the pure report, leaves the files untouched and omits raw references and diagnostics', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd7-cli-'));
  try {
    const paths = ['ledger.csv', 'bittr.csv'].map(name => join(dir, name));
    const inputs = [ledger({}, independent), bittr({})];
    paths.forEach((path, index) => writeFileSync(path, inputs[index]));
    const cli = fileURLToPath(new URL('../tools/bittr-ledger-offline.mjs', import.meta.url));
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd: dir, encoding: 'utf8'});
    const result = run(...paths);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), reviewBittrLedgerOffline(inputs));
    assert.equal(result.stderr, '');
    for (const privateField of [account, txid, dir]) assert.ok(!result.stdout.includes(privateField));
    assert.deepEqual(readdirSync(dir).sort(), ['bittr.csv', 'ledger.csv']);
    paths.forEach((path, index) => assert.deepEqual(new Uint8Array(readFileSync(path)), inputs[index]));
    const missing = run(paths[0], join(dir, 'missing-synthetic-path.csv'));
    assert.equal(missing.status, 2);
    assert.equal(missing.stdout, '');
    assert.ok(!missing.stderr.includes(dir));
    writeFileSync(paths[1], 'unsupported,synthetic\n1,2');
    const unsupported = run(...paths);
    assert.equal(unsupported.status, 2);
    assert.equal(JSON.parse(unsupported.stdout).fileFindings.length, 1);
  } finally {
    rmSync(dir, {recursive: true});
  }
});

test('review respects picker chronology, explicit incoming fee and competing Bitcoin sources', () => {
  for (const rows of [
    [{'Operation Date': '2024-07-18T08:29:47.999Z'}],
    [{'Operation Fees': ''}],
    [{}, {'Account xpub': 'tb1-fixture-only'}],
    [{}, {'Operation Date': '2020-12-31T22:59:59Z'}],
  ]) {
    const inputs = [bittr({}), ledger(...rows, independent)];
    const plan = pickerPlan(blankModel(), ...inputs);
    assert.deepEqual(plan.reports.flatMap(report => report.bitcoinReadingHints ?? []), []);
    const review = reviewBittrLedgerOffline(inputs);
    assert.deepEqual(review.correspondences, []);
    assert.equal(review.openPurchases.length, 1);
  }
});

test('incomplete source sets and purchases across the cutoff cannot yield partial matches', () => {
  const malformed = bittr({'Fiat Amount': 'bad'});
  const old = bittr({Timestamp: '2020-12-31T22:59:59.999Z'});
  for (const extra of [malformed, old]) {
    const report = reviewBittrLedgerOffline([bittr({}), ledger({}), extra]);
    assert.deepEqual(report.correspondences, []);
    assert.equal(report.openPurchases.length, 1);
  }
});

test('explicit zero and a positive fee for the same outgoing transfer conflict', () => {
  const out = {...independent, 'Operation Fees': '0'};
  const fee = {...independent, 'Operation Type': 'FEES', 'Operation Amount': '0.00000042'};
  const report = reviewBittrLedgerOffline([ledger(out, fee)]);
  assert.deepEqual(report.fees, []);
  assert.equal(report.feeFindings.length, 2);
});

test('dirty copies cannot be repaired by file order and opaque account labels stay opaque', () => {
  const clean = ledger({});
  const dirty = ledger({}, {});
  for (const inputs of [[clean, dirty], [dirty, clean]]) {
    assert.deepEqual(reviewBittrLedgerOffline([bittr({}), ...inputs]).correspondences, []);
  }
  const opaque = ledger({'Account xpub': 'tpublic-custom-scope'});
  assert.equal(reviewBittrLedgerOffline([bittr({}), opaque]).correspondences.length, 1);
  const unknown = reviewBittrLedgerOffline([ledger({...independent, 'Operation Fees': 'invalid'})]);
  assert.deepEqual(unknown.fees, []);
  assert.equal(unknown.ledger[0].reportedFeeSats, null);
  assert.equal(unknown.feeFindings[0].reason, 'fee-evidence-incomplete');
});
