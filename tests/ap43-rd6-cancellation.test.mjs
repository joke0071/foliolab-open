import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {inspectClassicCancellations} from '../tools/flatex-rd6-cancellation-probe.mjs';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {blankModel} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {buyText,cancellationFixture,instrument,originalCash,originalDepot,pickerCancellationFixture,reversalCash,reversalDepot,statement}
 from './ap43-rd6-cancellation-fixture.mjs';

function check(f=cancellationFixture(),extra=[]){
 const inputs=[...f.inputs,...extra],manifestBefore=structuredClone(f.manifest);
 const first=inspectClassicCancellations(inputs,f.manifest);
 assert.deepEqual(inspectClassicCancellations([...inputs].reverse(),f.manifest),first);
 assert.deepEqual(inspectClassicCancellations([...inputs,...inputs],f.manifest),first);
 assert.deepEqual(f.manifest,manifestBefore);
 assert.equal(first.ready,false);
 assert.equal(first.writeEnabled,false);
 return first;
}
const caseFor=(rows,extra)=>check(cancellationFixture(rows),extra).cases[0];

test('independently linked records prove exact opposite booked shares and cash on their own dates',()=>{
 const report=check();
 const [result]=report.cases;
 assert.deepEqual(report.summary,{
  cancellationSourceRecords:2,cancellationRecordsOutsideVerifiedCases:0,chargeCancellationSourceRecords:0,verified:1,held:0,
 });
 assert.equal(result.status,'verified-opposite-effects');
 assert.deepEqual(result.records,{
  depotOriginal:{bookingDate:'2003-09-11',valueDate:'2003-09-12',quantityDeltaExact:'1.875000000000000001'},
  cashOriginal:{bookingDate:'2003-09-12',valueDate:'2003-09-15',cashDeltaEURExact:'-45.125'},
  depotReversal:{bookingDate:'2003-09-17',valueDate:'2003-09-18',quantityDeltaExact:'-1.875000000000000001'},
  cashReversal:{bookingDate:'2003-09-18',valueDate:'2003-09-22',cashDeltaEURExact:'45.125'},
 });
 assert.deepEqual(result.historyReview,{
  sameDayInEitherStream:false,possibleLaterSale:false,possibleLaterAcquisition:false,possibleLaterSameSideExecution:false,otherInstrumentActivity:false,
  fifo:null,costBasis:null,valuation:null,feeReversal:null,taxReversal:null,
 });
});

test('sale cancellation points back to the sale without creating a new acquisition or cost basis',()=>{
 const sellText=buyText.replace('Kauf','Verkauf');
 const report=caseFor({
  depot:[
   {...originalDepot,5:reversalDepot[5],7:sellText},{...reversalDepot,5:originalDepot[5],7:'Storno '+sellText},
   {...originalDepot,1:'24.09.2003',2:'25.09.2003',7:buyText.replace('041','049'),8:'LATER-ACQUISITION'},
  ],
  cash:[{...originalCash,4:sellText,6:reversalCash[6]},{...reversalCash,4:'Storno '+sellText,6:originalCash[6]}],
 });
 assert.equal(report.status,'verified-opposite-effects');
 assert.equal(report.records.depotReversal.quantityDeltaExact,'1.875000000000000001');
 assert.equal(report.historyReview.possibleLaterAcquisition,true);
 assert.equal(report.historyReview.possibleLaterSameSideExecution,false);
 assert.equal(report.historyReview.costBasis,null);
});

test('amount and timing matches alone remain unverified, including with an incorrect asserted link',()=>{
 const f=cancellationFixture();
 const observed=inspectClassicCancellations(f.inputs,{version:1,links:[]});
 assert.equal(observed.summary.cancellationSourceRecords,2);
 assert.equal(observed.summary.cancellationRecordsOutsideVerifiedCases,2);
 assert.equal(observed.summary.verified,0);
 assert.equal(caseFor({cash:[originalCash,{...reversalCash,4:reversalCash[4].replace('830000041','830000042')}]}).reason,
  'execution-link-contradicted-by-source');
 assert.equal(caseFor({cash:[originalCash,{...reversalCash,4:reversalCash[4]+' ORDER Kauf '+instrument+' 830000099'}]}).reason,
  'execution-link-contradicted-by-source');
 assert.equal(caseFor({cash:[originalCash,{...reversalCash,9:'OTHER-CASH'}]}).reason,'source-scope-mismatch');
 assert.equal(caseFor({cash:[originalCash,{...reversalCash,7:'USD'}]}).reason,'instrument-unit-or-currency');
 assert.equal(caseFor({cash:[originalCash,{...reversalCash,6:originalCash[6]}]}).reason,'movement-direction');
});

test('a positive EUR credit with a buy reference proves neither a purchase debit nor a reversal',()=>{
 const credit={...originalCash,4:buyText.replace('ORDER ',''),5:'SYN-CREDIT',6:'45,125'};
 const negative={...reversalCash,6:'-45,125'};
 assert.equal(caseFor({cash:[credit,negative]}).reason,'execution-link-contradicted-by-source');
 assert.equal(caseFor({cash:[originalCash,credit]}).reason,'execution-link-contradicted-by-source');
 assert.equal(caseFor({cash:[originalCash,reversalCash,credit]}).reason,'additional-fill-or-settlement');
 const opposite=caseFor({cash:[{...originalCash,6:'45,125'},negative]});
 assert.equal(opposite.reason,'movement-direction');
 // Even a perfect cash reversal cannot explain a difference from quantity × price.
 const result=caseFor({cash:[{...originalCash,6:'-47'},{...reversalCash,6:'47'}]});
 assert.equal(result.status,'verified-opposite-effects');
 assert.equal(result.historyReview.feeReversal,null);
 assert.equal(result.historyReview.taxReversal,null);
 assert.equal(result.historyReview.costBasis,null);
});

test('missing bank references and conflicting instrument fields prevent verification',()=>{
 for(const change of [{8:''},{3:'ZZ01CANCEL02'}])
  assert.equal(caseFor({depot:[originalDepot,{...reversalDepot,...change}]}).reason,'source-evidence-conflict-or-unknown');
});

test('quantity, cash, and chronology each have to hold independently',()=>{
 for(const update of [{5:'-1,875'},{5:'-0,625'}])
  assert.equal(caseFor({depot:[originalDepot,{...reversalDepot,...update}]}).reason,'partial-or-non-opposite-effect');
 assert.equal(caseFor({cash:[originalCash,{...reversalCash,6:'45,124999999999999999'}]}).reason,'partial-or-non-opposite-effect');
 for(const update of [{0:'11.09.2003'},{1:'14.09.2003'}])
  assert.equal(caseFor({cash:[originalCash,{...reversalCash,...update}]}).reason,'reversal-precedes-original');
 const sameDay=caseFor({cash:[originalCash,{...reversalCash,1:originalCash[1]}]});
 assert.equal(sameDay.status,'verified-opposite-effects');
 assert.equal(sameDay.historyReview.sameDayInEitherStream,true);
});

test('separate fills, competing cancellations and replacement executions remain open',()=>{
 assert.equal(caseFor({depot:[originalDepot,reversalDepot,{...originalDepot,8:'SECOND-FILL'}]}).reason,'additional-fill-or-settlement');
 assert.equal(caseFor({cash:[originalCash,reversalCash,{...reversalCash,5:'SECOND-CANCELLATION'}]}).reason,'competing-cancellation');
 assert.equal(caseFor({depot:[originalDepot,reversalDepot,{...originalDepot,1:'19.09.2003',8:'SAME-ORDER-REPLACEMENT'}]}).reason,
  'possible-correction-or-replacement');
 const otherBuy={...originalDepot,1:'19.09.2003',2:'19.09.2003',7:buyText.replace('041','044'),8:'POSSIBLE-REPLACEMENT'};
 const sale={...otherBuy,7:'ORDER Verkauf '+instrument+' 830000045',5:'-1',8:'LATER-SALE'};
 const lot={...otherBuy,7:'Thesaurierung '+instrument,8:'LATER-LOT'};
 const report=caseFor({depot:[originalDepot,reversalDepot,otherBuy,sale,lot]});
 assert.equal(report.status,'verified-opposite-effects');
 assert.deepEqual(report.historyReview,{
  sameDayInEitherStream:false,possibleLaterSale:true,possibleLaterAcquisition:true,possibleLaterSameSideExecution:true,otherInstrumentActivity:true,
  fifo:null,costBasis:null,valuation:null,feeReversal:null,taxReversal:null,
 });
});

test('fee or tax rows do not qualify as settlement reversals even with an exact same amount',()=>{
 for(const label of ['Gebühr','KESt']){
  const charge={...reversalCash,4:'Storno '+label+' '+buyText,5:'CHARGE-REVERSAL'};
  const claimed=caseFor({cash:[originalCash,charge]});
  assert.equal(claimed.reason,'fee-or-tax-role');
  const separate=check(cancellationFixture({cash:[originalCash,reversalCash,charge]}));
  assert.equal(separate.summary.chargeCancellationSourceRecords,1);
  assert.equal(separate.cases[0].reason,'additional-fee-or-tax-record');
  const unlinked=check(cancellationFixture({cash:[originalCash,reversalCash,{...charge,4:'Storno '+label}]}));
  assert.equal(unlinked.summary.chargeCancellationSourceRecords,1);
  assert.equal(unlinked.summary.cancellationRecordsOutsideVerifiedCases,1);
  assert.equal(unlinked.cases[0].historyReview.taxReversal,null);
  assert.equal(unlinked.cases[0].historyReview.feeReversal,null);
 }
});

test('stable overlapping exports share a source record while in-file repetition, changed bytes and shared claims hold',()=>{
 const overlap=statement('depot',[{...reversalDepot,0:'cycle-2'},{...originalDepot,0:'cycle-2'}]).buffer;
 assert.deepEqual(check(cancellationFixture(),[overlap]),check());
 assert.equal(caseFor({cash:[originalCash,reversalCash,reversalCash]}).reason,'repeated-record-in-statement');
 const conflict=statement('account',[{...reversalCash,6:'45,124'}]).buffer;
 assert.equal(caseFor({},[conflict]).reason,'source-evidence-conflict-or-unknown');
 const f=cancellationFixture();
 f.manifest.links.push({...f.manifest.links[0],caseId:'second-claim'});
 assert.deepEqual(check(f).cases.map(c=>c.reason),['linked-record-reused','linked-record-reused']);
 f.manifest.links.pop();
 f.manifest.links[0].cashReversal.sha256='0'.repeat(64);
 assert.equal(check(f).cases[0].reason,'linked-record-missing');
 assert.throws(()=>inspectClassicCancellations(f.inputs,{version:1,links:[{caseId:'bad'}]}),/four record locators/);
});

test('the regular picker planner holds the same synthetic input in every selection order',()=>{
 const fixture=pickerCancellationFixture();
 assert.equal(check(fixture).summary.verified,1);
 const {files}=fixture;
 const inputs=files.map(({name,buffer})=>inspectCSVBytes(buffer,{name}));
 const model=blankModel(),before=JSON.stringify(model);
 for(const documents of [inputs,[...inputs].reverse(),[...inputs,...inputs]]){
  const result=planBookingFileSelection(model,documents,{accounts:{},transfers:{}});
  assert.equal(result.count,0);
  assert.equal(result.draft,model);
  assert.match(result.reports[0].blocked,/gesonderten Abgleich/);
  assert.equal(JSON.stringify(model),before);
 }
});

test('CLI reads pinned bytes and writes just the JSON report to stdout',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'flatex-rd6-cancellation-'));
 try{
  const {files,manifest}=cancellationFixture();
  const paths=files.map(file=>join(temp,file.name));
  const linkPath=join(temp,'links.json');
  const linkBytes=JSON.stringify(manifest);
  await Promise.all([writeFile(linkPath,linkBytes),...files.map((file,i)=>writeFile(paths[i],file.buffer))]);
  const command=fileURLToPath(new URL('../tools/flatex-rd6-cancellation-probe.mjs',import.meta.url));
  const run=paths=>spawnSync(process.execPath,[command,'--links',linkPath,'--',...paths],{encoding:'utf8'});
  const normal=run(paths);
  assert.equal(normal.status,0,normal.stderr);
  assert.deepEqual(JSON.parse(normal.stdout),check());
  assert.equal(run([...paths].reverse()).stdout,normal.stdout);
  assert.equal(run([...paths,...paths]).stdout,normal.stdout);
  assert.equal((await readFile(linkPath)).toString(),linkBytes);
  assert.deepEqual(await Promise.all(paths.map(path=>readFile(path))),files.map(file=>file.buffer));
  assert.deepEqual((await readdir(temp)).sort(),['account.csv','depot.csv','links.json']);
 }finally{await rm(temp,{recursive:true,force:true});}
});
