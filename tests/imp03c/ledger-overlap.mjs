import assert from 'node:assert/strict';
import {blankModel,backup} from '../../src/model.js';
import {replayJournalQuantities} from '../../src/transactions.js';
import {ledger} from '../p0-multi-csv-fixture.mjs';
import {rd6Documents} from '../ap43-rd6-flatex-fixture.mjs';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {r,restore,summary} from './ledger-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const file=(name,...rows)=>ledger(name+'.csv',rows);
function plan(model,...files){
 const before=backup(model);
 const p=planBookingFileSelection(model,rd6Documents(files),{});
 assert.equal(backup(model),before,'Preview changed its input');
 return p;
}
function lots(m){
 const replay=replayJournalQuantities(m,{includeCosts:true});
 assert.equal(replay.ok,true);
 return [...replay.costs.values()].flatMap(c=>c.lots);
}
function state(m){
 return {
  balances:m.positions.map(p=>p.quantityExact),
  bookings:m.bookings.map(b=>[b.type,b.quantityExact]),
  journal:m.journalEntries.map(e=>e.type),
  fifo:lots(m).map(l=>[l.quantityExact,l.costBasisExact])
 };
}
const empty={balances:[],bookings:[],journal:[],fifo:[]};
const one={balances:['3'],bookings:[['deliver_in','3']],journal:['deliver_in'],fifo:[['3',null]]};
function protectedBalance(p,{mustKeep=false,conflict=false}={}){
 const saved=restore(p.draft),actual=state(saved);
 // A collision can be held for review or represented by one proven receipt.
 // A previously posted receipt must survive. No leg may fund OUT 4.
 const expected=conflict||(!mustKeep&&!actual.bookings.length)?empty:one;
 assert.deepEqual(actual,expected,JSON.stringify(summary(p)));
 assert.ok(!saved.bookings.some(b=>b.type==='deliver_out'));
 assert.ok(saved.bookings.length<=1);
 assert.ok(!saved.positions.some(q=>q.quantityExact==='2'));
 assert.deepEqual(state(p.draft),actual);
 if(expected===empty)assert.ok(p.findings.length,'No silent loss of conflicting evidence');
 return saved;
}
function opening(asset){
 return {...r(asset,'IN',1,'3','A'),'Operation Hash':'a'.repeat(64)};
}
for(const asset of ['BTC','ETH','ADA','MATIC']){
 const a=opening(asset),out=r(asset,'OUT',3,'4','A');
 const original=file('A',a,out),credit=file('A',a),debit=file('C',out);
 const ticker={'Currency Ticker':asset.toLowerCase()},hash={'Operation Hash':'A'.repeat(64)};
 const variants={identical:{},'ticker case':ticker,'hash case':hash,both:{...hash,...ticker}};
 for(const [variant,change] of Object.entries(variants)){
  const b={...a,...change},second=file('B',b);
  const title='L6 | '+asset+' / '+variant+' / ';
  const name=variant.endsWith(' case')
   ?'L6 | Overlap changing only '+variant+' cannot fund '+asset+' OUT 4 from one IN 3'
   :title+'joint';
  test(name,()=>{
   const control=plan(blankModel(),original,file('B',a));
   assert.equal(control.count,1,JSON.stringify(summary(control)));
   assert.match(control.findings[0].reason,/übersteigt den Bestand/);
   protectedBalance(control,{mustKeep:true});
   const p=plan(blankModel(),original,second);
   protectedBalance(p,{mustKeep:variant==='identical'});
   assert.ok(p.findings.length);
  });
  test(title+'reversed input and lexical ordering',()=>{
   // The planner sorts by filename. Also exchange which name carries OUT.
   const reversed=plan(blankModel(),second,original);
   const renamed=plan(blankModel(),file('A',b),file('B',a,out));
   for(const p of [reversed,renamed])protectedBalance(p,{mustKeep:variant==='identical'});
  });
  for(const roundtrip of [false,true]){
   test(title+(roundtrip?'successive with restore':'successive without restore'),()=>{
    const first=plan(blankModel(),original);
    assert.deepEqual(state(first.draft),one);
    const prior=roundtrip?restore(first.draft):first.draft;
    const later=plan(prior,second);
    protectedBalance(later,{mustKeep:true});
    assert.equal(later.count,0);
    const repeated=plan(later.draft,debit);
    protectedBalance(repeated,{mustKeep:true});
    assert.ok(repeated.findings.length);
   });
  }
  test(title+'restore before repeated receipt and OUT',()=>{
   const old=protectedBalance(plan(blankModel(),credit),{mustKeep:true});
   const result=plan(old,file('B',b,out));
   const saved=protectedBalance(result,{mustKeep:true});
   assert.equal(result.count,0);
   assert.ok(result.findings.length);
   const again=plan(saved,second,original);
   protectedBalance(again,{mustKeep:true});
   assert.equal(again.count,0);
  });
  test(title+'overlap before OUT / FIFO',()=>{
   protectedBalance(plan(blankModel(),credit,second),{mustKeep:variant==='identical'});
  });
  test(title+'overlap then restore and separate OUT',()=>{
   const first=plan(blankModel(),credit,second);
   const after=restore(first.draft);
   const result=plan(after,debit);
   // Exercise the debit even if the overlap already caused a duplicate.
   protectedBalance(result,{mustKeep:variant==='identical'});
   assert.equal(result.count,0);
   assert.ok(result.findings.length);
   protectedBalance(first,{mustKeep:variant==='identical'});
  });
 }
 for(const change of [false,true]){
  test('L6 | '+asset+' / contradictory amounts / '+(change?'hex case':'same hash'),()=>{
   const b={...a,'Operation Amount':'5',...(change?hash:{})};
   const p=plan(blankModel(),original,file('B',b));
   protectedBalance(p,{conflict:true});
   assert.equal(p.count,0);
   assert.ok(p.findings.some(f=>/widersprüch|Konflikt|mehrdeutig/i.test(f.reason)));
  });
 }
 test('L6 | '+asset+' / independent hashes fund a legitimate debit',()=>{
  const b={...a,'Operation Hash':'c'.repeat(64)};
  const second=file('B',b);
  const prior=restore(plan(blankModel(),credit,second).draft);
  assert.deepEqual(prior.positions.map(p=>p.quantityExact),['6']);
  assert.equal(new Set(lots(prior).map(l=>l.origin)).size,2);
  assert.equal(new Set(prior.bookings.map(b=>b.importSource.fileId)).size,2);
  const paid=plan(prior,debit);
  assert.equal(paid.count,1);
  assert.deepEqual(paid.findings,[]);
  const saved=restore(paid.draft);
  assert.deepEqual(saved.positions.map(p=>p.quantityExact),['2']);
  assert.deepEqual(lots(saved).map(l=>l.quantityExact),['2']);
  assert.equal(plan(saved,second,original).count,0);
 });
}
for(const letter of ['G','A'])test('L6 | Solana Base58 case stays distinct '+letter+' vs '+letter.toLowerCase(),()=>{
 // Two 64-byte signatures. Both begin with 63 zero bytes and end in a nonzero byte.
 const ids=[letter,letter.toLowerCase()].map(c=>'1'.repeat(63)+c);
 const files=ids.map((id,i)=>file('Sol'+i,{...opening('SOL'),'Operation Hash':id}));
 const p=plan(blankModel(),...files);
 assert.equal(p.count,2,JSON.stringify(summary(p)));
 const saved=restore(p.draft);
 assert.deepEqual(saved.journalEntries.map(e=>e.importTransfer.hash).sort(),ids);
 assert.deepEqual(saved.positions.map(p=>p.quantityExact),['6']);
 assert.equal(lots(saved).length,2);
 assert.equal(plan(saved,...files.toReversed()).count,0);
});
