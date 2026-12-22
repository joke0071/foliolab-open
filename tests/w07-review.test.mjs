import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {observedHoldings} from '../src/holding-observations.js';
import {historicalQuantityRows} from '../src/historical-position-value.js';
import {historicalWealthView,projectHistoricalPortfolio} from '../src/historical-portfolio-value.js';
import {historyDisplayEstimates} from '../src/history-display-estimates.js';
import {portfolioTwr,portfolioXirr,portfolioExternalFlows} from '../src/performance.js';
import {amount,date,end,fund,journal,newIsin,next,proposal,start,token,withPrices} from './w07-fixture.mjs';

const restore=m=>safeImport(JSON.parse(backup(m)),{migrate:true});
const setup=rows=>prepareHoldings(blankModel(),{date:start,rows}).draft;
const compare=(m,{view,bindings})=>compareHoldingUpdates(m,view,bindings);
const accept=(m,input)=>prepareHoldingUpdates(m,compare(m,input)).draft;
const blocked=(m,input)=>assert.throws(()=>accept(m,input),/auswählen/);
function add(m,changes){
 const input=proposal(m,changes.map(fields=>({fields,status:'new',quantity:'2'})));
 for(const [i,b] of Object.values(input.bindings).entries())Object.assign(b,{positionId:null,isin:changes[i].isin});
 return accept(m,input);
}
const extra={isin:newIsin,name:'Zweiter Fonds'};
const returns=(m,until=end)=>[portfolioTwr(m,start,until),portfolioXirr(m,start,until)];

test('W07 preserves the evidenced pre-observation ETF scope after restore, without a whole-portfolio valuation',()=>{
 const m=withPrices(setup([fund]));
 const expected=returns(m);
 assert.equal(expected[0].toFixed(6),'0.100000');
 assert.equal(expected[1].toFixed(6),'0.952292');
 const draft=add(m,[extra]);
 const repeated=restore(accept(draft,proposal(draft,[{index:1,quantity:'4'}],next)));
 for(const n of [draft,restore(draft),repeated]){
  assert.deepEqual(returns(n),expected);
  const wealth=historicalWealthView(n);
  assert.equal(wealth.basis,'reconstructed');
  assert.match(wealth.label,/Teilbestand.*31\.03\.2025.*Gesamtportfolio offen/);
  assert.deepEqual(wealth.samples.map(r=>[r.date,r.totalEURExact]),[[start,'500'],[end,'550']]);
  assert.ok(wealth.samples.every(s=>s.scopeLabel===wealth.label&&s.portfolioCoverage==='partial'&&s.components.length===1&&s.components[0].positionId===m.positions[0].id));
  assert.deepEqual([portfolioTwr(n,start,end,wealth.samples),portfolioXirr(n,start,end,wealth.samples)],expected);
  assert.deepEqual(historyDisplayEstimates(wealth,n),[]);
  assert.equal(historicalWealthView(n,'partial').basis,'partial');
  const id=n.positions[1].id,dates=[start,end,date,next];
  assert.ok(historicalQuantityRows(n,id,dates).every(r=>r.quantityExact===null&&r.coverage==='unknown'));
  assert.ok(projectHistoricalPortfolio(n,{dates}).days.every(d=>d.totalEURExact===null&&d.coverage==='partial'&&
   d.missing.some(x=>x.positionId===id&&x.valuation.quantityExact===null)));
  assert.deepEqual(returns(n,date),[null,null]);assert.deepEqual(returns(n,next),[null,null]);
  assert.deepEqual(portfolioExternalFlows(n),portfolioExternalFlows(m));
  for(const key of ['journalEntries','bookings','externalCashFlows','snapshots'])assert.deepEqual(n[key],m[key]);
  assert.deepEqual(n.openingPositions[0],m.openingPositions[0]);
  assert.equal(n.openingPositions[1].asOf,null);assert.equal(n.openingPositions[1].setupObservation,undefined);
 }
});

test('W07 scope never masks an unrelated gap or changes a journal-backed comparison',()=>{
 const m=withPrices(setup([fund,token]));
 const changed=restore(add(m,[extra]));
 assert.deepEqual(returns(changed),[null,null]);
 assert.equal(historicalWealthView(changed).basis,'partial');
 const base=withPrices(setup([fund]));
 const update=restore(accept(base,proposal(base)));
 assert.deepEqual(returns(update),returns(base));
 assert.deepEqual(historicalWealthView(update),historicalWealthView(restore(base)));
 const unresolved=withPrices(journal());
 assert.deepEqual(returns(add(unresolved,[extra])),[null,null]);
});

const matchIssue='Zuordnung zum bisherigen Bestand prüfen',multiple='Mehrere mögliche Zuordnungen';
const bbb={symbol:'BBB',name:'Token B'};
const update=(m,index,fields={},issue=matchIssue,day=next,quantity='3')=>proposal(m,[
 {index,fields,quantity,status:'review',issues:[issue]}
],day);

test('W07 crypto identity survives restore and uses the latest confirmed quantity, with independent bindings',()=>{
 const m=restore(add(setup([token]),[bbb]));
 const input=update(m,1);
 const [row]=compare(m,input).rows;
 assert.deepEqual([row.status,row.prior,row.before,row.quantity,row.delta],['changed',date,'2','3','1']);
 const n=restore(accept(m,input));
 assert.deepEqual(observedHoldings(n).positions.map(p=>p.quantityExact),['1','3']);
 assert.deepEqual(n.openingPositions,m.openingPositions);
 const [later]=compare(n,update(n,1,{},matchIssue,'2025-05-31','4')).rows;
 assert.deepEqual([later.prior,later.before,later.delta],[next,'3','1']);
 for(const fields of [{network:'Solana'},{network:null},{symbol:'AAA'},{symbol:null},{network:'ETH'},{currency:'USD'}])
  blocked(m,update(m,1,fields));
 for(const binding of [{positionId:null},{positionId:m.positions[0].id},{accountId:'other'},{providerId:'other'}]){
  const bad=update(m,1);Object.assign(bad.bindings['1-0'],binding);blocked(m,bad);
 }
 blocked(m,update(m,1,{},matchIssue,date));
 blocked(m,update(m,1,{},'Unsichere Angaben prüfen'));
 const twins=structuredClone(m);twins.accounts.push({...m.accounts[0],id:'twin'});
 blocked(twins,update(twins,1,{},multiple));
});

test('W07 homonymous tokens on different chains remain separate and an unverified peer prevents a match',()=>{
 const m=restore(add(setup([token]),[bbb,{...bbb,network:'Solana'}]));
 const eth=update(m,1,{},multiple),sol=update(m,2,{network:'Solana'},multiple);
 assert.deepEqual(observedHoldings(accept(m,eth)).positions.map(p=>p.quantityExact),['1','3','2']);
 assert.deepEqual(observedHoldings(accept(m,sol)).positions.map(p=>p.quantityExact),['1','2','3']);
 blocked(m,update(m,1,{network:'Solana'},multiple));
 blocked(m,update(m,2,{},multiple));
 const peer=structuredClone(m);peer.holdingObservations.pop();
 blocked(peer,update(peer,1,{},multiple));
});

test('W07 identical ticker and network in two wallets require the corresponding account and position',()=>{
 const seed=setup([token,{...token,account:'Wallet B'}]);
 const input=proposal(seed,[0,1].map(index=>({index,fields:bbb,status:'new',quantity:'2'})));
 for(const binding of Object.values(input.bindings))binding.positionId=null;
 const m=restore(accept(seed,input));
 const wrong=update(m,2);wrong.bindings['1-0'].positionId=m.positions[3].id;
 blocked(m,wrong);
 assert.deepEqual(observedHoldings(accept(m,update(m,3))).positions.map(p=>p.quantityExact),['1','1','2','3']);
 const invalid=structuredClone(m);invalid.holdingObservations[1].instrument=JSON.stringify(['BBB','solana']);
 assert.throws(()=>compare(invalid,update(invalid,3)),/Bestandsnachweis/);
});

const missingDate='Stichtag mit Historie abgleichen',checksum='Kontrollsumme prüfen';
function summed(m,total){
 const input=proposal(m,[{status:'review',issues:[missingDate,checksum],fields:{price:amount('50')},value:'600'}]);
 const {provider,account}=input.view.items[0].row;
 input.view.totals=[{status:'review',coverage:'complete',issues:['Summe nicht prüfbar'],
  row:{type:'total',provider,account,date,reported:amount(total),reportedCurrency:'EUR',uncertain:[]}}];
 return input;
}
test('W07 rechecks the exact #727 sum against the journal-backed 10 → 12 comparison',()=>{
 const m=journal(),good=summed(m,'600');
 const [row]=compare(m,good).rows;
 assert.deepEqual([row.status,row.prior,row.before,row.quantity],['changed','2025-01-07','10','12']);
 assert.equal(restore(accept(m,good)).holdingObservations[0].quantityExact,'12');
 blocked(m,summed(m,'601'));
 for(const change of [
  (line,t)=>line.coverage='partial',(line,t)=>t.coverage='unknown',(line,t)=>t.row.reported.state='rounded',
  (line,t)=>t.row.reportedCurrency='USD',(line,t)=>t.row.date=next,(line,t)=>t.row.uncertain=['reported'],
  (line,t)=>t.issues.push('Summe weicht ab'),line=>line.issues.push('Währung weicht ab'),
  line=>line.row.reported=amount('599'),line=>line.row.price=null,line=>line.row.price=amount('51'),line=>line.value='601',line=>line.row.quantity.state='rounded'
 ]){
  const input=summed(m,'600');change(input.view.items[0],input.view.totals[0]);blocked(m,input);
 }
 const conflict=summed(m,'600');conflict.view.totals.push(summed(m,'601').view.totals[0]);
 blocked(m,conflict);
 const partialJournal=structuredClone(m);partialJournal.journalEntries.pop();
 blocked(partialJournal,summed(partialJournal,'600'));
 const noDate=structuredClone(m);noDate.journalEntries=[];
 blocked(noDate,summed(noDate,'600'));
});

test('W07 mixed checksum requires a verified journal row and an independently bound new ETF',()=>{
 const m=journal(),input=summed(m,'702'),[known]=input.view.items;
 input.view.items.push({...known,id:'1-1',issues:[checksum],value:'102',row:{
  ...known.row,...extra,quantity:amount('2'),price:amount('51')}});
 known.before='10';
 input.bindings['1-1']={...input.bindings['1-0'],positionId:null,isin:newIsin};
 assert.deepEqual(compare(m,input).rows.map(r=>[r.status,r.selected]),[['changed',true],['new',true]]);
 for(const change of [
  line=>line.row.price=null,line=>line.row.quantity.state='rounded',line=>line.value=null,line=>line.value='103',
  line=>line.row.reported=amount('103'),line=>line.coverage='partial',line=>line.selected=false,
  line=>line.row.date=next,line=>line.issues.unshift(missingDate),line=>line.before='2',
  (line,b)=>delete b['1-1'],(line,b)=>b['1-1'].isin=known.row.isin,(line,b)=>b['1-1'].accountId='other',
  (line,b)=>b['1-1'].positionId=b['1-0'].positionId,(line,b)=>b['1-0'].positionId=null,
  (line,b,v)=>v.items[0].before='9',(line,b,v)=>v.totals=[],(line,b,v)=>v.totals[0].row.reported=null
 ]){
  const bad=structuredClone(input);
  change(bad.view.items[1],bad.bindings,bad.view);
  assert.ok(compare(m,bad).rows.every(r=>r.reason&&!r.selected),change.toString());
 }
 const twins=structuredClone(m);twins.accounts.push({...m.accounts[0],id:'twin'});
 blocked(twins,input);
});
