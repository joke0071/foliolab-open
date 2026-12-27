import test from 'node:test';
import assert from 'node:assert/strict';
import {backup, blankModel, safeImport, storedPortfolio, validateWalletLinks} from '../src/model.js';
import {prepareHoldings} from '../src/setup-holdings.js';
import {createCompleteBackup} from '../src/complete-backup.js';
import {parseUnambiguousJSON} from '../src/strict-json.js';
import {commitWalletLink} from '../src/atomic-storage.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {token} from './w07-fixture.mjs';

function example(symbol = 'ETH', network = 'Ethereum') {
  const {draft} = prepareHoldings(blankModel(), {date: '2025-01-02', rows: [{...token, symbol, network}]});
  const {id, accountId, providerId, coinId} = draft.positions[0];
  const link = {positionId: id, providerId, accountId, coinId, network: network.toLowerCase(),
    instrument: JSON.stringify([symbol, network.toLowerCase()]), chain: 'evm', chainId: 1, address: '0x' + 'ab'.repeat(20)};
  return {draft, link};
}

test('link validation is read-only and requires the exact local holding, network and native instrument', () => {
  const {draft, link} = example();
  const raw = backup(draft);
  validateWalletLinks(draft, [link]);
  assert.equal(backup(draft), raw);
  for (const patch of [{positionId: 'other'}, {accountId: 'other'}, {providerId: 'other'}, {network: 'solana'},
    {instrument: 'ETH'}, {chain: 'erc20'}, {chainId: 10}, {chainId: '1'}, {coinId: 'ethereum'},
    {address: 'xprv-invalid'}, {address: link.address + ' '}, {privateKey: 'invalid'}, {contract: ''}]) {
    assert.throws(() => validateWalletLinks(draft, [{...link, ...patch}]));
  }
  assert.throws(() => validateWalletLinks(draft, [link, {...link, address: '0x' + 'cc'.repeat(20)}]));
  for (const patch of [{managementSource: 'manual'}, {wallet: {enabled: true}}, {valuationMode: 'excluded'},
    {archived: true}, {notes: 'Netzwerk: Polygon'}, {symbol: 'XXX'}, {coinId: 'bitcoin'}]) {
    const model = structuredClone(draft);
    Object.assign(model.positions[0], patch);
    assert.throws(() => validateWalletLinks(model, [link]));
  }
  const twin = {...draft.positions[0], id: 'peer'};
  draft.positions.push(twin);
  assert.throws(() => validateWalletLinks(draft, [link]));
  twin.wallet = {enabled: true, chain: 'evm', chainId: 1, address: '0x' + 'AB'.repeat(20)};
  assert.throws(() => validateWalletLinks(draft, [link]));
  const unknown = example('TOKEN');
  assert.throws(() => validateWalletLinks(unknown.draft, [unknown.link]));
});

test('public HD descriptors remain separate and cannot enter model, plaintext or import undo', () => {
  const {draft, link} = example('BTC', 'Bitcoin');
  delete link.chainId;
  Object.assign(link, {chain: 'btc-hd', address: 'xpub' + 'A'.repeat(100), addressType: 'auto'});
  validateWalletLinks(draft, [link]);
  assert.throws(() => validateWalletLinks(draft, [{...link, address: 'xprv' + 'A'.repeat(100)}]));
  assert.ok(!backup(draft).includes(link.address));
  const walletLinks = [link];
  for (const data of [{...draft, walletLinks}, {...draft, settings: {...draft.settings, walletLinks}},
    {...draft, positions: [{...draft.positions[0], walletLinks}]},
    {...draft, importUndo: {operation: {walletLinks}}},
    {...draft, importUndo: {before: {...draft, walletLinks}}}]) {
    for (const encode of [backup, storedPortfolio, safeImport, createCompleteBackup])
      assert.throws(() => encode(data), /Wallet-Verknüpfungen/);
  }
});

test('the existing strict JSON reader still rejects depth 129 and duplicate members', () => {
  const parse = raw => parseUnambiguousJSON(raw, () => Error('ambiguous'));
  const nested = n => '['.repeat(n) + '0' + ']'.repeat(n);
  assert.doesNotThrow(() => parse(nested(128)));
  assert.throws(() => parse(nested(129)), /ambiguous/);
  assert.throws(() => parse('{"a":1,"a":2}'), /ambiguous/);
});

test('only explicit, confirmed link operations with a revision can start a write', async () => {
  const {link} = example();
  const db = {transaction: () => assert.fail('Unexpected transaction')};
  const replace = {action: 'replace', confirmed: true, expectedLink: link, expectedRevision: 1, link};
  const disconnect = {...replace, action: 'disconnect', link: null};
  for (const request of [replace, disconnect]) {
    for (const patch of [{confirmed: false}, {confirmed: 1}, {expectedLink: undefined}, {action: 'add'},
      {action: undefined}, {action: 'remove'}, {expectedRevision: 0}, {expectedRevision: '1'}, {link: undefined}])
      await assert.rejects(commitWalletLink(db, {...request, ...patch}), /bestätigen/);
  }
  await assert.rejects(commitWalletLink(db, {...replace, link: null}), /bestätigen/);
  await assert.rejects(commitWalletLink(db, {...disconnect, link}), /bestätigen/);
});

test('all five native variants can be replaced and disconnected without an economic write', async () => {
  for (const [symbol, network, chain, prefix, size, extra] of [
    ['BTC', 'Bitcoin', 'btc', '1', 32, {}],
    ['BTC', 'Bitcoin', 'btc-hd', 'xpub', 100, {addressType: 'auto'}],
    ['ETH', 'Ethereum', 'evm', '0x', 40, {chainId: 1}],
    ['SOL', 'Solana', 'sol', '', 42, {}],
    ['XRP', 'XRP Ledger', 'xrp', 'r', 30, {}]
  ]) {
    const {draft, link} = example(symbol, network);
    delete link.chainId;
    Object.assign(link, extra, {chain, address: prefix + 'A'.repeat(size)});
    const raw = backup(draft, {includeHistory: true});
    const {indexedDB, map} = dbMock();
    const db = indexedDB.open().result;
    map.set('portfolio', {schemaVersion: 1, revision: 1, raw, settings: draft.settings, deleted: false});
    await commitWalletLink(db, {link, confirmed: true, expectedRevision: 1});
    const next = {...link, address: prefix + 'B'.repeat(size)};
    const saved = await commitWalletLink(db, {action: 'replace', link: next, expectedLink: link,
      confirmed: true, expectedRevision: 2});
    assert.deepEqual(saved.walletLinks, [next]);
    assert.equal(saved.raw, raw);
    const empty = await commitWalletLink(db, {action: 'disconnect', link: null, expectedLink: next,
      confirmed: true, expectedRevision: 3});
    assert.deepEqual(empty.walletLinks, []);
    assert.equal(empty.raw, raw);
    const disk = map.get('portfolio');
    assert.deepEqual([disk.schemaVersion, disk.walletLinks, disk.revision], [3, new Map(), {sequence: 4, linkCount: 0}]);
  }
});
