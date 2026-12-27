import test from 'node:test';
import assert from 'node:assert/strict';
import {backup, blankModel, safeImport, storedPortfolio, validateWalletLinks} from '../src/model.js';
import {compareHoldingUpdates, prepareHoldingUpdates, prepareHoldings} from '../src/setup-holdings.js';
import {identityFixture} from './w05-backup-fixture.mjs';
import {rebuildAssets} from '../src/assets.js';
import {projectPlainBackup} from '../src/plain-backup.js';
import {COMPLETE_BACKUP_KIND, validateLinkedEvidence, createCompleteBackup} from '../src/complete-backup.js';
import {parseUnambiguousJSON} from '../src/strict-json.js';
import {commitWalletLink} from '../src/atomic-storage.js';
import {dbMock} from './backup-vault-db-fixture.mjs';
import {proposal, token} from './w07-fixture.mjs';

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

test('W07 Ethereum tokens and confirmed free Sonic require one matching local position', () => {
  const {draft, links} = identityFixture();
  const [, steth, link, sonic] = links;
  const raw = backup(draft);
  for (const model of [draft, JSON.parse(raw), safeImport(JSON.parse(raw))]) validateWalletLinks(model, links);
  assert.equal(backup(draft), raw);
  assert.deepEqual(draft.holdingObservations.map(r => r.instrument), links.map(l => l.instrument));
  for (const l of [steth, link, sonic]) {
    const bad = patch => assert.throws(() => validateWalletLinks(draft, [{...l, ...patch}]), /Wallet/);
    for (const patch of [{chainId: 10}, {chainId: String(l.chainId)}, {network: 'polygon'}, {address: '0x1234'},
      {instrument: links[0].instrument}, {positionId: 'missing'}, {coinId: 'wrong'}, {decimals: 6}, {chain: 'sonic-stake'}])
      bad(patch);
    if (l === sonic) {
      for (const patch of [{freeNative: false}, {freeNative: 1}, {contract: ''}, {chainId: 1}]) bad(patch);
      const {freeNative, ...unconfirmed} = l;
      assert.throws(() => validateWalletLinks(draft, [unconfirmed]));
    } else {
      for (const patch of [{contract: l === link ? steth.contract : link.contract}, {contract: l.contract.slice(0, -1)},
        {contract: null}, {chain: 'evm'}, {decimals: '18'}, {chainId: 146}]) bad(patch);
      const {contract, ...missing} = l;
      assert.throws(() => validateWalletLinks(draft, [missing]));
    }
    const p = draft.positions.find(p => p.id === l.positionId);
    for (const patch of [{name: 'Unrelated'}, {coinId: 'wrong'}, {symbol: 'STS'}, {assetId: 'wrong'},
      {notes: 'Netzwerk: Polygon'}, {wallet: {enabled: true}}, {economicRole: 'wrapped'}, {archived: true},
      {managementSource: 'manual'}, {contract: 'wrong'}, {chainId: 137}]) {
      const copy = structuredClone(draft);
      Object.assign(copy.positions.find(q => q.id === p.id), patch);
      if (!patch.assetId) rebuildAssets(copy);
      assert.throws(() => validateWalletLinks(copy, [{...l, coinId: patch.coinId ?? l.coinId}]));
    }
    const twin = {...p, id: 'peer'};
    const peer = {...draft, positions: [...draft.positions, twin]};
    assert.throws(() => validateWalletLinks(peer, [l]));
    twin.wallet = {...l, enabled: true, address: l.address.toLowerCase()};
    assert.throws(() => validateWalletLinks(peer, [l]));
    const other = {...draft.accounts.find(a => a.id === p.accountId), id: 'other'};
    twin.accountId = other.id;
    twin.wallet = null;
    peer.accounts = [...draft.accounts, other];
    const duplicate = {...l, positionId: twin.id, accountId: other.id, address: l.address.toLowerCase()};
    validateWalletLinks(peer, [duplicate]);
    assert.throws(() => validateWalletLinks(peer, [l, duplicate]));
  }
});

for (const network of ['Sonic', 'Sonic Mainnet']) {
  test(`free S on ${network} keeps its exact setup and W07 identity`, async () => {
    const {draft: setup} = prepareHoldings(blankModel(), {date: '2025-01-02',
      rows: [{...token, symbol: 'S', name: 'Sonic', network, quantity: '0,25'}]});
    const {id: positionId, providerId, accountId, coinId} = setup.positions[0];
    const instrument = JSON.stringify(['S', network.toLowerCase()]);
    const link = {positionId, providerId, accountId, coinId, network: network.toLowerCase(), instrument,
      chain: 'evm', chainId: 146, freeNative: true, address: '0x' + 'ab'.repeat(20)};
    const {view, bindings} = proposal(setup, [{quantity: '0.3', fields: {network, price: null}}]);
    const {draft} = prepareHoldingUpdates(setup, compareHoldingUpdates(setup, view, bindings));
    assert.equal(setup.openingPositions[0].quantityExact, '0.25');
    assert.equal(draft.holdingObservations[0].instrument, instrument);
    assert.equal(draft.holdingObservations[0].quantityExact, '0.3');
    for (const model of [setup, draft]) {
      const raw = backup(model, {includeHistory: true});
      validateWalletLinks(model, [link]);
      const {indexedDB, map} = dbMock();
      map.set('portfolio', {schemaVersion: 1, revision: 1, raw, settings: model.settings, deleted: false});
      const saved = await commitWalletLink(indexedDB.open().result, {link, confirmed: true, expectedRevision: 1});
      assert.deepEqual([saved.revision, saved.raw, saved.walletLinks], [2, raw, [link]]);
      const other = network === 'Sonic' ? 'sonic mainnet' : 'sonic';
      for (const patch of [{chainId: 1}, {chain: 'sonic-stake', contract: '1'}, {freeNative: false},
        {network: other, instrument: JSON.stringify(['S', other])}])
        assert.throws(() => validateWalletLinks(model, [{...link, ...patch}]), /Wallet/);
      const delegated = structuredClone(model);
      Object.assign(delegated.positions[0], {name: 'Sonic delegiert · Validator 1', coinId: 'sonic-3'});
      rebuildAssets(delegated);
      assert.throws(() => validateWalletLinks(delegated, [{...link, coinId: 'sonic-3'}]), /Wallet/);
    }
  });
}

test('Sonic identity must agree even with a canonical coin ID and explicit free confirmation', () => {
  const {draft, links: [,,, sonic]} = identityFixture();
  const p = draft.positions.find(p => p.id === sonic.positionId);
  const check = () => {
    rebuildAssets(draft);
    validateWalletLinks(draft, [{...sonic, coinId: p.coinId}]);
  };
  p.name = 'S';
  assert.throws(check);
  p.coinId = 'sonic-3';
  check();
  p.name = 'Sonic delegiert · Validator 1';
  assert.throws(check);
  p.name = 'Sonic';
  p.notes += ' · gestakt';
  assert.throws(check);
  p.notes = 'Netzwerk: Sonic';
  check();
  draft.positions.push({...p, id: 'delegated', wallet: {enabled: true, chain: 'sonic-stake', address: sonic.address, contract: '1'}});
  assert.throws(check);
});

test('staking and Avalanche instruments do not inherit a native or ERC20 binding', () => {
  for (const [symbol, network] of [['STS', 'Sonic'], ['SAVAX', 'Avalanche'], ['AVAX', 'Avalanche']]) {
    const {draft, link} = example(symbol, network);
    const p = draft.positions[0];
    p.name = symbol;
    rebuildAssets(draft);
    link.chainId = network === 'Sonic' ? 146 : 43114;
    assert.throws(() => validateWalletLinks(draft, [link]));
    assert.throws(() => validateWalletLinks(draft, [{...link, freeNative: true}]));
    assert.throws(() => validateWalletLinks(draft, [{...link, chain: 'erc20', decimals: 18, contract: link.address}]));
  }
});

test('a mixed-case ERC20 address is protected even without an ETH link', () => {
  const {draft, links: [,, link]} = identityFixture();
  const walletLinks = [link];
  const raw = backup(draft, {includeHistory: true});
  const payload = {kind: COMPLETE_BACKUP_KIND, backupVersion: 2, createdAt: new Date().toISOString(),
    portfolio: JSON.parse(raw), linkCount: 1, walletLinks};
  validateLinkedEvidence(payload);
  projectPlainBackup({raw, walletLinks});
  const address = link.address.toLowerCase();
  const key = JSON.stringify({[address]: 1}).replace('0x', '\\u0030x');
  for (const notes of [address, 'id:' + key, JSON.stringify([key])]) {
    payload.portfolio.positions[0].notes = notes;
    assert.throws(() => validateLinkedEvidence(payload), /mehrdeutig/);
    assert.throws(() => projectPlainBackup({raw: JSON.stringify(payload.portfolio), walletLinks}), /Klartext/);
  }
});
