import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchEthereumHistory} from '../src/ethereum-history.js';
import {parseLedgerLiveCSV,previewLedgerLive} from '../src/ledger-live.js';
import {historyEventId} from '../src/wallet-history-core.js';
import {acceptHistory,ethereumHistoryWalletScope,historyPreview} from '../src/wallet-history-state.js';
import {backup,safeImport} from '../src/model.js';
import {ledgerCSV,ledgerModel} from './ledger-live-fixture.mjs';
import {B,C,H} from './ethereum-history-fixtures.mjs';
import {address,contract,card26Provider,expectedEvents,expectedDeltas,card26LedgerModel,ledgerXpub,
 addCard26EthereumPositions,ethereumLedgerCSV,ethereumLedgerRows} from './card26-wallet-fixture.mjs';

const options={wallets:[{accountId:'a',address}],tokens:[{contract,decimals:24}],observedAt:'2025-01-02T12:00:00.000Z'};
const fetchHistory=(provider,overrides)=>fetchEthereumHistory({...options,fetcher:provider.fetcher,...overrides});

test('Card 26: two ERC-20 pages and a nonzero trace preserve order, exact quantities and own gas',async()=>{
 const full=await fetchHistory(card26Provider());
 const paged=card26Provider();
 let resume=null;
 const slices=[];
 for(let i=0;i<4;i++){
  const result=await fetchHistory(paged,{resume,maxPages:1});
  resume=result.resume;
  if(i===3){assert.deepEqual(result,full);break;}
  assert.equal(result.replay,null);
  assert.deepEqual(result.issues,['page-limit']);
  slices.push([result.sourceSection,result.pagesRead]);
 }
 assert.equal(resume,null);
 assert.deepEqual(slices,[['token-transfers',1],['token-transfers',1],['internal-transactions',1]]);
 assert.deepEqual(full.replay.events.map(e=>[e.locator.kind,e.locator.index,e.quantityBaseUnits,e.contract,e.timestamp]),expectedEvents);
 assert.deepEqual(full.observations.map(b=>b.quantityBaseUnits),[expectedDeltas.eth,expectedDeltas.token]);
 assert.deepEqual(full.replay.balances.map(b=>[b.contract,b.knownDeltaBaseUnits,b.quantityBaseUnits,b.coverage]),
  [[contract,expectedDeltas.token,null,'missing'],[null,expectedDeltas.eth,null,'missing']]);
});

test('Card 26: changed token scope, finalized block, cursor cycle and conflicting log cannot publish a replay',async()=>{
 const {resume}=await fetchHistory(card26Provider(),{maxPages:2});
 const changed=card26Provider();
 await assert.rejects(fetchHistory(changed,{resume,tokens:[{contract,decimals:25}]}),/cursor-scope-mismatch/);
 assert.deepEqual(changed.calls,[]);
 for(const [fixture,code] of [
  [{reorg:true},'tip-changed-restart-required'],[{loop:true},'nonadvancing-cursor'],[{logConflict:true},'cursor-provider-changed']
 ]){
  const result=await fetchHistory(card26Provider(fixture),{resume,maxPages:1});
  assert.deepEqual(result.issues,[code]);assert.equal(result.replay,null);assert.equal(result.resume,null);
 }
 const conflicted=await fetchHistory(card26Provider({logConflict:true}));
 assert.deepEqual(conflicted.issues,['log-value-conflict']);assert.equal(conflicted.replay,null);
 const signal=AbortSignal.abort();
 const aborted=await fetchHistory(card26Provider(),{resume,signal});
 assert.deepEqual(aborted.issues,['aborted']);assert.equal(aborted.replay,null);
});

const checkOverlap=(model,rows=[{}])=>{
 const document=parseLedgerLiveCSV(ledgerCSV(rows.map(row=>({'Operation Fees':'0','Account xpub':ledgerXpub,...row}))));
 const assignments=Object.fromEntries(document.scopes.map(scope=>[scope.id,'wallet']));
 return previewLedgerLive(model,document,assignments);
};

test('Card 26: one Ledger observation overlaps a unique own confirmed BTC output and stays read-only',async()=>{
 const model=await card26LedgerModel(),before=JSON.stringify(model),event=model.walletHistory.sessions[0].events[0];
 const preview=checkOverlap(model);
 const [row]=preview.operations;
 assert.deepEqual(row.overlap,{observationId:row.observationId,eventId:event.id,output:'0'});
 assert.equal(row.walletReferences.length,1);assert.equal(preview.writeEnabled,false);assert.equal(preview.ready,false);
 assert.equal(JSON.stringify(model),before);
});

test('Card 26: incompatible Ledger identity, chain, locator, fee, quantity and coverage are visible conflicts',async()=>{
 const good=await card26LedgerModel();
 for(const changes of [
  {'Account xpub':'other-wallet'}, {'Operation Fees':'0.0001'}, {'Operation Fees':''}, {'Operation Amount':'0.0247'},
  {'Operation Date':'2025-01-01T12:00:01.000Z'}, {'Currency Ticker':'ETH'}
 ]){
  const [{overlap,issues}]=checkOverlap(good,[changes]).operations;
  assert.equal(overlap,null);assert.match(issues.join(' '),/Quellenkonflikt/);
 }
 const cases=[
  m=>{m.walletHistory.sessions[0].walletScopeDigest='d'.repeat(64);},
  m=>{m.positions[0].wallet.addressType='p2pkh';},
  m=>{m.walletHistory.sessions[0].streams[0].chainId='testnet';m.walletHistory.sessions[0].events[0].chainId='testnet';},
  m=>{m.walletHistory.sessions[0].events[0].locator.kind='log';},
  m=>{m.walletHistory.sessions[0].streams[0].coverage.status='partial';},
  m=>{m.walletHistory.sessions[0].issues.push('observed-chain-conflict');},
  m=>{m.positions.push({...m.positions[0],id:'other',accountId:'other',wallet:{...m.positions[0].wallet,address:ledgerXpub}});},
  m=>{const events=m.walletHistory.sessions[0].events;events.push({...events[0],id:'other-output',locator:{kind:'vout',index:'1',subindex:'0'}});}
 ];
 for(const mutate of cases){
  const model=structuredClone(good);mutate(model);
  for(const event of model.walletHistory.sessions[0].events){delete event.id;event.id=historyEventId(event);}
  const [{overlap,issues}]=checkOverlap(model).operations;
  assert.equal(overlap,null);assert.match(issues.join(' '),/Quellenkonflikt/);
 }
 const repeated=checkOverlap(good,[{},{}]);
 assert.equal(repeated.operations.length,2);
 assert.ok(repeated.operations.every(row=>!row.overlap&&row.issues.some(issue=>issue.includes('Quellenkonflikt'))));
 const split=structuredClone(good),events=split.walletHistory.sessions[0].events;
 events[0].quantityBaseUnits='1240000';
 const second={...events[0],locator:{kind:'vout',index:'1',subindex:'0'}};
 delete second.id;second.id=historyEventId(second);events.push(second);
 const [grouped]=checkOverlap(split).operations;
 assert.equal(grouped.movement.walletDelta,'0.0248');
 assert.equal(grouped.overlap,null);assert.match(grouped.issues.join(' '),/Quellenkonflikt/);
});

const {log,trace}=ethereumLedgerRows;
async function ethereumModel(){
 let model=addCard26EthereumPositions(ledgerModel());
 const result=await fetchHistory(card26Provider(),{wallets:[{accountId:'own',address}]});
 // Add equal-valued events in the same transaction at different locators.
 for(const [kind,index] of [['log','3'],['instruction','2']]){
  const event=result.replay.events.find(e=>e.locator.kind===kind&&e.locator.index===index);
  const twin={...event,locator:{...event.locator,index:'4'}};
  delete twin.id;result.replay.events.push(twin);
 }
 for(const position of model.positions.slice(1))model=acceptHistory(model,historyPreview(result,{
  id:'wallet-history:'+position.id,chain:'eth',walletKey:position.id,walletScopeDigest:ethereumHistoryWalletScope(position)
 }));
 return model;
}
function previewEthereum(model,rows,conflict){
 const document=parseLedgerLiveCSV(ethereumLedgerCSV(rows));
 const assignments=Object.fromEntries(document.scopes.map(s=>[s.id,s.currency==='ETH'?'w02-eth':'w02-token']));
 return previewLedgerLive(model,document,assignments,conflict);
}

test('Card 26: explicit ERC-20 log and Blockscout trace references select the exact legs before and after restore',async()=>{
 const model=await ethereumModel(),restored=safeImport(JSON.parse(backup(model,{includeHistory:true})));
 const outgoing={...log,'Operation Date':expectedEvents[4][4],'Operation Hash':`eip155:1:${H(2)}:log:8:${contract}`,
  'Operation Type':'OUT','Operation Amount':'0.234567890123456789012345'};
 for(const current of [model,restored]){
  const before=JSON.stringify(current),preview=previewEthereum(current,[log,trace,outgoing]);
  assert.deepEqual(preview.operations.map(r=>[r.overlap?.kind,r.overlap?.index,r.walletReferences[0]?.quantityBaseUnits,r.issues]),[
   ['log','3',expectedEvents[0][2],[]],['instruction','2','15',[]],['log','8',expectedEvents[4][2],[]]
  ]);
  assert.ok(preview.operations.every(row=>row.movement===null&&row.walletReferences.length===1));
  assert.equal(preview.writeEnabled,false);assert.equal(preview.ready,false);
  assert.equal(JSON.stringify(current),before);
 }
});

test('Card 26: ambiguous or contradictory Ethereum source rows stay visibly unresolved',async()=>{
 const model=await ethereumModel();
 for(const row of [
  {...log,'Operation Hash':H(1)}, {...trace,'Operation Hash':H(2)},
  {...trace,'Operation Hash':trace['Operation Hash'].replace(':2:',':')},
  {...trace,'Operation Hash':trace['Operation Hash'].replace(H(11),H(12))},
  {...log,'Operation Hash':log['Operation Hash'].replace(contract,C)},
  {...log,'Operation Hash':log['Operation Hash'].replace('eip155:1:', 'eip155:10:')},
  {...log,'Operation Amount':'1.234567890123456789012346'},
  {...log,'Account xpub':B}, {...log,'Operation Type':'OUT'},
  {...trace,'Operation Type':'FEES','Operation Amount':'0.000000000000000006'},
  {...trace,'Operation Amount':'0.000000000000000006'}
 ]){
  const [review]=previewEthereum(model,[row]).operations;
  assert.equal(review.overlap,null,JSON.stringify(row));assert.deepEqual(review.walletReferences,[]);
  assert.match(review.issues.join(' '),/ungeklärt|Quellenkonflikt/);
 }
 for(const row of [log,trace]){
  const repeated=previewEthereum(model,[row,{...row,'Operation Fees':'0.1'}]);
  assert.ok(repeated.operations.every(r=>!r.overlap&&r.issues.some(i=>i.includes('Quellenkonflikt'))));
 }
 for(const mutate of [
  m=>{delete m.walletHistory.sessions.find(s=>s.walletKey==='w02-token').walletScopeDigest;},
  m=>{m.positions.find(p=>p.id==='w02-token').wallet.decimals=25;},
  m=>{const p=m.positions.find(p=>p.id==='w02-token');m.positions.push({...p,id:'other',accountId:'other'});},
  m=>{m.positions.find(p=>p.id==='w02-token').wallet.address=B;}
 ]){
  const changed=structuredClone(model);mutate(changed);
  const [row]=previewEthereum(changed,[{...log,'Account xpub':changed.positions.find(p=>p.id==='w02-token').wallet.address}]).operations;
  assert.equal(row.overlap,null);assert.deepEqual(row.walletReferences,[]);
  assert.match(row.issues.join(' '),/Walletbezug|Eigentumsbezug/);
 }
 assert.equal(previewEthereum(model,[log],()=>true).operations[0].overlap,null);
});
