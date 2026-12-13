import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {inspectFlatexNetPairs} from '../src/flatex-net-settlement.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {inspectClassicRoleCandidates} from '../tools/flatex-rd6-role-lab.mjs';
import {isin,order,rd6Baseline,rd6Cases,rd6Documents,rd6HoldReasons} from './ap43-rd6-flatex-fixture.mjs';
import {nativeFlatexCSV,nativeFlatex13CSV} from './flatex-native-fixture.mjs';
import {cancellationFixture} from './ap43-rd6-cancellation-fixture.mjs';
import {threeFixture} from './flatex-three-fill-fixture.mjs';

const inspect=inputs=>rd6Documents(inputs).map(file=>file.document);
const documents=name=>inspect(rd6Cases[name]);
const review=name=>inspectClassicRoleCandidates(documents(name));
const date='05.04.2003',valueDate='07.04.2003';
const nativeOrder=`ORDER Kauf ${isin} ${order}`;
const creditDescription=`Kauf ${isin} ${order}`;
const inputsFor=(options={})=>[
 {name:'Synthetic-depot.csv',buffer:Buffer.from(nativeFlatexCSV('depot',[
  {1:date,2:valueDate,3:isin,5:'0,375',7:nativeOrder,8:'EXEC-TEST',9:'8',...options.depot},
  ...(options.extraDepot??[]),
 ]))},
 {name:'Synthetic-cash.csv',buffer:Buffer.from(nativeFlatexCSV('account',[
  {0:date,1:valueDate,4:nativeOrder,5:'DEBIT-TEST',6:'-3,125000000000000001',...options.debit},
  {0:'06.04.2003',1:valueDate,4:creditDescription,5:'CREDIT-TEST',6:'3,125000000000000001',...options.credit},
  ...(options.extraCash??[]),
 ]))},
];
const fixture=options=>inspect(inputsFor(options));

test('review credit stays blocked after diagnosis even for matching cents or an unexplained surcharge',()=>{
 for(const amount of ['1,52','1,75']){
  const files=rd6Documents(inputsFor({depot:{5:'0,4',9:'3,81'},debit:{6:'-'+amount},credit:{6:amount}}));
  const docs=files.map(file=>file.document);
  const [group]=inspectClassicRoleCandidates(docs).groups;
  assert.equal(group.roles[2].source.kind,'order-credit-review');
  assert.deepEqual([group.feeExact,group.taxExact,group.costBasisExact],[null,null,null]);
  assert.equal(inspectFlatexNetPairs(docs).pairs.length,0);
  const model=rd6Baseline(),before=JSON.stringify(model);
  const plan=planBookingFileSelection(model,files,{});
  assert.equal(plan.reports[0].blocked,rd6HoldReasons.funding);
  assert.equal(plan.count,0);
  assert.equal(plan.draft,model);
  assert.equal(JSON.stringify(model),before);
 }
});

test('neither a standalone credit nor a structured four-leg cancellation yields a triad',()=>{
 const creditOnly=inspect([{name:'credit.csv',buffer:Buffer.from(nativeFlatexCSV('account',[
  {0:date,1:valueDate,4:creditDescription,5:'ONLY-CREDIT',6:'3'},
 ]))}]);
 for(const docs of [creditOnly,inspect(cancellationFixture().files)]){
  const [group]=inspectClassicRoleCandidates(docs).groups;
  assert.deepEqual([group.status,group.roles,group.existingNetPairVersion],['held',undefined,null]);
 }
});

test('one Classic triad emits one FIFO input and two distinct exact cash roles, without basis, costs or capital-flow claims',()=>{
 const docs=fixture();
 const before=JSON.stringify(docs);
 const plan=inspectClassicRoleCandidates(docs);
 assert.deepEqual([plan.ready,plan.writeEnabled],[false,false]);
 assert.deepEqual(plan.summary,{
  orders:1,triadCandidates:1,existingPairs:0,existingMultifills:0,heldOrders:0,nonOrderRows:0,
  executions:1,settlements:1,collections:1,collectionRowsWithQuantityEffect:0,roleSourceCollisions:0,
 });
 const [group]=plan.groups;
 assert.deepEqual([group.status,group.orderReference,group.isin,group.currency,group.coverage],
  ['candidate',order,isin,'EUR','unproven']);
 assert.deepEqual([group.grossExact,group.unexplainedDebitDifferenceExact,group.feeExact,group.taxExact,group.costBasisExact],
  ['3','0.125000000000000001',null,null,null]);
 assert.deepEqual(group.roles.map(r=>[r.role,r.source.externalId,r.quantityDeltaExact,r.cashDeltaExact,r.fifoInput]),[
  ['execution','EXEC-TEST','0.375','0',true],
  ['settlement','DEBIT-TEST','0','-3.125000000000000001',false],
  ['collection','CREDIT-TEST','0','3.125000000000000001',false],
 ]);
 const [execution,settlement,collection]=group.roles;
 assert.notEqual(execution.source.sourceId,settlement.source.sourceId);
 assert.equal(settlement.source.sourceId,collection.source.sourceId);
 assert.equal(collection.capitalFlowRole,null);
 assert.deepEqual([settlement.source.bookingDate,settlement.source.valueDate,collection.source.bookingDate,collection.source.valueDate],
  ['2003-04-05','2003-04-07','2003-04-06','2003-04-07']);
 assert.equal(JSON.stringify(docs),before);
});

test('a later value date preserves both dates and cannot cover an earlier debit',()=>{
 const [group]=inspectClassicRoleCandidates(fixture({credit:{0:date,1:'08.04.2003'}})).groups;
 assert.equal(group.status,'candidate');
 assert.equal(group.coverage,'later-value-date');
 assert.deepEqual(group.roles.slice(1).map(r=>[r.source.bookingDate,r.source.valueDate]),
  [['2003-04-05','2003-04-07'],['2003-04-05','2003-04-08']]);
 assert.equal(review('lateFunding').groups[0].coverage,'later-value-date');
});

test('commercial EUR cent rounding qualifies only an exact match and leaves the raw difference unresolved',()=>{
 const amounts=(rate,amount,extraDepot=[])=>fixture({
  depot:{5:'1',9:rate},debit:{6:'-'+amount},credit:{6:amount},extraDepot,
 });
 const [rounded]=inspectClassicRoleCandidates(fixture({depot:{5:'0,4',9:'3,81'},debit:{6:'-1,52'},credit:{6:'1,52'}})).groups;
 assert.equal(rounded.status,'candidate');
 assert.deepEqual([rounded.grossExact,rounded.grossRoundedCentExact,rounded.unexplainedDebitDifferenceExact],
  ['1.524','1.52','-0.004']);
 assert.deepEqual([rounded.feeExact,rounded.taxExact,rounded.costBasisExact,rounded.coverage,rounded.roles[2].capitalFlowRole],
  [null,null,null,'unproven',null]);
 assert.deepEqual(rounded.roles.map(r=>[r.quantityDeltaExact,r.cashDeltaExact]),[['0.4','0'],['0','-1.52'],['0','1.52']]);

 const [justBelowHalf]=inspectClassicRoleCandidates(amounts('1,524999999999999999','1,52')).groups;
 assert.equal(justBelowHalf.status,'candidate');
 assert.equal(justBelowHalf.unexplainedDebitDifferenceExact,'-0.004999999999999999');
 const [half]=inspectClassicRoleCandidates(amounts('1,525','1,53')).groups;
 assert.deepEqual([half.status,half.grossRoundedCentExact,half.unexplainedDebitDifferenceExact],['candidate','1.53','0.005']);
 for(const [rate,amount] of [['1,525','1,52'],['1,524','1,51'],['1,524','1,521']]){
  const [group]=inspectClassicRoleCandidates(amounts(rate,amount)).groups;
  assert.deepEqual([group.status,group.reason,group.roles],['held','exact-amount-relation',undefined]);
 }
 const additionalFill={1:date,2:valueDate,3:isin,5:'0,1',7:nativeOrder,8:'SECOND-FILL-TEST',9:'1'};
 const [multi]=inspectClassicRoleCandidates(amounts('1,424','1,52',[additionalFill])).groups;
 assert.deepEqual([multi.status,multi.reason,multi.roles],['held','outside-triad',undefined]);
});

test('pair and multifill comparisons exactly reuse the existing native matcher',()=>{
 for(const [docs,version,status] of [
  [documents('pair'),1,'existing-pair'],[documents('fills'),2,'existing-multifill'],[threeFixture().documents,3,'existing-multifill'],
 ]){
  const plan=inspectClassicRoleCandidates(docs),baseline=inspectFlatexNetPairs(docs);
  const [group]=plan.groups;
  assert.equal(group.status,status);
  assert.equal(group.existingNetPairVersion,version);
  assert.equal(group.orderReference,baseline.pairs[0].orderReference);
  assert.equal(group.roles,undefined);
  const [legacy]=baseline.pairs;
  const nativeRows=[...(legacy.executions??[legacy.depot]),legacy.account];
  assert.deepEqual(group.rows.map(({sourceId,externalId})=>[sourceId,externalId]).sort(),
   nativeRows.map(({sourceId,externalId})=>[sourceId,externalId]).sort());
  assert.equal(group.rows.filter(row=>row.sourceType==='depot').length,version);
  assert.equal(plan.summary.executions,0);
 }
 assert.equal(review('fundedFills').groups[0].reason,'outside-triad');
});

test('foreign order, foreign instrument, additional movement and cancellation cannot close a triad',()=>{
 const foreignOrder=review('foreignOrder');
 assert.deepEqual(foreignOrder.groups.map(group=>group.status),['existing-pair','held']);
 assert.equal(foreignOrder.summary.triadCandidates,0);
 for(const name of ['foreignIsin','fundedCancellation']){
  const [group]=review(name).groups;
  assert.equal(group.status,'held');
  assert.equal(group.roles,undefined);
 }
 const extraCash={0:date,1:valueDate,4:creditDescription,5:'ANOTHER-TEST',6:'3,125000000000000001'};
 const [extra]=inspectClassicRoleCandidates(fixture({extraCash:[extraCash]})).groups;
 assert.equal(extra.reason,'outside-triad');
});

test('account, direction, exactness, date bounds and unambiguous native references are required independently',()=>{
 for(const [options,reason] of [
  [{credit:{9:'SYN-OTHER-CASH'}},'different-cash-account'],
  [{credit:{5:''}},'source-evidence'],
  [{credit:{9:''}},'source-evidence'],
  [{credit:{7:'USD'}},'currency-or-unit'],
  [{depot:{6:'%'}},'currency-or-unit'],
  [{depot:{5:'-0,375'}},'cash-or-execution-direction'],
  [{credit:{6:'-3,125000000000000001'}},'cash-or-execution-direction'],
  [{credit:{4:nativeOrder}},'cash-or-execution-direction'],
  [{credit:{6:'3,125'}},'exact-amount-relation'],
  [{credit:{6:'2'},debit:{6:'-2'}},'exact-amount-relation'],
  [{depot:{5:'0,000000000000000001',9:'0,5'}},'exact-amount-relation'],
  [{credit:{0:'13.04.2003'}},'order-date-window'],
  [{credit:{1:'15.04.2003'}},'order-date-window'],
  [{debit:{4:`${nativeOrder} Ausführung ${nativeOrder}`}},'order-or-instrument'],
 ]){
  const plan=inspectClassicRoleCandidates(fixture(options));
  assert.deepEqual(plan.groups.map(group=>group.reason),[reason]);
  assert.equal(plan.summary.triadCandidates,0);
 }
 const edge=inspectClassicRoleCandidates(fixture({credit:{0:'12.04.2003',1:'14.04.2003'}}));
 assert.equal(edge.summary.triadCandidates,1);
});

test('exact overlaps retain provenance once while changed source payloads hold across files and input order',()=>{
 const [depot,account]=fixture();
 const [,duplicate]=fixture();
 const [,changed]=fixture({credit:{6:'3,125'}});
 for(const docs of [[depot,account,duplicate],[duplicate,account,depot]]){
  const plan=inspectClassicRoleCandidates(docs);
  assert.equal(plan.summary.triadCandidates,1);
  assert.deepEqual(plan.groups[0].roles.map(role=>role.source.occurrences.length),[1,2,2]);
 }
 for(const docs of [[depot,account,changed],[changed,account,depot]]){
  const plan=inspectClassicRoleCandidates(docs);
  assert.equal(plan.summary.triadCandidates,0);
  assert.equal(plan.groups[0].status,'held');
 }
});

test('the lab leaves the product hold and separate cash tax and accrual evidence outside the role output',()=>{
 const files=rd6Documents(rd6Cases.funding),model=rd6Baseline();
 const plan=planBookingFileSelection(model,files,{});
 assert.equal(plan.draft,model);
 assert.equal(plan.count,0);
 assert.equal(plan.reports[0].blocked,rd6HoldReasons.funding);
 const inspected=inspectClassicRoleCandidates(fixture({
  extraDepot:[{1:date,2:valueDate,3:isin,5:'-0,25',7:`Thesaurierung ${isin}`,8:'LOT-TEST',9:''}],
  extraCash:[{0:date,1:valueDate,4:`KESt ${isin}`,5:'TAX-TEST',6:'-0,5'}],
 }));
 assert.equal(inspected.summary.triadCandidates,1);
 assert.equal(inspected.summary.nonOrderRows,2);
 const [group]=inspected.groups.filter(item=>item.status==='candidate');
 assert.equal(group.roles.length,3);
 assert.equal(group.taxExact,null);
 const [newDialect]=inspect([{name:'Other.csv',buffer:Buffer.from(nativeFlatex13CSV())}]);
 assert.throws(()=>inspectClassicRoleCandidates([newDialect]),/Classic/);
});

test('the CLI reads synthetic originals and defaults to aggregate counts without identifiers',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'flatex-role-lab-'));
 try{
  const paths=await Promise.all(rd6Cases.funding.map(async file=>{
   const path=join(dir,file.name);
   await writeFile(path,file.buffer);
   return path;
  }));
  const cli=fileURLToPath(new URL('../tools/flatex-rd6-role-lab.mjs',import.meta.url));
  const run=options=>execFileSync(process.execPath,[cli,...options,'--',...paths],{encoding:'utf8'});
  const summary=run([]);
  assert.equal(JSON.parse(summary).summary.triadCandidates,1);
  for(const privatePart of [order,isin,paths[0],'C-FUNDING'])assert.ok(!summary.includes(privatePart));
  assert.equal(JSON.parse(run(['--details'])).groups[0].roles[2].source.externalId,'C-FUNDING');
  assert.deepEqual(await Promise.all(paths.map(path=>readFile(path))),rd6Cases.funding.map(file=>file.buffer));
 }finally{await rm(dir,{recursive:true,force:true});}
});
