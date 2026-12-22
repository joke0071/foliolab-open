import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,economic} from './shared-import-fixture.mjs';
import {bitpandaCreditFile,bitpandaCreditRow,bitpandaCreditWallet} from './p0-multi-csv-fixture.mjs';
import {initialDepositReview,previewInitialDeposits,approveInitialDeposits,sharedImportSources,sharedSourceKey,
 mixedReviewTargets,selectedSourceConflict,readSharedImportFiles,previewSharedImport,confirmSharedImport,draftSharedImportIdentity,planBookingFileSelection} from '../src/shared-import.js';
import {inspectCSVBytes} from "../src/csv-intake.js";
import {ap02SmallFiles,ap02LargeFiles,ap02Defects} from "./ap02-intake-fixture.mjs";
import {krakenCSV} from "./kraken-ledger-fixture.mjs";
import {ledgerCSV} from "./ledger-live-fixture.mjs";
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {backup,safeImport,blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {csvUndoReceipt,undoCSV} from '../src/csv-batch.js';
import {importCSV} from '../src/csv-import.js';
const expected={wallet:'0.0248',p0:'100',p1:'3',p2:'0.00000083',bp0:'3.1',bp1:'99',etf:'2',cash:'78.25'};
const perms=a=>a.length?a.flatMap((v,i)=>perms(a.filter((_,j)=>i!==j)).map(p=>[v,...p])):[[]];
test('joint review requires distinct provider groups and matching targets, including on portable replay',()=>{
 const {m,files,choices}=fixture(),initial=JSON.stringify(m);
 const sources=readSharedImportFiles([0,2,4,6,8,9].map(i=>files[i]));
 const docs=sources.documents;
 assert.equal(planBookingFileSelection(m,docs,{}).count,2);
 assert.equal(mixedReviewTargets(m,docs),true);
 assert.equal(mixedReviewTargets(blankModel(),docs),false);
 assert.equal(mixedReviewTargets({...m,walletHistory:undefined},docs),false);
 assert.equal(mixedReviewTargets(m,docs.slice(0,2)),false); // Bittr and Ledger share a single ownership check.
 assert.equal(mixedReviewTargets(m,docs.slice(-2)),false); // Depot and cash are one provider.
 assert.equal(mixedReviewTargets(m,docs.slice(2,4)),true);
 assert.equal(mixedReviewTargets({...m,positions:m.positions.filter(p=>p.kind==='etf')},docs.slice(2,4)),false);
 const plan=previewSharedImport(m,sources,choices);
 const draft=confirmSharedImport(m,sources,choices,plan,{confirmed:true,backupConfirmed:true});
 const restored=safeImport(JSON.parse(backup(draft,{includeHistory:true})));
 assert.equal(mixedReviewTargets(restored,[...docs].reverse()),true);
 assert.equal(previewSharedImport(restored,sources,choices).changed,false);
 assert.equal(JSON.stringify(m),initial);
});
test('mixed dispatch preserves the journal credit proof and requires all provider streams',async()=>{
 const {bitpandaCreditWallet,bitpandaCreditFile,bitpandaDependentPurchase,kraken}=await import('./p0-multi-csv-fixture.mjs');
 const docs=files=>readSharedImportFiles(files.map(({name,buffer})=>({name,bytes:buffer}))).documents;
 const credit=docs([bitpandaCreditFile(),kraken(false)]);
 const trade=docs([bitpandaCreditFile([bitpandaDependentPurchase]),kraken(false)]);
 const {m,files}=fixture();
 for(const model of [bitpandaCreditWallet(),m]){
  const before=JSON.stringify(model);
  assert.equal(mixedReviewTargets(model,credit),false);
  const offer=planBookingFileSelection(model,credit,{}).findings.find(f=>f.fiatCredit).fiatCredit;
  assert.deepEqual([offer.gross,offer.fee,offer.net],['100.75','0.25','100.5']);
  assert.equal(JSON.stringify(model),before);
 }
 assert.equal(mixedReviewTargets(m,trade),true);
 assert.equal(mixedReviewTargets(bitpandaCreditWallet(),trade),false);
 for(const id of ['p0','p1','bp0','bp1']){
  // The other exchange still has both ETH and EUR. Neither can fill this gap.
  const model={...m,positions:m.positions.filter(p=>p.id!==id)};
  assert.equal(mixedReviewTargets(model,trade),false);
 }
 const earn={name:'earn.csv',buffer:Buffer.from(krakenCSV([{txid:'SYN-EARN',refid:'SYN-REWARD',type:'earn',subtype:'reward',
  asset:'ETH',wallet:'earn',amount:'1',fee:'0',balance:'1',feecurrency:'ETH'}]))};
 const dual=docs([bitpandaCreditFile([bitpandaDependentPurchase]),kraken(false),earn]);
 assert.equal(mixedReviewTargets(m,dual),false);
 const conflicting=readSharedImportFiles([files[4],{name:'changed.csv',text:files[4].text.replace('spot,-100','spot,-101')}]).documents;
 assert.equal(mixedReviewTargets(m,[credit[0],...conflicting]),true,'conflicting sources stay in the shared rejection path');
});
test('mixed EUR credit proof stays in the journal only with a verified Kraken FX fee leg',async()=>{
 const {fxFile,fxFunding,fxConversion}=await import('./kraken-fiat-exchange-fixture.mjs');
 const inspect=({name,buffer})=>inspectCSVBytes(buffer,{name});
 const model=planBookingFileSelection(bitpandaCreditWallet(),[inspect(fxFile(fxFunding))],{}).draft;
 const before=JSON.stringify(model),credit=inspect(bitpandaCreditFile([bitpandaCreditRow])),fx=inspect(fxFile());
 for(const docs of [[credit,fx],[fx,credit]]){
  assert.equal(mixedReviewTargets(model,docs),false);
  const plan=planBookingFileSelection(model,docs,{});
  assert.equal(plan.count,1);
  assert.equal(plan.draft.journalEntries.find(j=>j.krakenFiatExchange).krakenFiatExchange.fee,'0.025');
  assert.equal(plan.findings.length,1);
  const {gross,fee,net}=plan.findings[0].fiatCredit;
  assert.deepEqual([gross,fee,net],['100.75','0.25','100.5']);
 }
 const [eur,usd,fee]=fxConversion;
 for(const rows of [[eur,usd],[eur,usd,{...fee,amount:'-0.026'}],[eur,usd,{...fee,txid:eur.txid}]]){
  assert.equal(mixedReviewTargets(model,[credit,inspect(fxFile(rows))]),true);
 }
 assert.equal(mixedReviewTargets(model,[inspect(bitpandaCreditFile()),fx]),true);
 assert.equal(mixedReviewTargets(model,[credit,inspect(fxFile([...fxFunding,...fxConversion]))]),true);
 const changed=inspect(bitpandaCreditFile([{...bitpandaCreditRow,'Amount Fiat':'101.75','Amount Asset':'101.5'}]));
 assert.equal(mixedReviewTargets(model,[credit,fx,changed]),true);
 assert.equal(JSON.stringify(model),before);
});
test('missing targets cannot turn contradictory selected receipts into a partial journal import',async()=>{
 const {bitpandaCreditWallet,bitpandaCreditFile,bitpandaCreditRow,kraken,depot,csvFile}=await import('./p0-multi-csv-fixture.mjs');
 const {original,duplicate,foreign,otherBranch}=await import('./ap43-rd2-identity-fixture.mjs');
 const docs=files=>files.map(({name,buffer})=>inspectCSVBytes(buffer,{name}));
 const model=bitpandaCreditWallet(),before=JSON.stringify(model);
 const credit=bitpandaCreditFile(),edit={...bitpandaCreditRow,'Amount Fiat':'101.75','Amount Asset':'101.5'};
 const changed={...bitpandaCreditFile([edit]),name:'changed.csv'};
 for(const [other,count] of [[[kraken(false),depot],5],[[kraken(false,'USD')],4]]){
  const valid=docs([credit,...other]);
  assert.equal(mixedReviewTargets(model,valid),false);
  const journal=planBookingFileSelection(model,valid,{});
  assert.equal(journal.count,count);
  assert.ok(journal.findings.some(f=>f.fiatCredit));
  for(const files of [[credit,changed,...other],[...other,changed,credit]]){
   const inputs=docs(files);
   assert.equal(mixedReviewTargets(model,inputs),true);
   const conflict=selectedSourceConflict(inputs);
   assert.equal(conflict.nativeId,bitpandaCreditRow['Transaction ID']);
   assert.equal(conflict.line,4);
  }
 }
 // Keep existing explicit partial reviews, provider namespaces and separate fills.
 const fill=id=>csvFile(id+'.csv',nativeFlatexCSV('depot',[{5:'1',8:id}]));
 for(const [files,count] of [[[original,otherBranch],1],[[original,duplicate,foreign],3],
  [[fill('A'),fill('B'),kraken(false)],6],[[bitpandaCreditFile([bitpandaCreditRow,edit]),kraken(false,'USD'),depot],5]]){
  const inputs=docs(files);
  assert.equal(mixedReviewTargets(model,inputs),false);
  assert.equal(planBookingFileSelection(model,inputs,{}).count,count);
 }
 assert.equal(JSON.stringify(model),before);
});
function depositDocuments(kraken={},bitpanda={}){
 const rows=[1,2,3].map(n=>({...bitpandaCreditRow,'Transaction ID':'BP-'+n,Timestamp:'2025-01-0'+n+'T02:00:00.000Z',
  'Amount Fiat':'50','Amount Asset':'50',Fee:'0','Fee asset':'EUR','Fee percent':'0',Spread:'0','Spread Currency':'EUR',
  'Asset market price currency':'EUR','Tax Fiat':'0',...(n===2?bitpanda:{})}));
 const text=krakenCSV([{txid:'K-1',refid:'deposit-1',type:'deposit',subtype:'',subclass:'fiat',asset:'EUR',wallet:'spot',
  amount:'100',balance:'100',fee:'0',feeusd:'0',feecurrency:'EUR',...kraken}]);
 return readSharedImportFiles([{name:'k.csv',text},{name:'bp.csv',bytes:bitpandaCreditFile(rows).buffer}]).documents;
}
test('first deposits require explicit zero costs and consistent currencies on every row',()=>{
 const good=depositDocuments({feeusd:'0.00'},{'Fee percent':'0.0'});
 for(const model of [blankModel(),bitpandaCreditWallet()]){
  assert.equal(initialDepositReview(model,good),'first');
  const exclude=docs=>{
   assert.equal(initialDepositReview(model,docs),undefined);
   assert.equal(previewInitialDeposits(model,docs),undefined);
  };
  for(const docs of [depositDocuments({},{'Fee percent':'1'}),depositDocuments({feeusd:'0.5'})]){
   assert.equal(mixedReviewTargets(model,docs),false);
   assert.equal(planBookingFileSelection(model,docs,{}).baseline,JSON.stringify(model));
  }
  for(const key of ['Fee percent','Fee','Spread','Tax Fiat'])for(const value of ['1','','-','?'])exclude(depositDocuments({},{[key]:value}));
  for(const key of ['Fee asset','Spread Currency','Asset market price currency'])for(const value of ['USD','','-'])exclude(depositDocuments({},{[key]:value}));
  for(const key of ['feeusd','fee'])for(const value of ['0.5','','-','?'])exclude(depositDocuments({[key]:value}));
  for(const feecurrency of ['USD','','-'])exclude(depositDocuments({feecurrency}));
  for(const type of ['buy','reward'])exclude(depositDocuments({},{'Transaction Type':type}));
  for(const type of ['trade','earn'])exclude(depositDocuments({type}));
 }
});
test('initial approval and confirmation compare the receipt with the verified journal, never display balances',()=>{
 const m=blankModel(),docs=depositDocuments(),sources=sharedImportSources(docs);
 const review=previewInitialDeposits(m,docs),before=JSON.stringify(m);
 const choices={external:true,opening:true,closing:'150'},wrong={...choices,closing:'123'};
 const consent={confirmed:true,backupConfirmed:true};
 assert.deepEqual(review.balances,{kraken:'100',bitpanda:'150'});
 review.balances.bitpanda='123';
 assert.throws(()=>approveInitialDeposits(m,sources,review,wrong),/Endbestand/);
 const plan=approveInitialDeposits(m,sources,review,choices);
 review.balances.bitpanda='124';
 assert.throws(()=>confirmSharedImport(m,sources,wrong,plan,consent),/erneut bestätigen/);
 assert.throws(()=>confirmSharedImport(m,sources,wrong,{...plan,choiceKey:sharedSourceKey(wrong)},consent),/Endbestand/);
 const modified=structuredClone(plan);
 modified.simulated.positions.find(p=>p.quantityExact==='150').quantityExact='123';
 assert.throws(()=>confirmSharedImport(m,sources,choices,modified,consent),/Entwurf geändert/);
 const result=confirmSharedImport(m,sources,choices,plan,consent);
 assert.deepEqual(result.positions.map(p=>p.quantityExact).sort(),['100','150']);
 assert.equal(result.bookings.length,4);assert.equal(JSON.stringify(m),before);
 const restored=safeImport(JSON.parse(backup(result,{includeHistory:true})));
 assert.equal(previewInitialDeposits(restored,docs).journal.count,0);
 for(const change of [{refid:'other'},{amount:'110',balance:'110'}]){
  for(const feeusd of ['0','0.5','']){
   const disputed=depositDocuments({...change,feeusd});
   assert.equal(initialDepositReview(restored,disputed),'conflict');
   assert.throws(()=>previewInitialDeposits(restored,disputed),/Ledger-ID/);
  }
 }
});
test('picker plan offers a documented Flatex occurrence without another financial event',async()=>{
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 const {prepareFlatexNetPreview}=await import('../src/flatex-net-settlement.js');
 const {bookingFileSelectionMarkup}=await import('../src/shared-import-ui.js');
 const {model,documents,assignments,options}=flatex();
 importCSV(model,prepareFlatexNetPreview(model,documents,assignments,options).preview);
 const before=JSON.stringify(model);
 const input=(name,text)=>inspectCSVBytes(new TextEncoder().encode(text),{name});
 const files=[
  input('Depot-Kopie.csv',nativeFlatexCSV('depot',[{0:'0099',5:'2',9:'10'}])),
  input('Konto.csv',nativeFlatexCSV('account',[{6:'-21,75'}])),
 ];
 const plan=planBookingFileSelection(model,files);
 assert.equal(plan.count,0);
 assert.equal(plan.evidenceUpdates,1);
 assert.match(bookingFileSelectionMarkup(plan.reports),/1 Beleg ergänzen/);
 assert.equal(JSON.stringify(model),before);
 assert.equal(plan.draft.bookings.length,1);
 assert.equal(plan.draft.bookings[0].netSettlement.depot.occurrences.length,2);
 assert.deepEqual(plan.draft.positions,model.positions);
 assert.deepEqual(plan.draft.journalEntries,model.journalEntries);
 const repeat=planBookingFileSelection(plan.draft,files);
 assert.equal(repeat.evidenceUpdates,0);
 assert.equal(repeat.draft,plan.draft);
});
test('picker plan provisions an exact EUR account and skips unrelated damaged or currency-open files',()=>{
 const document=(name,text)=>inspectCSVBytes(new TextEncoder().encode(text),{name});
 const header='date;type;position;quantity;price;fxRate;id;currency\n';
 const documents=[
  document('Stückdaten-offen.csv',header+'2025-01-03;deposit;Fremdwährung;11;1;1;open;?'),
  document('defekt.csv',header+'"nicht-geschlossen'),
  document('Reserve.csv',header+'2025-01-02;deposit;Reserve;23;1;1;reserve;EUR'),
 ];
 const model=blankModel(),before=JSON.stringify(model),plan=planBookingFileSelection(model,documents);
 assert.equal(JSON.stringify(model),before);
 assert.equal(plan.count,1);
 assert.equal(plan.draft.positions[0].quantityExact,'23');
 assert.equal(plan.draft.accounts[0].name,'Reserve');
 assert.equal(plan.draft.bookings[0].importSource.accountId,plan.draft.accounts[0].id);
 assert.equal(plan.reports.filter(report=>report.blocked).length,2);
 assert.match(plan.reports.find(report=>report.files[0]==='Stückdaten-offen.csv').blocked,/Betragswährung/);
 const repeated=planBookingFileSelection(plan.draft,[...documents].reverse());
 assert.equal(repeated.count,0);
 assert.equal(repeated.draft,plan.draft);
 assert.equal(repeated.reports.find(report=>!report.blocked).duplicates,1);
});
test('five native providers: 120 file orders, one complete draft, overlaps, restore, replay and exact undo',()=>{
 let canonical;
 for(const order of perms(['bittr','ledger','kraken','bitpanda','flatex'])){
  const f=fixture(),before=JSON.stringify(f.m),files=order.flatMap(k=>f.files.filter(file=>file.name.includes(k))),sources=readSharedImportFiles(files);
  const plan=previewSharedImport(f.m,sources,f.choices,{at:'2026-11-05T13:00:00Z'});assert.equal(JSON.stringify(f.m),before);assert.equal(plan.changed,true);
  const m=confirmSharedImport(f.m,sources,f.choices,plan,{confirmed:true,backupConfirmed:true});
  assert.deepEqual(Object.fromEntries(m.positions.map(p=>[p.id,p.quantityExact])),expected);assert.equal(m.bookings.length,6);assert.equal(m.externalCashFlows.length,1);assert.equal(m.externalCashFlows[0].amountExactEUR,'1000');
  assert.equal(m.bookings.find(b=>b.notes.startsWith('Kraken-Gebühr')).quantityExact,'0.00000017');assert.equal(m.bookings.find(b=>b.netSettlement).feeEUR,null);assert.equal(m.bookings.find(b=>b.netSettlement).taxEUR,null);
  const state=economic(m);if(canonical)assert.deepEqual(state,canonical);else canonical=state;
  const restored=safeImport(JSON.parse(backup(m,{includeHistory:true})));assert.deepEqual(economic(restored),state);
  const repeat=previewSharedImport(restored,sources,f.choices);assert.equal(repeat.changed,false);assert.throws(()=>confirmSharedImport(restored,sources,f.choices,repeat,{confirmed:true,backupConfirmed:true}),/keine neuen/);
  undoCSV(m,csvUndoReceipt(before,m));assert.equal(JSON.stringify(m),before);
 }
});
test('any blocked provider cancels the whole draft; baseline, choices, source, consent and prepared draft are bound',()=>{
 const f=fixture(),sources=readSharedImportFiles(f.files),before=JSON.stringify(f.m),p=previewSharedImport(f.m,sources,f.choices);
 for(const flags of [{},{confirmed:true},{backupConfirmed:true}])assert.throws(()=>confirmSharedImport(f.m,sources,f.choices,p,flags));
 const c=structuredClone(f.choices);c.bitpanda.expectedClosing.bp0='999';assert.throws(()=>previewSharedImport(f.m,sources,c),/Bitpanda/);assert.equal(JSON.stringify(f.m),before);
 f.m.settings.showSmall=!f.m.settings.showSmall;assert.throws(()=>confirmSharedImport(f.m,sources,f.choices,p,{confirmed:true,backupConfirmed:true}),/erneut/);f.m=JSON.parse(before);
 assert.throws(()=>confirmSharedImport(f.m,sources,c,p,{confirmed:true,backupConfirmed:true}),/erneut/);
 const changed=structuredClone(sources);changed.files[0].name='changed';assert.throws(()=>confirmSharedImport(f.m,changed,f.choices,p,{confirmed:true,backupConfirmed:true}),/erneut/);
 p.simulated.positions[0].quantityExact='0';assert.throws(()=>confirmSharedImport(f.m,sources,f.choices,p,{confirmed:true,backupConfirmed:true}),/Entwurf/);
 assert.equal(JSON.stringify(f.m),before);
});
test('unsupported, oversized, and mixed malformed files never silently drop a source',()=>{
 const f=fixture();assert.throws(()=>readSharedImportFiles([...f.files,{name:'unknown.csv',text:'a,b\n1,2'}]),/Nicht unterstützt/);
 assert.throws(()=>readSharedImportFiles(Array(21).fill(f.files[0])),/20/);
 assert.throws(()=>readSharedImportFiles([{name:'large.csv',text:'x'.repeat(2000001)}]),/2 MB/);
});

test('AP02 reads every original profile as bytes and retains source fields and physical lines',()=>{
 const files=ap02SmallFiles();
 const expected=files.map(({name,kind,rows})=>({name,kind,rows}));
 const forward=readSharedImportFiles(files),reverse=readSharedImportFiles([...files].reverse());
 assert.deepEqual(forward.files,expected);
 assert.deepEqual(forward.documents,[...reverse.documents].reverse());
 const [depot,konto,panda,,,,generic,native,report]=forward.documents;
 assert.equal(depot.document.encoding,'windows-1252');assert.equal(depot.document.type,'depot');
 assert.equal(depot.document.rows[0].values.transactionReference,'0003');
 assert.equal(depot.document.rows[0].values.depot,'000-SYN');
 assert.equal(depot.document.rows[0].values.description,'Synthetischer Ölpreis €\r\nzweite Zeile');
 assert.equal(depot.document.rows[0].values.unit,'Stk.');
 assert.equal(depot.document.rows[0].values.priceCurrency,'');
 assert.equal(depot.sourceRows[0].cells.at(-1),'Originalwert');
 assert.equal(konto.document.type,'account');assert.equal(konto.document.rows[0].values.amountCurrency,'');
 assert.match(konto.findings[0].message,/Währung unbekannt/);
 assert.equal(panda.document.preambleRecords,5);assert.equal(panda.headerLine,7);
 assert.deepEqual(panda.document.rows.map(r=>r.line),[8,9,10,11]);
 assert.equal(panda.document.rows[0].values['Transaction ID'],'00021');
 assert.deepEqual(panda.document.rows.map(r=>r.numbers['Tax Fiat']),['0',null,null,null]);
 assert.equal(generic.document.rows[0].Notiz,'Größe, Zeile\n"zwei"');
 assert.deepEqual(generic.document.lines,[3]);assert.equal(generic.document.rows[0].ID,'0005');
 assert.equal(native.document.rows[0].id,'0006');assert.equal(report.kind,'flatex-report');
});

test('AP02 handles 10,000 data rows including 6,000 from one provider and keeps file limits',()=>{
 const files=ap02LargeFiles(),analysis=readSharedImportFiles(files);
 assert.deepEqual(analysis.files.map(f=>f.rows),[3000,3000,2500,1500]);
 assert.equal(analysis.documents[1].sourceRows.at(-1).line,3001);
 assert.equal(analysis.documents[2].sourceRows.at(-1).line,2506);
 assert.deepEqual(readSharedImportFiles([...files].reverse()).files.reverse(),analysis.files);
 const both=readSharedImportFiles(files.slice(0,2));
 assert.equal(both.kraken.reduce((sum,doc)=>sum+doc.rows.length,0),6000);
 const text='Date;Type;Quantity\n'+'1999-01-01;buy;01\n'.repeat(5000);
 assert.equal(inspectCSVBytes(new TextEncoder().encode(text)).rows,5000);
 assert.match(inspectCSVBytes(new TextEncoder().encode(text+'1999-01-01;buy;02\n')).findings[0].message,/5.000/);
});

test('AP02 reports syntax, conflicting required fields, missing currency and ambiguous profiles at their source',()=>{
 const inspect=text=>inspectCSVBytes(new TextEncoder().encode(text));
 const [kraken,conflict,currency]=ap02Defects().map(f=>inspectCSVBytes(f.bytes));
 assert.equal(kraken.kind,'kraken');assert.match(kraken.findings[0].message,/Kraken.*Spalten/);
 assert.equal(conflict.findings[0].line,2);assert.match(conflict.findings[0].message,/Widersprüchliche Pflichtspalten/);
 assert.deepEqual(currency.findings,[{line:2,message:'Betragswährung nicht bestimmbar.'}]);
 const kr=krakenCSV().split('\n'),leg=ledgerCSV().split('\n');
 assert.match(inspect(kr[0]+','+leg[0]+'\n'+kr[1]+','+leg[1]).findings[0].message,/mehrdeutig/);
 const quoted=ap02SmallFiles()[2];
 const duplicate=new TextDecoder().decode(quoted.bytes).replace('Extra,','Fee asset,');
 assert.match(inspect(duplicate).findings[0].message,/Bitpanda.*doppelte Pflichtspalte/);
 const bad=inspect(kr[0]+'\n"nicht geschlossen');
 assert.equal(bad.kind,'kraken');assert.equal(bad.findings[0].line,2);assert.match(bad.findings[0].message,/Anführungszeichen/);
});

test('Flatex Beta depot and account stay distinct from malformed native exports',()=>{
 const inspect=text=>inspectCSVBytes(Buffer.from(text));
 const depot=inspect('Buchtag;Valuta;ISIN;Bezeichnung;Nominal;Buchungsinformationen;TA-Nr.;Kurs;Depot\n02.01.1999;04.01.1999;IE00SYNTH001;ETF;2;ORDER Kauf;0003;3,25;SYN-DEPOT');
 const account=inspect('Buchungstag;Valuta;Zahlungspfl.;Buchungsinformationen;TA.Nr.;Betrag\n02.01.1999;04.01.1999;SYN-PAYER;ORDER Kauf;0003;-6,50');
 for(const file of [depot,account]){
  assert.equal(file.kind,'flatex-beta');
  assert.equal(file.rows,1);
 }
 const native=nativeFlatexCSV();
 assert.equal(inspect(native).kind,'flatex');
 const malformed=inspect(native.replace('Nominal;;','Nominal;Stück;').replace('Kurs;;','Kurs;Kurswährung;'));
 assert.equal(malformed.kind,'flatex');
 assert.equal(malformed.failed,true);
});

const ap03Files=(count,name='synthetic-export.csv')=>readSharedImportFiles([{name,text:
 'Date,Type,ISIN,Quantity,Unit Price,Currency,Order ID\n'+Array(count).fill('2025-03-20,buy,IE00SYNTH001,2.00,13.50,EUR,SYN-ORDER').join('\n')
}]).documents;
const adoptAP03=(model,draft)=>({
 ...structuredClone(model),version:6,csvSourceState:draft.sourceState,
 providers:model.providers.concat(draft.proposed.providers),
 accounts:model.accounts.concat(draft.proposed.accounts),
 positions:model.positions.concat(draft.proposed.positions)
});

test('AP03 detached drafts on typed files support rename, complete overlap, extension and portable restore',()=>{
 const model=blankModel(),before=JSON.stringify(model);
 const smaller=ap03Files(2),larger=ap03Files(3),renamed=ap03Files(2,'renamed-export.csv');
 const withCoverage=(m,docs,end)=>{
  const probe=draftSharedImportIdentity(m,docs);
  return draftSharedImportIdentity(m,docs,{baseRevision:19,coverage:{[probe.views[0].key]:{from:'2021-01-01',to:end,complete:true}}});
 };
 for(const [initial,next,initialEnd,nextEnd] of [[smaller,larger,'2025-12-31','2026-12-31'],[larger,smaller,'2026-12-31','2025-12-31']]){
  const first=withCoverage(model,initial,initialEnd);
  assert.equal(first.baseRevision,19);
  assert.deepEqual(first.sourceState.links.map(link=>link.slot),Array.from({length:initial[0].rows},(_,i)=>i+1));
  assert.equal(first.groups.length,1);
  assert.equal(first.proposed.accounts.length,1);
  const port=adoptAP03(model,first),restored=safeImport(JSON.parse(backup(port)));
  assert.deepEqual(restored.csvSourceState,port.csvSourceState);
  assert.deepEqual(restored.positions.map(p=>p.id),port.positions.map(p=>p.id));
  const prior=JSON.stringify(restored),extended=withCoverage(restored,next,nextEnd);
  assert.equal(extended.rows.filter(r=>r.status==='new').length,initial===smaller?1:0);
  assert.deepEqual(extended.proposed,{providers:[],accounts:[],positions:[]});
  assert.deepEqual(extended.sourceState.links.map(link=>link.slot),[1,2,3]);
  assert.equal(JSON.stringify(restored),prior);
 }
 const initial=draftSharedImportIdentity(model,smaller),established=adoptAP03(model,initial);
 const repeat=draftSharedImportIdentity(established,renamed);
 assert.deepEqual(repeat.rows.map(r=>r.status),['duplicate','duplicate']);
 assert.deepEqual(repeat.sourceState,established.csvSourceState);
 assert.deepEqual(repeat.proposed,{providers:[],accounts:[],positions:[]});
 assert.deepEqual(draftSharedImportIdentity(established,larger).rows.map(r=>r.status),Array(3).fill('overlap-open'));
 assert.equal(JSON.stringify(model),before);
 const identicalFiles=draftSharedImportIdentity(model,smaller.concat(renamed));
 assert.equal(identicalFiles.sourceState.links.length,2);
 assert.equal(identicalFiles.rows.filter(row=>row.status==='duplicate').length,2);
});

test('AP03 reads retained Bittr, Ledger, Kraken, Bitpanda and Flatex evidence without proposing new records',()=>{
 const f=fixture(),sources=readSharedImportFiles(f.files),confirmed=confirmSharedImport(f.m,sources,f.choices,
  previewSharedImport(f.m,sources,f.choices),{confirmed:true,backupConfirmed:true});
 const restored=safeImport(JSON.parse(backup(confirmed,{includeHistory:true}))),before=JSON.stringify(restored);
 const draft=draftSharedImportIdentity(restored,sources.documents);
 assert.deepEqual(draft.decisions,[]);
 assert.deepEqual(draft.proposed,{providers:[],accounts:[],positions:[]});
 assert.equal(draft.rows.length,17);
 assert.ok(draft.rows.every(row=>row.status==='duplicate'),JSON.stringify(draft.rows.map(row=>[sources.files[row.fileIndex].kind,row.status])));
 assert.equal(draft.sourceState.links.length,0);
 assert.equal(JSON.stringify(restored),before);
});

test('AP03 preserves archived positions, asks once for ambiguous accounts and separates Kraken streams',()=>{
 const m=blankModel(),provider=createProvider({id:'synthetic',name:'Synthetischer Broker'});
 m.providers.push(provider);
 for(const id of ['main','second'])m.accounts.push(createAccount({id,providerId:provider.id,type:'securities',name:id},m));
 m.positions.push(createPosition({id:'existing-archived',providerId:provider.id,accountId:'second',kind:'etf',name:'Test ETF',isin:'IE00SYNTH001',archived:true},m));
 const docs=ap03Files(2),open=draftSharedImportIdentity(m,docs);
 assert.equal(open.decisions.length,1);assert.equal(open.proposed.positions.length,0);
 const selected=draftSharedImportIdentity(m,docs,{accounts:{[open.decisions[0].key]:'second'}});
 assert.deepEqual(selected.rows.map(row=>row.positionId),['existing-archived','existing-archived']);
 assert.equal(selected.proposed.positions.length,0);assert.equal(m.positions[0].archived,true);

 const kraken=readSharedImportFiles([{name:'synthetic-kraken.csv',text:krakenCSV([
  {asset:'XBT',feecurrency:'XBT'}, {txid:'SYNTHETIC-LEDGER-0',asset:'XXBT',feecurrency:'XXBT'},
  {asset:'BTC',wallet:'earn / liquid'},{asset:'ZEUR',subclass:'fiat',feecurrency:'ZEUR'},
  {asset:'USD',subclass:'fiat',feecurrency:'USD'}
 ])}]).documents;
 const k=draftSharedImportIdentity(blankModel(),kraken);
 assert.deepEqual(k.rows.map(r=>r.status),['new','duplicate','new','new','new']);
 assert.deepEqual(k.proposed.accounts.map(a=>[a.name,a.currency]),[['Spot','EUR'],['Earn','EUR'],['Fiatkonto EUR','EUR'],['Fiatkonto USD','USD']]);
 assert.equal(k.groups.length,1);assert.equal(k.groups[0].keys.length,4);
});

test('AP04 native CSV preserves five-provider bookings, source evidence and exact postings',async()=>{
 const {writeBookingCSV,readBookingCSV,previewBookingCSV}=await import('../src/booking-csv.js');
 const f=fixture(),sources=readSharedImportFiles(f.files);
 const plan=previewSharedImport(f.m,sources,f.choices,{at:'2026-11-05T13:00:00Z'});
 const model=confirmSharedImport(f.m,sources,f.choices,plan,{confirmed:true,backupConfirmed:true});
 model.settings.eodhdApiKey='SYNTHETIC-SECRET';
 const text=writeBookingCSV(model);
 assert.ok(!text.includes('SYNTHETIC-SECRET'));
 const document=inspectCSVBytes(new TextEncoder().encode(text)).document;
 const fresh=previewBookingCSV(blankModel(),document).draft;
 assert.deepEqual(economic(fresh),economic(model));
 assert.equal(writeBookingCSV(fresh),text);
 assert.equal(previewBookingCSV(fresh,document).draft,null);
 assert.equal(previewBookingCSV(model,document).draft,null);
 const repeated=previewSharedImport(fresh,sources,f.choices);
 assert.equal(repeated.changed,false);
 assert.deepEqual(repeated.events,plan.events);
 const kraken=plan.events.find(event=>event.legs.some(leg=>leg.account==='ap2'));
 assert.deepEqual(kraken.legs.find(leg=>leg.role==='fee'),{
  role:'fee',account:'ap2',asset:'asset:crypto%3Acg%3Abitcoin',deltaUnits:'-0.00000017',
  amount:null,currency:null,fx:null,eur:null,
 });
 assert.equal(kraken.terms.net,'-100');
 const bitpanda=plan.events.find(event=>event.legs.some(leg=>leg.account==='abp1'));
 assert.equal(bitpanda.terms.net,'-101');
 const wallet=plan.events.find(event=>event.legs.some(leg=>leg.account==='own'));
 assert.equal(wallet.legs[0].deltaUnits,null);
 assert.equal(wallet.terms.net,'-1000');
 const damaged=structuredClone(document);
 damaged.rows.pop();
 assert.throws(()=>readBookingCSV(damaged),/unvollständig/);
 assert.throws(()=>previewBookingCSV(f.m,document),/leeres FolioLab-Profil/);
});

test('AP04 Flatex depot-first, paired files and reverse input resolve the same economic event',async()=>{
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 const {prepareNativeFlatexPreview}=await import('../src/flatex-backfill.js');
 const {projectFlatexGroupedEvents}=await import('../src/shared-import.js');
 let expected;
 for(const mode of ['depot-first','paired','reverse']){
  const {documents,assignments,options,model:initial}=flatex();
  let model=initial;
  let provisional;
  if(mode==='depot-first'){
   const files=[{name:'synthetic-depot.csv',kind:'flatex',rows:1}];
   const flatex=[{name:files[0].name,document:documents[0]}];
   const depot=previewSharedImport(model,{files,flatex,kraken:[],bitpanda:[]},
    {flatex:{confirmed:true,assignments,options:{mode:'append'}}});
   [provisional]=depot.events;
   assert.deepEqual(provisional.legs.map(leg=>[leg.role,leg.deltaUnits]),[['asset','2']]);
   assert.equal(provisional.terms.net,null);
   model=depot.simulated;
   assert.equal(model.positions.find(p=>p.id==='cash').quantityExact,'100');
   const forged=structuredClone(model),source=forged.bookings[0].importSource,payload=JSON.parse(source.sourcePayload);
   payload.nativeDepotFields[5]='3';
   source.sourcePayload=JSON.stringify(payload);
   assert.throws(()=>safeImport(forged),/Depotbeleg widerspricht/);
  }
  if(mode==='reverse')documents.reverse();
  const selection=mode==='depot-first'?[documents[1]]:documents;
  const plan=prepareNativeFlatexPreview(model,selection,assignments,{...options,mode:mode==='depot-first'?'net-augment':'net'});
  assert.equal(plan.eligible,true,plan.reason);
  importCSV(model,plan.preview);
  const events=projectFlatexGroupedEvents(model,options.selectedIds);
  assert.equal(events.length,1);
  assert.deepEqual(events[0].legs.map(leg=>[leg.role,leg.deltaUnits,leg.amount]),[['asset','2','20'],['cash','0','-21.75']]);
  assert.equal(events[0].terms.feeMode,'unknown');
  assert.equal(events[0].evidence.length,2);
  if(provisional)assert.equal(events[0].eventId,provisional.eventId);
  if(expected)assert.deepEqual(events,expected);
  expected=events;
 }
});

test('AP04 Flatex grouped executions apply one cash leg, and savings-plan funding stays external',async()=>{
 const {twoFixture}=await import('./flatex-two-fill-fixture.mjs');
 const {threeFixture}=await import('./flatex-three-fill-fixture.mjs');
 const {fundingFixture}=await import('./flatex-funding-fixture.mjs');
 const preview=({model,documents,assignments,options},mode)=>{
  const flatex=documents.map((document,i)=>({name:'synthetic-flatex-'+i,document}));
  const files=flatex.map((file,i)=>({name:file.name,kind:'flatex',rows:documents[i].rows.length}));
  return previewSharedImport(model,{files,flatex,kraken:[],bitpanda:[]},
   {flatex:{confirmed:true,assignments,options:{...options,mode}}});
 };
 for(const [create,quantities,cash] of [[twoFixture,['1','2'],'-32'],[threeFixture,['1','2','3'],'-63']]){
  const [event]=preview(create(),'net').events;
  assert.deepEqual(event.legs.filter(leg=>leg.role==='asset').map(leg=>leg.deltaUnits),quantities);
  assert.deepEqual(event.legs.filter(leg=>leg.role==='cash').map(leg=>leg.amount),[cash]);
  assert.equal(event.evidence.length,quantities.length+1);
  assert.deepEqual(preview(create({reverse:true}),'net').events,[event]);
 }
 const events=preview(fundingFixture(),'net-funding').events;
 assert.equal(events.length,2);
 assert.deepEqual(events.flatMap(event=>event.legs.filter(leg=>leg.role==='cash').map(leg=>
  [event.terms.flow,leg.amount])).sort(),[['external','21.75'],['internal','-21.75']]);
});

test('AP04 Flatex cancellation keeps the original and exactly reverses proven share and net cash legs',async()=>{
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 const {prepareNativeFlatexPreview}=await import('../src/flatex-backfill.js');
 const {projectFlatexGroupedEvents}=await import('../src/shared-import.js');
 const {writeBookingCSV,readBookingCSV}=await import('../src/booking-csv.js');
 const {model,documents,assignments,options}=flatex();
 importCSV(model,prepareNativeFlatexPreview(model,documents,assignments,{...options,mode:'net'}).preview);
 const baseline=JSON.stringify(model),[original]=model.bookings,[journal]=model.journalEntries;
 const order='Storno ABR ORDER Kauf IE00SYNTH001 0009007199254740993';
 const files=[
  {name:'cancel-depot.csv',text:nativeFlatexCSV('depot',[{1:'05.01.1999',2:'07.01.1999',5:'-2',7:order,8:'SYN-STORNO-DEPOT',9:'10'}])},
  {name:'cancel-cash.csv',text:nativeFlatexCSV('account',[{0:'05.01.1999',1:'07.01.1999',4:order,5:'SYN-STORNO-CASH',6:'21,75'}])},
 ];
 const choice={flatex:{confirmed:true,assignments,options:{mode:'cancellation'}}};
 const sources=readSharedImportFiles(files),plan=previewSharedImport(model,sources,choice);
 const reversed=previewSharedImport(model,readSharedImportFiles([...files].reverse()),choice);
 assert.deepEqual(reversed.events,plan.events);
 assert.equal(JSON.stringify(model),baseline);
 const result=confirmSharedImport(model,sources,choice,plan,{confirmed:true,backupConfirmed:true});
 assert.deepEqual(result.positions.map(position=>position.quantityExact),['0','100']);
 assert.equal(result.externalCashFlows.length,0);
 assert.deepEqual(result.bookings.find(b=>b.id===original.id),original);
 assert.deepEqual(result.journalEntries.find(j=>j.id===journal.id),journal);
 const booking=result.bookings.find(b=>b.type==='flatex_cancellation'),entry=result.journalEntries.find(j=>j.id===booking.journalEntryId);
 assert.deepEqual(entry.postings.map(p=>[p.role,p.quantityDeltaExact,p.amountBookEURExact]),[
  ['asset','-2','-20'],['cash','21.75','21.75'],['unresolved-net-amount',null,'-1.75'],
 ]);
 assert.equal(booking.flatexCancellation.originalBookingId,original.id);
 assert.equal(plan.events[0].terms.reverses,projectFlatexGroupedEvents(model,options.selectedIds)[0].eventId);
 assert.deepEqual([booking.feeEUR,booking.taxEUR,booking.costsVerified],[null,null,false]);
 const csv=writeBookingCSV(result),restored=readBookingCSV(readSharedImportFiles([{name:'native.csv',text:csv}]).documents[0].document);
 assert.equal(writeBookingCSV(restored),csv);
 assert.equal(previewSharedImport(restored,sources,choice).changed,false);
 const renamedDepot={...files[0],name:'renewed-depot.csv',text:files[0].text.replace('0007;','0099;')};
 assert.equal(previewSharedImport(restored,readSharedImportFiles([renamedDepot,files[1]]),choice).changed,false);
 const forged=JSON.parse(backup(result,{includeHistory:true}));
 forged.bookings.find(b=>b.id===booking.id).flatexCancellation.originalBookingId='missing-order';
 assert.throws(()=>safeImport(forged),/widersprüchlich/);
 const differentCash=readSharedImportFiles([files[0],{...files[1],text:files[1].text.replace('21,75','21,76')}]);
 for(const invalid of [differentCash,readSharedImportFiles([files[0]])]){
  assert.throws(()=>previewSharedImport(model,invalid,choice),/Flatex/);
  assert.equal(JSON.stringify(model),baseline);
 }
});

test('AP04 Flatex statement income and tax change cash without creating shares or external funding',async()=>{
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 const {model,assignments}=flatex();
 const text=nativeFlatexCSV('account',[
  {4:'Zinsgutschrift',5:'SYN-INT',6:'4,25'},
  {4:'Kapitalertragsteuer',5:'SYN-TAX',6:'-1,17'},
 ]);
 const files=[{name:'synthetic-account.csv',text}],sources=readSharedImportFiles(files);
 const options={mode:'cash',openingDate:'1999-01-01',openingConfirmed:true};
 const choices={flatex:{confirmed:true,assignments,options}};
 const plan=previewSharedImport(model,sources,choices);
 assert.deepEqual(plan.simulated.positions.map(p=>p.quantityExact),['0','103.08']);
 assert.deepEqual(plan.events.map(event=>[event.subtype,event.legs[0].amount]).sort(),
  [['interest','4.25'],['tax','-1.17']]);
 assert.equal(plan.simulated.externalCashFlows.length,0);
 assert.equal(model.bookings.length,0);
 const imported=confirmSharedImport(model,sources,choices,plan,{confirmed:true,backupConfirmed:true});
 const restored=safeImport(JSON.parse(backup(imported)));
 assert.equal(previewSharedImport(restored,sources,choices).changed,false);
 assert.throws(()=>previewSharedImport(model,readSharedImportFiles([{name:'wrong-sign.csv',text:text.replace('-1,17','1,17')}]),choices),/eindeutig belegte EUR-Erträge/);
 assert.throws(()=>previewSharedImport(model,readSharedImportFiles([{name:'wrong-currency.csv',text:text.replace('EUR','CHF')}]),choices),/eindeutig belegte EUR-Erträge/);
});

test('AP04 Flatex split requires an exact signed piece change and independently bounded closing quantity',async()=>{
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 for(const [nominal,closing,ratio] of [['10','20',['2','1']],['-5','5',['1','2']]]){
  const {model,assignments}=flatex(),equity=model.positions[0];
  Object.assign(equity,{quantity:10,quantityExact:'10',costBasisEUR:100,costBasisExact:'100'});
  const text=nativeFlatexCSV('depot',[{5:nominal,7:'Split 1:2',8:'SYN-SPLIT',9:'0'}]);
  const sources=readSharedImportFiles([{name:'synthetic-split.csv',text}]);
  const options={mode:'split',openingDate:'1999-01-01',openingConfirmed:true,closingConfirmed:true,
   expectedClosing:{[equity.id]:closing}};
  const choices={flatex:{confirmed:true,assignments,options}};
  const plan=previewSharedImport(model,sources,choices),[event]=plan.events;
  assert.equal(plan.simulated.positions[0].quantityExact,closing);
  assert.equal(plan.simulated.positions[0].costBasisExact,'100');
  assert.equal(plan.simulated.positions[1].quantityExact,'100');
  assert.equal(event.kind,'CorporateAction');
  assert.deepEqual([event.terms.ratioNumerator,event.terms.ratioDenominator],ratio);
  assert.equal(event.legs[0].deltaUnits,nominal);
  const saved=confirmSharedImport(model,sources,choices,plan,{confirmed:true,backupConfirmed:true});
  const restored=safeImport(JSON.parse(backup(saved))),repeat=previewSharedImport(restored,sources,choices);
  assert.equal(repeat.changed,false);
  assert.deepEqual(repeat.events,plan.events);
  const wrong={flatex:{confirmed:true,assignments,options:{...options,expectedClosing:{[equity.id]:'19'}}}};
  assert.throws(()=>previewSharedImport(model,sources,wrong),/Stückdifferenz/);
  assert.equal(model.positions[0].quantityExact,'10');
 }
});

test('AP04 Flatex explicit ISIN change retains the holding, share count and basis',async()=>{
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 const {model,assignments}=flatex(),equity=model.positions[0];
 Object.assign(equity,{quantity:10,quantityExact:'10',costBasisEUR:100,costBasisExact:'100'});
 const text=nativeFlatexCSV('depot',[{5:'10',7:'ISIN-Wechsel von IE00SYNTH001 auf IE00SYNTH002',8:'SYN-ISIN',9:'0'}]);
 const sources=readSharedImportFiles([{name:'synthetic-isin.csv',text}]);
 const options={mode:'isin-change',openingDate:'1999-01-01',openingConfirmed:true,closingConfirmed:true,
  expectedClosing:{[equity.id]:'10'}};
 const choices={flatex:{confirmed:true,assignments,options}};
 const plan=previewSharedImport(model,sources,choices),[event]=plan.events;
 const changed=plan.simulated.positions.find(position=>position.id===equity.id);
 assert.deepEqual([changed.isin,changed.quantityExact,changed.costBasisExact],['IE00SYNTH002','10','100']);
 assert.deepEqual(event.terms,{fromAsset:'asset:security%3Aisin%3Aie00synth001',toAsset:'asset:security%3Aisin%3Aie00synth002'});
 assert.equal(event.legs[0].deltaUnits,'0');
 assert.equal(plan.simulated.positions[1].quantityExact,'100');
 assert.equal(model.positions[0].isin,'IE00SYNTH001');
 const saved=confirmSharedImport(model,sources,choices,plan,{confirmed:true,backupConfirmed:true});
 const copy=safeImport(JSON.parse(backup(saved))),repeat=previewSharedImport(copy,sources,choices);
 assert.equal(repeat.changed,false);
 assert.deepEqual(repeat.events,plan.events);
 const wrong={flatex:{confirmed:true,assignments,options:{...options,expectedClosing:{[equity.id]:'11'}}}};
 assert.throws(()=>previewSharedImport(model,sources,wrong),/unveränderten Endbestand/);
});

test('AP04 Flatex ISIN change preserves earlier settlements and later trades use the new instrument',async()=>{
 const {fixture:flatex}=await import('./flatex-net-fixture.mjs');
 const {prepareNativeFlatexPreview}=await import('../src/flatex-backfill.js');
 const {projectFlatexGroupedEvents}=await import('../src/shared-import.js');
 const {inspectFlatexNetPairs}=await import('../src/flatex-net-settlement.js');
 const {model,documents,assignments,options}=flatex();
 importCSV(model,prepareNativeFlatexPreview(model,documents,assignments,{...options,mode:'net'}).preview);
 const origEvent=projectFlatexGroupedEvents(model,options.selectedIds)[0];
 const original=model.bookings[0],journal=model.journalEntries[0];
 const source=readSharedImportFiles([{name:'synthetic-isin.csv',text:nativeFlatexCSV('depot',[
  {1:'05.01.1999',2:'07.01.1999',5:'2',7:'ISIN-Wechsel von IE00SYNTH001 auf IE00SYNTH002',8:'SYN-ISIN',9:'0'},
 ])}]);
 const choice={flatex:{confirmed:true,assignments,options:{mode:'isin-change',openingDate:'1999-01-01',
  openingConfirmed:true,closingConfirmed:true,expectedClosing:{etf:'2'}}}};
 const plan=previewSharedImport(model,source,choice);
 const saved=confirmSharedImport(model,source,choice,plan,{confirmed:true,backupConfirmed:true});
 const restored=safeImport(JSON.parse(backup(saved)));
 assert.deepEqual(restored.bookings.find(b=>b.id===original.id),original);
 assert.deepEqual(restored.journalEntries.find(j=>j.id===journal.id),journal);
 assert.deepEqual(projectFlatexGroupedEvents(restored,options.selectedIds),[origEvent]);
 const repeat=prepareNativeFlatexPreview(restored,documents,assignments,{...options,mode:'net'});
 assert.equal(repeat.eligible,true,repeat.reason);
 assert.equal(repeat.preview.duplicates,1);
 const order='ORDER Kauf IE00SYNTH002 200';
 const later=readSharedImportFiles([
  {name:'later-depot.csv',text:nativeFlatexCSV('depot',[{1:'10.01.1999',2:'12.01.1999',3:'IE00SYNTH002',5:'1',7:order,8:'SYN-NEW-DEPOT',9:'12'}])},
  {name:'later-cash.csv',text:nativeFlatexCSV('account',[{0:'10.01.1999',1:'12.01.1999',4:order,5:'SYN-NEW-CASH',6:'-12,25'}])},
 ]).flatex.map(file=>file.document);
 const selectedIds=inspectFlatexNetPairs(later).pairs.map(pair=>pair.id);
 const appended=prepareNativeFlatexPreview(restored,later,assignments,{...options,selectedIds,mode:'net'});
 assert.equal(appended.eligible,true,appended.reason);
 importCSV(restored,appended.preview);
 assert.deepEqual(restored.positions.map(p=>[p.isin,p.quantityExact]),[['IE00SYNTH002','3'],['','66']]);
 const [event]=projectFlatexGroupedEvents(restored,selectedIds);
 assert.equal(event.legs[0].asset,'asset:security%3Aisin%3Aie00synth002');
 const forged=JSON.parse(backup(restored));
 forged.bookings.find(b=>b.flatexIsinChange).flatexIsinChange.fields[7]='ISIN-Wechsel von IE00SYNTH003 auf IE00SYNTH002';
 assert.throws(()=>safeImport(forged),/widersprüchlich/);
});
