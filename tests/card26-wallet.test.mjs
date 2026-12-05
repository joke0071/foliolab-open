import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchEthereumHistory} from '../src/ethereum-history.js';
import {parseLedgerLiveCSV,previewLedgerLive} from '../src/ledger-live.js';
import {historyEventId} from '../src/wallet-history-core.js';
import {ledgerCSV} from './ledger-live-fixture.mjs';
import {address,contract,card26Provider,expectedEvents,expectedDeltas,card26LedgerModel,ledgerXpub} from './card26-wallet-fixture.mjs';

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
