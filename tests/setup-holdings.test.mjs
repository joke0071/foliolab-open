import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareHoldings,prepareDepotAddition,prepareSavingsAddition,setupNumber,possibleOverlap,depotEvidence} from '../src/setup-holdings.js';
import {imageSuggestions} from './legacy-image-suggestions.mjs';
import {blankModel,createProvider,createAccount,backup,migratePortfolio,totalExactEUR} from '../src/model.js';
import {encryptBackup,decryptBackup} from '../src/crypto-backup.js';
import {historicalQuantityRows} from '../src/historical-position-value.js';
import {executeTransaction,appendCSVTransaction,openingOverlap,ledgerQuantityAudit} from '../src/transactions.js';
import {inferMapping,parseCSV,previewCSV} from '../src/csv-import.js';
import {previewAuditedBookingChange} from '../src/booking-management.js';

const date='2025-05-04';
const fixed={type:'fixed',account:'Festgeld 1',quantity:'1.000,00',rate:'2,5'};
const etf={type:'etf',account:'Depot',name:'Test ETF',quantity:'1,25',currency:'EUR',price:'50',isin:'IE00BK5BQT80'};
const coin={type:'crypto',account:'Wallet',name:'Test',symbol:'TEST',network:'Ethereum',quantity:'0.000000000000000001',currency:'EUR',price:''};
const plan=(rows,options={})=>prepareHoldings(blankModel(),{date,rows,...options});

test('observations are dated, atomic and do not create cash flows or earlier holdings',async()=>{
 const source=blankModel(),before=JSON.stringify(source);
 const {draft}=prepareHoldings(source,{date,rows:[etf,coin,fixed,{...fixed,account:'Festgeld 2'},{type:'flex',account:'Flex',quantity:'20'}]});
 assert.equal(JSON.stringify(source),before);
 assert.equal(draft.accounts.length,5);
 assert.equal(draft.providers.length,3);
 assert.equal(draft.positions[1].quantityExact,coin.quantity);
 assert.equal(draft.positions[1].wallet,null);
 assert.match(draft.positions[1].notes,/Ethereum/);
 assert.ok(!draft.accounts[4].cashTerms);
 assert.equal(draft.accounts[2].interestTerms.rates[0].knownThrough,date);
 const key='synthetic-test-passphrase';
 const encrypted=await encryptBackup(backup(draft),key);
 const restored=migratePortfolio(JSON.parse(await decryptBackup(JSON.parse(encrypted),key))).model;
 for(const name of ['journalEntries','bookings','externalCashFlows','snapshots'])assert.deepEqual(restored[name],[]);
 assert.deepEqual(restored.openingPositions,draft.openingPositions);
 assert.deepEqual(restored.accounts,draft.accounts);
 const positionId=restored.positions[0].id;
 assert.deepEqual(historicalQuantityRows(restored,positionId,['2025-05-03',date]).map(r=>r.quantityExact),[null,'1.25']);
 executeTransaction(restored,{positionId,type:'buy',date:'2025-05-05',quantity:'1',unitPrice:'50'});
 assert.deepEqual(historicalQuantityRows(restored,positionId,[date,'2025-05-05']).map(r=>r.quantityExact),['1.25','2.25']);
 assert.throws(()=>prepareHoldings(restored,{date,rows:[etf]}),/Historie/);
});

test('same principal and term remain separate, each of the four date combinations valid',()=>{
 for(const startDate of [null,'2025-04-01'])for(const maturityDate of [null,'2026-04-01']){
  const a={...fixed,startDate,maturityDate};
  const {draft}=plan([a,{...a,account:'Festgeld 2'}]);
  assert.equal(totalExactEUR(draft),'2000');
  assert.notEqual(draft.accounts[0].id,draft.accounts[1].id);
  for(const account of draft.accounts){
   assert.equal(account.cashTerms.startDate,startDate);
   assert.equal(account.cashTerms.maturityDate,maturityDate);
  }
 }
 for(const end of ['2025-04-30',date])assert.throws(()=>plan([{...fixed,startDate:date,maturityDate:end}]),/Fälligkeit/);
 assert.throws(()=>plan([fixed,fixed]),/Kontoname/);
});
test('ambiguous, incomplete and conflicting data stay reviewable',()=>{
 const {groups}=plan([etf,{...coin,rounded:true}],{partial:true,depotTotal:'63'});
 assert.match(groups[0].warnings.join(),/-0.5 EUR/);
 assert.equal(groups[1].total,null);
 assert.match(groups[1].warnings.join(),/Teilbestand/);
 assert.match(groups[1].warnings.join(),/Gerundete/);
 assert.throws(()=>plan([etf,etf]),/Überschneidung/);
 assert.throws(()=>plan([{...etf,isin:'IE00BK5BQT81'}]),/ISIN/);
 assert.throws(()=>plan([{...coin,network:''}]),/Netzwerk/);
 assert.throws(()=>plan([etf],{date:'2025-02-29'}),/Stichtag/);
 assert.throws(()=>setupNumber('1.000.000'));
 assert.equal(setupNumber('1,250.75'),'1250.75');
 assert.equal(setupNumber('1.250,75'),'1250.75');
});
test('local suggestions keep equal contracts and ignore advertisements and totals',()=>{
 const parse=text=>imageSuggestions({text,confidence:70});
 const cash=parse('Klarna\nStand 04.05.2025\nFestgeld 500 EUR 2 %\nFestgeld 500 EUR 2 %\nFlexkonto 20 EUR\nJetzt Festgeld 800 EUR sichern\nFestgeld Gesamt 1000 EUR');
 assert.equal(cash.date,date);
 assert.deepEqual(cash.rows.map(r=>r.quantity),['500','500','20']);
 assert.equal(cash.rows[0].startDate,undefined);
 const fund=parse('Flatex\nTest ETF 2,50 Stk. 50 EUR 125 EUR\nDepotwert 125 EUR');
 assert.equal(fund.depotTotal,'125');assert.equal(fund.rows[0].isin,'');
 assert.equal(fund.rows[0].quantity,'2,50');
 const tokens=parse('Ledger\n1,00 LINK Network Ethereum 50 EUR\n1,20 ETH 1200 EUR');
 assert.deepEqual(tokens.rows.map(r=>r.network),['Ethereum','']);
 assert.equal(tokens.rows[1].price,'');
 assert.equal(parse('Klarna Flatex\nFestgeld 100 EUR').rows.length,0);
});

test('setup cutoff survives restore and protects manual, CSV, transfer and settlement legs',()=>{
 const {draft}=plan([etf,fixed,{...fixed,account:'Festgeld 2'}]);
 const model=migratePortfolio(JSON.parse(backup(draft))).model;
 const [asset,cash,target]=model.positions.map(p=>p.id);
 const before=JSON.stringify(model);
 const buy={type:'buy',positionId:asset,quantity:'2',unitPrice:'20'};
 for(const day of ['2025-05-03',date]){
  for(const append of [executeTransaction,appendCSVTransaction]){
   assert.throws(()=>append(model,{...buy,date:day}),/Bestandsnachweis/);
   assert.equal(JSON.stringify(model),before);
  }
  const csv=parseCSV('Datum;Typ;Symbol;Menge;Preis;Gebühr;Steuer;ID\n'+day+';Kauf;Test ETF;2;20;0;0;synthetic');
  const preview=previewCSV(model,csv,inferMapping(csv.headers),{cashPositionId:cash});
  assert.equal(preview.rows[0].status,'overlap-open');
  assert.deepEqual(preview.simulated.positions,model.positions);
  assert.deepEqual(preview.simulated.bookings,[]);
 }
 for(const day of [null,undefined,'','unknown','2025-02-30',date]){
  assert.equal(openingOverlap(model,day,[cash],{time:'2025-05-04T23:59:00Z'}),'overlap-open');
 }
 assert.equal(openingOverlap(model,'2025-05-05',[asset,cash]),'new');
 // A normal, unmarked observation is not evidence that the wizard created it.
 delete model.openingPositions[0].setupObservation;
 delete model.openingPositions[1].setupObservation;
 assert.throws(()=>executeTransaction(model,{...buy,date,cashPositionId:target}),/Bestandsnachweis/);
 assert.throws(()=>executeTransaction(model,{type:'transfer',date,quantity:'1',positionId:cash,targetPositionId:target}),/Bestandsnachweis/);
 assert.equal(model.bookings.length,0);
 executeTransaction(model,{...buy,date,cashPositionId:cash});
 assert.equal(model.positions[0].quantityExact,'3.25');
});

test('a later cash booking cannot be moved onto the setup observation in an edit or replay',()=>{
 const {draft}=plan([fixed]);
 const [position]=draft.positions;
 const b=executeTransaction(draft,{positionId:position.id,type:'deposit',quantity:'5',date:'2025-05-06'});
 const before=JSON.stringify(draft);
 const edit=day=>previewAuditedBookingChange(draft,{ids:[b.id],action:'edit',changes:{date:day},reason:'Synthetic correction'});
 assert.equal(edit('2025-05-05').ready,true);
 assert.throws(()=>edit(date),/Bestandsnachweis/);
 assert.throws(()=>edit('2025-05-03'),/Anfangsbestand|Bestandsnachweis/);
 assert.equal(JSON.stringify(draft),before);
 const invalid=structuredClone(draft);
 invalid.journalEntries[0].date=date;
 assert.throws(()=>ledgerQuantityAudit(invalid),/Bestandsnachweis/);
});

const scan=text=>imageSuggestions({text,confidence:99});
test('overlapping images need a distinct account or two different confirmed ISIN',()=>{
 const read=line=>scan('Flatex\nDepot: Nord\nTest ETF '+line+' Stück 50 EUR 100 EUR').rows[0];
 const a=read('2'),b=read('IE00BK5BQT80 2,00');
 assert.equal(possibleOverlap(a,b),true);
 for(const rows of [[a,b],[b,a],[a,{...b,name:'TEST  ETF'}]]){
  assert.throws(()=>plan(rows),/Überschneidung/);
 }
 assert.equal(plan([a,{...b,account:'Süd'}]).draft.positions.length,2);
 assert.equal(plan([{...a,isin:'LU1681043599'},b]).draft.positions.length,2);
});

test('each account, day and ISIN conflict stays unresolved until assigned per line',()=>{
 const {date:day,rows:[r,s]}=scan('Flatex\nDepot: Nord\nStand 04.05.2025\nTest ETF IE00BK5BQT80 LU1681043599 2 Stück 50 EUR 100 EUR\nDepot: Süd\nStand 03.05.2025\nZweiter ETF 1 Stück 20 EUR 20 EUR');
 assert.equal(day,'');
 assert.equal(r.isin,'');
 assert.deepEqual(r.isinChoices,['IE00BK5BQT80','LU1681043599']);
 for(const row of [r,s]){
  assert.equal(row.account,'');assert.equal(row.sourceDate,'');
  assert.deepEqual(row.accountChoices,['Nord','Süd']);
  assert.deepEqual(row.dateChoices,[date,'2025-05-03']);
 }
 assert.throws(()=>plan([r]),/Stichtag/);
 assert.throws(()=>plan([{...r,sourceDate:date}]),/ISIN/);
 const resolved={...r,sourceDate:date,isin:r.isinChoices[1]};
 assert.throws(()=>plan([resolved]),/Konto/);
 const assigned={...resolved,account:'Süd'};
 assert.throws(()=>plan([assigned,{...s,account:'Nord',sourceDate:'2025-05-03'}]),/Bilddatum/);
 assert.equal(plan([assigned,{...s,sourceDate:date,account:'Nord'}]).draft.positions[0].isin,'LU1681043599');
});

test('ambiguous OCR separators require explicit values for principal, price, countervalue and depot total',()=>{
 const cash=scan('Klarna\nFestgeld 1.000 EUR\nFestgeld 5.000 EUR').rows.map((r,i)=>({...r,account:'Festgeld '+i}));
 assert.deepEqual(cash.map(r=>r.quantity),['','']);
 assert.deepEqual(cash.map(r=>r.unclear.quantity),['1.000','5.000']);
 assert.throws(()=>plan(cash),/Bildwert/);
 assert.throws(()=>plan([{...cash[0],quantity:'1.000'}]),/Bildwert/);
 assert.equal(totalExactEUR(plan(cash.map((r,i)=>({...r,quantity:i?'5000':'1000'}))).draft),'6000');
 const result=scan('Flatex\nDepot: Nord\nTest ETF 5 Stück 1.000 EUR 5.000 EUR\nDepotwert 5.000 EUR');
 const [row]=result.rows;
 assert.deepEqual([row.price,row.reported,result.depotTotal],['','','']);
 assert.throws(()=>plan([{...row,price:'1000'}]),/Bildwert/);
 const priced={...row,price:'1000',reported:'5000'};
 assert.throws(()=>plan([priced]),/Depotsumme/);
 assert.equal(totalExactEUR(plan([priced],{depotTotal:'5000'}).draft),'5000');
});

test('audited trade edits use the cutoff on both the investment and its cash account',()=>{
 const {draft}=plan([etf,fixed]);
 const [asset,cash]=draft.positions;
 const b=executeTransaction(draft,{type:'buy',positionId:asset.id,cashPositionId:cash.id,quantity:'1',unitPrice:'50',date:'2025-05-06'});
 const edit=day=>previewAuditedBookingChange(draft,{ids:[b.id],action:'edit',changes:{date:day},reason:'Synthetic correction'});
 assert.equal(edit('2025-05-05').ready,true);
 for(const day of ['2025-05-03',date]){
  const result=edit(day);
  assert.equal(result.ready,false);assert.equal(result.candidate,null);
  assert.match(result.blocks[0].reason,/Bestandsnachweis|Anfangsbestand/);
 }
 delete draft.openingPositions[0].setupObservation;
 assert.match(edit(date).blocks[0].reason,/Bestandsnachweis/);
 assert.equal(draft.bookings[0].date,'2025-05-06');
});

test('one OCR line containing two positions never joins a quantity with the other price or ISIN',()=>{
 for(const text of [
  'Flatex\nTest ETF 2 Stück 50 EUR Zweiter ETF LU1681043599 4 Stück 100 EUR',
  'Flatex\nTest ETF 2 Stk. 50 EUR LU1681043599 4 Anteile 100 EUR',
  'Ledger\n2 BTC 50 EUR 4 ETH 100 EUR',
  'Klarna\nFestgeld 100 EUR Flexkonto 50 EUR'
 ]){
  const result=scan(text);
  assert.deepEqual(result.rows,[]);
  assert.match(result.warnings.join(),/Zeile 2 · Mehrere Positionen/);
 }
 const result=scan('Flatex\nTest ETF 2 Stück 50 EUR Zweiter ETF 4 Stück 100 EUR\nEinzel ETF 5 Stück 20 EUR 100 EUR');
 assert.deepEqual(result.rows.map(x=>[x.line,x.name,x.price]),[[3,'Einzel ETF','20']]);
});

test('depot totals consider all images of the same account and date, independent of selection and order',()=>{
 const image=(id,total,account='Nord',day='04.05.2025')=>({id,result:scan('Flatex\nStand '+day+'\nDepot: '+account+'\nDepotwert '+total+' EUR')});
 const a=image(1,'100'),b=image(2,'125');
 for(const images of [[a,b],[b,a]]){
  const {suggested,conflicts}=depotEvidence(images,date);
  assert.equal(suggested,'');assert.equal(conflicts.length,2);
  assert.throws(()=>plan([etf],{images}),/Depotsumme/);
  const {groups}=plan([{...etf,quantity:'2',account:'Nord'}],{images,depotTotal:'100'});
  assert.deepEqual(groups[0].warnings,[]);
 }
 assert.equal(depotEvidence([a,image(2,'100,00')],date).conflicts.length,0);
 assert.equal(depotEvidence([a,image(2,'125','Nord','03.05.2025')],date).suggested,'100');
 assert.deepEqual(depotEvidence([a,image(2,'125','Süd')],date),{conflicts:[],suggested:''});
});

test('ambiguous providers never create or select a depot by name, even with only one matching account',()=>{
 const m=blankModel();
 for(const name of ['Flatex','flatex.at'])m.providers.push(createProvider({name,type:'broker'}));
 const second=createAccount({name:etf.account,type:'securities',providerId:m.providers[1].id},m);
 m.accounts.push(second);
 const before=JSON.stringify(m),plan=(row,id)=>prepareHoldings(m,{date,rows:[row]},[id]);
 for(const row of [etf,{...etf,accountId:second.id},{...etf,account:'Another depot'}])
  assert.throws(()=>plan(row),/nicht eindeutig/);
 assert.throws(()=>plan(etf,m.providers[0].id),/nicht eindeutig/);
 assert.throws(()=>plan({...etf,image:1},second.id),/nicht eindeutig/);
 const {draft}=plan(etf,second.id);
 assert.equal(draft.positions[0].accountId,second.id);
 assert.deepEqual(draft.accounts,m.accounts);
 assert.equal(JSON.stringify(m),before);
});

test('manual depot additions keep the original cutoff, account and journal and reject overlap',()=>{
 const source=plan([etf,fixed]).draft,[depot,cash]=source.accounts;
 executeTransaction(source,{positionId:source.positions[0].id,type:'buy',date:'2025-05-05',quantity:'1',unitPrice:'50'});
 const before=JSON.stringify(source);
 const second={...etf,isin:'',name:'Another ETF'};
 const add=(row,options={},id=depot.id)=>prepareDepotAddition(source,{date,rows:[row],...options},id);
 assert.throws(()=>add(second,{date:'2025-05-05'}),/Stichtag/);
 assert.throws(()=>add({...etf,name:'Different name'}),/Überschneidung/);
 assert.throws(()=>add({...etf,isin:''}),/Überschneidung/);
 for(const row of [fixed,coin,{...second,account:'Other'},{...second,image:1}])assert.throws(()=>add(row),/Depot|Wertpapierdepot/);
 for(const id of [cash.id,'missing'])assert.throws(()=>add(second,{},id),/Wertpapierdepot/);
 assert.throws(()=>add(second,{images:[{}]}),/Wertpapierdepot/);
 const {draft}=add(second);
 assert.equal(draft.positions.at(-1).accountId,depot.id);
 assert.equal(draft.openingPositions.at(-1).asOf,date);
 assert.equal(draft.openingPositions.at(-1).setupObservation,true);
 for(const key of ['accounts','providers','journalEntries','bookings','externalCashFlows','snapshots'])assert.deepEqual(draft[key],source[key]);
 assert.deepEqual(draft.openingPositions.slice(0,-1),source.openingPositions);
 assert.equal(JSON.stringify(source),before);assert.ok(ledgerQuantityAudit(draft).ok);
});

test('one observed EUR balance per selected empty savings account, never an interest or funding event',()=>{
 const m=plan([fixed]).draft,[original]=m.accounts;
 const append=(id,name,cashTerms)=>m.accounts.push(createAccount({id,name,cashTerms,providerId:original.providerId,
  type:'savings',currency:'EUR',interestTerms:original.interestTerms},m));
 append('flex','Daily',null);
 append('fixed','Second',{...original.cashTerms,maturityDate:'2026-06-30'});
 const row={type:'fixed',account:'Second',quantity:'1000',currency:'EUR'};
 const add=(source=m,change={},options={},id='fixed')=>prepareSavingsAddition(source,{date,rows:[{...row,...change}],...options},id).draft;
 const before=JSON.stringify(m);
 const next=add(m,{startDate:'2025-01-01'});
 assert.equal(JSON.stringify(m),before);
 assert.equal(next.accounts[2].cashTerms.maturityDate,'2026-06-30');
 assert.equal(next.accounts[2].cashTerms.startDate,'2025-01-01');
 assert.deepEqual(next.accounts[2].interestTerms,original.interestTerms);
 assert.deepEqual(next.accounts[0],original);
 assert.deepEqual(next.positions.map(p=>[p.accountId,p.quantityExact]),[[original.id,'1000'],['fixed','1000']]);
 assert.throws(()=>add(next),/Sparkonto/);
 const both=add(next,{type:'flex',account:'Daily'}, {},'flex');
 assert.deepEqual(both.accounts,next.accounts);
 assert.deepEqual(both.openingPositions.map(o=>[o.asOf,o.setupObservation]),Array(3).fill([date,true]));
 assert.deepEqual(both.positions.map(p=>p.accountId),[original.id,'fixed','flex']);
 for(const key of ['journalEntries','bookings','externalCashFlows','snapshots'])assert.deepEqual(both[key],[]);
 assert.ok(ledgerQuantityAudit(both).ok);
 const restored=migratePortfolio(JSON.parse(backup(both))).model;
 assert.deepEqual(restored.accounts,both.accounts);assert.deepEqual(restored.openingPositions,both.openingPositions);
 for(const invalid of [{rate:'2'},{type:'flex'},{currency:'USD'},{image:1},{account:'Daily'}])assert.throws(()=>add(m,invalid),/Sparkonto/);
 for(const options of [{rows:[row,row]},{images:[{}]},{date:''},{date:'2025-05-05'}])assert.throws(()=>add(m,{},options),/Sparkonto|Stichtag/);
 assert.throws(()=>add(m,{maturityDate:'2026-01-01'}),/Vertragsdaten/);
 assert.throws(()=>add(m,{startDate:'2025-06-01'}),/Stichtag/);
 for(const patch of [{currency:'USD'},{type:'checking'},{cashTerms:{...original.cashTerms,outcome:'paid-out'}},
  {cashTerms:{...original.cashTerms,outcome:'renewed'}}]){
  const changed=structuredClone(m);Object.assign(changed.accounts[2],patch);
  assert.throws(()=>add(changed),/Sparkonto/);
 }
 append('ambiguous','Second',original.cashTerms);
 assert.throws(()=>add(),/Sparkonto/);
});
