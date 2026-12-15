import assert from 'node:assert/strict';
import test from 'node:test';
import {preparePortfolioRemoval} from '../src/portfolio-removal.js';
import {units} from '../src/decimal.js';
import {previewFlatexJournalImport,usesFlatexJournalImport} from '../src/flatex-journal-import.js';
import {inspectFlatexFundingGroups} from '../src/flatex-net-settlement.js';
import {inspectNativeFlatexOrderLinks} from '../src/flatex-settlements.js';
import {backup,safeImport} from '../src/model.js';
import {draftSharedImportIdentity,planBookingFileSelection} from '../src/shared-import.js';
import {executeTransaction,ledgerQuantityAudit,replayJournalQuantities} from '../src/transactions.js';
import {filesForMixedFollowup,mixedActionFiles,isin,order,otherIsin,otherOrder,rd6AccrualPairing,rd6Baseline,rd6Cases,rd6Documents,rd6HoldReasons} from './ap43-rd6-flatex-fixture.mjs';

const files=name=>rd6Documents(rd6Cases[name]);
const documents=name=>files(name).map(file=>{
 assert.equal(file.kind,'flatex');
 assert.ok(!file.failed);
 return file.document;
});
const security=model=>model.positions.find(p=>p.isin===isin);
const cashPosition=model=>model.positions.find(p=>p.kind==='cash');
const lots=model=>replayJournalQuantities(model,{includeCosts:true}).costs.get(security(model).id).lots
 .map(lot=>[lot.quantityExact,lot.costBasisExact]).sort();
const added=(before,after)=>after.bookings.filter(b=>!before.bookings.some(old=>old.id===b.id));
const legs=(model,booking)=>model.journalEntries.find(j=>j.id===booking.journalEntryId).postings
 .map(p=>[p.role,p.quantityDeltaExact,p.amountBookEURExact]);
const flows=model=>model.externalCashFlows.map(f=>[f.date,f.amountExactEUR]);

test('Classic parser finds the same order on three distinct source legs without treating a positive credit as a buy',()=>{
 const docs=documents('funding');
 const [[execution],[settlement,funding]]=docs.map(doc=>doc.rows);
 assert.deepEqual(docs.map(doc=>doc.type),['depot','account']);
 assert.deepEqual([execution,settlement,funding].map(row=>[row.kind,row.order]),
  ['order-buy','order-buy','order-credit-review'].map(kind=>[kind,{type:'buy',isin,reference:order}]));
 assert.deepEqual([execution.numbers.nominal,execution.numbers.rate,settlement.numbers.amount,funding.numbers.amount],
  ['2.375','8','-19','19']);
 assert.deepEqual([execution,settlement,funding].map(row=>row.dates),[
  {bookingDate:'2001-02-06',valueDate:'2001-02-08'},
  {bookingDate:'2001-02-06',valueDate:'2001-02-08'},
  {bookingDate:'2001-02-07',valueDate:'2001-02-08'},
 ]);
 const {identities,pairs,fundingGroups}=inspectFlatexFundingGroups(docs);
 const [depotSource,cashSource,creditSource]=identities.rows;
 assert.ok(identities.rows.every(row=>row.status==='candidate-source'));
 assert.equal(cashSource.sourceId,creditSource.sourceId);
 assert.notEqual(depotSource.sourceId,cashSource.sourceId);
 assert.notEqual(cashSource.externalId,creditSource.externalId);
 assert.deepEqual(pairs,[]);
 assert.deepEqual(fundingGroups,[]);
 const [group]=inspectNativeFlatexOrderLinks(docs,{maxDays:7}).groups;
 assert.equal(group.status,'source-review');
 assert.match(group.reasons.join(' '),/Geldrichtung/);
 const model=rd6Baseline(),before=structuredClone(model);
 const identity=draftSharedImportIdentity(model,files('funding'));
 assert.deepEqual(identity.decisions,[]);
 assert.ok(usesFlatexJournalImport(docs));
 assert.throws(()=>previewFlatexJournalImport(model,docs,identity,{partial:true}),{
  message:rd6HoldReasons.funding,
 });
 assert.deepEqual(model,before);
});

test('Classic preserves the later value date of a separate credit and derives no prior cover from its amount',()=>{
 const docs=documents('lateFunding');
 const [[execution],[settlement,credit]]=docs.map(doc=>doc.rows);
 assert.equal(credit.numbers.amount,'19');
 assert.equal(settlement.numbers.amount,'-19');
 assert.equal(execution.dates.valueDate,settlement.dates.valueDate);
 assert.equal(settlement.dates.valueDate,'2001-02-08');
 assert.deepEqual(credit.dates,{bookingDate:'2001-02-09',valueDate:'2001-02-09'});
 const {pairs,fundingGroups}=inspectFlatexFundingGroups(docs);
 assert.deepEqual([pairs,fundingGroups],[[],[]]);
});

test('the documentary match keeps a foreign order separate, flags conflicting ISIN and retains fills and cancellations',()=>{
 for(const [name,expected] of Object.entries({
  pair:[[order,'possible-single',1,1]],
  foreignOrder:[[order,'possible-single',1,1],[otherOrder,'source-review',0,1]],
  foreignIsin:[[order,'conflict',1,2]],
  fills:[[order,'multiple-depot-review',2,1]],
  fundedFills:[[order,'source-review',2,2]],
  cancellation:[[order,'cancelled-review',2,2]],
  fundedCancellation:[[order,'cancelled-review',2,3]],
 })){
  const docs=documents(name);
  const review=inspectNativeFlatexOrderLinks(docs);
  assert.deepEqual(review.groups.map(g=>[g.orderReference,g.status,g.depot.length,g.cash.length]),expected,name);
  const {pairs,fundingGroups}=inspectFlatexFundingGroups(docs);
  assert.deepEqual(pairs.map(p=>[p.orderReference,p.version]),
   name==='pair'||name==='foreignOrder'?[[order,1]]:name==='fills'?[[order,2]]:[],name);
  assert.deepEqual(fundingGroups,[],name);
 }
 const [,otherOrderCash]=documents('foreignOrder');
 const [,otherIsinCash]=documents('foreignIsin');
 assert.deepEqual([otherOrderCash.rows[1].order,otherIsinCash.rows[1].order],
  [{type:'buy',isin,reference:otherOrder},{type:'buy',isin:otherIsin,reference:order}]);
 for(const cashDoc of [otherOrderCash,otherIsinCash])assert.deepEqual(cashDoc.rows.map(row=>row.numbers.amount),['-19','19']);
 const [depot,cash]=documents('cancellation');
 assert.deepEqual([depot.rows[1].kind,depot.rows[1].numbers.nominal,cash.rows[1].kind,cash.rows[1].numbers.amount],
  ['cancellation','-2.375','cancellation','19']);
 const [taxLots]=documents('taxLotHold');
 assert.deepEqual(taxLots.rows.slice(1).map(r=>[r.numbers.nominal,r.dates.bookingDate,r.dates.valueDate]),
  [['-2.375','2001-02-06','2001-02-08'],['2.375','2001-02-07','2001-02-08']]);
});

for(const [name,reason] of Object.entries(rd6HoldReasons))test(`Classic ${name}: picker planner keeps the current package hold`,()=>{
 const model=rd6Baseline(),before=structuredClone(model),inputs=files(name);
 assert.deepEqual([security(model).quantityExact,cashPosition(model).quantityExact,lots(model)],['1.25','90',[['1.25','10']]]);
 for(const selection of [inputs,[...inputs].reverse()]){
  const plan=planBookingFileSelection(model,selection,{});
  if(name==='taxLotHold'||name==='unpairedAccrualTax'){
   const unrelated=name==='unpairedAccrualTax';
   assert.equal(plan.count,unrelated?3:0);
   assert.equal(plan.findings.filter(f=>f.reason.startsWith(reason)).length,unrelated?1:2);
   assert.equal(cashPosition(plan.draft).quantityExact,unrelated?'70.375':'90');
   assert.equal(security(plan.draft).quantityExact,unrelated?'3.625':'1.25');
   assert.equal(ledgerQuantityAudit(plan.draft).ok,true);
   assert.equal(planBookingFileSelection(safeImport(JSON.parse(backup(plan.draft))),selection,{}).count,0);
   assert.deepEqual(model,before);
   continue;
  }
  assert.equal(plan.draft,model);
  assert.deepEqual([plan.count,plan.evidenceUpdates,plan.decisions,plan.transferProposals],[0,0,[],[]]);
  assert.deepEqual(plan.reports.map(r=>r.blocked),[reason]);
  assert.deepEqual(plan.findings,[{files:['RD6-Depot.csv','RD6-Konto.csv'],reason}]);
  assert.deepEqual(model,before);
 }
});

test('an explicitly identified deposit is cash exactly once and adds no purchase or lot',()=>{
 const model=rd6Baseline(),before=structuredClone(model);
 const pair=planBookingFileSelection(model,files('pair'),{});
 const deposit=planBookingFileSelection(model,files('explicitDeposit'),{});
 assert.deepEqual([pair.count,deposit.count],[2,3]);
 assert.deepEqual([pair.findings,deposit.findings],[[],[]]);
 for(const plan of [pair,deposit]){
  const buys=added(model,plan.draft).filter(b=>b.type==='buy');
  assert.equal(buys.length,1);
  assert.deepEqual([buys[0].quantityExact,buys[0].feeEUR,buys[0].taxEUR],['2.375',0,0]);
  assert.equal(security(plan.draft).quantityExact,'3.625');
  assert.deepEqual(lots(plan.draft),[['1.25','10'],['2.375','19']]);
 }
 assert.deepEqual([cashPosition(pair.draft).quantityExact,cashPosition(deposit.draft).quantityExact],['71','90']);
 assert.deepEqual(Object.fromEntries(added(model,deposit.draft).map(b=>[b.importSource.externalId,legs(deposit.draft,b)])),{
  'D-BUY':[['asset','2.375','19'],['clearing',null,'-19']],
  'C-SETTLEMENT':[['cash','-19','-19'],['clearing',null,'19']],
  'C-FUNDING':[['cash','19','19'],['external-clearing',null,'-19']],
 });
 assert.deepEqual(flows(deposit.draft),[['2001-02-01','100'],['2001-02-07','19']]);
 assert.deepEqual(model,before);
});

test('without funding the classic multi-fill draft has two exact fills and one cash leg; costs remain open',()=>{
 const model=rd6Baseline(),plan=planBookingFileSelection(model,files('fills'),{}),draft=plan.draft;
 assert.equal(plan.count,3);
 assert.deepEqual(plan.findings,[]);
 const bookings=added(model,draft);
 const fills=bookings.filter(b=>b.type==='buy').map(b=>[b.quantityExact,b.amountExactEUR,b.feeEUR,b.taxEUR,b.costsVerified,b.reconciliationStatus]).sort();
 assert.deepEqual(fills,[['0.75','6',null,null,false,'unresolved-clearing'],['1.625','19.5',null,null,false,'unresolved-clearing']]);
 const settlements=bookings.filter(b=>b.type==='withdraw');
 assert.equal(settlements.length,1);
 assert.deepEqual(legs(draft,settlements[0]),[['cash','-26.25','-26.25'],['clearing',null,'26.25']]);
 assert.deepEqual([security(draft).quantityExact,cashPosition(draft).quantityExact],['3.625','63.75']);
 assert.deepEqual(lots(draft),[['0.75',null],['1.25','10'],['1.625',null]]);
 assert.deepEqual(flows(draft),flows(model));
});

test('standalone costs, cash and a fund sale have exact postings and FIFO before and after restore',()=>{
 const model=rd6Baseline(),inputs=files('control'),plan=planBookingFileSelection(model,inputs,{});
 assert.equal(plan.count,9);
 assert.deepEqual(plan.findings.map(f=>f.reason),['Stückneutrale Depotumbuchung.']);
 assert.deepEqual(documents('control')[1].rows.map(r=>r.kind),
  ['order-buy','cash-fee','cash-tax','cash-dividend','cash-deposit','cash-withdraw','order-sell']);
 const {draft}=plan;
 for(const current of [draft,safeImport(JSON.parse(backup(draft,{includeHistory:true})))]){
  assert.equal(ledgerQuantityAudit(current).ok,true);
  const position=security(current);
  assert.deepEqual([position.quantityExact,position.costBasisExact,position.realizedPnLExact],['2.125','17','6']);
  assert.deepEqual(lots(current),[['2.125','17']]);
  assert.equal(cashPosition(current).quantityExact,'92.24999999');
  assert.deepEqual(flows(current),[['2001-02-01','100'],['2001-02-09','5.25'],['2001-02-10','-3']]);
  const bookings=added(model,current);
  assert.deepEqual(Object.fromEntries(bookings.map(b=>[b.importSource.externalId,legs(current,b)])),{
   'D-BUY':[['asset','2.375','19'],['clearing',null,'-19']],
   'C-SETTLEMENT':[['cash','-19','-19'],['clearing',null,'19']],
   'C-FEE':[['cash','-0.37500001','-0.37500001'],['fee',null,'0.37500001']],
   'C-TAX':[['cash','-0.125','-0.125'],['tax',null,'0.125']],
   'C-DISTRIBUTION':[['cash','1.5','1.5'],['income',null,'-1.5']],
   'C-IN':[['cash','5.25','5.25'],['external-clearing',null,'-5.25']],
   'C-OUT':[['cash','-3','-3'],['external-clearing',null,'3']],
   'D-SELL':[['asset','-1.5','-18'],['clearing',null,'18']],
   'C-SELL':[['cash','18','18'],['clearing',null,'-18']],
  });
  const repeat=planBookingFileSelection(current,inputs,{});
  assert.equal(repeat.count,0);
  assert.equal(repeat.draft,current);
  assert.equal(repeat.reports[0].duplicates,9);
 }
});

test('a standalone tax debit has a cash posting and cannot reconcile an unrelated accrual lot',()=>{
 const model=rd6Baseline(),plan=planBookingFileSelection(model,files('standaloneTax'),{});
 assert.equal(plan.count,3);
 assert.deepEqual(plan.findings,[]);
 const tax=added(model,plan.draft).filter(b=>b.type==='tax');
 assert.equal(tax.length,1);
 assert.deepEqual(legs(plan.draft,tax[0]),[['cash','-0.625','-0.625'],['tax',null,'0.625']]);
 assert.equal(cashPosition(plan.draft).quantityExact,'70.375');
 const docs=documents('unpairedAccrualTax');
 const [[execution,accrual],[settlement,taxDebit]]=docs.map(doc=>doc.rows);
 assert.deepEqual([accrual.kind,accrual.values.isin,accrual.order,accrual.numbers.nominal],['accumulation',otherIsin,null,'-0.4']);
 assert.deepEqual([taxDebit.kind,taxDebit.order,taxDebit.numbers.amount],['cash-tax',null,'-0.625']);
 assert.notEqual(execution.order.isin,accrual.values.isin);
 assert.deepEqual(execution.order,settlement.order);
 assert.deepEqual(inspectFlatexFundingGroups(docs).pairs.map(p=>p.orderReference),[order]);
});

test('confirmed accrual pairs close the quantity check while historic lots and separate tax retain their own evidence',()=>{
 const model=rd6Baseline();
 executeTransaction(model,{type:'buy',date:'2001-02-04',positionId:security(model).id,
  quantity:'1.25',unitPrice:'12',cashPositionId:cashPosition(model).id});
 const before=structuredClone(model);
 const assetLots=portfolio=>replayJournalQuantities(portfolio,{includeCosts:true}).costs.get(security(model).id).lots;
 assert.deepEqual(assetLots(model).map(lot=>[lot.date,lot.quantityExact,lot.costBasisExact]),[
  ['2001-02-02','1.25','10'],['2001-02-04','1.25','15'],
 ]);
 const {csv,confirmedProjection,pairReferences}=rd6AccrualPairing();
 const incomplete=rd6Documents(csv),complete=rd6Documents(confirmedProjection);
 const depotRows=inputs=>inputs[0].document.rows;
 const quantityChange=rows=>rows.reduce((sum,row)=>sum+units(row.numbers.nominal),0n);
 assert.equal(quantityChange(depotRows(incomplete)),units('-1.25'));
 const held=planBookingFileSelection(model,incomplete,{});
 assert.equal(held.count,1);
 assert.deepEqual(added(model,held.draft).map(b=>b.type),['tax']);
 assert.deepEqual(assetLots(held.draft),assetLots(model));
 assert.ok(held.findings[0].reason.startsWith(rd6HoldReasons.unpairedAccrualTax));

 const rows=depotRows(complete);
 assert.equal(quantityChange(rows),0n);
 const byReference=new Map(rows.map(row=>[row.values.transactionReference,row]));
 assert.deepEqual(pairReferences.flat().sort(),[...byReference.keys()].sort());
 for(const pair of pairReferences){
  const movements=pair.map(reference=>byReference.get(reference));
  assert.deepEqual(movements.map(row=>[row.kind,row.order,row.numbers.nominal,row.numbers.rate]),[
   ['accumulation',null,'-1.25',null],['accumulation',null,'1.25',null],
  ]);
 }
 // The complete projection exercises the current CSV planner. The source pairs are not a product input.
 const plan=planBookingFileSelection(model,complete,{});
 assert.equal(plan.count,1);
 assert.equal(plan.evidenceUpdates,0);
 assert.deepEqual(plan.findings.map(finding=>finding.reason),['Stückneutrale Depotumbuchung.']);
 const restored=safeImport(JSON.parse(backup(plan.draft,{includeHistory:true})));
 for(const draft of [plan.draft,restored]){
  assert.deepEqual([security(draft).quantityExact,security(draft).costBasisExact],['2.5','25']);
  assert.deepEqual(assetLots(draft),assetLots(model));
  assert.equal(cashPosition(draft).quantityExact,'74.5');
  const bookings=added(model,draft);
  assert.deepEqual(bookings.map(booking=>[booking.type,booking.importSource.externalId]),[['tax','C-PAIRING-TAX']]);
  assert.deepEqual(legs(draft,bookings[0]),[['cash','-0.5','-0.5'],['tax',null,'0.5']]);
 }
 const reimport=planBookingFileSelection(restored,complete,{});
 assert.equal(reimport.draft,restored);
 assert.equal(reimport.count,0);
 assert.equal(reimport.reports[0].duplicates,1);
 assert.deepEqual(model,before);
});

test('Classic keeps the gross execution and net debit open without imputing fees or taxes',()=>{
 const model=rd6Baseline(),before=structuredClone(model);
 const inputs=files('opaqueDifference');
 for(const selection of [inputs,[...inputs].reverse(),...inputs.map(input=>[input])]){
  const first=planBookingFileSelection(model,selection,{});
  const draft=selection.length===2?first.draft:planBookingFileSelection(first.draft,inputs.filter(f=>!selection.includes(f)),{}).draft;
  for(const result of [draft,safeImport(JSON.parse(backup(draft,{includeHistory:true})))]){
   const changes=added(model,result);
   assert.equal(changes.length,2);
   const buy=changes.find(b=>b.type==='buy'),cash=changes.find(b=>b.type==='withdraw');
   assert.deepEqual([buy.feeEUR,buy.taxEUR,buy.costsVerified],[null,null,false]);
   const entry=result.journalEntries.find(j=>j.id===buy.journalEntryId);
   assert.equal(entry.flatexOrderCashBookingId,cash.id);
   assert.equal(entry.evidenceIds.length,2);
   assert.ok(ledgerQuantityAudit(result).ok);
   assert.deepEqual(legs(result,buy),[['asset','2.375','19'],['clearing',null,'-19.75'],['clearing',null,'0.75']]);
   assert.deepEqual(legs(result,cash),[['cash','-19.75','-19.75'],['clearing',null,'19.75']]);
   assert.deepEqual([security(result).quantityExact,cashPosition(result).quantityExact],['3.625','70.25']);
   assert.deepEqual(lots(result),[['1.25','10'],['2.375',null]]);
   assert.deepEqual(flows(result),flows(model));
   const removed=preparePortfolioRemoval(result,{kind:'booking',ids:[cash.id]});
   const restored=safeImport(JSON.parse(backup(removed)));
   assert.deepEqual(legs(restored,buy),[['asset','2.375','19'],['clearing',null,'-19']]);
   assert.equal(cashPosition(restored).quantityExact,'90');
   const repeat=planBookingFileSelection(result,inputs,{});
   assert.equal(repeat.draft,result);
   assert.equal(repeat.count,0);
  }
 }
 assert.deepEqual(model,before);
});

test('a separately evidenced fee does not explain an equal order difference',()=>{
 const model=rd6Baseline(),inputs=files('separateFee');
 assert.deepEqual(inputs[1].document.rows.map(r=>[r.kind,r.numbers.amount]),
  [['order-buy','-19.75'],['cash-fee','-0.75']]);
 const {draft,count}=planBookingFileSelection(model,inputs,{});
 assert.equal(count,3);
 const restored=safeImport(JSON.parse(backup(draft)));
 const bookings=added(model,restored);
 const buy=bookings.find(b=>b.type==='buy'),fee=bookings.find(b=>b.type==='fee');
 assert.deepEqual([buy.feeEUR,buy.taxEUR,buy.costsVerified],[null,null,false]);
 assert.deepEqual(legs(restored,fee),[['cash','-0.75','-0.75'],['fee',null,'0.75']]);
 assert.equal(restored.journalEntries.flatMap(j=>j.postings).filter(p=>p.role==='fee').length,1);
 assert.deepEqual([security(restored).quantityExact,cashPosition(restored).quantityExact],['3.625','69.5']);
 assert.deepEqual(flows(restored),flows(model));
 assert.equal(planBookingFileSelection(restored,inputs,{}).draft,restored);
});

test('mixed actions cannot become a standalone split or external cash, including separate files and reverse order',()=>{
 const m=rd6Baseline(),before=JSON.stringify(m);
 const [d,c]=mixedActionFiles(),[pure]=mixedActionFiles('Split 1:2');
 for(const input of [[d],[c],[d,c],[c,d],[c,pure],[pure,c]]){
  const docs=rd6Documents(input);
  const p=planBookingFileSelection(m,docs,{});
  assert.equal(p.count,0);assert.deepEqual(p.draft,m);
  assert.ok(p.findings.some(f=>/Barausgleich/.test(f.reason)),JSON.stringify(p.findings));
  assert.equal(planBookingFileSelection(m,docs).count,0);
  assert.equal(JSON.stringify(m),before);
 }
 const clean=planBookingFileSelection(m,rd6Documents([pure]),{});
 assert.equal(clean.count,1);assert.equal(security(clean.draft).quantityExact,'2.5');
});

test('open mixed security blocks later disposal and settlement but keeps independent cash available',()=>{
 const m=rd6Baseline(),[d]=mixedActionFiles();
 const [later,bank]=filesForMixedFollowup();
 for(const input of [[d,later,bank],[bank,later,d]]){
  const p=planBookingFileSelection(m,rd6Documents(input),{});
  assert.deepEqual(added(m,p.draft).map(b=>b.type),['interest']);
  assert.ok(p.findings.some(f=>/Stückbestand/.test(f.reason)));
  const restored=safeImport(JSON.parse(backup(p.draft)));
  assert.deepEqual(lots(restored),lots(m));assert.deepEqual(flows(restored),flows(m));
  assert.equal(planBookingFileSelection(restored,rd6Documents(input),{}).count,0);
 }
});

test('confirmed depot13 amounts of either sign cannot disappear from split or ISIN change preview',async()=>{
 const {nativeFlatex13CSV,nativeFlatexCSV}=await import('./flatex-native-fixture.mjs');
 const {fixture}=await import('./flatex-net-fixture.mjs');
 const {parseFlatexNativeCSV,bindNativeFlatexSourceContext}=await import('../src/flatex-native.js');
 const {prepareNativeFlatexPreview}=await import('../src/flatex-backfill.js');
 const {model,assignments}=fixture();
 Object.assign(model.positions[0],{quantity:10,quantityExact:'10',costBasisEUR:100,costBasisExact:'100'});
 const before=JSON.stringify(model);
 const options={openingDate:'1999-01-01',openingConfirmed:true,closingConfirmed:true};
 for(const [mode,details,closing] of [['split','Split 1:2','20'],['isin-change','ISIN-Wechsel von IE00SYNTH001 auf IE00SYNTH002','10']]){
  for(const amount of ['2,30','-1,75']){
   const document=bindNativeFlatexSourceContext(parseFlatexNativeCSV(nativeFlatex13CSV([
    {4:'10',6:amount,7:'USD',8:'0',9:'EUR',10:'1,12',12:details}
   ])),{scope:'SYN-DEPOT',confirmed:true});
   const p=prepareNativeFlatexPreview(model,[document],assignments,{...options,mode,expectedClosing:{etf:closing}});
   assert.equal(p.eligible,false);assert.match(p.reason,/Barausgleich/);
  }
 }
 const cash=parseFlatexNativeCSV(nativeFlatexCSV('account',[{4:'Dividende Barabfindung',6:'1,25'}]));
 const p=prepareNativeFlatexPreview(model,[cash],assignments,{mode:'cash',openingDate:options.openingDate,openingConfirmed:true});
 assert.equal(p.eligible,false);assert.match(p.reason,/Barausgleich/);
 assert.equal(JSON.stringify(model),before);
});

test('merger with cash indication blocks destination disposal and a standalone source-account settlement',async()=>{
 const {nativeFlatexCSV}=await import('./flatex-native-fixture.mjs');
 const input=(type,rows)=>rd6Documents([{name:type+'.csv',buffer:Buffer.from(nativeFlatexCSV(type,rows))}])[0];
 const m=rd6Baseline();
 for(const hint of ['Barabfindung','Cash in lieu','Zuzahlung','KESt','Gebühren','Devisenkurs']){
  const change=input('depot',[
   {1:'04.02.2001',2:'04.02.2001',3:isin,5:'-1,25',7:'Fusion 1:1 '+hint,8:'F-1'},
   {1:'04.02.2001',2:'04.02.2001',3:otherIsin,5:'1,25',7:'Fusion 1:1',8:'F-2'}
  ]);
  const settlement=input('account',[{0:'08.02.2001',1:'08.02.2001',4:'ORDER Verkauf '+otherIsin+' 700000199',5:'F-CASH',6:'4,25'}]);
  const p=planBookingFileSelection(m,[change,settlement],{});
  assert.deepEqual(p.draft,m);assert.equal(p.count,0);
  assert.ok(p.findings.some(f=>/Barausgleich/.test(f.reason)));
  assert.ok(p.findings.some(f=>/Stückbestand/.test(f.reason)));
 }
});
