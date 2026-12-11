import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {clickDisclosed} from './browser-disclosures.mjs';
import {openApp,readAppState,reloadApp} from './flh04-backup-app.mjs';
import {principalPacket,principalPortfolio} from './sonic-principal-fixture.mjs';

const base = process.env.UI_QUALITY_BASE || 'http://127.0.0.1:4173/';
const packet = principalPacket(), seed = principalPortfolio(packet);
export async function checkSonicPrincipalJournal(browser) {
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
    const gap = structuredClone(packet);
    delete gap.principal.funding.before;
    await choose(gap);
    await principal.getByText(/Buchung offen/).waitFor();
    assert.equal(await write.count(),0);
    assert.deepEqual(await state(),baseline);
    await choose(packet);
    await write.waitFor();
    assert.equal(await write.isDisabled(),true);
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
    assert.deepEqual(model.externalCashFlows,seed.externalCashFlows);
    await choose(packet);
    await principal.getByText('Diese Sonic-Auszahlung ist bereits gebucht.').waitFor();
    assert.deepEqual(await state(),committed);

    await close();
    await page.getByRole('button',{name:'Rückgängig',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('rückgängig gemacht'));
    const undone = await state();
    assert.equal(undone.raw,baseline.raw);
    assert.equal(undone.revision,committed.revision+1);

    await open();
    await choose(packet);
    await confirm();
    await principal.getByText('Principal-Rückzahlung als interner Transfer gebucht.').waitFor();
    const reimported = await state();
    await reloadApp(page);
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
      for (const field of ['bookings','journalEntries','externalCashFlows']) {
        assert.deepEqual(JSON.parse(saved.portfolio.raw)[field],JSON.parse(reimported.raw)[field]);
      }
    } finally {
      await restored.close();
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
