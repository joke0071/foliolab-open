// Public synthetic observations for the RD.1 baseline. No CSV input is read from disk.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const checkout = pathToFileURL(resolve(process.argv[2] ?? '.') + '/');
const load = path => import(new URL(path, checkout));
const [
  { blankModel }, { inspectCSVBytes }, { planBookingFileSelection },
  { inspectFlatexNetPairs }, { FX_UNKNOWN }, { bitpandaCSV }, { krakenCSV },
  { nativeFlatexCSV }, { kraken, six },
] = await Promise.all([
  load('src/model.js'), load('src/csv-intake.js'), load('src/shared-import.js'),
  load('src/flatex-net-settlement.js'), load('src/fx-state.js'), load('tests/bitpanda-fixture.mjs'),
  load('tests/kraken-ledger-fixture.mjs'), load('tests/flatex-native-fixture.mjs'),
  load('tests/p0-multi-csv-fixture.mjs'),
]);

function observe(label, files, extra = () => ({})) {
  const documents = files.map(({ name, buffer }) => inspectCSVBytes(buffer, { name }));
  const plan = planBookingFileSelection(blankModel(), documents, { accounts: {}, transfers: {} });
  const findings = plan.findings.map(({ reason }) => reason);
  console.log(JSON.stringify({
    scenario: label,
    profiles: documents.map(({ kind, document, rows }) => ({
      profile: kind === 'flatex' && document ? `flatex-${document.type}` : kind,
      parsedRows: rows,
    })),
    newBookings: plan.count,
    decisions: plan.decisions.length,
    findings: findings.length,
    findingReasons: [...new Set(findings)].map(reason => ({
      reason, count: findings.filter(value => value === reason).length,
    })),
    transferProposals: plan.transferProposals.length,
    linkedTransfers: plan.linkedTransfers,
    journalsWithUnknownEur: plan.draft.journalEntries.filter(entry =>
      entry.postings.some(posting => posting.amountBookEURExact === FX_UNKNOWN)).length,
    ...extra(documents),
  }));
}

const file = (name, csv) => ({ name, buffer: Buffer.from(csv) });
const deposits = Array.from({ length: 8 }, () => ({
  'Transaction Type': 'deposit', 'Asset class': 'Fiat', 'Amount Fiat': '10',
  'Amount Asset': '10', Asset: 'EUR', 'In/Out': 'incoming', Fee: '0',
  'Fee asset': 'EUR', 'Asset market price': '0', 'Asset market price currency': 'EUR',
}));
const ledger = Array.from({ length: 8 }, (_, index) => ({
  time: `1999-01-02 12:00:0${index}`, refid: `R${index}`, type: 'deposit', subtype: '',
  subclass: 'fiat', asset: 'EUR', amount: '7', fee: '0',
  balance: String(7 * (index + 1)), feecurrency: 'EUR',
}));

observe('Bitpanda vollständig', [file('Bitpanda.csv', bitpandaCSV(deposits))]);
observe('Bitpanda Referenzwährung offen', [file('Bitpanda.csv', bitpandaCSV(deposits.map((row, index) =>
  index === 4 ? { ...row, 'Asset market price currency': '' } : row)))]);
observe('Kraken vollständig', [file('Kraken.csv', krakenCSV(ledger))]);
observe('Kraken Typ an Stelle drei offen', [file('Kraken.csv', krakenCSV(ledger.map((row, index) =>
  index === 2 ? { ...row, type: 'unsupported' } : row)))]);

const order = 'Kauf IE00SYNTH001 123456789';
const depot = file('Flatex-Depot.csv', nativeFlatexCSV('depot', [{ 5: '2', 7: `ABR ORDER ${order}`, 9: '10' }]));
const openingDeposit = { 0: '01.01.1999', 1: '01.01.1999', 4: 'Einzahlung Girokonto', 5: 'SYN-OPEN', 6: '100' };
const settlement = { 4: `ABR ORDER ${order}`, 6: '-21' };
const funding = { 4: order, 5: 'SYN-FUND-H7', 6: '21' };
const account = rows => file('Flatex-Konto.csv', nativeFlatexCSV('account', rows));
const flatexRoles = files => ({
  orderClassifications: files[1].document.rows.slice(1).map(row => row.kind),
  netPairs: inspectFlatexNetPairs(files.map(entry => entry.document)).pairs.length,
});

observe('flatex Depot und Abrechnung mit separater Vortagseinzahlung',
  [depot, account([openingDeposit, settlement])], flatexRoles);
observe('flatex zusätzlich mit positivem Zahlungseingang derselben Order',
  [depot, account([openingDeposit, settlement, funding])], flatexRoles);
observe('Kraken mit USD-Beträgen', [kraken(false, 'USD')]);
observe('Alle sechs synthetischen Profile', six);
