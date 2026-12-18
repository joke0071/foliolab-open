import assert from 'node:assert/strict';
import {distributionFiles,earlySale,closingFiles} from './flatex-quantity-fixture.mjs';
import {six} from './p0-multi-csv-fixture.mjs';

const read=p=>p.evaluate(async()=>{
 const {openPortfolioDB,readPortfolioRecord}=await import('/src/atomic-storage.js');
 const db=await openPortfolioDB();
 try{return await readPortfolioRecord(db);}finally{db.close();}
});
const ready=p=>p.waitForFunction(()=>document.querySelector('#portfolioStorageState')?.textContent.includes('IndexedDB aktiv'));

export async function flatexQuantityBrowser(browser,base){
 for(const mode of ['first','upgrade','statement','statement-upgrade','statement-close','statement-close-upgrade']){
  const closing=mode.includes('close'),upgrade=mode.endsWith('upgrade'),evidence=mode.startsWith('statement');
  const ctx=await browser.newContext({viewport:{width:360,height:800}});
  try{
   const p=await ctx.newPage();
   p.setDefaultTimeout(15000);
   await p.goto(base);await ready(p);
   assert.ok(!await read(p));
   const pick=async(input,n,onboarding=false)=>{
    const before=await read(p);
    if(onboarding)await p.locator('#dashboardAddAsset').click();
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator(onboarding?'#setupDialog [data-setup=csv]':'#openCSVImport').click()]);
    await chooser.setFiles(input);
    await p.locator('[data-csv-summary]').filter({hasText:n+' Buchungen neu'}).waitFor();
    assert.deepEqual(await read(p),before);
    if(evidence&&input.length===6&&n){
     if(!closing)await p.locator('[data-inventory-review]').waitFor();
     await p.locator('[data-depot-statement] > summary').click();
     await p.locator('[data-statement-date]').fill('2003-03-03');
     await p.locator('[data-statement-rows]').fill('IE00BK5BQT80;5;11,25');
     await p.locator('[data-check-statement]').click();
     await p.locator('[data-depot-statement] [role=alert]').filter({hasText:'Depotauszug'}).waitFor();
     assert.ok(await p.locator('#saveDialog').isDisabled());
     await p.locator('[data-statement-confirm]').check();
     await p.locator('[data-check-statement]').click();
     await p.locator('[data-depot-statement] summary').filter({hasText:'bestätigt'}).waitFor();
     if(closing){
      const check=p.locator('[data-confirm-rebooking]');
      await check.waitFor();
      assert.ok(!await check.isChecked());
      await check.check();
      await p.locator('[data-csv-summary]').filter({hasText:(upgrade?'16':'17')+' Buchungen neu'}).waitFor();
      assert.ok(await check.isChecked());
     }
     assert.deepEqual(await read(p),before);
    }
    if(input.length===6){
     const coverage=p.locator('[data-source-audit]');
     assert.equal(await coverage.count(),5);
     assert.match((await coverage.allTextContents()).join(' '),n?/Depotorders · 2 zur Übernahme · 0 bereits vorhanden · 0 offen/:/Depotorders · 0 zur Übernahme · 2 bereits vorhanden · 0 offen/);
    }
    if(!n){
     assert.ok(await p.locator('#saveDialog').isHidden());
     await p.locator('#cancelDialog').click();
    }else await p.locator('#saveDialog').click();
    await p.locator('#editDialog').waitFor({state:'hidden'});
   };
   const bookings=async()=>{await p.goto(new URL('?page=bookings',base).href);await ready(p);};
   const {files,previous}=distributionFiles(upgrade);
   if(upgrade){await pick([previous],6,true);await bookings();}
   const baseline=await read(p);
   const all=[...(closing?closingFiles({reverse:upgrade}):evidence?earlySale(upgrade):files),...six.slice(2)];
   await pick(upgrade?all.toReversed():all,closing?14:evidence?15:upgrade?16:23,!upgrade);
   const record=await read(p),m=JSON.parse(record.raw);
   assert.equal(record.revision,(baseline?.revision??0)+1);
   const trades=m.bookings.filter(b=>b.importSource?.sourceId.startsWith('flatex-native-v1:'));
   for(const type of ['buy','sell','dividend'])assert.equal(trades.filter(b=>b.type===type).length,type==='dividend'?(evidence&&!upgrade?0:6):1);
   assert.equal(trades.filter(b=>b.external).length,0);
   const position=m.positions.find(x=>x.kind==='etf');
   assert.equal(position.quantityExact,closing?'0':evidence?'4.375':'1.375');
   if(evidence)assert.equal(position.depotStatement.price,'11.25');
   assert.equal(position.costBasisExact,null);
   const at=source=>m.bookings.filter(b=>b.importSource.sourceId===source).map(b=>m.positions.find(x=>x.id===b.positionId));
   assert.deepEqual(at('bittr-csv-v1').map(x=>x.quantityExact),Array(6).fill('0'));
   assert.deepEqual(at('ledger-live-csv-v1').map(x=>x.quantityExact).sort(),['0.0251','0.0251','2']);
   assert.deepEqual(at('bitpanda-uh03-v1').map(x=>x.quantityExact),['0.125']);
   assert.deepEqual(at('kraken-uh03-v1').map(x=>x.quantityExact).sort(),['0.99','0.99','0.99','40']);
   assert.equal(m.positions.find(x=>x.providerId===position.providerId&&x.kind==='cash').quantityExact,upgrade?'6':closing?'59':evidence?'30':'15');
   await bookings();
   await pick(upgrade?all:all.toReversed(),0);
   assert.deepEqual(await read(p),record);
   await p.reload();await ready(p);await p.locator('#undoBookingAction').click();
   await p.waitForFunction(async rev=>{const s=await import('/src/atomic-storage.js');const db=await s.openPortfolioDB();try{return (await s.readPortfolioRecord(db)).revision===rev+1;}finally{db.close();}},record.revision);
   const back=JSON.parse((await read(p)).raw);
   for(const key of ['bookings','journalEntries','positions','accounts','providers'])
    assert.deepEqual(back[key],baseline?JSON.parse(baseline.raw)[key]:[]);
  }finally{await ctx.close();}
 }
}
