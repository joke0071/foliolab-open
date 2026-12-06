import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {rawQuantity} from '../src/wallet-history-days.js';
import {sonicWithdrawalHistory} from '../tools/sonic-withdrawal-history.mjs';

const archive = new URL('../docs/release-evidence/card25-sonic-archive.json', import.meta.url);
const original = JSON.parse(readFileSync(archive, 'utf8'));
const principal = '2694536704583338127967708';
const initialFree = '78423438817600596643473';
const finalFree = '366655732712053763815540';
const FREE = 'S:free';
const OPEN = 'S:pending';
const stakes = ['45', '15', '18', '16', '17'].map(id => 'S:delegated:' + id);
const amounts = point => Object.fromEntries(point.balances.map(balance => [balance.assetId, balance.quantityBaseUnits]));
const replaceWord = value => BigInt(value).toString(16).padStart(64, '0');
const rpcHex = value => '0x' + BigInt(value).toString(16);

test('public Sonic replay separates request, waiting, mature pending, payout and immediate redelegation', () => {
  const history = sonicWithdrawalHistory(original);
  const [opening, waiting, mature, end] = history.checkpoints;
  assert.deepEqual(history.checkpoints.map(p => [p.blockHeight, p.status]), [
    ['81454111', 'no-current-request'], ['81454112', 'waiting'], ['82161436', 'mature-pending'], ['82161437', 'paid']
  ]);
  assert.deepEqual(mature.maturity, {base: 'earlier-validator-deactivation', releaseTime: '1793813805',
    releaseEpoch: '100701', timeSatisfied: true, epochSatisfied: true});
  for (const point of [opening, waiting, mature]) assert.equal(point.payment, null);
  assert.deepEqual(end.payment, {paidBaseUnits: principal, penaltyBaseUnits: '0', redelegatedBaseUnits: principal});
  assert.deepEqual(amounts(opening), {
    [FREE]: initialFree, [OPEN]: '0', [stakes[0]]: principal,
    [stakes[1]]: null, [stakes[2]]: null, [stakes[3]]: null, [stakes[4]]: null
  });
  assert.deepEqual(amounts(waiting), {...amounts(opening), [OPEN]: principal, [stakes[0]]: '0'});
  assert.deepEqual(amounts(mature), {
    [FREE]: finalFree, [OPEN]: principal, [stakes[0]]: '0',
    [stakes[1]]: '16832816491561231369545731', [stakes[2]]: '16842193724608599122076535',
    [stakes[3]]: '16502223748693017049958670', [stakes[4]]: '16538099321624968266769170'
  });
  assert.deepEqual(amounts(end), {
    [FREE]: finalFree, [OPEN]: '0', [stakes[0]]: '0',
    [stakes[1]]: '17832816491561231369545731', [stakes[2]]: '17536730429191937250044243',
    [stakes[3]]: '17002223748693017049958670', [stakes[4]]: '17038099321624968266769170'
  });
  assert.deepEqual(history.reconciliation.map(({blockHeight, blockHash, balances}) =>
    [blockHeight, blockHash, balances.length]), [
    [waiting.blockHeight, waiting.blockHash, 3], [end.blockHeight, end.blockHash, 7]
  ]);
  assert.ok(history.reconciliation.every(window => window.balances.every(row =>
    row.status === 'verified' && row.differenceBaseUnits === '0')));
  assert.equal(rawQuantity(principal, history.decimals), '2694536.704583338127967708');
  assert.equal(rawQuantity(finalFree, history.decimals), '366655.73271205376381554');
});

test('only covered block transitions yield movements, and foreign gas never enters the replay', () => {
  const history = sonicWithdrawalHistory(original);
  assert.equal(history.coverage.status, 'partial');
  assert.deepEqual(history.coverage.replayBlocks, ['81454112', '82161437']);
  assert.deepEqual(history.coverage.unknownRanges, [
    {fromBlock: null, toBlock: '81454110', reason: 'outside-archive'},
    {fromBlock: '81454113', toBlock: '82161435', reason: 'archive-gap'},
    {fromBlock: '82161438', toBlock: null, reason: 'outside-archive'}
  ]);
  const {events} = history;
  assert.equal(new Set(events.map(event => event.id)).size, 12);
  assert.ok(events.every(event => event.type === 'internal_transfer' && history.coverage.replayBlocks.includes(event.blockHeight)));
  assert.deepEqual(events.filter(e => e.assetId === FREE).map(e => e.quantityBaseUnits), [
    principal, '-1000000000000000000000000', '-694536704583338127967708',
    '-500000000000000000000000', '-500000000000000000000000'
  ]);
  assert.deepEqual(events.filter(e => e.assetId === OPEN).map(e => e.quantityBaseUnits), [principal, '-' + principal]);
  assert.deepEqual(history.receiptFees.map(fee => [fee.quantityBaseUnits, fee.payer]), [
    ['21691838175000000', 'external'], ['36001599480000000', 'external']
  ]);
});

test('synthetic final payout stays free when there is no redelegation, with penalty kept separate', () => {
  const evidence = structuredClone(original);
  const penalty = 91n;
  const netPaid = BigInt(principal) - penalty;
  const payment = evidence.receipts.withdrawal;
  payment.logs = payment.logs.slice(0, 2);
  for (const log of payment.logs) log.data = '0x' + replaceWord(netPaid) + replaceWord(penalty);
  const incoming = evidence.withdrawalTraceValueCallsTouchingDelegator[0];
  incoming.value = rpcHex(netPaid);
  evidence.withdrawalTraceValueCallsTouchingDelegator = [incoming];
  evidence.anchors.beforeWithdrawal.destinationStakes = {};
  evidence.anchors.withdrawn.destinationStakes = {};
  evidence.anchors.withdrawn.delegatorBalance = rpcHex(BigInt(finalFree) + netPaid);
  const history = sonicWithdrawalHistory(evidence);
  const end = history.checkpoints.at(-1);
  assert.deepEqual(end.payment, {paidBaseUnits: '2694536704583338127967617', penaltyBaseUnits: '91', redelegatedBaseUnits: '0'});
  assert.deepEqual(amounts(end), {[FREE]: '3061192437295391891783157', [OPEN]: '0', [stakes[0]]: '0'});
  assert.equal(history.events.filter(e => e.assetId === FREE).length, 1);
});

const staleHash = '0x' + 'a'.repeat(64);
for (const [name, change, error] of [
  ['missing block anchor', copy => {delete copy.anchors.beforeWithdrawal;}, /Blockanker fehlt/],
  ['different end block hash', copy => {copy.anchors.withdrawn.block.hash = staleHash;}, /Receipt am finalen Blockanker/],
  ['different parent hash', copy => {copy.anchors.withdrawn.block.parentHash = staleHash;}, /keine kanonischen Nachbarn/],
  ['finalized reference predates withdrawal', copy => {
    copy.finalizedReference.number = copy.anchors.beforeWithdrawal.block.number;
  }, /Finalitätsreferenz widersprüchlich/],
  ['different owner', copy => {copy.receipts.withdrawal.logs[0].topics[1] = '0x' + replaceWord(1);}, /Owner, Validator oder Antrags-ID/],
  ['different request', copy => {copy.receipts.withdrawal.logs[0].topics[3] = '0x' + replaceWord(9140);}, /Owner, Validator oder Antrags-ID/],
  ['duplicate log', copy => {copy.receipts.withdrawal.logs.push(copy.receipts.withdrawal.logs[0]);}, /Doppelter Receipt-Log/],
  ['removed log', copy => {copy.receipts.withdrawal.logs[0].removed = true;}, /Entfernter oder widersprüchlicher/],
  ['uncovered request generation', copy => {copy.matchingLifecycleLogs.pop();}, /Archivabdeckung/],
  ['mature request with no payment receipt', copy => {delete copy.receipts.withdrawal;}, /Receipt am finalen Blockanker fehlt/],
  ['mature request still open after purported receipt', copy => {
    copy.anchors.withdrawn.withdrawalRequest = copy.anchors.beforeWithdrawal.withdrawalRequest;
  }, /Archivzustände passen nicht/],
  ['missing destination anchor', copy => {delete copy.anchors.withdrawn.destinationStakes['15'];}, /Separate Delegationsanker/],
  ['duplicate trace path', copy => {
    const calls = copy.withdrawalTraceValueCallsTouchingDelegator;
    calls[1].traceAddress = calls[0].traceAddress;
  }, /doppelte oder widersprüchliche Aufrufe/],
  ['wrong redelegation amount', copy => {copy.withdrawalTraceValueCallsTouchingDelegator[1].value = '0x1';}, /Wiederdelegations-Trace/],
  ['external incoming call masquerades as payout', copy => {
    copy.withdrawalTraceValueCallsTouchingDelegator[0].from = '0x' + 'a'.repeat(40);
  }, /Nativer Auszahlungs-Trace/],
  ['unsupported gas payment assignment', copy => {delete copy.receipts.withdrawal.payerIsProtocolContract;}, /Gaszahler nicht belegt/],
  ['unexplained free closing delta', copy => {
    copy.anchors.withdrawn.delegatorBalance = rpcHex(BigInt(finalFree) + 1n);
  }, /separaten Archivsalden/],
  ['contradictory delegated closing anchor', copy => {
    copy.anchors.withdrawn.destinationStakes['15'] = copy.anchors.beforeWithdrawal.destinationStakes['15'];
  }, /separaten Archivsalden/]
]) {
  test('Sonic replay rejects ' + name, () => {
    const copy = structuredClone(original);
    change(copy);
    assert.throws(() => sonicWithdrawalHistory(copy), error);
  });
}

test('normal local entry prints a deterministic history offline and creates no files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'foliolab-sonic-history-'));
  const command = fileURLToPath(new URL('../tools/sonic-withdrawal-history.mjs', import.meta.url));
  const before = readFileSync(archive, 'utf8');
  try {
    const permission = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
    const offline = `import {Socket} from 'node:net';
      const unavailable = () => { throw Error('Network disabled for archive replay'); };
      globalThis.fetch = unavailable;
      Socket.prototype.connect = unavailable;`;
    const flags = [permission, '--allow-fs-read=*', '--import', 'data:text/javascript,' + encodeURIComponent(offline)];
    const run = spawnSync(process.execPath, [...flags, command], {cwd: directory, encoding: 'utf8'});
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), sonicWithdrawalHistory(original));
    assert.deepEqual(readdirSync(directory), []);
    assert.equal(readFileSync(archive, 'utf8'), before);
    const outsideScope = spawnSync(process.execPath, [...flags, command, '--wallet'], {cwd: directory, encoding: 'utf8'});
    assert.equal(outsideScope.status, 1);
    assert.equal(outsideScope.stdout, '');
    assert.match(outsideScope.stderr, /Aufruf ohne Argumente/);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});
