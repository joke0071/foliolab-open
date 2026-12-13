import {inspectSonicWithdrawal} from './sonic-staking-evidence.js';
import {reconcileWalletHistory, replayWalletHistory} from './wallet-history-core.js';

const SOURCE = 'Sonic-Archiv · Karte 25';
const FREE = 'S:free';
const OPEN = 'S:pending';
const stake = validator => 'S:delegated:' + validator;
const UNDELEGATED = '0xd3bb4e423fbea695d16b982f9f682dc5f35152e5411646a8a5a79a6b02ba8d57';
const WITHDRAWN = '0x94ffd6b85c71b847775c89ef6496b93cee961bdc6ff827fd117f174f06f745ae';
const DELEGATED = '0x9a8f44850296624dadfd9c246d17e47171d35727a181bd090aa14bbbe00238bb';
const ADDRESS = /^0x[0-9a-f]{40}$/;
const UINT = /^(0|[1-9][0-9]{0,77})$/;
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
  const {delegator: owner, validatorId, requestId} = evidence;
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
    request: {...source, owner, validatorId, requestId, epoch, time, amountAtomic: amount},
    validator: {...source, validatorId, deactivatedTime: String(word(anchor.validatorDeactivation?.[0])),
      deactivatedEpoch: String(word(anchor.validatorDeactivation?.[1]))},
    periods: {...pinned(constantsAddress), seconds: String(word(anchor.withdrawalPeriodTime)), epochs: String(word(anchor.withdrawalPeriodEpochs))},
    epoch: {...source, value: currentEpoch}
  });
  requireEvidence(word(anchor.redirection) === 0n, 'Auszahlung an einen umgeleiteten Empfänger ist nicht gedeckt.');
  const balances = {
    [FREE]: hex(anchor.delegatorBalance), [OPEN]: BigInt(amount), [stake(validatorId)]: word(anchor.stakeAtValidator)
  };
  return {block, request, balances, issuedHere: epoch === currentEpoch && time === String(block.time)};
}

function readReceipt(receipt, opening, closing, ownGas = false) {
  requireEvidence(closing.parentHash === opening.hash && closing.number === opening.number + 1n,
    'Blockanker sind keine kanonischen Nachbarn.');
  requireEvidence(receipt?.blockHash === closing.hash && hex(receipt.blockNumber) === closing.number &&
    isHash(receipt.transactionHash) && receipt.status === '0x1' && Array.isArray(receipt.logs),
    'Erfolgreicher Receipt am finalen Blockanker fehlt.');
  requireEvidence(receipt.payerIsDelegator === ownGas, 'Fremder Gaszahler nicht belegt.');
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
  const {delegator: owner, validatorId, requestId} = evidence;
  const lifecycleLogs = receipt => receipt.logs.filter(log => log.address === evidence.sfc &&
    [UNDELEGATED, WITHDRAWN].includes(log.topics[0]));
  const [request, ...otherRequests] = lifecycleLogs(requestReceipt);
  const pending = paymentReceipt === null;
  const [payment, ...otherPayments] = pending ? [] : lifecycleLogs(paymentReceipt);
  requireEvidence(request?.topics[0] === UNDELEGATED && otherRequests.length === 0 &&
    (pending || (payment?.topics[0] === WITHDRAWN && otherPayments.length === 0 && request.transactionHash !== payment.transactionHash)),
    'Genau ein Antrags- und ein Auszahlungslog in getrennten Transaktionen erforderlich.');
  const logs = pending ? [request] : [request, payment];
  const index = evidence.matchingLifecycleLogs;
  requireEvidence(Array.isArray(index) && index.length === logs.length && logs.every((log, i) =>
    index[i]?.removed === false && ['blockHash', 'transactionHash', 'logIndex'].every(key => index[i][key] === log[key])),
    'Archivabdeckung der Antragshistorie fehlt oder widerspricht den Receipts.');
  for (const log of logs) {
    requireEvidence(log.topics.length === 4 && wordAddress(log.topics[1]) === owner &&
      String(word(log.topics[2])) === validatorId && String(word(log.topics[3])) === requestId,
      'Owner, Validator oder Antrags-ID weicht ab.');
  }
  return {request, payment};
}

function comparePaths(a, b) {
  const index = a.findIndex((component, i) => i < b.length && component !== b[i]);
  return index === -1 ? a.length - b.length : a[index] - b[index];
}

function matchPayment(evidence, receipt, paymentLog, paid, before, after) {
  const {delegator: owner, validatorId} = evidence;
  const logs = receipt.logs.filter(log => log.address === evidence.sfc && log.topics[0] === DELEGATED)
    .sort((a, b) => (hex(a.logIndex) < hex(b.logIndex) ? -1 : 1));
  const calls = evidence.withdrawalTraceValueCallsTouchingDelegator;
  requireEvidence(Array.isArray(calls) && calls.length === 1 + logs.length &&
    calls.every((call, i) => call?.callType === 'call' && Array.isArray(call.traceAddress) && call.traceAddress.length > 0 &&
      call.traceAddress.every(n => Number.isSafeInteger(n) && n >= 0) &&
      (i === 0 || comparePaths(calls[i - 1].traceAddress, call.traceAddress) < 0)),
    'Werttrace fehlt oder enthält doppelte oder widersprüchliche Aufrufe.');
  const [incoming, ...restaked] = calls;
  requireEvidence(incoming.from === evidence.sfc && incoming.to === owner && incoming.input === '0x' &&
    hex(incoming.value) === paid, 'Nativer Auszahlungs-Trace widerspricht dem Log.');
  const destinations = new Set();
  const delegations = logs.map((log, i) => {
    const call = restaked[i];
    const validator = String(word(log.topics[2]));
    const [amount] = words(log.data, 1);
    requireEvidence(hex(log.logIndex) > hex(paymentLog.logIndex) && log.topics.length === 3 &&
      wordAddress(log.topics[1]) === owner && validator !== '0' && validator !== validatorId && !destinations.has(validator) &&
      call.from === owner && call.to === evidence.sfc && typeof call.input === 'string' &&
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

function identity(owner, assetId) {
  return {network: 'sonic', chainId: '146', accountId: owner, assetId, decimals: 18};
}

function replayWindow(owner, opening, closing, receipt, movements, observedAt) {
  const throughBlock = String(closing.block.number), blockHash = closing.block.hash;
  const events = movements.map(([assetId, quantity, log]) => ({
    ...identity(owner, assetId), walletId: owner, txid: receipt.transactionHash,
    locator: {kind: 'log', index: String(hex(log.logIndex)), subindex: '0'},
    blockHeight: throughBlock, blockHash, txIndex: String(hex(receipt.transactionIndex)),
    timestamp: closing.block.timestamp, observedAt, quantityBaseUnits: String(quantity),
    type: 'internal_transfer', status: 'confirmed', finality: 'finalized', coverage: 'verified',
    source: SOURCE, qualityCode: 'sonic-sfc-withdrawal'
  }));
  const streams = Object.entries(opening.balances).map(([assetId, quantity]) => ({
    ...identity(owner, assetId), throughBlock,
    opening: {quantityBaseUnits: String(quantity), beforeBlock: throughBlock, source: SOURCE + ' · ' + opening.block.hash},
    coverage: {status: 'verified', fromBlock: throughBlock, toBlock: throughBlock, tipHash: blockHash, source: SOURCE}
  }));
  const replay = replayWalletHistory({events, streams});
  const observations = Object.entries(closing.balances).map(([assetId, quantity]) => ({
    ...identity(owner, assetId), blockHeight: throughBlock, blockHash, quantityBaseUnits: String(quantity), source: SOURCE + ' · Archivsaldo'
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

// A request is observable independently of its eventual settlement. No synthetic
// payment or inferred history between the request and the observation block.
export function inspectPendingSonic(evidence) {
  const {delegator:owner,validatorId,requestId,anchors,receipts} = evidence;
  requireEvidence(ADDRESS.test(owner) && [validatorId,requestId].every(id=>typeof id==='string' && UINT.test(id)) &&
    evidence.decimals===18 && !anchors.withdrawn && !anchors.beforeWithdrawal &&
    !receipts.withdrawal && !evidence.withdrawalTraceValueCallsTouchingDelegator,
    'Offener Antrag und Auszahlungsbelege widersprechen sich.');
  const [start,waiting,current] = [anchors.beforeRequest,anchors.requested,anchors.pending].map(a=>readAnchor(evidence,a));
  const blocks = [start.block,waiting.block,current.block,header(evidence.finalizedReference)];
  const observedAt = new Date(evidence.observedAt).toISOString();
  requireEvidence(new Set(blocks.map(b=>b.hash)).size===4 && observedAt>=blocks[3].timestamp &&
    blocks.slice(1).every((b,i)=>b.number>blocks[i].number && b.time>=blocks[i].time) &&
    start.request.status==='no-current-request' && waiting.issuedHere && waiting.request.status==='waiting' &&
    anchors.pending.withdrawalRequest===anchors.requested.withdrawalRequest &&
    current.balances[stake(validatorId)]===waiting.balances[stake(validatorId)],
    'Antrag, Restbestand oder Beobachtungsblock widersprüchlich.');
  const receipt=receipts.request, own=receipt.from.toLowerCase()===owner;
  const gas=readReceipt(receipt,start.block,waiting.block,own);
  const {request}=matchLifecycle(evidence,receipt,null);
  const [amount]=words(request.data,1);
  requireEvidence(amount>0n && amount===waiting.balances[OPEN], 'Antragsmenge widersprüchlich.');
  // Reconcile the principal independently of any fee paid from the free balance.
  if(own){
    requireEvidence(start.balances[FREE]>=gas,'Gas nicht gedeckt.');
    start.balances[FREE]-=gas;
  }
  replayWindow(owner,start,waiting,receipt,[[stake(validatorId),-amount,request],[OPEN,amount,request]],observedAt);
  return {pending:current.request.status,payment:null,block:String(current.block.number),
    locator:{owner,validatorId,requestId,birth:{txid:receipt.transactionHash}},
    receiptFees:[{quantityBaseUnits:String(gas),payer:own?'owner':'external'}],
    balances:sonicBalances(evidence,anchors.pending)};
}

export function sonicBalances(evidence,anchor){
  const balances=readAnchor(evidence,anchor).balances;
  return {active:String(balances[stake(evidence.validatorId)]),pending:String(balances[OPEN]),free:String(balances[FREE]),
    rewards:anchor.pendingRewards===undefined?null:String(word(anchor.pendingRewards))};
}

/** Replay one SFC 4.0.5 request from projected archive responses.
 * The caller supplies provenance and the separately observed receipt payer classification.
 */
export function replaySonicWithdrawal(evidence) {
  const {delegator: owner, validatorId, requestId} = evidence ?? {};
  requireEvidence(typeof owner === 'string' && ADDRESS.test(owner) &&
    [validatorId, requestId].every(id => typeof id === 'string' && UINT.test(id)) &&
    evidence.decimals === 18, 'Owner, Validator, Antrags-ID oder Präzision ungültig.');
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
  const requestedReplay = replayWindow(owner, start, waiting, requestReceipt, [
    [stake(validatorId), -principal, request], [OPEN, principal, request]
  ], observedAt);
  const paidReplay = replayWindow(owner, mature, end, paymentReceipt, [
    [OPEN, -principal, payment], [FREE, paid, payment],
    ...delegations.flatMap(({validator, amount, log}) => [[FREE, -amount, log], [stake(validator), amount, log]])
  ], observedAt);

  const assetIds = Object.keys(end.balances);
  const throughRequest = String(waiting.block.number), throughPayment = String(end.block.number);
  return {
    locator: {owner, validatorId, requestId, contract: evidence.sfc,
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

/** Qualify the original, sponsored delegation immediately before the
 * undelegation. The two archive balances and exact receipt/trace are required. */
export function verifySonicPrincipalFunding(evidence, funding, paid) {
  const before = readAnchor(evidence, funding?.before);
  const start = readAnchor(evidence, evidence.anchors.beforeRequest);
  const after = funding.after===undefined ? start : readAnchor(evidence,funding.after);
  const owner = evidence.delegator, validator = evidence.validatorId;
  const total = after.balances[stake(validator)];
  const available = start.balances[stake(validator)];
  const remaining = available - paid;
  requireEvidence(after.request.status==='no-current-request' &&
    (after===start || (total>available && after.block.number<start.block.number && after.block.time<=start.block.time)),
    'Vorherige Delegation nicht belegt.');
  requireEvidence(paid > 0n && remaining >= 0n &&
    readAnchor(evidence,evidence.anchors.requested).balances[stake(validator)] === remaining,
    'Delegationsrest widerspricht dem Antrag.');
  const {receipt, valueCalls} = funding;
  const payer = receipt?.from;
  requireEvidence(typeof payer === 'string' && ADDRESS.test(payer) && payer !== owner &&
    payer !== '0x' + '0'.repeat(40), 'Gaszahler der ursprünglichen Delegation fehlt.');
  readReceipt({...receipt, payerIsDelegator: false}, before.block, after.block);
  const [log] = receipt.logs;
  const [call] = Array.isArray(valueCalls) ? valueCalls : [];
  requireEvidence(receipt.logs.length === 1 && log.address === evidence.sfc && log.topics.length === 3 &&
    log.topics[0] === DELEGATED && wordAddress(log.topics[1]) === owner &&
    String(word(log.topics[2])) === validator && words(log.data, 1)[0] === total &&
    valueCalls?.length === 1 && call?.callType === 'call' && call.from === owner && call.to === evidence.sfc &&
    /^0x9fa6dd35[0-9a-f]{64}$/.test(call.input) && String(word('0x' + call.input.slice(10))) === validator &&
    hex(call.value) === total, 'Delegations-Receipt oder Werttrace widerspricht dem Principal.');
  requireEvidence(before.block.time <= after.block.time && before.request.status === 'no-current-request' &&
    before.balances[stake(validator)] === 0n &&
    before.balances[FREE] - after.balances[FREE] === total, 'Ursprüngliche Delegation ist mengenmäßig nicht vollständig belegt.');
  const liquid = readAnchor(evidence, evidence.anchors.beforeWithdrawal);
  requireEvidence(liquid.balances[stake(validator)] === remaining &&
    readAnchor(evidence, evidence.anchors.withdrawn).balances[stake(validator)] === remaining,
    'Weitere Delegationen beim Auszahlungsfenster bleiben offen.');
  const end=readAnchor(evidence,evidence.anchors.withdrawn);
  const checkpoint=a=>({hash:a.block.hash,height:String(a.block.number),time:String(a.block.time),
    stake:String(a.balances[stake(validator)]),free:String(a.balances[FREE])});
  const chain={owner,validatorId:validator,requestId:evidence.requestId,funded:after.block.hash,
    start:checkpoint(start),end:checkpoint(end)};
  return {total,available,chain,fundedAt:checkpoint(after),txid:receipt.transactionHash, date:after.block.timestamp.slice(0,10), liquidBefore:liquid.balances[FREE]};
}
