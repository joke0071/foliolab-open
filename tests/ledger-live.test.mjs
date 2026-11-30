import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCSV} from '../src/csv-import.js';
import {parseLedgerLiveCSV,looksLikeLedgerLiveCSV,previewLedgerLive,LEDGER_LIVE_HEADERS} from '../src/ledger-live.js';
import {ledgerLiveMarkup} from '../src/ledger-live-ui.js';
import {historyEventId} from '../src/wallet-history-core.js';
import {ledgerCSV,nativeHeader,owner,txid,at,ledgerModel as model,ledgerEvidence as addEvidence} from './ledger-live-fixture.mjs';
function freeze(v){if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
test('Native twelve-column dialect reuses parser, UTF8 BOM, quoted commas and exact decimals',()=>{const d=parseLedgerLiveCSV('\uFEFF'+ledgerCSV([{'Account Name':'Synthetic, wallet','Operation Amount':'0.000000000000000001','Operation Fees':'0'}]));assert.deepEqual(LEDGER_LIVE_HEADERS,nativeHeader.split(','));assert.equal(looksLikeLedgerLiveCSV(parseCSV(ledgerCSV())),true);assert.equal(d.operations[0].accountName,'Synthetic, wallet');assert.equal(d.operations[0].amountExact,'0.000000000000000001');assert.equal(d.operations[0].feeExact,'0');assert.equal(d.writeEnabled,false);});
test('Incomplete or future schemas stay quarantined instead of generic trade mapping',()=>{assert.equal(looksLikeLedgerLiveCSV({headers:['Operation Date','Operation Hash']}),true);assert.equal(looksLikeLedgerLiveCSV({headers:['date','type','quantity']}),false);assert.throws(()=>parseLedgerLiveCSV(ledgerCSV().replace('Account xpub','Future field')),/12-Spalten/);assert.throws(()=>parseLedgerLiveCSV(ledgerCSV().replace('Operation Date','Operation Date,Extra').replace(at,at+',extra')),/CSV|12-Spalten/);assert.throws(()=>parseLedgerLiveCSV(ledgerCSV().replace('Operation Fees','Operation Amount')),/doppelte/);});
test('All native statuses/types preserve observations and never become economic movements',()=>{const types=['IN','OUT','FEES','DELEGATE','UNDELEGATE','WITHDRAW_UNBONDED','SWAP'];const d=parseLedgerLiveCSV(ledgerCSV(types.map((type,i)=>({'Operation Type':type,Status:i===0?'Failed':'Confirmed','Operation Amount':'4'}))));const m=freeze(model()),before=JSON.stringify(m),p=previewLedgerLive(m,d);assert.equal(p.ready,false);assert.equal(p.writeEnabled,false);assert.equal(p.operations.length,7);assert.match(p.operations[0].issues.join(' '),/Fehlgeschlagen/);assert.match(p.operations.at(-1).issues.join(' '),/Unbekannter Operationstyp/);assert.equal(JSON.stringify(m),before);});
test('Blank fees/countervalues stay unknown; no inferred EUR price or zero',()=>{const d=parseLedgerLiveCSV(ledgerCSV([{'Operation Fees':'','Countervalue at Operation Date':'','Countervalue at CSV Export':'','Operation Amount':''}]));const row=d.operations[0];assert.equal(row.feeExact,null);assert.equal(row.counterAtOperation,null);assert.equal(row.counterAtExport,null);assert.equal(row.amountExact,null);assert.match(row.issues.join(' '),/Keine belegte Menge/);const html=ledgerLiveMarkup(model(),previewLedgerLive(model(),d)).review;assert.match(html,/unbekannt/);assert.match(html,/Kein Kaufpreis, Einstandswert oder Steuerbeleg/);});
test('Stable observation identity excludes export countervalues/account names; same hash does not collapse operations',()=>{const a=parseLedgerLiveCSV(ledgerCSV()),b=parseLedgerLiveCSV(ledgerCSV([{'Account Name':'Renamed','Countervalue at CSV Export':'999999'}]));assert.equal(a.operations[0].observationId,b.operations[0].observationId);assert.equal(a.scopes[0].id,b.scopes[0].id);const d=parseLedgerLiveCSV(ledgerCSV([{}, {'Operation Type':'OUT'}, {'Currency Ticker':'ETH'}, {'Account xpub':'another synthetic owner'}]));assert.equal(new Set(d.operations.map(x=>x.observationId)).size,4);assert.equal(d.operations.length,4);});
test('Identical rows are retained and explicitly ambiguous, not arbitrarily deduplicated',()=>{const d=parseLedgerLiveCSV(ledgerCSV([{},{}]));assert.equal(d.operations.length,2);assert.equal(d.operations[0].observationId,d.operations[1].observationId);assert.ok(d.operations.every(r=>r.issues.some(i=>i.includes('Identische Exportzeilen'))));});
test('Invalid dates, missing identity, unknown status, negative/overprecise/localized numbers remain visible blockers',()=>{for(const row of [{'Operation Date':'2025-02-30T12:00:00.000Z'},{'Operation Date':'2025-01-01T12:00:00+01:00'},{'Account xpub':''},{Status:'Pending'},{'Operation Amount':'-1'},{'Operation Amount':'1,23'},{'Operation Amount':'0.0000000000000000001'},{'Operation Fees':'-1'}]){const d=parseLedgerLiveCSV(ledgerCSV([row]));assert.ok(d.operations[0].issues.length,JSON.stringify(row));assert.equal(previewLedgerLive(model(),d).ready,false);}});
test('Explicit mapping never infers from ticker; missing/foreign/stale mappings cannot enable writes',()=>{const m=model(),d=parseLedgerLiveCSV(ledgerCSV()),scope=d.scopes[0].id;assert.equal(previewLedgerLive(m,d).operations[0].positionId,null);const p=previewLedgerLive(m,d,{[scope]:'wallet'});assert.equal(p.operations[0].network,'btc');assert.equal(p.writeEnabled,false);assert.throws(()=>previewLedgerLive(m,d,{[scope]:'stale'}),/Wallet/);assert.throws(()=>previewLedgerLive(m,d,{stale:'wallet'}),/veraltet/);m.positions[0].wallet.address='another';assert.match(previewLedgerLive(m,d,{[scope]:'wallet'}).operations[0].issues.join(' '),/Eigentumsbezug/);});
test('Existing wallet event IDs and N:1 Bittr grouping are reused; no double posting or cost-basis import',()=>{const m=freeze(addEvidence(model())),d=freeze(parseLedgerLiveCSV(ledgerCSV())),before=JSON.stringify(m),p=previewLedgerLive(m,d,{[d.scopes[0].id]:'wallet'}),row=p.operations[0];assert.equal(row.walletReferences.length,1);assert.equal(row.walletReferences[0].quantityBaseUnits,'2480000');assert.deepEqual(row.purchaseEvidence,{status:'exact',receiptCount:2,netBTC:'0.0248',fiatEUR:'1000'});assert.equal(p.writeEnabled,false);assert.equal(JSON.stringify(m),before);const foreign=structuredClone(m);foreign.walletHistory.sessions[0].walletKey='another-wallet';assert.equal(previewLedgerLive(foreign,d,{[d.scopes[0].id]:'wallet'}).operations[0].walletReferences.length,0);});
test('Preview HTML escapes imported account/hash/type fields and bounds visible rows',()=>{const d=parseLedgerLiveCSV(ledgerCSV(Array.from({length:75},(_,i)=>({'Account Name':'<img src=x onerror=alert(1)>','Operation Hash':'<svg onload=alert(2)>','Operation Type':String(i)})))),p=previewLedgerLive(model(),d),html=ledgerLiveMarkup(model(),p,{limit:50});assert.ok(!html.mapping.includes('<img'));assert.ok(!html.review.includes('<svg'));assert.ok(html.review.includes('&lt;svg'));assert.equal((html.review.match(/class="performance-details"/g)||[]).length,50);assert.match(html.review,/Weitere 25/);assert.throws(()=>ledgerLiveMarkup(model(),p,{limit:0}));});
test('Source/parser/resource limits fail without touching portfolio data',()=>{const m=model(),before=JSON.stringify(m);assert.throws(()=>parseLedgerLiveCSV('x'.repeat(2_000_001)),/2 MB/);const d=parseLedgerLiveCSV(ledgerCSV());assert.throws(()=>previewLedgerLive(m,{...d,scopes:Array(101).fill(d.scopes[0])}),/Vorschau/);assert.match(parseLedgerLiveCSV(ledgerCSV([{'Account xpub':'x'.repeat(301)}])).operations[0].issues.join(' '),/Kontoidentität ungültig/);assert.equal(JSON.stringify(m),before);});
test('Foreign ownership or contradictory asset cannot borrow existing wallet or purchase references',()=>{
 const m=freeze(addEvidence(model()));
 for(const patch of [{'Account xpub':'another owner'},{'Currency Ticker':'ETH'},{'Account xpub':''}]){
  const d=parseLedgerLiveCSV(ledgerCSV([patch])),p=previewLedgerLive(m,d,{[d.scopes[0].id]:'wallet'});
  assert.ok(p.operations[0].issues.length);assert.deepEqual(p.operations[0].walletReferences,[]);assert.equal(p.operations[0].purchaseEvidence,null);
 }
 // A valid and a foreign scope may target the same wallet without leaking its cached references.
 const d=parseLedgerLiveCSV(ledgerCSV([{}, {'Account xpub':'another owner'}]));
 const p=previewLedgerLive(m,d,Object.fromEntries(d.scopes.map(s=>[s.id,'wallet'])));
 assert.equal(p.operations[0].walletReferences.length,1);assert.equal(p.operations[1].walletReferences.length,0);assert.equal(p.operations[1].purchaseEvidence,null);
});
test('Unsupported token identity stays unresolved even when ticker, account and hash agree',()=>{
 const m=addEvidence(model());m.positions[0].wallet.chain='erc20';m.positions[0].wallet.chainId=1;m.positions[0].wallet.contract='0x'+'1'.repeat(40);
 const d=parseLedgerLiveCSV(ledgerCSV()),p=previewLedgerLive(m,d,{[d.scopes[0].id]:'wallet'});
 assert.match(p.operations[0].issues.join(' '),/Token-/);assert.equal(p.operations[0].walletReferences.length,0);assert.equal(p.operations[0].purchaseEvidence,null);
});
test('Imported control characters are blocked, while hostile labels remain inert text',()=>{
 for(const name of ['with\ttab','with\u0000nul'])assert.match(parseLedgerLiveCSV(ledgerCSV([{'Account Name':name}])).operations[0].issues.join(' '),/Kontoname ungültig/);
 const d=parseLedgerLiveCSV(ledgerCSV([{'Account Name':'=IMPORTXML("https://invalid.test")'}]));
 assert.match(ledgerLiveMarkup(model(),previewLedgerLive(model(),d)).mapping,/=IMPORTXML\(&quot;/);
});

test('AP02 keeps the Ledger Live provenance of a moved header and source amount',async()=>{
 const {inspectCSVBytes}=await import('../src/csv-intake.js');
 const csv='Preamble\n'+ledgerCSV([{'Operation Amount':'0.0001','Operation Hash':'00009'}]);
 const source=inspectCSVBytes(new TextEncoder().encode(csv));
 assert.equal(source.kind,'ledger');
 assert.equal(source.document.operations[0].line,3);
 assert.equal(source.document.operations[0].txid,'00009');
 assert.equal(source.document.operations[0].amountExact,'0.0001');
});

test('AP04 Ledger Live separates recipient principal, already included fees and sender fees',()=>{
 const m=addEvidence(model()),history=m.walletHistory.sessions[0];
 const incoming=history.events[0],inFile=ledgerCSV([{'Operation Fees':'0.0005'}]);
 const check=text=>{
  const document=parseLedgerLiveCSV(text);
  return previewLedgerLive(m,document,{[document.scopes[0].id]:'wallet'}).operations.map(row=>row.movement);
 };
 assert.deepEqual(check(inFile),[{walletDelta:'0.0248',principal:'0.0248',ownFee:'0',includedFee:false}]);
 const event=(changes,kind)=>{
  const value={...incoming,...changes,locator:{kind,index:'0',subindex:'0'}};
  delete value.id;
  return {...value,id:historyEventId(value)};
 };
 const tx='c'.repeat(64);
 const debit=event({txid:tx,type:'internal_transfer',quantityBaseUnits:'-1480000'},'vin');
 const change=event({txid:tx,type:'internal_transfer',quantityBaseUnits:'470000'},'vout');
 const fee=event({txid:tx,type:'fee',quantityBaseUnits:'-10000',includedInEventId:debit.id},'fee');
 history.events.push(debit,change,fee);
 const csv=(type,amount,fees='')=>({'Operation Type':type,'Operation Amount':amount,'Operation Fees':fees,'Operation Hash':tx});
 const out=csv('OUT','0.0101','0.0001'),feeRow=csv('FEES','0.0001');
 const [cash,fees]=check(ledgerCSV([out,feeRow]));
 assert.deepEqual(cash,{walletDelta:'-0.0101',principal:'0.01',ownFee:'0.0001',includedFee:true});
 assert.deepEqual(fees,{walletDelta:'0',principal:'0',ownFee:'0',includedFee:true});
 assert.deepEqual(check(ledgerCSV([feeRow,out])),[fees,cash]);
 assert.deepEqual(check(ledgerCSV([{...out,Status:'Failed'},feeRow])),[null,null]);
 assert.deepEqual(check(ledgerCSV([csv('OUT','0.0101','0.011')])),[null]);
 assert.deepEqual(check(ledgerCSV([csv('OUT','0.0101','0.0002')])),[null]);
 assert.deepEqual(check(ledgerCSV([csv('OUT','0.010100000000000001','0.0001')])),[null]);
 assert.deepEqual(check(ledgerCSV([out,{...out,'Operation Date':'2025-01-01T12:00:01.000Z'}])),[null,null]);
 const separate='d'.repeat(64);
 history.events.push(event({txid:separate,type:'fee',quantityBaseUnits:'-10000'},'fee'));
 assert.deepEqual(check(ledgerCSV([{...feeRow,'Operation Hash':separate}])),
  [{walletDelta:'-0.0001',principal:'0',ownFee:'0.0001',includedFee:false}]);
});
