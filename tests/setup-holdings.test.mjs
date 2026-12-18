import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareHoldings,setupNumber} from '../src/setup-holdings.js';
import {imageSuggestions} from '../src/setup-images.js';
import {blankModel,backup,migratePortfolio,totalExactEUR} from '../src/model.js';
import {encryptBackup,decryptBackup} from '../src/crypto-backup.js';
import {historicalQuantityRows} from '../src/historical-position-value.js';
import {executeTransaction} from '../src/transactions.js';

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
