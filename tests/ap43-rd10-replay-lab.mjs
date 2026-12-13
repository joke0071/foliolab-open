// Synthetic contract harness. Nothing in the application imports this module.
import {isDeepStrictEqual} from 'node:util';
import {units} from '../src/decimal.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {isBitpandaAssetCode} from '../src/bitpanda-preview.js';
import {prepareBitpandaSourcePlan,bitpandaTime} from '../src/bitpanda-import.js';
import {bookingOwnership,sourceUnmodified,importWasDeleted} from '../src/import-identity.js';
import {bitpandaWithdrawalId} from '../src/bitpanda-withdrawal-evidence.js';
import {nextJournalSequence,rebuildJournalPositions,replayJournalQuantities} from '../src/transactions.js';
import {backup,blankModel,safeImport} from '../src/model.js';
import {bitpandaCSV} from './bitpanda-fixture.mjs';

const same=isDeepStrictEqual;
const bitpandaStreams=row=>[row.streamId,row.cashStreamId,row.earnStreamId].filter(Boolean);
const ids=items=>new Set(items.map(item=>item.id));
const byId=items=>new Map(items.map(item=>[item.id,item]));
const held=reason=>({status:'held',reason});
export const portable=model=>backup(model,{includeHistory:true});

export function review(model,rows){
 const file=inspectCSVBytes(new TextEncoder().encode(bitpandaCSV(rows)),{name:'Replay-Labor.csv'});
 return planBookingFileSelection(model,[file],{accounts:{},transfers:{}});
}
const parse=rows=>prepareBitpandaSourcePlan([bitpandaCSV(rows)]).groups;
const inventory=groups=>groups.map(g=>[g.id,g.payload]).sort(([a],[b])=>a.localeCompare(b));

// Opening and closing observations belong to the fixture author. Never infer them
// from an undated openingPositions row, an ending balance, or a successful import.
function qualified(window,rows){
 const groups=parse(rows),statement=parse(window.statement);
 if(!window.balances?.length||window.balances.some(([, ,start])=>start!=='0'))return 'opening-or-closing-unproven';
 if(statement.some(g=>g.conflict)||groups.some(g=>g.conflict))return 'source-conflict';
 if(!same(inventory(groups),inventory(statement)))return 'incomplete-or-changed-statement';
 if(!Number.isFinite(Date.parse(window.from))||!Number.isFinite(Date.parse(window.through))||
    groups.some(g=>!(Date.parse(window.from)<bitpandaTime(g)&&bitpandaTime(g)<=Date.parse(window.through))))return 'interval-unproven';
 const times=new Map();
 for(const group of groups){
  if(group.unpairedSwap)return group.unpairedSwap;
  for(const stream of bitpandaStreams(group)){
   const key=JSON.stringify([stream,bitpandaTime(group)]),prior=times.get(key);
   if(prior&&prior!==group.swapPartner)return 'simultaneous-order-unproven';
   times.set(key,group.id);
  }
 }
 return null;
}

function projection(model,scope){
 const use=new Map(),journals=byId(model.journalEntries),bookings=new Map(model.bookings.map(b=>[b.journalEntryId,b]));
 const replay=replayJournalQuantities(model,{includeCosts:true,onLotUse(entry,lots){
  if(!entry.postings.some(p=>scope.has(p.positionId)))return;
  const legs=use.get(entry.id)??[];
  legs.push(lots.map(l=>[l.origin,l.date,l.sourceTime??null,String(l.quantity),l.cost==null?null:String(l.cost)]));
  use.set(entry.id,legs);
 }});
 if(!replay.ok)throw Error('journal-quantity-mismatch');
 return [...scope].sort().map(id=>{
  const p=model.positions.find(p=>p.id===id);
  return {position:id,quantity:p.quantityExact,basis:p.costBasisExact,realized:p.realizedPnLExact,
   events:model.journalEntries.filter(j=>j.postings.some(post=>post.positionId===id)).map(j=>{
    const b=bookings.get(j.id);
    return {id:j.id,type:j.type,time:j.sourceTime,feeEUR:b?.feeEUR,taxEUR:b?.taxEUR,
     postings:j.postings.map(post=>[post.role,post.positionId,post.quantityDeltaExact,post.amountBookEURExact])};
   }).sort((a,b)=>a.id.localeCompare(b.id)),
   costs:replay.costs.get(id)??null,uses:[...use].filter(([entry])=>
    journals.get(entry).postings.some(post=>post.positionId===id)).sort(([a],[b])=>a.localeCompare(b))};
 });
}

// Sequence, recordedAt and posting UUIDs differ between independent executions.
// They remain byte-for-byte on the actual retained entries. Compare every other
// persisted field, including FX, amount/fee roles and bound economic identities.
function economicRecord(b,j){
 const {ownedSnapshot,...origin}=b.importSource;
 const {sequence,recordedAt,postings,...event}=j;
 return [{...b,importSource:origin},{...event,postings:postings.map(({id,...post})=>post)}];
}

function controls(window,shadow){
 const actual=shadow.positions.map(p=>{
  const role=shadow.accounts.find(a=>a.id===p.accountId).name;
  return [role,p.symbol,p.quantityExact];
 });
 const compare=(a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]);
 return same(actual.sort(compare),window.balances.map(([role,asset,start,end])=>[role,asset,end]).sort(compare))&&
  window.balances.every(([, ,start])=>start==='0');
}

// Exactly one certified, connected native window. Rebinding, manufacturing an
// opening, rewriting an old journal or assigning a new meaning to a batch is
// outside this experiment. The ordinary planner remains the only CSV compiler.
export function previewWindow(current,revision,window,rows){
 try{return checkedWindow(current,revision,window,rows);}
 catch{
  // Parser, backup validator and journal kernel can reject an unrepresentable
  // component. The caller can still evaluate the next independently certified one.
  return held('model-or-replay-validation-failed');
 }
}
function checkedWindow(current,revision,window,rows){
 const defect=qualified(window,rows);
 if(defect)return held(defect);
 const fresh=review(blankModel(),rows);
 if(fresh.findings.length||fresh.decisions.length||fresh.transferProposals.length)
  return held(fresh.findings[0]?.code??'binding-or-group-open');
 if(fresh.draft.journalEntries.some(j=>j.postings.some(post=>post.uncovered)))return held('balance-uncovered');
 const shadow=fresh.draft,scope=ids(shadow.positions),currentPositions=byId(current.positions);
 if(!controls(window,shadow))return held('opening-or-closing-unproven');
 const accountIds=new Set(shadow.positions.map(p=>p.accountId));
 if([...(current.csvSourceState?.bindings??[]),...(current.csvSourceState?.links??[])].some(
  link=>link.positionId?scope.has(link.positionId):accountIds.has(link.accountId)))return held('additional-binding-proof-required');
 if(!window.archived.length){
  // A genuinely new, independent component needs only the existing planner.
  const plan=review(current,rows);
  if(plan.findings.length||plan.decisions.length||plan.transferProposals.length)return held('ordinary-selection-open');
  const retained=byId(plan.draft.bookings);
  if(plan.linkedTransfers||current.bookings.some(old=>!same(old,retained.get(old.id))))
   return held('external-transfer-boundary');
  if(!plan.count&&(!plan.reports.every(r=>r.operations?.existing>0)||plan.draft!==current))return held('ordinary-selection-open');
  if([...scope].some(id=>!plan.draft.positions.some(p=>p.id===id)))return held('opening-or-binding-changed');
  if(!same(projection(plan.draft,scope),projection(shadow,scope)))return held('ordinary-projection-mismatch');
  return plan.count?{status:'ready',revision,before:[],after:projection(shadow,scope),raw:portable(plan.draft),added:plan.count}:{status:'existing'};
 }
 const oldKeys=new Set(parse(window.archived).map(g=>g.id));
 const oldPlan=review(blankModel(),window.archived);
 if(oldPlan.findings.length||oldPlan.decisions.length)return held('archived-evidence-open');
 const expected=byId(shadow.bookings),old=byId(oldPlan.draft.bookings);
 if([...old.keys()].some(id=>!expected.has(id)))return held('archived-source-mismatch');
 const live=byId(current.bookings),journals=byId(current.journalEntries),reference=byId(shadow.journalEntries);
 for(const b of old.values()){
  if(!live.has(b.id)||!same(b.importSource.sourcePayload,expected.get(b.id).importSource.sourcePayload))return held('archived-source-mismatch');
 }
 const scopedBookings=current.bookings.filter(b=>[b.positionId,b.cashPositionId,b.targetPositionId].some(id=>scope.has(id)));
 for(const b of scopedBookings){
  if(!b.importSource||b.transferMatch)return held('protected-manual-or-linked-booking');
  if(!expected.has(b.id)||!sourceUnmodified(current,b)||
     !journals.has(b.journalEntryId)||!same(economicRecord(b,journals.get(b.journalEntryId)),
      economicRecord(expected.get(b.id),reference.get(expected.get(b.id).journalEntryId))))return held('stored-source-or-binding-changed');
 }
 const scopedJournals=new Set(scopedBookings.map(b=>b.journalEntryId));
 if(current.journalEntries.some(j=>j.postings.some(p=>scope.has(p.positionId))&&!scopedJournals.has(j.id)))
  return held('unexplained-journal-leg');
 for(const p of shadow.positions){
  const livePosition=currentPositions.get(p.id);
  const opening=current.openingPositions.find(o=>o.positionId===p.id);
  if(!livePosition||livePosition.accountId!==p.accountId||livePosition.providerId!==p.providerId||
     livePosition.wallet?.enabled||livePosition.managementSource!==p.managementSource||
     !same(opening,shadow.openingPositions.find(o=>o.positionId===p.id)))return held('opening-or-binding-changed');
 }
 const scopedFlows=items=>items.filter(f=>scopedJournals.has(f.id)).sort((a,b)=>a.id.localeCompare(b.id));
 if(!same(scopedFlows(current.externalCashFlows),scopedFlows(shadow.externalCashFlows)))return held('cash-flow-evidence-changed');
 const missing=shadow.journalEntries.filter(j=>!journals.has(j.id));
 // A late native wallet leg could acquire a counterpart in the live portfolio
 // that is absent from the isolated source replay. It needs cross-provider proof.
 if(missing.some(j=>j.importTransfer))return held('external-transfer-boundary');
 if(shadow.bookings.some(b=>importWasDeleted(current,b.importSource,b.importFingerprint)||
    journals.has(bitpandaWithdrawalId(b.importSource.fileId))))return held('deleted-source');
 // All archived legs must still be recognized by the ordinary picker, including
 // ownership, targets and multi-leg membership. No partial prior group is new.
 const previous=review(current,window.archived);
 if(previous.count||previous.findings.length||previous.decisions.length)return held('archived-reselection-open');
 const ordinary=review(current,rows);
 if(ordinary.linkedTransfers)return held('external-transfer-boundary');
 if(ordinary.findings.some(f=>!['chronology-open','upstream-movement'].includes(f.code))||
    ordinary.decisions.length||ordinary.transferProposals.length)return held('live-selection-open');
 const candidate=structuredClone(current);
 const incoming=new Set(missing.map(j=>j.id));
 if(!missing.length){
  if(ordinary.count||ordinary.findings.length||!same(projection(current,scope),projection(shadow,scope)))return held('existing-projection-mismatch');
  return {status:'existing'};
 }
 if(scopedBookings.some(b=>!old.has(b.id))||!same(projection(current,scope),projection(oldPlan.draft,scope)))
  return held('baseline-projection-mismatch');
 // New postings append to the storage sequence. Date precedes sequence in the
 // kernel. Reject a same-day collision if appending would invert source time.
 const lastTime=new Map();
 for(const j of [...current.journalEntries.filter(j=>scopedJournals.has(j.id)).sort((a,b)=>a.sequence-b.sequence),...missing]){
  for(const position of new Set(j.postings.map(p=>p.positionId).filter(Boolean))){
   const key=JSON.stringify([position,j.date]);
   if(lastTime.get(key)>j.sourceTime)return held('stored-order-needs-resequencing');
   lastTime.set(key,j.sourceTime);
  }
 }
 for(const j of missing){
  const b=shadow.bookings.find(b=>b.journalEntryId===j.id);
  if(!b||live.has(b.id)||oldKeys.has(b.importSource.fileId))return held('partial-source-group');
  const entry={...structuredClone(j),sequence:nextJournalSequence(candidate)};
  candidate.journalEntries.push(entry);
  const added=structuredClone(b);
  added.importSource.ownedSnapshot=bookingOwnership(candidate,added);
  candidate.bookings.unshift(added);
 }
 candidate.externalCashFlows.push(...structuredClone(shadow.externalCashFlows.filter(f=>incoming.has(f.id))));
 rebuildJournalPositions(candidate,[...scope]);
 const after=projection(candidate,scope);
 if(!same(after,projection(shadow,scope)))return held('chronological-projection-mismatch');
 const restored=safeImport(JSON.parse(portable(candidate)));
 if(!same(after,projection(restored,scope)))return held('restore-mismatch');
 return {status:'ready',revision,before:projection(current,scope),after,raw:portable(candidate),added:missing.length};
}

// Partition the inventory, retained evidence and selection together. A changed
// leg joins both of its possible components. Include fee currency and native
// swap reference even when the other member is missing. The fixture has one
// provider and one product per asset. Ticker alone never authorizes a binding.
export function previewSelection(current,revision,window,files){
 // Keep the actual file boundaries. Recompiling a subset must never clear
 // an intake hold on the file from which those rows came.
 const rows=files.flat(),blocked=new Map();
 for(const file of files){
  const report=review(blankModel(),file).reports.find(r=>r.blocked);
  if(report)for(const row of file)blocked.set(row,report.blocked);
 }
 const sets=new Map(),tag=new Map(),parsed=new Map();
 let unboundedFee=false;
 function root(key){
  while(sets.has(key))key=sets.get(key);
  return key;
 }
 for(const row of new Set([...window.statement,...window.archived,...rows])){
  const [g]=parse([row]);
  parsed.set(row,g);
  const keys=[...bitpandaStreams(g),'transaction/'+row['Transaction ID'],'asset/'+g.asset];
  if(g.cashStreamId)keys.push('asset/'+g.values.Fiat);
  if(g.numbers.Fee!==null&&units(g.numbers.Fee)>0n){
   if(isBitpandaAssetCode(g.values['Fee asset']))keys.push('asset/'+g.values['Fee asset']);
   else{
    const candidates=window.feeDebtors?.[g.values['Transaction ID']];
    if(candidates?.length&&candidates.every(asset=>isBitpandaAssetCode(asset)&&window.balances.some(line=>line[1]===asset)))
     keys.push(...candidates.map(asset=>'asset/'+asset));
    else unboundedFee=true;
   }
  }
  const first=root(keys[0]);
  for(const key of keys){const other=root(key);if(other!==first)sets.set(other,first);}
  tag.set(row,first);
 }
 // Without a fee denomination this one-provider statement cannot prove
 // which of its accounts pays. Preserve independent, separately certified
 // provider windows; every possible debtor in this statement stays open.
 if(unboundedFee){
  return {revision,added:0,parts:[held('fee-debit-scope-unproven')]};
 }
 const parts=[];
 let model=current,added=0;
 for(const part of new Set([...tag.values()].map(root))){
  const select=items=>items.filter(row=>root(tag.get(row))===part);
  const statement=select(window.statement),archived=select(window.archived),input=select(rows);
  const assets=new Set(statement.flatMap(row=>{const g=parsed.get(row);return g.cashStreamId?[g.asset,g.values.Fiat]:[g.asset];}));
  const balances=window.balances.filter(([,asset])=>assets.has(asset));
  const stopped=input.find(row=>blocked.has(row));
  const result=stopped?held(blocked.get(stopped)):input.length&&statement.length
   ?previewWindow(model,revision,{...window,statement,archived,balances},input)
   :held('incomplete-or-changed-statement');
  const {raw,...report}=result;
  parts.push(report);
  if(raw){model=safeImport(JSON.parse(raw));added+=result.added;}
 }
 return {revision,parts,added,...(added?{raw:portable(model)}:{})};
}
