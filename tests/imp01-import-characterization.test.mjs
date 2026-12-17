import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,totalEUR,valueEUR} from '../src/model.js';
import {displayQuotePrice,priceQuality} from '../src/quote-quality.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {classicOrderFiles} from './flatex-quantity-fixture.mjs';
import {
 bitpandaCreditFile,bitpandaCreditRow,bitpandaDependentPurchase,bittr,csvFile,ethIn,kraken,ledger,
} from './p0-multi-csv-fixture.mjs';

// Synthetic statements. The Kraken withdrawal and Ledger receipt share a transfer hash.
const panda=bitpandaCreditFile([
 {...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'},
 bitpandaDependentPurchase,
]);
const exchange=kraken(),wallet=ledger('ETH.csv',[ethIn]);
const flatex=security=>classicOrderFiles({security,credit:null,otherCash:[
 {0:'01.03.2003',1:'01.03.2003',4:'Einzahlung Girokonto',5:'OPEN',6:'100'},
]});
const plan=(model,files)=>planBookingFileSelection(model,rd6Documents(files),{accounts:{},transfers:{}});
const generic=(model,files)=>planBookingFileSelection(model,rd6Documents(files));

function replay(model,files,planner){
 const before=JSON.stringify(model);
 const result=planner(model,files);
 assert.equal(result.count,0);
 assert.ok(result.reports.every(report=>!report.blocked));
 assert.equal(result.draft,model);
 assert.equal(JSON.stringify(model),before);
}

// The planner produces a draft. backup builds the asset registry on a copy.
function checkRoundTrip(draft,files,check,planner=plan){
 replay(draft,files,planner);
 const exported=JSON.parse(backup(draft));
 check(exported);
 const restored=safeImport(exported);
 check(restored);
 replay(restored,files.toReversed(),planner);
 return restored;
}

function position(model,provider,kind){
 const owner=model.providers.find(p=>p.name===provider);
 assert.ok(owner,provider);
 const hits=model.positions.filter(p=>p.providerId===owner.id&&p.kind===kind);
 assert.equal(hits.length,1,provider+' '+kind);
 return hits[0];
}

function checkETH(model){
 const pandaETH=position(model,'Bitpanda','crypto');
 const krakenETH=position(model,'Kraken','crypto');
 const ledgerETH=position(model,'Ledger Live','crypto');
 // A1: one asset across providers, separate custody, bookings and cost bases.
 const eth=[pandaETH,krakenETH,ledgerETH];
 assert.equal(model.assets.filter(a=>a.key==='crypto:cg:ethereum').length,1);
 for(const p of eth){
  assert.equal(p.coinId,'ethereum');
  assert.equal(p.assetId,'asset:crypto%3Acg%3Aethereum');
 }
 assert.equal(new Set(eth.map(p=>p.id)).size,3);
 assert.equal(new Set(eth.map(p=>p.accountId)).size,3);
 assert.deepEqual(eth.map(p=>[p.quantityExact,p.costBasisExact]),[['0.5','100'],['0.99','19.8'],['2','40']]);
 assert.deepEqual(eth.map(p=>model.bookings.filter(b=>b.positionId===p.id).map(b=>b.type).sort()),
  [['buy'],['buy','deliver_out','fee'],['deliver_in']]);
 for(const p of eth){
  assert.equal(p.symbol,'ETH');
  assert.ok(model.accounts.some(a=>a.id===p.accountId&&a.providerId===p.providerId));
  // A2: a zero with no quote provenance counts as zero in the core but is missing in the UI.
  assert.deepEqual([p.price,p.priceExact,p.priceStatus,p.quoteSource],[0,'0',null,null]);
  assert.equal(valueEUR(p),0);
  assert.equal(displayQuotePrice(p),null);
  assert.equal(priceQuality(p).state,'missing');
 }
}

const eurListing='listing:fiat%3Aeur%7Cunspecified%7CEUR%7CEUR';
function checkCash(model,provider,quantity){
 const cash=position(model,provider,'cash');
 assert.equal(cash.currency,'EUR');
 assert.equal(cash.assetId,'asset:fiat%3Aeur');
 assert.equal(cash.price,1);
 assert.equal(cash.priceExact,'1');
 assert.equal(cash.quantityExact,quantity);
 assert.equal(cash.symbol,'EUR',provider);
 assert.equal(cash.listingId,eurListing,provider);
 assert.equal(cash.cashOpenFrom,undefined);
}

test('IMP01 A1/A2: Bitpanda resolves ETH in the first draft without supplying a quote',()=>{
 const {count,draft}=plan(blankModel(),[panda]);
 assert.equal(count,2);
 const eth=position(draft,'Bitpanda','crypto');
 assert.equal(eth.symbol,'ETH');
 assert.equal(eth.coinId,'ethereum');
 assert.equal(eth.quantityExact,'0.5');
 assert.equal(eth.costBasisExact,'100');
 assert.equal(eth.price,0);
 assert.equal(eth.priceStatus,null);
 assert.equal(priceQuality(eth).state,'missing');
 assert.equal(totalEUR(draft),100); // Only the unspent EUR deposit contributes.
 checkRoundTrip(draft,[panda],model=>{
  assert.equal(position(model,'Bitpanda','crypto').assetId,'asset:crypto%3Acg%3Aethereum');
  checkCash(model,'Bitpanda','100');
 });
});

for(const isin of ['IE00BL25JM42','IE00BKM4GZ66']){
 test('IMP01 B1/C1: funded Flatex '+isin+' is an ETF with canonical EUR cash in either file order',()=>{
  const pair=flatex(isin);
  for(const files of [pair,pair.toReversed()]){
   const {count,draft}=plan(blankModel(),files);
   assert.equal(count,3);
   checkRoundTrip(draft,files,model=>{
    const security=position(model,'Flatex AT','etf');
    assert.equal(security.isin,isin);
    assert.equal(security.quantityExact,'2.375');
    assert.equal(security.assetId,'asset:security%3Aisin%3A'+isin.toLowerCase());
    checkCash(model,'Flatex AT','81');
   });
  }
 });
}

test('IMP05-B1-A: native EUR classification follows exact ISIN, without changing the listing or cash',()=>{
 const etfs=['IE00BL25JM42','IE00BKM4GZ66','IE00BF4RFH31','LU0489337690','LU0635178014','IE00BK5BQT80'];
 for(const isin of [...etfs,'US0378331005','ZZ00SYNTH001']){
  const files=flatex(isin);
  const {count,draft}=plan(blankModel(),files);
  assert.equal(count,3,isin);
  checkRoundTrip(draft,files,m=>{
   const p=m.positions.find(p=>p.isin===isin);
   assert.equal(p.kind,etfs.includes(isin)?'etf':'stock',isin);
   assert.equal(p.symbol,isin);
   assert.equal(p.assetId,'asset:security%3Aisin%3A'+isin.toLowerCase());
   assert.equal(p.quantityExact,'2.375');
   checkCash(m,'Flatex AT','81');
  });
 }
});

test('IMP05-B1-B: restore and reimport preserve the legacy stock classification and all postings',()=>{
 const files=flatex('IE00BKM4GZ66');
 const {draft}=plan(blankModel(),files);
 // Model a saved pre-IMP05 holding without altering its ISIN or source evidence.
 draft.positions.find(p=>p.isin==='IE00BKM4GZ66').kind='stock';
 const saved=safeImport(JSON.parse(backup(draft)));
 assert.equal(position(saved,'Flatex AT','stock').isin,'IE00BKM4GZ66');
 const before=backup(saved);
 replay(saved,files.toReversed(),plan);
 assert.equal(backup(saved),before);
});

// Reverse actual provider imports as well as picker file order: the planner sorts a batch internally.
const providers=[[panda],[exchange],[wallet],[bittr],flatex('IE00BL25JM42')];
for(const [label,batches] of [
 ['one batch',[providers.flat()]],
 ['reversed files',[providers.flat().toReversed()]],
 ['successive imports',providers],
 ['reversed imports',providers.toReversed()],
]){
 test('IMP01 A1/A2/B1/C1: '+label+', replay and restore',()=>{
  let model=blankModel();
  for(const files of batches){
   const {count,draft}=plan(model,files);
   assert.ok(count>0);
   model=draft;
   if(files!==batches.at(-1))model=safeImport(JSON.parse(backup(model)));
  }
  checkRoundTrip(model,batches.flat(),saved=>{
   assert.equal(saved.positions.length,9);
   assert.equal(saved.bookings.length,16);
   checkETH(saved);
   assert.equal(position(saved,'Flatex AT','etf').isin,'IE00BL25JM42');
   checkCash(saved,'Bitpanda','100');
   checkCash(saved,'Bittr','0');
   checkCash(saved,'Kraken','40');
   checkCash(saved,'Flatex AT','81');
   assert.equal(totalEUR(saved),221);
  });
 });
}

const deposit=(name,id)=>csvFile(name+'.csv',
 'date;type;position;quantity;price;fxRate;id;currency\n2025-01-02;deposit;'+name+';23;1;1;'+id+';EUR');

test('IMP01 generic CSV: account-derived symbol alone resolves a renamed position after restore',()=>{
 const first=[deposit('Reserve','first')];
 const {draft,count}=generic(blankModel(),first);
 assert.equal(count,1);
 const id=draft.positions[0].id;
 const accountId=draft.accounts[0].id;
 assert.equal(draft.accounts[0].name,'Reserve');
 assert.equal(draft.positions[0].name,'Reserve');
 draft.positions[0].name='Renamed cash';
 const restored=checkRoundTrip(draft,first,model=>{
  const cash=position(model,'CSV-Import','cash');
  assert.equal(cash.name,'Renamed cash');
  assert.equal(cash.symbol,'RESERVE');
  assert.equal(cash.listingId,'listing:fiat%3Aeur%7Cunspecified%7CRESERVE%7CEUR');
 },generic);
 const next=[deposit('Reserve','second')];
 const added=generic(restored,next);
 assert.equal(added.count,1);
 assert.equal(added.draft.positions.length,1);
 assert.equal(added.draft.accounts.length,1);
 assert.equal(added.draft.positions[0].quantityExact,'46');
 assert.deepEqual(added.draft.bookings.map(b=>[b.positionId,b.importSource.accountId]),[[id,accountId],[id,accountId]]);
 replay(added.draft,next,generic);
});

test('IMP01 generic CSV: conflicting symbol and name on different accounts block automatic assignment',()=>{
 const first=generic(blankModel(),[deposit('Reserve','first')]).draft;
 const model=generic(first,[deposit('Spare','second')]).draft;
 assert.equal(model.accounts.length,2);
 model.positions.find(p=>p.symbol==='RESERVE').name='Renamed cash';
 model.positions.find(p=>p.symbol==='SPARE').name='Reserve';
 const result=generic(model,[deposit('Reserve','third')]);
 assert.equal(result.count,0);
 assert.match(result.reports[0].blocked,/Zielkonto ist mehrdeutig/);
 assert.equal(result.draft,model);
 assert.equal(model.bookings.length,2);
});

test('IMP01 generic CSV: review mode rejects the same input before automatic account creation',()=>{
 const model=blankModel();
 const result=plan(model,[deposit('Reserve','first')]);
 assert.equal(result.count,0);
 assert.match(result.reports[0].blocked,/Dateiformat nicht unterstützt/);
 assert.equal(result.draft,model);
});
