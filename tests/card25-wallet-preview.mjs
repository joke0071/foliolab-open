import {acquireDelegation} from '../tools/avax-delegation.mjs';
import {request,fixture} from './card25-avax-rpc-fixture.mjs';
import {delegationCase} from './card25-avax-delegation-fixture.mjs';
import assert from 'node:assert/strict';
import {openWalletEntry} from './browser-wallet-entry.mjs';
import {clickDisclosed} from './browser-disclosures.mjs';
import {openApp, readAppState} from './flh04-backup-app.mjs';
import {atomicCase, C_OWNER, independentStreams} from './card25-avalanche-atomic-fixture.mjs';
import {OWNER, syntheticSonicWithdrawal} from './card25-synthetic-sonic.mjs';

export async function checkSpecialChainWalletPreview(browser, base) {
  const context = await browser.newContext({serviceWorkers: 'block', viewport: {width: 390, height: 844}});
  try {
    const externalChainRequests = [];
    const origin = new URL(base).origin;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (/sonic|avax|cccscan/.test(url.hostname)) externalChainRequests.push(url.hostname);
      return route.abort();
    });
    const page = await openApp(context, base);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.evaluate(async ({C_OWNER, OWNER}) => {
      const {PortfolioStorage} = await import('/src/browser-portfolio-storage.js');
      const {createAccount, createProvider, createPosition} = await import('/src/model.js');
      const storage = new PortfolioStorage();
      const model = await storage.initialize();
      model.settings.autoRefresh = false;
      const provider = createProvider({name: 'Synthetische Watch-only-Wallet', type: 'wallet'});
      model.providers.push(provider);
      const account = createAccount({name: 'Fixture', providerId: provider.id, type: 'wallet'}, model);
      model.accounts.push(account);
      for (const [id, chain, chainId, address, contract, symbol] of [
        ['sonic', 'evm', 146, OWNER, '', 'S'],
        ['sonic-bonded', 'sonic-stake', 146, OWNER, '1', 'S'],
        ['other-sonic-validator', 'sonic-stake', 146, OWNER, '2', 'S'],
        ['avalanche', 'evm', 43114, '0x' + C_OWNER, '', 'AVAX']
      ]) {
        model.positions.push(createPosition({id, name: id, kind: 'crypto', accountId: account.id, providerId: provider.id,
          symbol, quantity: '7.000000000000000001', wallet: {enabled: true, chain, chainId, address, contract, decimals: 18}}, model));
      }
      await storage.save(model);
      storage.close();
    }, {C_OWNER, OWNER});
    await page.goto(new URL('?page=positions', base).href);
    await page.locator('#portfolioStorageState').filter({hasText: 'IndexedDB aktiv'}).waitFor({state: 'attached'});
    const before = await readAppState(page);
    const dialog = page.locator('#walletHistoryDialog');
    const upload = dialog.getByLabel('Lokales Belegpaket', {exact: false});
    const output = dialog.locator('[data-special-result]');
    const close = () => dialog.getByRole('button', {name: 'Schließen', exact: true}).first().click();
    const open = async (network, address) => {
      await openWalletEntry(page);
      const history = page.locator('#scanWalletHistory');
      await page.locator('#scanNetwork').selectOption(network);
      assert.ok(await history.isHidden());
      await page.locator('#scanAddress').fill(address);
      assert.ok(await page.locator('#saveDialog').isDisabled());
      await history.click();
      await upload.waitFor();
      assert.ok(await dialog.locator('[data-history="accept"]').isHidden());
      assert.ok(await dialog.locator('[data-history="start"]').isHidden());
    };
    const read = async (kind, evidence, expected) => {
      await upload.setInputFiles({ name: 'synthetisch.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({version: 1, kind, evidence})) });
      await dialog.getByRole('status').filter({hasText: expected}).waitFor();
    };

    await open('146', OWNER);
    const sonic = syntheticSonicWithdrawal();
    await read('sonic', sonic, 'Teilbeleg abgeglichen');
    await read('sonic', sonic, 'Teilbeleg abgeglichen');
    assert.equal(await output.getByRole('heading', {name: 'SFC-Auszahlung · interne Umbuchung'}).count(), 1);
    assert.match(await output.innerText(), /Vom offenen in den freien Bestand ausgezahlt\s+12\.000000000000000003 S/);
    assert.match(await output.innerText(), /Im selben Vorgang erneut delegiert\s+12\.000000000000000003 S/);
    assert.match(await output.innerText(), /Aus dieser Auszahlung frei verblieben\s+0 S/);
    await output.getByText('Datenlücken', {exact: true}).click();
    assert.match(await output.innerText(), /Block 102 bis 104/);
    assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    await dialog.locator('[data-history="wallet"]').selectOption('sonic-bonded');
    assert.equal(await output.textContent(), '');
    await read('sonic', syntheticSonicWithdrawal({restake: false}), 'Teilbeleg abgeglichen');
    assert.match(await output.innerText(), /Aus dieser Auszahlung frei verblieben\s+12\.000000000000000003 S/);
    await dialog.locator('[data-history="wallet"]').selectOption('other-sonic-validator');
    await read('sonic', sonic, /Offen.*Validator/);
    assert.equal(await output.textContent(), '');
    await dialog.locator('[data-history="wallet"]').selectOption('sonic');
    const duplicated = structuredClone(sonic);
    duplicated.receipts.withdrawal.logs.push(duplicated.receipts.withdrawal.logs[0]);
    await read('sonic', duplicated, /Offen.*Doppelter Receipt-Log/);
    assert.equal(await output.textContent(), '');
    const gap = structuredClone(sonic);
    delete gap.anchors.beforeWithdrawal;
    await read('sonic', gap, /Offen.*Blockanker/);
    assert.equal(await output.textContent(), '');
    const missingPayment = structuredClone(sonic);
    delete missingPayment.receipts.withdrawal;
    await read('sonic', missingPayment, /Offen.*Auszahlungsbeleg fehlt/);
    assert.equal(await output.textContent(), '');
    const unrelated = structuredClone(sonic);
    unrelated.withdrawalTraceValueCallsTouchingDelegator[0].from = '0x' + 'ff'.repeat(20);
    await read('sonic', unrelated, /Offen.*Auszahlungs-Trace/);
    assert.equal(await output.textContent(), '');
    assert.deepEqual(await readAppState(page), before);

    await close();
    await open('43114', '0x' + C_OWNER);
    await dialog.locator('[data-special-scope]').filter({hasText:'Rückgabe einer P-Chain-Delegation'}).waitFor();
    const packet=await acquireDelegation(request,fixture());
    await read('avalanche',packet.evidence,'Teilbeleg abgeglichen');
    await output.getByText(/Aktueller UTXO-Stand/).waitFor();
    assert.match(await output.innerText(),/Reward offen/);
    assert.deepEqual(await readAppState(page),before);
    const delegation=delegationCase();
    await read('avalanche',delegation,'Teilbeleg abgeglichen');
    await output.getByText(/Kapital · 9007229.254740994 AVAX/).waitFor();
    assert.match(await output.innerText(),/Separater Reward-Ausgang 3 · 0.000000017 AVAX/);
    assert.equal(await output.locator('li').count(),2);
    assert.equal(await dialog.locator('[data-principal-preview] button').count(),0);
    assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    const incomplete=delegationCase();
    incomplete.snapshot.utxos.pop();
    await read('avalanche',incomplete,/Kapitalrückgabe offen/);
    assert.equal(await output.textContent(),'');
    delete delegation.reward;
    await read('avalanche',delegation,'Teilbeleg abgeglichen');
    await output.getByText(/Reward offen/).waitFor();
    assert.equal(await output.locator('li').count(),2);
    assert.deepEqual(await readAppState(page),before);
    const avalanche = atomicCase('P-to-C');
    avalanche.observations.push(structuredClone(avalanche.observations[1]));
    await read('avalanche', avalanche, 'Teilbeleg abgeglichen');
    await read('avalanche', avalanche, 'Teilbeleg abgeglichen');
    assert.equal(await output.getByRole('heading', {name: 'Atomic-Transfer · interne Umbuchung'}).count(), 1);
    assert.match(await output.innerText(), /P-Chain → C-Chain.*18446744073\.709551601 AVAX/);
    assert.match(await output.innerText(), /Teilrückzahlung und Ertrag bleiben offen/);
    assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    assert.match(await output.innerText(), /Endsalden beider Chains ungeprüft/);
    const paired = atomicCase('P-to-C');
    paired.balances = independentStreams('P-to-C');
    await read('avalanche', paired, 'Teilbeleg abgeglichen');
    await output.getByText(/Beide Endsalden stimmen rechnerisch/).waitFor();
    assert.equal(await dialog.locator('[data-principal-preview]').innerText(), '');
    assert.doesNotMatch(await output.innerText(), /Kostenbasis|EUR/);
    assert.deepEqual(await readAppState(page), before);
    paired.balances.ending[0].quantityBaseUnits = '0';
    await read('avalanche', paired, /Offen.*Saldenbelege/);
    assert.equal(await output.textContent(), '');
    const different = atomicCase('P-to-C');
    different.observations[1].importedInputs[0].transactionId = '77'.repeat(32);
    await read('avalanche', different, /Offen.*andere Atomic-Ausgabe/);
    assert.equal(await output.textContent(), '');
    await read('avalanche', {...avalanche, observations: avalanche.observations.slice(0, 1)}, /Offen.*Importbeleg fehlt/);
    assert.equal(await output.textContent(), '');
    await read('avalanche', avalanche, 'Teilbeleg abgeglichen');
    assert.deepEqual(await readAppState(page), before);

    // Reload with a valid preview on screen, then use the position's own history action.
    await page.reload();
    await page.locator('#portfolioStorageState').filter({hasText: 'IndexedDB aktiv'}).waitFor({state: 'attached'});
    await page.locator('[data-action="select-positions"]').click();
    await clickDisclosed(page.locator('[data-action="wallet-history"][data-id="avalanche"]'));
    await upload.waitFor();
    assert.equal(await output.textContent(), '');
    assert.equal(await upload.inputValue(), '');
    await read('avalanche', avalanche, 'Teilbeleg abgeglichen');
    assert.equal(await output.getByRole('heading').count(), 1);
    assert.deepEqual(await readAppState(page), before);
    assert.deepEqual(externalChainRequests, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
