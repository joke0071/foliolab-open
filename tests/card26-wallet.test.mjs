import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchEthereumHistory} from '../src/ethereum-history.js';
import {parseLedgerLiveCSV,previewLedgerLive} from '../src/ledger-live.js';
import {historyEventId} from '../src/wallet-history-core.js';
import {acceptHistory,ethereumHistoryWalletScope,ethereumHistoryScopeChanged,historyPreview} from '../src/wallet-history-state.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {previewNativeWalletImport} from '../src/native-wallet-import.js';
import {blankModel,backup,safeImport} from '../src/model.js';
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

test('Card 26: serialized page digests resume after a restart and reproduce every proved fact',async()=>{
 const full=await fetchHistory(card26Provider());
 let checkpoint=null;
 const calls=[];
 for(let i=0;i<4;i++){
  const provider=card26Provider({advance:i>0});
  const result=await fetchHistory(provider,{checkpoint,maxPages:1,onVerifiedPage:progress=>{
   const serialized=JSON.stringify(progress);
   for(const value of [address,contract,'accountId','next_page_params','block_number','items','evidence','transaction_hash'])
    assert.ok(!serialized.includes(value));
   assert.deepEqual(progress.tip,{number:'0xb',hash:H(11)});
   checkpoint=JSON.parse(serialized);
  }});
  calls.push(provider.calls.filter(call=>['transactions','token-transfers','token-transfers:next','internal-transactions'].includes(call)));
  if(i<3){
   assert.deepEqual(result.issues,['page-limit']);assert.equal(result.replay,null);
   assert.equal(checkpoint.pages.flat().length,i+1);
  }else assert.deepEqual(result,full);
 }
 const pages=['transactions','token-transfers','token-transfers:next','internal-transactions'];
 assert.deepEqual(calls,pages.map((_,i)=>pages.slice(0,i+1)));
 // A completed but unaccepted scan is rechecked, so it can produce a fresh preview after reload.
 assert.deepEqual(await fetchHistory(card26Provider({advance:true}),{checkpoint,maxPages:1}),full);
});

test('Card 26: persisted progress fails closed for scope, corruption, changed source, reorg and expired cursor',async()=>{
 let checkpoint;
 await fetchHistory(card26Provider(),{maxPages:2,onVerifiedPage:progress=>{checkpoint=progress;}});
 for(const [mutate,caseFixture,overrides,code] of [
  [p=>{p.pages[0][0]='invalid';},{},{},'invalid-cursor'],
  [p=>{p.pages[1].push(p.pages[1][0]);},{},{},'cursor-provider-changed'],
  [p=>{p.scope='0'.repeat(64);},{},{},'cursor-scope-mismatch'],
  [()=>{},{},{tokens:[{contract,decimals:25}]},'cursor-scope-mismatch'],
  [()=>{},{},{wallets:[{accountId:'other',address}]},'cursor-scope-mismatch'],
  [()=>{},{},{wallets:[{accountId:'a',address:B}]},'cursor-scope-mismatch'],
  [()=>{},{logConflict:true},{},'cursor-provider-changed'],
  [()=>{},{advance:true,logConflict:true},{},'cursor-provider-changed'],
  [()=>{},{reorg:true},{},'tip-changed-restart-required'],
  [()=>{},{advance:true,wrongAnchorHeight:true},{},'reorg'],
  [()=>{},{loop:true},{},'nonadvancing-cursor'],
  [()=>{},{expired:true},{},'http-422']
 ]){
  const saved=structuredClone(checkpoint),provider=card26Provider(caseFixture);
  mutate(saved);
  const result=await fetchHistory(provider,{checkpoint:saved,...overrides,onVerifiedPage:()=>assert.fail('unverified new page')});
  assert.deepEqual(result.issues,[code]);assert.equal(result.replay,null);assert.equal(result.resume,null);
  if(['invalid-cursor','cursor-scope-mismatch'].includes(code))assert.deepEqual(provider.calls,[]);
 }
 const provider=card26Provider();
 const aborted=await fetchHistory(provider,{checkpoint,signal:AbortSignal.abort(),onVerifiedPage:()=>assert.fail('aborted scan')});
 assert.deepEqual(aborted.issues,['aborted']);assert.equal(aborted.replay,null);
 assert.deepEqual(provider.calls,[]);
});

test('Card 26: neither a newer receipt nor a newer cursor can extend the pinned range',async()=>{
 let checkpoint;
 await fetchHistory(card26Provider(),{maxPages:1,onVerifiedPage:progress=>{checkpoint=progress;}});
 for(const caseFixture of [{latePage:true},{lateCursor:true},{batchCursor:'block'},{batchCursor:'transaction'}]){
  for(const advance of [false,true]){
   const result=await fetchHistory(card26Provider({...caseFixture,advance}),{
    checkpoint,onVerifiedPage:()=>assert.fail('out-of-range page persisted')
   });
   assert.deepEqual(result.issues,['page-outside-finalized-range']);
   assert.equal(result.sourceSection,'token-transfers');
   assert.equal(result.pagesRead,0);
   assert.equal(result.replay,null);
   assert.equal(result.resume,null);
   assert.equal(result.restartRequired,true);
  }
 }
});

test('Card 26: supported batched token cursors can contribute to a durable scan',async()=>{
 const provider=card26Provider(),fetcher=async(url,options)=>{
  const response=await provider.fetcher(url,options);
  const data=await response.json();
  if(data.next_page_params&&new URL(url).pathname.endsWith('/token-transfers')){
   delete data.next_page_params.block_number;
   data.next_page_params.batch_block_hash=H(11);
   data.next_page_params.batch_transaction_hash=H(2);
  }
  return {...response,json:async()=>data};
 };
 let checkpoint;
 const full=await fetchHistory(card26Provider());
 const first=await fetchHistory(provider,{fetcher,maxPages:2,onVerifiedPage:progress=>{checkpoint=progress;}});
 assert.deepEqual(first.issues,['page-limit']);
 assert.deepEqual(await fetchHistory(provider,{fetcher,checkpoint}),full);
});

test('Card 26: the saved anchor is rechecked before persisting a newly read page',async()=>{
 let checkpoint;
 await fetchHistory(card26Provider(),{maxPages:1,onVerifiedPage:progress=>{checkpoint=progress;}});
 const result=await fetchHistory(card26Provider({advance:true,reorgOnTokenPage:true}),{
  checkpoint,onVerifiedPage:()=>assert.fail('page persisted after its anchor changed')
 });
 assert.deepEqual(result.issues,['reorg']);
 assert.equal(result.pagesRead,0);
 assert.equal(result.replay,null);
 assert.equal(result.resume,null);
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
async function ethereumModel(protocol=false,nativeOut=false){
 let model=addCard26EthereumPositions(ledgerModel());
 const result=await fetchHistory(card26Provider({protocol,nativeOut}),{compareRange:protocol,wallets:[{accountId:'own',address}]});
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

test('Card 26: saved Ethereum display detects changed wallet scope without changing evidence',async()=>{
 const model=await ethereumModel(),position=model.positions.find(p=>p.id==='w02-token');
 const session=model.walletHistory.sessions.find(s=>s.walletKey===position.id);
 const before=JSON.stringify(model);
 assert.equal(ethereumHistoryScopeChanged(session,position),false);
 assert.equal(ethereumHistoryScopeChanged(session,{...position,name:'Renamed wallet'}),false);
 assert.equal(ethereumHistoryScopeChanged(session,{...position,wallet:{...position.wallet,address:position.wallet.address.toUpperCase().replace('0X','0x')}}),false);
 for(const changed of [
  {...position,accountId:'other-account'},
  {...position,wallet:{...position.wallet,address:B}},
  {...position,wallet:{...position.wallet,contract:C}},
  {...position,wallet:{...position.wallet,decimals:25}},
  {...position,wallet:{...position.wallet,chainId:10}}
 ])assert.equal(ethereumHistoryScopeChanged(session,changed),true);
 assert.equal(ethereumHistoryScopeChanged(null,position),false);
 const legacy={...session};delete legacy.walletScopeDigest;
 assert.equal(ethereumHistoryScopeChanged(legacy,position),false);
 assert.equal(JSON.stringify(model),before);
});

test('Card 26: pinned opening checks net ETH including gas and traces and exact ERC-20 without promoting coverage',async()=>{
 const run=opts=>fetchHistory(card26Provider(opts),{compareRange:true});
 const result=await run({});
 assert.deepEqual(result.range,{from:'10',to:'11',parent:H(9),tipHash:H(11),rows:[
  {contract:null,start:'0',delta:'209',end:'209',difference:'0'},
  {contract,start:'0',delta:expectedDeltas.token,end:expectedDeltas.token,difference:'0'}
 ]});
 assert.equal(result.coverage,'partial');
 assert.ok(result.replay.balances.every(r=>r.quantityBaseUnits===null));
 assert.equal((await run({startWei:1})).range.rows[0].difference,'-1');
 assert.deepEqual((await run({missingArchive:true})).range.rows,[]);
 const bad=await run({wrongParent:true});
 assert.deepEqual(bad.issues,['reorg']);
 assert.equal(bad.replay,null);
});

test('Card 26: an unobserved single raw unit on a second contract cannot cancel against another asset',async()=>{
 const second='0x'+'5'.repeat(40),initial=9007199254740993123n;
 const source=card26Provider();
 const fetcher=async(url,opts)=>{
  if(url.endsWith('/tokens/'+second))return {ok:true,json:async()=>({address_hash:second,type:'ERC-20',decimals:'6'})};
  if(opts.body){
   const {method,params}=JSON.parse(opts.body);
   if(method==='eth_call'&&params[0].to===second){
    const n=params[0].data==='0x313ce567'?6n:params[1].blockHash?initial:initial+1n;
    return {ok:true,json:async()=>({jsonrpc:'2.0',id:1,result:'0x'+n.toString(16).padStart(64,'0')})};
   }
  }
  return source.fetcher(url,opts);
 };
 const r=await fetchEthereumHistory({...options,tokens:[...options.tokens,{contract:second,decimals:6}],compareRange:true,fetcher});
 assert.deepEqual(r.range.rows.map(x=>x.difference),['0','0','1']);
 assert.deepEqual(r.range.rows[2],{contract:second,start:String(initial),end:String(initial+1n),delta:'0',difference:'1'});
 assert.equal(r.coverage,'partial');
});

test('Card 26: exact native receipt and transactionless withdrawal link only to their own scanner event',async()=>{
 const {native,withdrawal}=ethereumLedgerRows,model=await ethereumModel(true);
 for(const m of [model,safeImport(JSON.parse(backup(model,{includeHistory:true})))]){
  const before=JSON.stringify(m),p=previewEthereum(m,[native,withdrawal]);
  assert.deepEqual(p.operations.map(r=>[r.overlap?.kind,r.walletReferences[0]?.quantityBaseUnits,r.issues]),[
   ['subindex','200',[]],['withdrawal','2000000000',[]]
  ]);
  assert.equal(p.writeEnabled,false);
  for(const row of [native,withdrawal]){
   const ref=row['Operation Hash'];
   for(const patch of [{'Operation Type':'OUT'},{'Operation Fees':''},{'Operation Fees':'0.000000000000000001'},
    {'Operation Amount':'0.000000000000000201'},{'Operation Date':'2025-01-03T00:00:00Z'},
    {'Account xpub':C},{'Operation Hash':ref.replace(/0x\w+$/,H(45))},{'Operation Hash':ref.replace('155:1:','155:5:')}]){
    const [wrong]=previewEthereum(m,[{...row,...patch}]).operations;
    assert.equal(wrong.overlap,null);assert.deepEqual(wrong.walletReferences,[]);
   }
   assert.equal(previewEthereum(m,[row],()=>true).operations[0].overlap,null);
   const duplicate={...row,'Operation Hash':ref.replace(/0x\w+$/,H(45))};
   assert.ok(previewEthereum(m,[row,duplicate]).operations.every(r=>!r.overlap));
  }
  for(const ref of [withdrawal['Operation Hash'].replace(':55:',':56:'),withdrawal['Operation Hash'].replace(':81:',':80:'),H(1)])
   assert.equal(previewEthereum(m,[{...withdrawal,'Operation Hash':ref}]).operations[0].overlap,null);
  assert.equal(JSON.stringify(m),before);
 }
 assert.equal(previewEthereum(await ethereumModel(),[withdrawal]).operations[0].overlap,null);
 for(const mutate of [
  (s,e)=>{e.source='provider';},(s,e)=>{e.recipient=C;},s=>s.issues.push('withdrawals-unavailable')
 ]){
  const copy=structuredClone(model),session=copy.walletHistory.sessions.find(s=>s.walletKey==='w02-eth');
  mutate(session,session.events.find(e=>e.locator.kind==='withdrawal'));
  assert.equal(previewEthereum(copy,[withdrawal]).operations[0].overlap,null);
 }
});

test('Card 26: local references never book a second ETH inflow through the financial importer',()=>{
 const model=blankModel(),rows=Object.values(ethereumLedgerRows);
 const file=inspectCSVBytes(Buffer.from(ethereumLedgerCSV(rows)),{name:'synthetic-ledger.csv'});
 const held=planBookingFileSelection(model,[file],{accounts:{},transfers:{}});
 assert.equal(held.count,0);assert.equal(held.draft,model);assert.equal(held.findings.length,rows.length);
 for(const row of rows){
  const {operations}=parseLedgerLiveCSV(ethereumLedgerCSV([row])),m=blankModel();
  const p=previewNativeWalletImport(m,{operations,receipts:[]},{partial:true});
  assert.equal(p.draft,m);assert.match(p.findings[0].reason,/Ethereum.*Vorschau/);
  assert.throws(()=>previewNativeWalletImport(m,{operations,receipts:[]}),/Ethereum.*Vorschau/);
 }
});

test('Card 26: direct ETH outgoing ties one principal and its exact own receipt fee to one row',async()=>{
 const {outgoing}=ethereumLedgerRows,model=await ethereumModel(true,true);
 for(const m of [model,safeImport(JSON.parse(backup(model,{includeHistory:true})))]){
  const before=JSON.stringify(m),preview=previewEthereum(m,[outgoing]);
  const [row]=preview.operations;
  assert.deepEqual(row.issues,[]);
  assert.equal(row.overlap.kind,'subindex');
  assert.deepEqual(row.walletReferences.map(e=>[e.id,e.type,e.quantityBaseUnits]),[
   [row.overlap.eventId,'outgoing','-17'],[row.overlap.feeEventId,'fee','-6']]);
  assert.equal(preview.writeEnabled,false);
  assert.equal(row.movement,null);
  assert.equal(JSON.stringify(m),before);
 }
});

test('Card 26: own gas is never inferred, shared, already included or counted twice',async()=>{
 const {outgoing}=ethereumLedgerRows,model=await ethereumModel(true,true);
 const reject=(m,rows)=>{
  const before=JSON.stringify(m),preview=previewEthereum(m,rows);
  const [row]=preview.operations;
  assert.equal(row.overlap,null);
  assert.deepEqual(row.walletReferences,[]);
  assert.ok(row.issues.length);
  assert.equal(preview.writeEnabled,false);
  assert.equal(JSON.stringify(m),before);
 };
 for(const patch of [
  {'Operation Type':'IN'}, {'Operation Fees':''},{'Operation Fees':'0'},{'Operation Fees':'0.000000000000000005'},
  {'Operation Amount':'0.000000000000000023'},{Status:'Failed'},{'Account xpub':B},
  {'Operation Hash':H(77)},{'Operation Hash':outgoing['Operation Hash'].replace(H(10),H(11))}
 ])reject(model,[{...outgoing,...patch}]);
 for(const other of [outgoing, {...outgoing,'Operation Type':'FEES'},
  {...outgoing,'Operation Hash':H(77),'Operation Type':'FEES'},
  {...outgoing,'Operation Hash':outgoing['Operation Hash'].replace(H(10),H(11))}]){
  reject(model,[outgoing,other]);
 }
 for(const change of [
  (events,fee)=>events.splice(events.indexOf(fee),1),
  (events,fee)=>events.push(structuredClone(fee)),
  (events,fee,principal)=>{fee.includedInEventId=principal.id;},
  (events,fee)=>{fee.txIndex='2';},(events,fee)=>{fee.blockHash=H(22);},
  (events,fee)=>{fee.qualityCode='unknown';},(events,fee)=>{fee.status='failed';},
  (events,fee)=>{fee.quantityBaseUnits='-7';},(events,fee)=>{fee.walletId='another';},
  (events,fee,principal)=>{principal.type='internal_transfer';}
 ]){
  const m=structuredClone(model),events=m.walletHistory.sessions.find(s=>s.walletKey==='w02-eth').events;
  const pair=events.filter(e=>e.txid===H(77));
  change(events,pair.find(e=>e.type==='fee'),pair.find(e=>e.type==='outgoing'));
  reject(m,[outgoing]);
 }
});

async function nativeScan({edit=()=>{},omitBalanced=false,empty=false,...options}={}){
 const provider=card26Provider({protocol:true,nativeOut:true,...options});
 const fetcher=async(url,opts)=>{
  const response=await provider.fetcher(url,opts),body=await response.json();
  const {method,params}=opts.body?JSON.parse(opts.body):{};
  if(empty&&method==='eth_getLogs')body.result=[];
  if(empty&&/\/(transactions|token-transfers|internal-transactions)$/.test(new URL(url).pathname)){
   body.items=[];body.next_page_params=null;
  }
  if(method==='eth_getBlockByNumber'&&params[1]===true){
   if(empty)body.result.transactions=[];
   if(omitBalanced&&params[0]==='0x9'){
    const common={blockNumber:'0x9',blockHash:H(9),gasPrice:'0x2',input:'0x'};
    body.result.transactions=[
     {...common,hash:H(101),transactionIndex:'0x0',from:B,to:address,value:'0xc8'},
     {...common,hash:H(102),transactionIndex:'0x1',from:address,to:C,value:'0xc2'}
    ];
   }
   edit(body.result);
  }
  if(omitBalanced&&method==='eth_getBlockTransactionCountByHash'&&params[0]===H(9))body.result='0x2';
  if(method==='eth_getBlockTransactionCountByHash'&&empty)body.result='0x0';
  return {...response,json:async()=>body};
 };
 return fetchHistory({fetcher},{compareRange:true});
}

test('Card 26: finalized bodies count both self legs, gas once even on failure, excluding traces, logs and withdrawals',async()=>{
 for(const [flags,legs] of [[{},2],[{self:true},3],[{failed:true},1]]){
  const r=await nativeScan(flags);
  assert.deepEqual(r.nativeWindow,{from:'8',to:'11',tipHash:H(11),status:'matched',legs,fees:2,feesWei:'12'});
  assert.equal(r.coverage,'partial');
  assert.equal(r.withdrawals.count,1);
  assert.equal(r.tokenWindow.logs,2);
 }
});

test('Card 26: missing bodies are unavailable, verified empty blocks have no direct effects',async()=>{
 const empty=await nativeScan({empty:true});
 assert.equal(empty.nativeWindow?.status,'empty',JSON.stringify(empty.issues));
 assert.equal(empty.nativeWindow.feesWei,'0');
 const missing=await nativeScan({empty:true,edit:block=>{if(block.number==='0x8')delete block.transactions;}});
 assert.equal(missing.nativeWindow.status,'unavailable');
 assert.equal(missing.nativeWindow.feesWei,undefined);
 assert.equal(missing.coverage,'partial');
});

test('Card 26: net zero omissions, omitted debit, wrong index, amount, duplicate, short body and fork all block acceptance',async()=>{
 for(const options of [
  {omitBalanced:true}, // missing pair, even when 6 Wei of gas would cancel its net
  {omitDebit:true},
  ...[
   txs=>{txs[1].to=address;},
   txs=>{txs[1].transactionIndex='0x0';},
   txs=>{txs[0].value='0xc9';},
   txs=>{txs[1].hash=txs[0].hash;},
   txs=>{txs.pop();},
   (txs,block)=>{block.parentHash=H(44);},
   txs=>{txs[1].type='0x3';}
  ].map(change=>({edit:block=>{if(block.number==='0xa')change(block.transactions,block);}}))
 ]){
  const r=await nativeScan(options);
  assert.deepEqual(r.issues,['native-window-conflict']);
  assert.equal(r.replay,null);
  assert.equal(r.restartRequired,true);
 }
});

test('Card 26: known older receipts constrain the full list even when recent RPC logs are empty or unavailable',async()=>{
 for(const unavailable of [false,true]){
  const scan=hiddenSelf=>{
   const p=card26Provider({finalHeight:140,protocol:true,hiddenSelf});
   return fetchHistory(p,{compareRange:true,fetcher:async(url,opts)=>{
    if(unavailable&&JSON.parse(opts.body||'{}').method==='eth_getLogs')
     return {ok:true,json:async()=>({id:1,jsonrpc:'2.0',result:null})};
    return p.fetcher(url,opts);
   }});
  };
  const clean=await scan(false);
  assert.equal(clean.tokenWindow?.from,'13',JSON.stringify(clean.issues));
  assert.equal(clean.tokenWindow.status,unavailable?'unavailable':'empty');
  assert.equal(clean.events.filter(e=>e.locator.kind==='log').length,2);
  assert.equal(clean.coverage,'partial');
  const conflict=await scan(true);
  assert.equal(conflict.replay===null,true,JSON.stringify(conflict.tokenWindow));
  assert.deepEqual(conflict.issues,['token-receipt-conflict']);
  assert.equal(conflict.restartRequired,true);
 }
});

test('Card 26: a trace index identifies one execution before its wallet legs are expanded',async()=>{
 const scan=change=>{
  const provider=card26Provider({protocol:true});
  return fetchHistory(provider,{compareRange:true,fetcher:async(url,opts)=>{
   const response=await provider.fetcher(url,opts);
   if(!new URL(url).pathname.endsWith('/internal-transactions'))return response;
   const page=await response.json();
   page.items=change(page.items[0]);
   return {...response,json:async()=>page};
  }});
 };
 const amounts=r=>r.events.filter(e=>e.locator.kind==='instruction').map(e=>e.quantityBaseUnits).sort();
 assert.deepEqual(amounts(await scan(t=>[t,{...t}])),['15']);
 assert.deepEqual(amounts(await scan(t=>[{...t,from:t.to}])),['-15','15']);
 assert.deepEqual(amounts(await scan(t=>[t,{...t,index:3,from:t.to,to:t.from}])),['-15','15']);
 for(const alter of [t=>({from:t.to,to:t.from}),()=>({success:false}),()=>({success:false,timestamp:null}),()=>({error:'reverted'}),
  ()=>({value:'0'}),()=>({from:{hash:C}}),()=>({type:'create'})]){
  for(const reverse of [false,true]){
   const r=await scan(t=>{const rows=[t,{...t,...alter(t)}];return reverse?rows.reverse():rows;});
   assert.deepEqual(r.issues,['trace-conflict']);
   assert.equal(r.replay,null);
   assert.equal(r.restartRequired,true);
  }
 }
});
