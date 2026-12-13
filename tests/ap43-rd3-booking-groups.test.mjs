import test from 'node:test';
import {fxFile,fxFunding} from './kraken-fiat-exchange-fixture.mjs';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
import {ambiguousComponents,event,fullEight,inlineFeeComponent,ledgerFile,linkedComponents,missingEvidence,missingThird,
 resolvedComponents,reverseSimultaneous,simultaneous,unknownType} from './ap43-rd3-fixture.mjs';

const inspect=file=>inspectCSVBytes(file.buffer,{name:file.name});
const take=(model,...files)=>planBookingFileSelection(model,files.map(inspect),{accounts:{},transfers:{}});
const quantities=plan=>Object.fromEntries(plan.draft.positions.map(p=>[p.kind==='cash'?p.currency:p.symbol,p.quantityExact]));
const restore=plan=>safeImport(JSON.parse(backup(plan.draft)));
const rootOf=(plan,group)=>plan.bookingGroups.find(candidate=>candidate.id===group.dependentOn[0]);

test('eight events distinguish an unsupported root from five dependent balances',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 const full=take(model,fullEight),gap=take(model,unknownType);
 assert.deepEqual(quantities(full),{EUR:'57'});
 assert.deepEqual(full.draft.bookings.map(b=>b.quantityExact),Array(8).fill('7.125'));
 assert.deepEqual(full.findings,[]);
 assert.deepEqual(quantities(gap),{EUR:'14.25'});
 const [first,second,root,...rest]=gap.bookingGroups;
 assert.deepEqual([first.status,second.status],['ready','ready']);
 assert.deepEqual(root.members.map(row=>[row.role,row.occurrences[0].line,row.amountExact,row.balanceExact]),[['unsupported',4,'7.125','21.375']]);
 assert.equal(root.primary.code,'source-group');
 assert.match(root.primary.reason,/Unbekannter Ledger-Typ/);
 assert.equal(root.predecessors[0].id,second.id);
 assert.equal(root.predecessors[0].linked,true);
 for(const [i,group] of rest.entries()){
  assert.equal(group.status,'blocked');
  assert.equal(group.primary,null);
  assert.deepEqual(group.dependentOn,[root.id]);
  assert.deepEqual(group.predecessors,[{id:(rest[i-1]??root).id,streamId:group.members[0].streamId,linked:true}]);
 }
 assert.equal(gap.findings.filter(f=>f.reason.startsWith('Folgebefund:')).length,5);
 assert.deepEqual(rest[0].anchors.map(({balanceExact,coverage})=>[balanceExact,coverage]),[['28.5','source-quantity-only']]);
 for(const field of ['lotOrigin','costBasis','valuation'])assert.equal(rest[0].coverage[field],'unproven-by-source-balance');
 assert.ok(ledgerQuantityAudit(gap.draft).ok);
 assert.equal(JSON.stringify(model),before);
});

test('a supplemental file repairs only the linked stream after a partial import',()=>{
 const model=blankModel(),partial=take(model,missingThird),persisted=restore(partial),prior=JSON.stringify(persisted);
 assert.deepEqual(quantities(partial),{EUR:'14.25',ETH:'0.31223'});
 const eur=partial.bookingGroups.filter(g=>g.members[0].asset==='EUR');
 assert.equal(eur[2].primary.code,'balance-gap');
 assert.equal(eur[2].balanceFailures[0].availableExact,'14.25');
 assert.equal(eur[2].members[0].beforeExact,'21.375');
 assert.equal(eur[2].predecessors[0].linked,false);
 assert.ok(eur.slice(3).every(group=>rootOf(partial,group).id===eur[2].id));
 const eth=persisted.positions.find(p=>p.symbol==='ETH');
 assert.deepEqual(persisted.bookings.filter(b=>b.positionId===eth.id).map(b=>[b.type,b.quantityExact,b.amountExactEUR]).sort(),
  [['deliver_in','0.31234',null],['fee','0.00011',null]]);
 assert.equal(eth.costBasisExact,null);
 const [origin,later]=partial.bookingGroups.filter(g=>g.members[0].asset==='SOL');
 assert.deepEqual(origin.predecessors,[]);
 assert.equal(origin.primary.code,'balance-gap');
 assert.equal(origin.balanceFailures[0].availableExact,'0');
 assert.equal(origin.members[0].beforeExact,'3.125');
 assert.equal(rootOf(partial,later).id,origin.id);
 assert.equal(later.anchors[0].balanceExact,'3.6875');
 const repaired=take(persisted,missingThird,missingEvidence);
 assert.deepEqual(quantities(repaired),{EUR:'57',ETH:'0.31223'});
 assert.deepEqual(repaired.findings,partial.findings.filter(f=>[origin.id,later.id].includes(f.id)));
 assert.deepEqual(repaired.bookingGroups.filter(g=>g.members[0].asset==='SOL'),[origin,later]);
 const priorBookingIds=new Set(persisted.bookings.map(b=>b.id));
 assert.deepEqual(repaired.draft.bookings.filter(b=>priorBookingIds.has(b.id)),persisted.bookings);
 assert.deepEqual(repaired.draft.openingPositions.filter(p=>p.quantityExact!=='0'),[]);
 assert.deepEqual(repaired.draft.externalCashFlows.filter(flow=>flow.amountExactEUR!=='7.125'),[]);
 assert.ok(ledgerQuantityAudit(repaired.draft).ok);
 const reloaded=restore(repaired),repeated=take(reloaded,missingEvidence,{...missingThird,name:'Umbenannt.csv'});
 assert.equal(repeated.draft,reloaded);
 assert.equal(repeated.reports[0].duplicates,9);
 assert.equal(repeated.bookingGroups.filter(g=>g.status==='existing').length,9);
 assert.equal(JSON.stringify(persisted),prior);
});

const funding=[event('cash',1,{amount:'61.13',balance:'61.13'}),
 event('btc',2,{asset:'BTC',subclass:'crypto',feecurrency:'BTC',amount:'0.06237',balance:'0.06237'})];
const fill=[event('fill/spend',5,{type:'spend',amount:'-13.27',balance:'47.86'}),
 event('fill/receive',5,{type:'receive',asset:'ETH',subclass:'crypto',feecurrency:'ETH',amount:'0.37',fee:'0.00317',balance:'0.36683'}),
 event('fill/fee',5,{type:'trade',asset:'BTC',subclass:'crypto',feecurrency:'BTC',amount:'0',fee:'0.00000023',balance:'0.06236977'}),
 event('fill/credit',5,{type:'trade',asset:'FEE',subclass:'internal',feecurrency:'FEE',amount:'0.81',balance:'0.81'})];

test('trade and separate third-asset fee advance together, and the credit remains a source member',()=>{
 const input=ledgerFile('Mehrbeiner.csv',[...funding,...fill]);
 const full=take(blankModel(),input),fillGroup=full.bookingGroups.find(g=>g.kind==='exchange');
 assert.deepEqual(quantities(full),{EUR:'47.86',BTC:'0.06236977',ETH:'0.36683'});
 assert.deepEqual(fillGroup.members.map(r=>[r.role,r.asset,r.amountExact,r.feeExact,r.deltaExact,r.exclusion]),[
  ['spend','EUR','-13.27','0','-13.27',null],['receive','ETH','0.37','0.00317','0.36683',null],
  ['trade','BTC','0','0.00000023','-0.00000023',null],['trade','FEE','0.81','0','0.81','fee-credit'],
 ]);
 assert.equal(fillGroup.predecessors.length,2);
 assert.deepEqual(full.draft.bookings.filter(b=>b.importSource.fileId===fillGroup.id).map(b=>[b.type,b.quantityExact,b.amountExactEUR]).sort(),
  [['buy','0.36683','13.27'],['fee','0.00000023',null]]);
 const withoutCredit=take(blankModel(),ledgerFile('Mehrbeiner ohne Credit.csv',[...funding,...fill.slice(0,3)]));
 assert.deepEqual(quantities(withoutCredit),quantities(full));
 const effects=plan=>plan.draft.bookings.map(b=>[
  b.type,b.positionId,b.quantityExact,b.amountExactEUR,b.importSource.sourcePayload,
 ]);
 assert.deepEqual(effects(withoutCredit),effects(full));
 const mistimedCredit=take(blankModel(),ledgerFile('Mehrbeiner mit widersprüchlichem Credit.csv',[
  ...funding,...fill.slice(0,3),{...fill[3],time:funding[1].time},
 ]));
 assert.equal(mistimedCredit.bookingGroups.find(g=>g.id===fillGroup.id).status,'blocked');
 assert.match(mistimedCredit.findings[0].reason,/Interner Gebührencredit enthält widersprüchliche Quellfelder/);
 assert.deepEqual(quantities(mistimedCredit),{EUR:'61.13',BTC:'0.06237'});
 assert.ok(ledgerQuantityAudit(full.draft).ok);
 const repeat=take(restore(full),{...input,name:'Mehrbeiner-Kopie.csv'});
 assert.equal(repeat.bookingGroups.find(g=>g.id===fillGroup.id).status,'existing');
 assert.deepEqual(repeat.draft.journalEntries,full.draft.journalEntries);

 for(const rows of [[...funding,fill[0],fill[2],fill[3]],
  [...funding,...fill.slice(0,1),fill[1],{...fill[2],balance:'0.06236978'},fill[3]],
  [...funding,{...fill[0],fee:'0.00000023',feecurrency:'BTC'},fill[1],fill[3]]]){
  const rejected=take(blankModel(),ledgerFile('Offen.csv',rows)),held=rejected.bookingGroups.find(g=>g.id===fillGroup.id);
  assert.deepEqual(quantities(rejected),{EUR:'61.13',BTC:'0.06237'});
  assert.ok(held.primary);
  assert.equal(held.status,'blocked');
  assert.equal(rejected.draft.bookings.some(b=>b.importSource.fileId===held.id),false);
  assert.equal(rejected.draft.journalEntries.length,2);
  assert.equal(rejected.draft.csvSourceState.links.length,2);
 }
});

test('complete and incomplete excluded allocation legs stay visible without enabling allocation',()=>{
 const outgoing=event('allocation/out',6,{type:'earn',subtype:'autoallocation',amount:'-8',balance:'53.13'});
 const incoming=event('allocation/in',6,{type:'earn',subtype:'autoallocation',wallet:'earn / liquid',amount:'8',balance:'8'});
 for(const legs of [[outgoing],[outgoing,incoming]]){
  const input=ledgerFile('Allocation.csv',[funding[0],...legs]),document=inspect(input);
  const source=prepareKrakenSourcePlan([document.document],{nativeAccounting:true});
  const result=take(blankModel(),input),group=result.bookingGroups.find(g=>g.kind==='documentary');
  assert.equal(source.sourceGroups.find(g=>g.id===group.id).members.length,legs.length);
  assert.deepEqual(group.members.map(row=>[row.role,row.subtype,row.wallet,row.exclusion,row.balanceExact]),legs.map(row=>
   [row.type,row.subtype,row.wallet,'autoallocation',row.balance]));
  assert.equal(group.status,'documented');
  assert.equal(group.coverage.quantity,'source-observations');
  assert.deepEqual(quantities(result),{EUR:'61.13'});
  assert.equal(result.draft.accounts.length,1);
 }
 const mixed=take(blankModel(),ledgerFile('Gemischt.csv',[...funding,...fill,
  {...outgoing,refid:fill[0].refid,time:fill[0].time,balance:'39.86'}]));
 const held=mixed.bookingGroups.find(g=>g.members.some(row=>row.exclusion==='autoallocation'));
 assert.match(held.primary.reason,/ausgefilterte Spot-\/Earn-Beine/);
 assert.deepEqual(quantities(mixed),{EUR:'61.13',BTC:'0.06237'});
});

test('two valid simultaneous paths leave same-stream ordering and journal effects open',()=>{
 const path=[event('cycle-a',4,{amount:'5.2',balance:'5.2'}),event('cycle-a-return',4,{type:'withdrawal',amount:'-5.2',balance:'0'}),
  event('cycle-b',4,{amount:'9.3',balance:'9.3'}),event('cycle-b-return',4,{type:'withdrawal',amount:'-9.3',balance:'0'})];
 for(const rows of [path,[...path].reverse()]){
  const later=event('matches-intermediate-only',6,{amount:'1',balance:'6.2'});
  const result=take(blankModel(),ledgerFile('Reihenfolge.csv',[funding[1],...rows,later]));
  assert.deepEqual(quantities(result),{BTC:'0.06237'});
  for(const group of result.bookingGroups.filter(g=>g.members[0].asset==='EUR')){
   assert.equal(group.primary.code,group.time===later.time?'balance-gap':'ambiguous-order');
   assert.deepEqual(group.predecessors,[]);
   assert.deepEqual(group.dependentOn,[]);
   assert.deepEqual(group.anchors,[]);
  }
 }
});

test('a unique same-time path connects only its proved terminal balance to the next timestamp',()=>{
 const rows=[event('first-in-path',4,{amount:'2.3',balance:'2.3'}),event('last-in-path',4,{amount:'0.4',balance:'2.7'}),
  event('other-time',6,{amount:'1',balance:'3.7'})];
 const result=take(blankModel(),ledgerFile('Eindeutig.csv',[...rows].reverse()));
 const [first,second,third]=result.bookingGroups;
 assert.deepEqual([first,second,third].map(group=>group.members[0].balanceExact),['2.3','2.7','3.7']);
 assert.deepEqual(second.predecessors,[{id:first.id,streamId:first.members[0].streamId,linked:true}]);
 assert.deepEqual(third.predecessors,[{id:second.id,streamId:second.members[0].streamId,linked:true}]);
 assert.deepEqual(quantities(result),{EUR:'3.7'});
});

test('a primary source error holds its same-time successor while the same symbol in another wallet remains bookable',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 const established=planBookingFileSelection(model,[inspect(simultaneous)]);
 assert.equal(established.draft,model);
 assert.equal(established.count,0);
 for(const file of [simultaneous,reverseSimultaneous]){
  const result=take(model,file),[eth]=result.draft.positions;
  assert.deepEqual(quantities(result),{ETH:'0.71307'});
  assert.deepEqual(result.draft.bookings.map(b=>[b.type,b.quantityExact]).sort(),[['deliver_in','0.71324'],['fee','0.00017']]);
  assert.equal(result.draft.accounts.find(account=>account.id===eth.accountId).name,'Earn');
  const [root]=result.bookingGroups.filter(group=>group.members[0].role==='unsupported'&&group.members[0].asset==='EUR');
  const follower=result.bookingGroups.find(group=>group.members[0].balanceExact==='21.13');
  assert.equal(root.primary.code,'source-group');
  assert.deepEqual(follower.dependentOn,[root.id]);
  assert.equal(follower.primary,null);
  assert.deepEqual(follower.predecessors,[]);
  assert.ok(result.bookingGroups.every(group=>group.anchors.length===0));
  const prior=restore(result),reselected=take(prior,reverseSimultaneous);
  assert.equal(reselected.draft,prior);
  assert.equal(reselected.reports[0].duplicates,1);
  assert.deepEqual(reselected.findings.map(finding=>finding.id).sort(),result.findings.map(finding=>finding.id).sort());
 }
 assert.equal(JSON.stringify(model),before);
});

test('a reference with conflicting timestamps only connects other groups to the leg at each timestamp',()=>{
 const input=ledgerFile('Widersprüchliche Zeitpunkte.csv',[
  event('mistimed/cash',42,{type:'spend',amount:'-2.5',balance:'5.4'}),
  event('mistimed/receipt',43,{type:'receive',asset:'ETH',subclass:'crypto',feecurrency:'ETH',amount:'0.45',balance:'0.45'}),
  event('early-independent',42,{asset:'ETH',subclass:'crypto',feecurrency:'ETH',amount:'0.62',balance:'0.62'}),
  event('late-connected',43,{asset:'ETH',subclass:'crypto',feecurrency:'ETH',amount:'0.012',balance:'0.632'}),
 ]);
 const result=take(blankModel(),input);
 assert.deepEqual(quantities(result),{ETH:'0.62'});
 const invalid=result.bookingGroups.find(group=>group.members.length===2);
 assert.match(invalid.primary.reason,/verschiedene Zeitpunkte/);
 const dependent=result.bookingGroups.find(group=>group.members[0].balanceExact==='0.632');
 assert.deepEqual(dependent.dependentOn,[invalid.id]);
 assert.equal(dependent.primary,null);
});

test('a transitive trade chain keeps the debit, credit and third fee streams in the same component',()=>{
 const partial=take(blankModel(),linkedComponents);
 assert.deepEqual(quantities(partial),{BTC:'0.0903',ADA:'1.27'});
 const root=partial.bookingGroups.find(group=>group.members[0].role==='unsupported');
 const dependents=partial.bookingGroups.filter(group=>group.dependentOn.includes(root.id));
 assert.deepEqual(dependents.map(group=>group.members.map(row=>row.asset).sort().join('/')).sort(),['BTC','BTC/ETH/SOL','ETH/EUR']);
 assert.ok(dependents.every(group=>group.primary===null&&group.predecessors.every(link=>link.id!==root.id||!link.linked)));
 const prior=restore(partial),ready=take(prior,resolvedComponents);
 assert.deepEqual(quantities(ready),{EUR:'22.25',ETH:'0.41',SOL:'2.4',BTC:'0.0934973',ADA:'1.27'});
 assert.deepEqual(ready.findings,[]);
 assert.deepEqual(ready.draft.bookings.filter(b=>b.type==='fee').map(b=>[b.quantityExact,b.amountExactEUR]),[['0.0000027',null]]);
 assert.ok(ledgerQuantityAudit(ready.draft).ok);
 const restored=restore(ready),reselected=take(restored,resolvedComponents);
 assert.equal(reselected.draft,restored);
 assert.equal(reselected.reports[0].duplicates,6);
});

test('alternative exact paths block only the shared scope, and an inline fee links its own wallet',()=>{
 const ambiguous=take(blankModel(),ambiguousComponents);
 assert.deepEqual(quantities(ambiguous),{SOL:'0.425'});
 assert.deepEqual(ambiguous.bookingGroups.filter(group=>group.status==='blocked').map(group=>group.primary.code),Array(4).fill('ambiguous-order'));
 assert.ok(ambiguous.bookingGroups.every(group=>group.predecessors.length===0&&group.anchors.length===0));
 const inline=take(blankModel(),inlineFeeComponent);
 assert.deepEqual(quantities(inline),{BTC:'0.06'});
 const root=inline.bookingGroups.find(group=>group.members[0].asset==='EUR');
 const sameWallet=inline.bookingGroups.find(group=>group.members[0].balanceExact==='0.08');
 assert.match(root.primary.reason,/Drittgebühr ohne eigenen exakt abgleichbaren Saldobeleg/);
 assert.deepEqual(sameWallet.dependentOn,[root.id]);
 assert.equal(sameWallet.primary,null);
 assert.equal(inline.draft.bookings.some(b=>b.type==='fee'),false);
});

test('a late owned Ledger ID rejects its entire simultaneous component after restore, leaving the independent stream',()=>{
 const prior=event('owned',1,{amount:'1',balance:'1'});
 const model=restore(take(blankModel(),ledgerFile('Vorlauf.csv',[prior]))),before=JSON.stringify(model);
 const rows=[
  event('fresh',2,{amount:'2',balance:'3'}),
  event('reassigned',2,{txid:prior.txid,amount:'3',balance:'6'}),
  event('outside',2,{asset:'ETH',subclass:'crypto',feecurrency:'ETH',amount:'0.25',balance:'0.25'}),
 ];
 for(const order of [rows,[...rows].reverse()]){
  const result=take(model,ledgerFile('Kollision.csv',order));
  assert.deepEqual(quantities(result),{EUR:'1',ETH:'0.25'});
  assert.equal(result.count,1);
  assert.equal(result.draft.csvSourceState.links.length,2);
  assert.equal(result.draft.journalEntries.length,2);
  const dependent=result.bookingGroups.find(g=>g.members[0].amountExact==='2');
  assert.equal(dependent.status,'blocked');
  assert.equal(rootOf(result,dependent).primary.code,'source-conflict');
  assert.equal(JSON.stringify(model),before);
  assert.ok(ledgerQuantityAudit(restore(result)).ok);
 }
});

test('the qualified EUR/USD fee proof stays part of its group and is owned once after restore',()=>{
 const funded=take(blankModel(),fxFile(fxFunding));
 const first=take(restore(funded),fxFile());
 assert.equal(first.count,1);
 const [group]=first.bookingGroups;
 assert.equal(group.status,'ready');
 const proof=group.members.find(member=>member.asset==='FEE');
 assert.equal(proof.exclusion,null);
 assert.equal(proof.amountExact,'-0.025');
 assert.equal(first.draft.journalEntries.at(-1).krakenFiatExchange.feeId,proof.identity);
 const saved=restore(first),again=take(saved,fxFile());
 assert.equal(again.count,0);
 assert.equal(again.bookingGroups[0].status,'existing');
 assert.deepEqual(again.draft,saved);
});
