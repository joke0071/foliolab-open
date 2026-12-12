import {pathToFileURL} from 'node:url';
import {CSV_MAX_BYTES, inspectCSVBytes} from '../src/csv-intake.js';
import {SCALE, units} from '../src/decimal.js';

const windowStart = '2020-12-31T23:00:00.000Z'; // 2021-01-01 00:00 in Europe/Vienna
const viennaDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit',
});
const fixedUnitsPerSatoshi = SCALE / 100_000_000n;
const maxSats = 21_000_000n * 100_000_000n;
const operationTypes = new Set(['IN', 'OUT', 'FEES', 'REWARD', 'DELEGATE', 'UNDELEGATE', 'WITHDRAW_UNBONDED']);
const byId = (a, b) => a.id.localeCompare(b.id);

function sats(value) {
  if (value === null) return null;
  const quantity = units(value);
  if (quantity < 0n || quantity % fixedUnitsPerSatoshi !== 0n) return null;
  const satoshis = quantity / fixedUnitsPerSatoshi;
  return satoshis <= maxSats ? satoshis : null;
}

function bitcoinTxid(value) {
  return /^[a-f0-9]{64}$/i.test(value) && !/^0{64}$/.test(value) ? value.toLowerCase() : null;
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key === null) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function feeEvidence(operations) {
  const fees = [], feeFindings = [], claims = [];
  const hold = (row, reason) => feeFindings.push({id: row.id, reason});
  for (const row of operations) {
    const {network, txid, scopeId, operation, status, amount, fee, issues, invalidFee, invalidAmount} = row;
    if (network !== 'bitcoin' || !['OUT', 'FEES'].includes(operation)) continue;
    if (status !== 'Confirmed') {
      if (fee > 0n || operation === 'FEES') hold(row, 'fee-needs-separate-evidence');
      continue;
    }

    // A native FEES row can explicitly state its amount in either column.
    const standalone = operation === 'FEES';
    const amountIssue = standalone && amount === null && fee > 0n;
    if (!scopeId || !txid || !row.day || invalidFee || invalidAmount ||
        issues.some(issue => !(amountIssue && issue === 'Keine belegte Menge.'))) {
      hold(row, 'fee-evidence-incomplete');
      continue;
    }
    if (standalone) {
      if (amount > 0n && fee > 0n && amount !== fee) {
        hold(row, 'fee-columns-disagree');
        continue;
      }
      const quantity = amount > 0n ? amount : fee;
      if (quantity > 0n) claims.push({row, quantity, basis: 'fee-row'});
      else if (fee === null && amount === null) hold(row, 'fee-evidence-incomplete');
    } else if (fee === null || amount === null || fee > amount) {
      hold(row, 'outgoing-fee-unresolved');
    } else {
      claims.push({row, quantity: fee, basis: 'outgoing-fee-field'});
    }
  }

  // A repeated fee report for the same BTC transaction does not establish another fee.
  for (const sameTx of groupBy(claims, claim => claim.row.txid).values()) {
    const [first, second] = sameTx;
    const corroborated = sameTx.length === 2 && first.basis !== second.basis &&
      first.row.scopeId === second.row.scopeId && first.quantity === second.quantity;
    if (sameTx.length !== 1 && !corroborated) {
      for (const {row} of sameTx) hold(row, 'competing-fee-evidence');
      continue;
    }
    const {row, quantity, basis} = corroborated && second.basis === 'fee-row' ? second : first;
    if (quantity === 0n) continue;
    fees.push({
      id: row.id, scopeId: row.scopeId, sats: String(quantity), basis,
      corroboratedBy: corroborated ? sameTx.find(claim => claim.row !== row).row.id : null,
    });
  }
  return {fees: fees.sort(byId), feeFindings: feeFindings.sort(byId)};
}

function ledgerObservation(row, lineIssues) {
  // The native BTC profile provides the asset/network. Explicit testnet identifiers conflict with it.
  const testnet = /^(?:tb1|bcrt1)(?:-|[ac-hj-np-z02-9]{6,87}$)/i.test(row.accountIdentity) ||
    /^(?:tpub|upub|vpub)(?:-|[1-9A-HJ-NP-Za-km-z]{107}$)/.test(row.accountIdentity);
  const network = row.currency === 'BTC' && !testnet ? 'bitcoin' : null;
  const amount = network ? sats(row.amountExact) : null;
  const fee = network ? sats(row.feeExact) : null;
  const txid = bitcoinTxid(row.txid);
  const scopeId = row.accountIdentity ? row.scopeId : null;
  const issues = lineIssues.get(row.line) ?? [];
  const invalidFee = row.feeExact !== null && fee === null;
  const day = row.timestamp ? viennaDay.format(new Date(row.timestamp)) : null;
  return {
    id: row.observationId, scopeId, network, txid, day, timestamp: row.timestamp, bitcoin: row.currency === 'BTC',
    operation: operationTypes.has(row.type) ? row.type : null,
    status: ['Confirmed', 'Failed'].includes(row.status) ? row.status : null,
    amount, fee, invalidFee, invalidAmount: row.amountExact !== null && amount === null, issues,
  };
}

function incomingFinding(row) {
  if (row.network !== 'bitcoin') return 'outside-bitcoin';
  if (!row.txid) return 'missing-bitcoin-reference';
  if (!row.scopeId) return 'missing-source-scope';
  if (row.status !== 'Confirmed') return 'unconfirmed-incoming';
  if (!row.day || row.issues.length || row.fee === null) return 'ledger-row-issues';
  return row.amount > 0n ? null : 'invalid-incoming-satoshis';
}

function offlineLinks(purchases, operations, excluded, incomplete) {
  const receiptsByTx = groupBy(purchases, receipt => bitcoinTxid(receipt.txid));
  const incomingByTx = groupBy(operations.filter(row => row.operation === 'IN' && row.bitcoin), row => row.txid);
  const correspondences = [], openPurchases = [];
  const hold = (receipts, reason) => {
    for (const receipt of receipts) openPurchases.push({id: receipt.id, reason});
  };
  hold(purchases.filter(receipt => !bitcoinTxid(receipt.txid)), 'missing-bitcoin-reference');
  for (const [txid, receipts] of receiptsByTx) {
    if (incomplete || excluded.has(txid)) {
      hold(receipts, incomplete ? 'incomplete-file-set' : 'transaction-crosses-window');
      continue;
    }
    const incoming = incomingByTx.get(txid) ?? [];
    if (incoming.length !== 1) {
      hold(receipts, incoming.length ? 'competing-incoming-observations' : 'missing-ledger-incoming');
      continue;
    }
    const [row] = incoming;
    const finding = incomingFinding(row);
    if (finding) {
      hold(receipts, finding);
      continue;
    }
    if (receipts.some(receipt => receipt.timestamp > row.timestamp)) {
      hold(receipts, 'incoming-before-purchase');
      continue;
    }
    if (receipts.some(receipt => receipt.netSats === null || receipt.grossSats === null)) {
      hold(receipts, 'invalid-purchase-satoshis');
      continue;
    }
    const total = receipts.reduce((n, receipt) => n + receipt.netSats, 0n);
    if (total !== row.amount) {
      hold(receipts, 'net-satoshis-mismatch');
      continue;
    }
    for (const receipt of receipts) correspondences.push({
      id: receipt.id, ledgerId: row.id, ledgerScopeId: row.scopeId,
    });
  }
  return {correspondences: correspondences.sort(byId), openPurchases: openPurchases.sort(byId)};
}

/** Pure lab entry. Re-run on original bytes, including any evidence carried forward for review. */
export function reviewBittrLedgerOffline(inputs) {
  if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 20) {
    throw Error('Bitte 1 bis 20 CSV-Dateien angeben.');
  }
  const excluded = new Set();
  const purchases = new Map(), observations = new Map(), older = new Map(), fileFindings = [];
  for (const [inputIndex, bytes] of inputs.entries()) {
    const file = inspectCSVBytes(bytes);
    if (!['bittr', 'ledger'].includes(file.kind) || file.failed) {
      fileFindings.push({inputIndex, line: file.findings[0]?.line ?? null, reason: 'unreadable-or-unsupported-csv'});
      continue;
    }
    if (file.kind === 'bittr') {
      for (const receipt of file.document.receipts) {
        if (receipt.timestamp < windowStart) {
          excluded.add(bitcoinTxid(receipt.txid));
          older.set(receipt.id, {id: receipt.id, source: 'bittr', day: viennaDay.format(new Date(receipt.timestamp))});
        } else {
          purchases.set(receipt.id, {
            ...receipt, grossSats: sats(receipt.grossBTC), miningFeeSats: sats(receipt.miningFeeBTC), netSats: sats(receipt.netBTC),
          });
        }
      }
      continue;
    }

    const lineIssues = new Map();
    for (const {line, message} of file.findings) {
      if (!lineIssues.has(line)) lineIssues.set(line, []);
      lineIssues.get(line).push(message);
    }
    for (const row of file.document.operations) {
      const observation = ledgerObservation(row, lineIssues);
      if (row.timestamp && row.timestamp < windowStart) {
        if (observation.bitcoin && observation.operation === 'IN') excluded.add(observation.txid);
        older.set(row.observationId, {id: row.observationId, source: 'ledger', day: observation.day});
      } else {
        const previous = observations.get(row.observationId);
        if (previous) observation.issues = [...new Set([...previous.issues, ...observation.issues])];
        observations.set(row.observationId, observation);
      }
    }
  }

  const receipts = [...purchases.values()].sort(byId);
  const operations = [...observations.values()].sort(byId);
  return {
    version: 1, writeEnabled: false,
    purchases: receipts.map(receipt => ({
      id: receipt.id, day: viennaDay.format(new Date(receipt.timestamp)),
      fiatEUR: receipt.fiatEUR, serviceFeeEUR: receipt.serviceFeeEUR,
      grossSats: receipt.grossSats?.toString() ?? null, miningFeeSats: receipt.miningFeeSats?.toString() ?? null,
      netSats: receipt.netSats?.toString() ?? null,
    })),
    ledger: operations.map(row => {
      const finding = row.operation === 'IN' ? incomingFinding(row)
        : row.network !== 'bitcoin' ? 'outside-bitcoin'
        : row.issues.length ? 'ledger-row-issues' : null;
      return {
        id: row.id, scopeId: row.scopeId, day: row.day, status: row.status, operation: row.operation,
        reportedAmountSats: row.amount?.toString() ?? null,
        reportedFeeSats: row.fee?.toString() ?? null,
        incomingSats: row.operation === 'IN' && !finding ? String(row.amount) : null,
        finding,
      };
    }),
    ...offlineLinks(receipts, operations, excluded, fileFindings.length > 0),
    ...feeEvidence(operations),
    outsideWindow: [...older.values()].sort(byId),
    fileFindings,
  };
}

async function cli(paths) {
  const {open} = await import('node:fs/promises');
  if (paths.length < 1 || paths.length > 20) throw Error('usage');
  const inputs = [];
  for (const path of paths) {
    const file = await open(path, 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > CSV_MAX_BYTES) throw Error('input');
      // Bound the read even if the file grows after stat.
      const chunks = [];
      for await (const chunk of file.createReadStream({end: CSV_MAX_BYTES, autoClose: false})) chunks.push(chunk);
      inputs.push(Buffer.concat(chunks));
    } finally {
      await file.close();
    }
  }
  const report = reviewBittrLedgerOffline(inputs);
  process.stdout.write(JSON.stringify(report) + '\n');
  if (report.fileFindings.length) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--help' && process.argv.length === 3) {
    process.stdout.write('node tools/bittr-ledger-offline.mjs <Bittr.csv> <Ledger-Live.csv> [...]\n');
  } else {
    try {
      await cli(process.argv.slice(2));
    } catch {
      process.stderr.write('Offline-Abgleich fehlgeschlagen. Bitte 1 bis 20 lesbare CSV-Dateien bis je 2 MB angeben.\n');
      process.exitCode = 2;
    }
  }
}
