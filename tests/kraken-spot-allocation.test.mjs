import test from 'node:test';
import assert from 'node:assert/strict';
import {krakenExportBalances} from '../src/kraken-group-review.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {ledgerQuantityAudit} from '../src/transactions.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {mixedFile} from './kraken-mixed-allocation-fixture.mjs';

import {spot,events} from './kraken-spot-allocation-fixture.mjs';
import {recordImportBatch,previewImportBatchUndo} from '../src/import-batch-undo.js';
function plan(model,...parts){
 return planBookingFileSelection(model,parts.map((rows,i)=>{
  const {name,buffer}=mixedFile(rows,'synthetic-'+i+'.csv');
  return inspectCSVBytes(buffer,{name});
 }),{accounts:{},transfers:{}});
}
const restore=m=>safeImport(JSON.parse(backup(m)));
test('a uniquely funded Spot to Earn sweep stays an internal principal, including simultaneous legs',()=>{
 for(const rows of [events(),events('ATOM','2003-01-02 01:02:04')]){
  for(const selection of [[rows],[rows.toReversed()],[[rows[2]],[rows[1],rows[0]]]]){
   const p=plan(blankModel(),...selection);
   assert.equal(p.count,2,JSON.stringify(p.findings));
   const m=restore(p.draft),fund=m.bookings.find(b=>b.type==='deliver_in'),move=m.bookings.find(b=>b.type==='transfer');
   assert.equal(fund.type,'deliver_in');assert.equal(move.type,'transfer');
   assert.equal(fund.positionId,move.positionId);assert.equal(move.external,false);
   assert.equal(move.quantityExact,'7.125');assert.equal(move.amountExactEUR,null);
   assert.equal(m.positions.find(x=>x.id===move.positionId).quantityExact,'0');
   assert.equal(m.positions.find(x=>x.id===move.targetPositionId).quantityExact,'7.125');
   assert.equal(m.csvSourceState.links.filter(l=>l.bookingId===move.id).length,2);
   assert.ok(ledgerQuantityAudit(m).ok);
   assert.deepEqual(portfolioExternalFlows(m),portfolioExternalFlows(plan(blankModel(),[rows[0]]).draft));
   const repeat=plan(m,rows,rows.toReversed());
   assert.equal(repeat.count,0);assert.deepEqual(repeat.findings,[]);
  }
 }
});

test('only the proved Earn target funds its subsequent reward and exchange, never an implicit opening',()=>{
 const legs=events(),earnRow=legs[2];
 const reward={...earnRow,time:'2003-01-03 01:00:00',refid:'SYN-R',txid:'SYN-R1',subtype:'reward',amount:'0.5',fee:'0.125',feecurrency:'DOT',balance:'7.5'};
 const sell={...earnRow,time:'2003-01-04 01:00:00',refid:'SYN-S',txid:'SYN-S1',subtype:'',type:'spend',amount:'-7.5',balance:'0'};
 const buy={...sell,txid:'SYN-S2',wallet:spot,type:'receive',asset:'LINK',amount:'4',fee:'0.25',feecurrency:'LINK',balance:'3.75'};
 const out={...buy,txid:'SYN-W1',refid:'SYN-W',time:'2003-01-05 01:00:00',type:'withdrawal',amount:'-3.5',balance:'0'};
 const source=[...legs,reward,sell,buy,out];
 const all=plan(blankModel(),source.toReversed());
 assert.deepEqual(all.findings,[]);
 const m=restore(all.draft);
 assert.ok(m.positions.length===3&&m.positions.every(p=>p.quantityExact==='0'));
 assert.equal(m.bookings.filter(b=>b.type==='reward').length,1);
 assert.equal(m.bookings.filter(b=>b.type==='transfer').length,1);
 assert.ok(ledgerQuantityAudit(m).ok);
 assert.equal(plan(m,source).count,0);
 const saved=restore(plan(blankModel(),legs).draft);
 assert.equal(plan(saved,[reward]).count,1);
 const changed=structuredClone(saved);
 changed.bookings.find(b=>b.type==='transfer').notes='manual';
 assert.equal(plan(changed,[reward]).count,0);
 assert.equal(plan(saved,[{...reward,balance:'7.51'}]).count,0);
 assert.equal(plan(saved,[{...reward,time:'2002-01-01 01:00:00'}]).count,0);
});

test('no assumed principal for conflicting, partial, wrong-scope, unowned or nonzero-fee pairs',()=>{
 const [fund,out,into]=events('ATOM','2003-01-02 03:00:00');
 const original=restore(plan(blankModel(),[fund]).draft),before=backup(original);
 for(const rows of [[out],[into],[out,{...into,fee:''}],[out,{...into,fee:'0.1'}],
  [out,{...into,asset:'DOT'}],[out,{...into,txid:out.txid}],[out,{...into,wallet:'earn / other'}],
  [out,{...into,time:fund.time}],[out,{...into,refid:'SYN-OTHER'}],
  [out,{...into,balance:'8'}],[out,{...into,amount:'7'}],[out,{...into,subtype:'migration'}],
  [out,into,{...into,txid:'SYN-EXTRA'}],[out,into,{...into,balance:'8'}]]){
  const p=plan(original,rows);
  assert.equal(p.count,0);assert.equal(backup(original),before);
 }
 assert.equal(plan(blankModel(),[out,into]).count,0);
 const changed=structuredClone(original);
 changed.bookings[0].notes='manual';
 assert.equal(plan(changed,[out,into]).count,0);
 const saved=restore(plan(original,[out,into]).draft);
 assert.equal(saved.bookings.length,2);
 const stolen=plan(saved,[{...out,refid:'SYN-REUSED',type:'deposit',subtype:'',amount:'1',balance:'1'}]);
 assert.equal(stolen.count,0);assert.ok(stolen.findings.length);
});

test('undo after restore removes both assignment legs and keeps the independent spot deposit',()=>{
 const [fund,...pair]=events();
 const initial=blankModel(),saved=recordImportBatch(initial,plan(initial,[fund]).draft,{id:'synthetic-deposit',createdAt:1});
 const after=recordImportBatch(saved,plan(saved,pair).draft,{id:'synthetic-earn',createdAt:2});
 const restored=restore(after);
 const undo=previewImportBatchUndo(restored,'synthetic-earn').draft;
 assert.equal(undo.bookings.length,1);assert.equal(undo.csvSourceState.links.length,1);
 assert.equal(undo.positions[0].quantityExact,'7.125');
 assert.equal(plan(undo,pair).count,1);
 assert.ok(ledgerQuantityAudit(undo).ok);
});

test('an unprojected Spot/Earn debit remains explicitly unresolved in the balance review',()=>{
 const [deposit,debit]=events();
 const p=plan(blankModel(),[deposit,debit]);
 assert.equal(p.count,1);
 const [line]=krakenExportBalances(p.bookingGroups,new Map(p.draft.positions.map(a=>[a.id,a])));
 assert.equal(line.unresolved,true);
 assert.equal(line.journal,'7.125');
});
