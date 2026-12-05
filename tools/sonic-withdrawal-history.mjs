import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {inspectSonicWithdrawal} from '../src/sonic-staking-evidence.js';
import {reconcileWalletHistory, replayWalletHistory} from '../src/wallet-history-core.js';

const ARCHIVE = new URL('../docs/release-evidence/card25-sonic-archive.json', import.meta.url);
const SOURCE = 'Sonic-Archiv · Karte 25';
const OWNER = '0xe5da20f15420ad15de0fa650600afc998bbe3955';
const VALIDATOR = '45';
const REQUEST = '9139';
const FREE = 'S:free';
const OPEN = 'S:pending';
const stake = validator => 'S:delegated:' + validator;
const UNDELEGATED = '0xd3bb4e423fbea695d16b982f9f682dc5f35152e5411646a8a5a79a6b02ba8d57';
const WITHDRAWN = '0x94ffd6b85c71b847775c89ef6496b93cee961bdc6ff827fd117f174f06f745ae';
const DELEGATED = '0x9a8f44850296624dadfd9c246d17e47171d35727a181bd090aa14bbbe00238bb';
const HASH = /^0x[0-9a-f]{64}$/;
const isHash = value => typeof value === 'string' && HASH.test(value);

function requireEvidence(condition, message) {
  if (!condition) throw Error('Sonic-Historie: ' + message);
}

function hex(value, pattern = /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/) {
  requireEvidence(typeof value === 'string' && pattern.test(value), 'Hex-Rohwert fehlt oder ist ungültig.');
  return BigInt(value);
}

const word = value => hex(value, HASH);
const wordAddress = value => {
  requireEvidence(typeof value === 'string' && /^0x0{24}[0-9a-f]{40}$/.test(value), 'ABI-Adresse ungültig.');
  return '0x' + value.slice(-40);
};

function words(value, count) {
  requireEvidence(typeof value === 'string' && value.length === 2 + 64 * count && /^0x[0-9a-f]+$/.test(value),
    'Log- oder Request-Daten unvollständig.');
  return value.slice(2).match(/.{64}/g).map(chunk => word('0x' + chunk));
}

function header(block) {
  requireEvidence(block && isHash(block.hash) && isHash(block.parentHash), 'Blockanker fehlt oder ist ungültig.');
  const number = hex(block.number);
  const time = hex(block.timestamp);
  requireEvidence(number > 0n && time > 0n && time <= 253402300799n, 'Blocknummer oder Blockzeit ungültig.');
  return {number, time, hash: block.hash, parentHash: block.parentHash, timestamp: new Date(Number(time) * 1000).toISOString()};
}

function readAnchor(evidence, anchor) {
  const block = header(anchor?.block);
  const pinned = contract => ({atBlockHash: block.hash, contract});
  const source = pinned(evidence.sfc);
  const constantsAddress = wordAddress(anchor.constantsAddress);
  const [epoch, time, amount] = words(anchor.withdrawalRequest, 3).map(String);
  const currentEpoch = String(word(anchor.currentEpoch));
  const request = inspectSonicWithdrawal({
    chainId: String(hex(evidence.chainId)), contract: evidence.sfc,
    block: {number: String(block.number), hash: block.hash, timestamp: String(block.time)},
    source: {...source, constantsAddress, implementation: wordAddress(anchor.implementationSlot), runtimeSHA256: anchor.runtimeSHA256},
    request: {...source, owner: OWNER, validatorId: VALIDATOR, requestId: REQUEST, epoch, time, amountAtomic: amount},
    validator: {...source, validatorId: VALIDATOR, deactivatedTime: String(word(anchor.validatorDeactivation?.[0])),
      deactivatedEpoch: String(word(anchor.validatorDeactivation?.[1]))},
    periods: {...pinned(constantsAddress), seconds: String(word(anchor.withdrawalPeriodTime)), epochs: String(word(anchor.withdrawalPeriodEpochs))},
    epoch: {...source, value: currentEpoch}
  });
  requireEvidence(word(anchor.redirection) === 0n, 'Auszahlung an einen umgeleiteten Empfänger ist nicht gedeckt.');
  const balances = {
    [FREE]: hex(anchor.delegatorBalance), [OPEN]: BigInt(amount), [stake(VALIDATOR)]: word(anchor.stakeAtValidator)
  };
  return {block, request, balances, issuedHere: epoch === currentEpoch && time === String(block.time)};
}

function readReceipt(receipt, opening, closing) {
  requireEvidence(closing.parentHash === opening.hash && closing.number === opening.number + 1n,
    'Blockanker sind keine kanonischen Nachbarn.');
  requireEvidence(receipt?.blockHash === closing.hash && hex(receipt.blockNumber) === closing.number &&
    isHash(receipt.transactionHash) && receipt.status === '0x1' && Array.isArray(receipt.logs),
    'Erfolgreicher Receipt am finalen Blockanker fehlt.');
  requireEvidence(receipt.payerIsProtocolContract === false, 'Fremder Gaszahler nicht belegt.');
  hex(receipt.transactionIndex);
  const logs = new Set();
  for (const log of receipt.logs) {
    requireEvidence(log && log.removed === false && log.blockHash === receipt.blockHash &&
      log.blockNumber === receipt.blockNumber && log.transactionHash === receipt.transactionHash &&
      log.transactionIndex === receipt.transactionIndex && Array.isArray(log.topics) && log.topics.every(isHash),
      'Entfernter oder widersprüchlicher Receipt-Log.');
    const index = hex(log.logIndex);
    requireEvidence(!logs.has(index), 'Doppelter Receipt-Log.');
    logs.add(index);
  }
  return hex(receipt.gasUsed) * hex(receipt.effectiveGasPrice);
}

function matchLifecycle(evidence, requestReceipt, paymentReceipt) {
  const lifecycleLogs = receipt => receipt.logs.filter(log => log.address === evidence.sfc &&
    [UNDELEGATED, WITHDRAWN].includes(log.topics[0]));
  const [request, ...otherRequests] = lifecycleLogs(requestReceipt);
  const [payment, ...otherPayments] = lifecycleLogs(paymentReceipt);
  requireEvidence(request?.topics[0] === UNDELEGATED && payment?.topics[0] === WITHDRAWN &&
    otherRequests.length === 0 && otherPayments.length === 0 && request.transactionHash !== payment.transactionHash,
    'Genau ein Antrags- und ein Auszahlungslog in getrennten Transaktionen erforderlich.');
  const index = evidence.matchingLifecycleLogs;
  requireEvidence(Array.isArray(index) && index.length === 2 && [request, payment].every((log, i) =>
    index[i]?.removed === false && ['blockHash', 'transactionHash', 'logIndex'].every(key => index[i][key] === log[key])),
    'Archivabdeckung der Antragshistorie fehlt oder widerspricht den Receipts.');
  for (const log of [request, payment]) {
    requireEvidence(log.topics.length === 4 && wordAddress(log.topics[1]) === OWNER &&
      String(word(log.topics[2])) === VALIDATOR && String(word(log.topics[3])) === REQUEST,
      'Owner, Validator oder Antrags-ID weicht ab.');
  }
  return {request, payment};
}

function comparePaths(a, b) {
  const index = a.findIndex((component, i) => i < b.length && component !== b[i]);
  return index === -1 ? a.length - b.length : a[index] - b[index];
}

function matchPayment(evidence, receipt, paymentLog, paid, before, after) {
  const logs = receipt.logs.filter(log => log.address === evidence.sfc && log.topics[0] === DELEGATED)
    .sort((a, b) => (hex(a.logIndex) < hex(b.logIndex) ? -1 : 1));
  const calls = evidence.withdrawalTraceValueCallsTouchingDelegator;
  requireEvidence(Array.isArray(calls) && calls.length === 1 + logs.length &&
    calls.every((call, i) => call?.callType === 'call' && Array.isArray(call.traceAddress) && call.traceAddress.length > 0 &&
      call.traceAddress.every(n => Number.isSafeInteger(n) && n >= 0) &&
      (i === 0 || comparePaths(calls[i - 1].traceAddress, call.traceAddress) < 0)),
    'Werttrace fehlt oder enthält doppelte oder widersprüchliche Aufrufe.');
  const [incoming, ...restaked] = calls;
  requireEvidence(incoming.from === evidence.sfc && incoming.to === OWNER && incoming.input === '0x' &&
    hex(incoming.value) === paid, 'Nativer Auszahlungs-Trace widerspricht dem Log.');
  const destinations = new Set();
  const delegations = logs.map((log, i) => {
    const call = restaked[i];
    const validator = String(word(log.topics[2]));
    const [amount] = words(log.data, 1);
    requireEvidence(hex(log.logIndex) > hex(paymentLog.logIndex) && log.topics.length === 3 &&
      wordAddress(log.topics[1]) === OWNER && validator !== '0' && validator !== VALIDATOR && !destinations.has(validator) &&
      call.from === OWNER && call.to === evidence.sfc && typeof call.input === 'string' &&
      /^0x9fa6dd35[0-9a-f]{64}$/.test(call.input) && String(word('0x' + call.input.slice(10))) === validator &&
      amount > 0n && hex(call.value) === amount, 'Wiederdelegations-Trace widerspricht dem SFC-Log.');
    destinations.add(validator);
    return {validator, amount, log};
  });
  for (const anchor of [before, after]) {
    requireEvidence(anchor && typeof anchor === 'object' && !Array.isArray(anchor) &&
      Object.keys(anchor).length === destinations.size && [...destinations].every(id => Object.hasOwn(anchor, id)),
      'Separate Delegationsanker für die Zielvalidatoren fehlen oder passen nicht.');
  }
  const redelegated = delegations.reduce((sum, leg) => sum + leg.amount, 0n);
  requireEvidence(redelegated <= paid, 'Wiederdelegation übersteigt die belegte Auszahlung.');
  return {delegations, redelegated};
}

function identity(assetId) {
  return {network: 'sonic', chainId: '146', accountId: OWNER, assetId, decimals: 18};
}

function replayWindow(opening, closing, receipt, movements, observedAt) {
  const throughBlock = String(closing.block.number), blockHash = closing.block.hash;
  const events = movements.map(([assetId, quantity, log]) => ({
    ...identity(assetId), walletId: OWNER, txid: receipt.transactionHash,
    locator: {kind: 'log', index: String(hex(log.logIndex)), subindex: '0'},
    blockHeight: throughBlock, blockHash, txIndex: String(hex(receipt.transactionIndex)),
    timestamp: closing.block.timestamp, observedAt, quantityBaseUnits: String(quantity),
    type: 'internal_transfer', status: 'confirmed', finality: 'finalized', coverage: 'verified',
    source: SOURCE, qualityCode: 'sonic-sfc-withdrawal'
  }));
  const streams = Object.entries(opening.balances).map(([assetId, quantity]) => ({
    ...identity(assetId), throughBlock,
    opening: {quantityBaseUnits: String(quantity), beforeBlock: throughBlock, source: SOURCE + ' · ' + opening.block.hash},
    coverage: {status: 'verified', fromBlock: throughBlock, toBlock: throughBlock, tipHash: blockHash, source: SOURCE}
  }));
  const replay = replayWalletHistory({events, streams});
  const observations = Object.entries(closing.balances).map(([assetId, quantity]) => ({
    ...identity(assetId), blockHeight: throughBlock, blockHash, quantityBaseUnits: String(quantity), source: SOURCE + ' · Archivsaldo'
  }));
  const reconciliation = reconcileWalletHistory(replay, observations);
  requireEvidence(reconciliation.length === streams.length && reconciliation.every(row => row.status === 'verified'),
    'Replay stimmt nicht mit den separaten Archivsalden am Blockanker überein.');
  return {events: replay.events, balances: replay.balances, reconciliation};
}

function checkpoint(anchor, assetIds, replay, payment = null) {
  const {block, request, balances} = anchor;
  return {blockHeight: String(block.number), blockHash: block.hash, timestamp: block.timestamp,
    status: payment ? 'paid' : request.status, maturity: request.maturity, payment,
    balances: assetIds.map(assetId => {
      const computed = replay?.balances.find(row => row.assetId === assetId);
      const observed = balances[assetId];
      return {assetId, quantityBaseUnits: computed ? computed.quantityBaseUnits : observed?.toString() ?? null,
        coverage: computed?.coverage ?? (observed === undefined ? 'missing' : 'verified'),
        source: computed ? 'replay' : observed === undefined ? null : 'archive'};
    })
  };
}

/** Read only the projected public Beets/SFC case. Provenance comes from the archived RPC responses. */
export function sonicWithdrawalHistory(evidence) {
  requireEvidence(evidence?.delegator === OWNER && evidence.validatorId === VALIDATOR &&
    evidence.requestId === REQUEST && evidence.decimals === 18, 'Öffentlicher Beets-Antrag außerhalb des belegten Umfangs.');
  const {beforeRequest, requested, beforeWithdrawal, withdrawn} = evidence.anchors ?? {};
  const [start, waiting, mature, end] = [beforeRequest, requested, beforeWithdrawal, withdrawn].map(anchor => readAnchor(evidence, anchor));
  const finalized = header(evidence.finalizedReference);
  const blocks = [start, waiting, mature, end].map(anchor => anchor.block).concat(finalized);
  requireEvidence(new Set(blocks.map(block => block.hash)).size === blocks.length &&
    blocks.slice(1).every((block, i) => block.number > blocks[i].number && block.time >= blocks[i].time) &&
    mature.block.number > waiting.block.number + 1n,
    'Blockfolge oder Finalitätsreferenz widersprüchlich.');
  requireEvidence(start.request.status === 'no-current-request' && waiting.issuedHere && waiting.request.status === 'waiting' &&
    mature.request.status === 'mature-pending' && requested.withdrawalRequest === beforeWithdrawal.withdrawalRequest &&
    end.request.status === 'no-current-request', 'Archivzustände passen nicht zum selben Antrag über beide Übergänge.');

  const {request: requestReceipt, withdrawal: paymentReceipt} = evidence.receipts ?? {};
  const requestGas = readReceipt(requestReceipt, start.block, waiting.block);
  const paymentGas = readReceipt(paymentReceipt, mature.block, end.block);
  const {request, payment} = matchLifecycle(evidence, requestReceipt, paymentReceipt);
  const [principal] = words(request.data, 1);
  const [paid, penalty] = words(payment.data, 2);
  requireEvidence(principal === waiting.balances[OPEN] && paid > 0n && paid + penalty === principal,
    'Antrag, Nettoauszahlung und Penalty stimmen nicht überein.');
  const {delegations, redelegated} = matchPayment(evidence, paymentReceipt, payment, paid,
    beforeWithdrawal.destinationStakes, withdrawn.destinationStakes);
  for (const {validator} of delegations) {
    mature.balances[stake(validator)] = word(beforeWithdrawal.destinationStakes[validator]);
    end.balances[stake(validator)] = word(withdrawn.destinationStakes[validator]);
  }

  const observedAt = new Date(evidence.observedAt).toISOString();
  requireEvidence(observedAt >= finalized.timestamp, 'Archivabruf liegt vor der Finalitätsreferenz.');
  const requestedReplay = replayWindow(start, waiting, requestReceipt, [
    [stake(VALIDATOR), -principal, request], [OPEN, principal, request]
  ], observedAt);
  const paidReplay = replayWindow(mature, end, paymentReceipt, [
    [OPEN, -principal, payment], [FREE, paid, payment],
    ...delegations.flatMap(({validator, amount, log}) => [[FREE, -amount, log], [stake(validator), amount, log]])
  ], observedAt);

  const assetIds = Object.keys(end.balances);
  const throughRequest = String(waiting.block.number), throughPayment = String(end.block.number);
  return {
    locator: {owner: OWNER, validatorId: VALIDATOR, requestId: REQUEST, contract: evidence.sfc,
      birth: {blockHash: waiting.block.hash, txid: requestReceipt.transactionHash, logIndex: String(hex(request.logIndex))}},
    decimals: 18,
    coverage: {status: 'partial', source: SOURCE, replayBlocks: [throughRequest, throughPayment], unknownRanges: [
      {fromBlock: null, toBlock: String(start.block.number - 1n), reason: 'outside-archive'},
      {fromBlock: String(waiting.block.number + 1n), toBlock: String(mature.block.number - 1n), reason: 'archive-gap'},
      {fromBlock: String(end.block.number + 1n), toBlock: null, reason: 'outside-archive'}
    ]},
    checkpoints: [checkpoint(start, assetIds), checkpoint(waiting, assetIds, requestedReplay), checkpoint(mature, assetIds),
      checkpoint(end, assetIds, paidReplay, {paidBaseUnits: String(paid), penaltyBaseUnits: String(penalty),
        redelegatedBaseUnits: String(redelegated)})],
    events: [...requestedReplay.events, ...paidReplay.events],
    reconciliation: [{blockHeight: throughRequest, blockHash: waiting.block.hash, balances: requestedReplay.reconciliation},
      {blockHeight: throughPayment, blockHash: end.block.hash, balances: paidReplay.reconciliation}],
    receiptFees: [{txid: requestReceipt.transactionHash, quantityBaseUnits: String(requestGas), payer: 'external'},
      {txid: paymentReceipt.transactionHash, quantityBaseUnits: String(paymentGas), payer: 'external'}]
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    requireEvidence(process.argv.length === 2, 'Aufruf ohne Argumente: node tools/sonic-withdrawal-history.mjs');
    const history = sonicWithdrawalHistory(JSON.parse(readFileSync(ARCHIVE, 'utf8')));
    process.stdout.write(JSON.stringify(history, null, 2) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
