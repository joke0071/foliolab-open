import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {clickDisclosed} from './browser-disclosures.mjs';
import {openApp,readAppState,reloadApp} from './flh04-backup-app.mjs';
import {principalPacket,principalPortfolio,pairedBuys,splitBuys,partialPacket,pendingPacket,rangedPayment} from './sonic-principal-fixture.mjs';

const base = process.env.UI_QUALITY_BASE || 'http://127.0.0.1:4173/';

export async function checkSonicPrincipalJournal(browser) {
  for (const buys of [undefined,pairedBuys,splitBuys]) await checkPrincipalPortfolio(browser,buys,principalPacket());
  await checkPrincipalPortfolio(browser,pairedBuys,partialPacket());
  await checkPrincipalPortfolio(browser,splitBuys,partialPacket());
}
async function checkPrincipalPortfolio(browser,buys,packet) {
  const partial=packet.evidence.anchors.withdrawn.stakeAtValidator!==packet.principal.funding.before.stakeAtValidator;
  const seed = principalPortfolio(packet,buys);
  const context = await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:900}});
  try {
    await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?
      route.continue():route.abort());
    const page = await openApp(context,new URL('?page=positions',base).href);
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.evaluate(async seed=>{
      const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
      const storage=new PortfolioStorage();
      try{await storage.initialize();await storage.save(seed);}finally{storage.close();}
    },seed);
    await reloadApp(page);
    const state = async ()=>(await readAppState(page)).portfolio;
    const baseline = await state();
    const dialog = page.locator('#walletHistoryDialog');
    const principal = dialog.locator('[data-principal-preview]');
    const savedLinks = dialog.locator('[data-saved-principal]');
    const write = principal.getByRole('button',{name:'Principal-Rückzahlung übernehmen'});
    const close = ()=>dialog.getByRole('button',{name:'Schließen',exact:true}).first().click();
    const open = ()=>clickDisclosed(page.locator('[data-action="wallet-history"][data-id="stake-watch"]'));
    const choose = evidence=>dialog.getByLabel('Lokales Belegpaket',{exact:false}).setInputFiles({
      name:'synthetic-principal.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(evidence))
    });
    const confirm = async ()=>{
      await principal.getByRole('checkbox').check();
      await write.click();
    };

    await open();
    assert.equal(await savedLinks.getByRole('link').count(),0);
    await choose(pendingPacket(structuredClone(packet)));
    const result=dialog.locator('[data-special-result]');
    await result.getByText(/fällig, noch nicht ausgezahlt/).waitFor();
    assert.match(await result.innerText(),/Unbonding\)\s+8 S|Unbonding\)\s+12\.000000000000000003 S/);
    assert.match(await result.innerText(),/Rewards beim Validator\s+0\.25 S/);
    assert.equal(await write.count(),0);
    assert.deepEqual(await state(),baseline);
    const gap = structuredClone(packet);
    delete gap.principal.funding.before;
    await choose(gap);
    await principal.getByText(/Buchung offen/).waitFor();
    assert.equal(await write.count(),0);
    assert.deepEqual(await state(),baseline);
    await choose(packet);
    await write.waitFor();
    assert.equal(await write.isDisabled(),true);
    if(buys===splitBuys)assert.match(await principal.innerText(),/Bereits frei aus demselben Kauf vom 2025-12-29 · 1 S · Kostenbasis 3 EUR/);
    if(buys) {
      assert.deepEqual(await principal.locator('p').filter({hasText:'Kauf-Lot'}).allTextContents(),[
        'Kauf-Lot vom 2025-12-28 · 5 S · Kostenbasis 11 EUR',
        partial?'Kauf-Lot vom 2025-12-29 · 3 S · Kostenbasis 9 EUR':'Kauf-Lot vom 2025-12-29 · 7.000000000000000003 S · Kostenbasis 21.000000000000000009 EUR'
      ]);
    }
    assert.deepEqual(await state(),baseline);

    await page.evaluate(()=>{
      window.apSonicPut=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(){throw new DOMException('fixture full','QuotaExceededError');};
    });
    await confirm();
    await principal.getByText(/Buchung offen/).waitFor();
    assert.deepEqual(await state(),baseline);
    await page.evaluate(()=>{IDBObjectStore.prototype.put=window.apSonicPut;delete window.apSonicPut;});

    await choose(packet);
    await confirm();
    await principal.getByText('Principal-Rückzahlung als interner Transfer gebucht.').waitFor();
    const committed = await state(), model = JSON.parse(committed.raw);
    assert.equal(committed.revision,baseline.revision+1);
    assert.equal(model.bookings.length,seed.bookings.length+1);
    assert.equal(model.bookings[0].amountExactEUR,null);
    const proof = model.journalEntries.at(-1).sonicPrincipal;
    if(buys===splitBuys)assert.deepEqual(proof.residual,{origin:"original-buy",date:"2025-12-29",quantityExact:"1",costBasisExact:"3"});
    if(partial) {
      assert.equal(model.positions.find(p=>p.id==='stake-ledger').quantityExact,'4.000000000000000003');
      assert.equal(model.positions.find(p=>p.id==='free-ledger').quantityExact,'42.000000000000000001');
      assert.equal(proof.fundingLots[1].costBasisExact,'21.000000000000000009');
    }
    if (buys) assert.deepEqual(proof.lots.map(lot=>lot.origin),['earlier-buy','original-buy']);
    else assert.equal(proof.originId,'original-buy');
    assert.deepEqual(model.externalCashFlows,seed.externalCashFlows);
    await choose(packet);
    await principal.getByText('Diese Sonic-Auszahlung ist bereits gebucht.').waitFor();
    assert.deepEqual(await state(),committed);

    if(partial){
      await choose(partialPacket(7n*10n**18n));
      await principal.getByText(/Beleg ist bereits anders zugeordnet/).waitFor();
      assert.equal(await write.count(),0);
      assert.deepEqual(await state(),committed);
    }
    await close();
    await page.getByRole('button',{name:'Rückgängig',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('rückgängig gemacht'));
    const undone = await state();
    assert.equal(undone.raw,baseline.raw);
    assert.equal(undone.revision,committed.revision+1);

    await open();
    assert.equal(await savedLinks.getByRole('link').count(),0);
    await choose(packet);
    await confirm();
    await principal.getByText('Principal-Rückzahlung als interner Transfer gebucht.').waitFor();
    const reimported = await state();
    assert.deepEqual(JSON.parse(reimported.raw).journalEntries.at(-1).sonicPrincipal,proof);
    await reloadApp(page);
    await open();
    const savedLink=savedLinks.getByRole('link');
    await savedLink.waitFor();
    assert.equal(await savedLink.count(),1);
    assert.match(await savedLinks.innerText(),/Repräsentierte Position · Delegiertes Sonic/);
    assert.deepEqual(await state(),reimported);
    await savedLink.click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(new URL(page.url()).searchParams.get('page'),'bookings');
    assert.equal(decodeURIComponent(new URL(page.url()).hash),'#booking-detail='+JSON.parse(reimported.raw).bookings[0].id);
    const linkedRow=page.locator('[data-booking-id="'+JSON.parse(reimported.raw).bookings[0].id+'"]');
    await linkedRow.waitFor();
    assert.ok(await linkedRow.locator('.booking-meta').evaluate(node=>node.open));
    assert.deepEqual(await state(),reimported);
    await page.locator('#mobileNav [data-page=positions]').click();
    await open();
    await choose(packet);
    await principal.getByText('Diese Sonic-Auszahlung ist bereits gebucht.').waitFor();
    assert.deepEqual(await state(),reimported);

    const restored = await browser.newContext({serviceWorkers:'block'});
    try {
      await restored.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?
        route.continue():route.abort());
      const restoredPage = await openApp(restored,base);
      restoredPage.on('dialog',prompt=>prompt.accept());
      await restoredPage.locator('#backupFile').setInputFiles({
        name:'synthetic-principal-backup.json',mimeType:'application/json',buffer:Buffer.from(reimported.raw)
      });
      await restoredPage.waitForFunction(()=>document.querySelector('#toast').textContent.includes('wiederhergestellt'));
      const saved = await readAppState(restoredPage);
      if(partial){
        const altered = JSON.parse(reimported.raw);
        altered.bookings[0].feeEUR = 1;
        await restoredPage.locator('#backupFile').setInputFiles({
          name:'synthetic-charged-return.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))
        });
        await restoredPage.locator('#toast.toast-error').filter({hasText:'Sonic-Principal'}).waitFor();
        assert.deepEqual((await readAppState(restoredPage)).portfolio,saved.portfolio);
      }
      await restoredPage.locator('#sidebarNav [data-page=positions]').click();
      await clickDisclosed(restoredPage.locator('[data-action="wallet-history"][data-id="stake-watch"]'));
      const restoredLink=restoredPage.locator('[data-saved-principal]').getByRole('link');
      await restoredLink.waitFor();
      assert.equal(await restoredLink.getAttribute('href'),await savedLink.getAttribute('href'));
      for (const field of ['bookings','journalEntries','externalCashFlows']) {
        assert.deepEqual(JSON.parse(saved.portfolio.raw)[field],JSON.parse(reimported.raw)[field]);
      }
    } finally {
      await restored.close();
    }

    if(partial){
      const follow=rangedPayment(packet,2n*10n**18n);
      const duplicate=JSON.stringify(follow).replace('"range":','"range":null,"range":');
      await dialog.getByLabel('Lokales Belegpaket',{exact:false}).setInputFiles({
        name:'synthetic-duplicate-key.json',mimeType:'application/json',buffer:Buffer.from(duplicate)
      });
      await dialog.getByText(/JSON-Belegpaket konnte nicht geprüft werden/).waitFor();
      assert.equal(await write.count(),0);
      assert.deepEqual(await state(),reimported);
      const missing=structuredClone(follow);
      delete missing.principal.range;
      await choose(missing);
      await principal.getByText(/Blocklücke/).waitFor();
      assert.equal(await write.count(),0);
      assert.deepEqual(await state(),reimported);
      await choose(follow);
      await principal.getByText(/Belege für 2 Zwischenblöcke/).waitFor();
      await write.waitFor();
      assert.equal(await write.isDisabled(),true);
      await confirm();
      await principal.getByText('Principal-Rückzahlung als interner Transfer gebucht.').waitFor();
      const paid=await state();
      if(buys===splitBuys)assert.deepEqual(JSON.parse(paid.raw).journalEntries.at(-1).sonicPrincipal.residual,proof.residual);
      assert.equal(paid.revision,reimported.revision+1);
      assert.equal(JSON.parse(paid.raw).positions.find(p=>p.id==='stake-ledger').quantityExact,'2.000000000000000003');
      await reloadApp(page);
      await open();
      await choose(follow);
      await principal.getByText('Diese Sonic-Auszahlung ist bereits gebucht.').waitFor();
      assert.deepEqual(await state(),paid);
      await close();
      await page.locator("#mobileNav [data-page=bookings]").click();
      await page.locator("#undoBookingAction").click();
      await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('rückgängig gemacht'));
      assert.equal((await state()).raw,reimported.raw);
      await page.locator("#mobileNav [data-page=positions]").click();
      await open();
      await choose(follow);
      await confirm();
      await principal.getByText('Principal-Rückzahlung als interner Transfer gebucht.').waitFor();
      const repeated=await state();
      // Explicit Undo retires the two posting IDs. The new operation has its own recording time.
      const entries=raw=>{
        const journal=JSON.parse(raw).journalEntries;
        const ids=journal.at(-1).postings.map(p=>p.id);
        assert.equal(new Set(ids).size,2);
        assert.ok(ids.every(Boolean));
        for(const posting of journal.at(-1).postings)delete posting.id;
        const time=Date.parse(journal.at(-1).recordedAt);
        delete journal.at(-1).recordedAt;
        return {journal,ids,time};
      };
      const now=entries(repeated.raw),prior=entries(paid.raw);
      assert.deepEqual(now.journal,prior.journal);
      assert.ok(now.time>=prior.time);
      assert.ok(now.ids.every(id=>!prior.ids.includes(id)));
      assert.deepEqual(JSON.parse(repeated.raw).positions,JSON.parse(paid.raw).positions);
      await close();
      page.on('dialog',prompt=>prompt.accept());
      const altered=JSON.parse(repeated.raw);
      altered.journalEntries.at(-1).sonicPrincipal.chain.range.archive[0].receipts=[];
      await page.locator('#backupFile').setInputFiles({
        name:'synthetic-missing-range.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))
      });
      await page.locator('#toast.toast-error').filter({hasText:'Sonic-Principal'}).waitFor();
      assert.deepEqual(await state(),repeated);
      await open();
    }

    // A prepared result cannot adopt a concurrent write's revision.
    await close();
    const stale = await context.newPage();
    await stale.goto(new URL('tests/storage-origin.html',base).href);
    await stale.evaluate(async seed=>{
      const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
      const storage=new PortfolioStorage();
      try{await storage.initialize();await storage.save(seed);}finally{storage.close();}
    },seed);
    await reloadApp(page);
    await open();
    await choose(packet);
    await write.waitFor();
    await stale.evaluate(async()=>{
      const {PortfolioStorage}=await import('/src/browser-portfolio-storage.js');
      const storage=new PortfolioStorage();
      try{const model=await storage.initialize();model.providers[0].name='Synthetic concurrent update';await storage.save(model);}finally{storage.close();}
    });
    const concurrent = await state();
    await confirm();
    await principal.getByText(/Buchung offen/).waitFor();
    assert.deepEqual(await state(),concurrent);
    assert.deepEqual(errors,[]);
  } finally {
    await context.close();
  }
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  for(const name of (process.env.UI_QUALITY_ENGINES||'chromium').split(',')){
    const browser=await ({chromium,firefox,webkit}[name]).launch();
    try {
      await checkSonicPrincipalJournal(browser);
      console.log(name+': Sonic Principal · Vorschau, CAS, Quota, Undo, Wiederimport und Neustart PASS');
    } finally {
      await browser.close();
    }
  }
}
