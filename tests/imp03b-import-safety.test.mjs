import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,createProvider,createAccount,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {draftSharedImportIdentity,planBookingFileSelection} from '../src/shared-import.js';
import {nativeImportPreview} from '../src/shared-import-ui.js';
import {ledger,csvFile,solanaOpening,failedSolanaFee} from './p0-multi-csv-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {credit,purchase,stake,completeRows,csv,reward} from './ap43-rd4-fixture.mjs';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';

const plan=(files,model=blankModel(),accounts={})=>planBookingFileSelection(model,rd6Documents(files),{accounts});
const restore=model=>safeImport(JSON.parse(backup(model)));
const panda=(...rows)=>csvFile('Bitpanda.csv',csv(rows));
const product=id=>({...reward,Asset:'ETH','Product ID':id,'Transaction ID':'yield-'+id});
const unstake=completeRows.find(row=>row['Transaction Type']==='transfer (unstake)');
const staking=[panda(credit,purchase,stake,unstake)];

function manual(role,name='ETH',coinId='',symbol='ETH'){
 const m=blankModel();
 m.providers.push(createProvider({id:'p',name:'Bitpanda',type:'exchange'}));
 m.accounts.push(createAccount({id:'original',providerId:'p',name:role,type:'exchange',currency:'EUR'},m));
 m.positions.push(createPosition({id:'old',providerId:'p',accountId:'original',name,symbol,kind:'crypto',coinId,currency:'EUR'},m));
 return m;
}

test('IMP03b: Bitpanda ticker collisions stay open across rows, files and subsequent imports',()=>{
 const a=product('first'),b=product('second');
 const saved=restore(plan([panda(a)]).draft);
 for(const [model,files] of [[blankModel(),[panda(a,b)]],[blankModel(),[panda(b),panda(a)]],[saved,[panda(b)]]]){
  const identity=draftSharedImportIdentity(model,rd6Documents(files));
  assert.equal(identity.proposed.positions.length,0);
  assert.ok(identity.rows.length&&identity.rows.every(r=>r.status==='position-open'));
  const result=plan(files,model);
  assert.equal(result.draft,model);
  assert.equal(result.count,0);
  assert.ok(result.findings.some(f=>f.code==='position-ambiguous'));
 }
 assert.equal(plan([panda(a,b)],saved).draft,saved);
 const same=plan([panda({...a,'Transaction ID':'next',Timestamp:'2017-02-06T08:38:12Z'})],saved);
 assert.equal(same.count,1);
 assert.equal(same.draft.positions.length,1);
 assert.equal(same.draft.positions[0].id,saved.positions[0].id);
});

test('IMP03b: Bitpanda cannot silently use a conflicting manual ETH name or coin ID',()=>{
 const files=[panda(credit,purchase)];
 const named=plan(files,manual('Spot','Ethereum Classic'));
 assert.equal(named.decisions[0].role,'spot');
 assert.equal(named.draft.positions.find(p=>p.id==='old').quantityExact,'0');
 const conflict=plan(files,manual('Spot','Ethereum Classic','ethereum-classic'));
 assert.ok(conflict.findings.some(f=>f.code==='position-incompatible'));
 assert.equal(conflict.draft.positions.find(p=>p.id==='old').quantityExact,'0');
});

function checkStaking(result,coinId,files=staking){
 assert.equal(result.count,4);
 const saved=restore(result.draft);
 const byRole=name=>saved.positions.find(p=>p.accountId===saved.accounts.find(a=>a.name===name).id);
 const spot=byRole('Spot'),earn=byRole('Earn');
 assert.notEqual(spot.accountId,earn.accountId);
 assert.equal(spot.assetId,earn.assetId);
 assert.deepEqual([spot.coinId,earn.coinId],[coinId,coinId]);
 assert.deepEqual([spot.quantityExact,earn.quantityExact],['3','1']);
 const transfers=saved.bookings.filter(b=>b.type==='transfer').sort((a,b)=>a.date.localeCompare(b.date));
 assert.deepEqual(transfers.map(b=>[b.positionId,b.targetPositionId,b.quantityExact]),
  [[spot.id,earn.id,'1.5'],[earn.id,spot.id,'0.5']]);
 assert.equal(plan(files,saved).draft,saved);
}

test('IMP03b: stake and unstake preserve separate Spot and Earn holdings with the same coin ID',()=>{
 checkStaking(plan(staking),'ethereum');
});

for(const role of ['Spot','Earn']){
 test('IMP03b: an unbound manual '+role+' needs explicit selection and keeps its manual identity',()=>{
  const model=manual(role),open=plan(staking,model);
  assert.equal(open.decisions.length,1);
  const [decision]=open.decisions;
  assert.equal(decision.role,role.toLowerCase());
  assert.equal(open.draft.positions.find(p=>p.id==='old').quantityExact,'0');
  assert.equal(plan(staking,model,{[decision.key]:'wrong'}).draft.positions.find(p=>p.id==='old').quantityExact,'0');
  const chosen=plan(staking,model,{[decision.key]:'original'});
  checkStaking(chosen,'');
  assert.equal(chosen.draft.positions.find(p=>p.id==='old').quantityExact,role==='Earn'?'1':'3');
 });
}

const stakingFiles=symbol=>[panda(credit,...[purchase,stake,unstake].map(row=>({...row,Asset:symbol,'Product ID':'RD4-'+symbol})))];
const hbarFiles=stakingFiles('HBAR');

test('IMP03b: a standalone HBAR reward needs confirmation even with one matching manual position',()=>{
 const model=manual('Spot','Hedera','hedera-hashgraph','HBAR');
 const files=[panda({...reward,Asset:'HBAR','Product ID':'RD4-HBAR'})];
 const open=plan(files,model);
 assert.deepEqual(open.decisions.map(d=>d.role),['spot']);
 assert.equal(open.draft,model);
 const chosen=plan(files,model,{[open.decisions[0].key]:'original'});
 const saved=restore(chosen.draft);
 assert.deepEqual(saved.positions.map(p=>[p.id,p.coinId,p.quantityExact]),[['old','hedera-hashgraph','0.375']]);
 assert.equal(plan(files,saved).draft,saved);
});

for(const role of ['Spot','Earn']){
 test('IMP03b: an unregistered HBAR '+role+' ID requires explicit choice and survives staking and replay',()=>{
  const model=manual(role,'Hedera','hedera-hashgraph','HBAR'),documents=rd6Documents(hbarFiles);
  const closed=planBookingFileSelection(model,documents);
  assert.equal(closed.draft,model);
  assert.match(closed.reports[0].blocked,/ausdrücklich/);
  const open=plan(hbarFiles,model);
  assert.deepEqual(open.decisions.map(d=>d.role),[role.toLowerCase()]);
  const key=open.decisions[0].key;
  const {markup}=nativeImportPreview(model,open,documents,{retained:new Set(),transfers:{}});
  assert.ok(markup.includes('data-import-account="'+key+'"'));
  assert.ok(markup.includes('value="original"'));
  for(const result of [open,plan(hbarFiles,model,{[key]:'wrong'})]){
   assert.deepEqual(result.draft.positions.filter(p=>p.kind==='crypto').map(p=>[p.id,p.quantityExact]),[['old','0']]);
  }
  const chosen=plan(hbarFiles,model,{[key]:'original'});
  checkStaking(chosen,'hedera-hashgraph',hbarFiles);
  assert.equal(chosen.draft.positions.find(p=>p.id==='old').quantityExact,role==='Earn'?'1':'3');
 });
}

test('IMP03b: a conflicting registry ID cannot be chosen for Spot or Earn',()=>{
 for(const role of ['Spot','Earn']){
  for(const [files,model] of [[staking,manual(role,'Ethereum Classic','ethereum-classic')],
   [stakingFiles('S'),manual(role,'S','unrelated','S')],
   [hbarFiles,manual(role,'Hedera','ethereum','HBAR')]]){
   const result=plan(files,model);
   assert.equal(result.decisions.length,0);
   assert.ok(result.findings.some(f=>f.code==='position-incompatible'));
   assert.equal(result.draft.positions.find(p=>p.id==='old').quantityExact,'0');
  }
 }
});

test('IMP03b: a second Bitpanda product cannot claim a manually selected position after restore',()=>{
 const first=[panda(product('first'))],model=manual('Spot','Ethereum Classic');
 const [decision]=plan(first,model).decisions;
 const saved=restore(plan(first,model,{[decision.key]:'original'}).draft);
 assert.equal(saved.positions[0].quantityExact,'0.375');
 const next=[panda(product('second'))],before=backup(saved);
 const blocked=plan(next,saved,{[decision.key]:'original'});
 assert.equal(blocked.draft,saved);
 assert.ok(blocked.findings.some(f=>f.code==='position-ambiguous'));
 assert.equal(backup(saved),before);
});

const wallet=(symbol,type='IN',account='owner')=>ledger('Ledger.csv',[{
 'Account xpub':account,'Currency Ticker':symbol,'Operation Type':type,
 'Operation Date':type==='IN'?'2025-01-01T10:00:00Z':'2025-01-02T10:00:00Z',
 'Operation Amount':type==='IN'?'5':'1','Operation Fees':'0','Operation Hash':(type==='IN'?'a':'b').repeat(64),
}]);
const exchange=symbol=>csvFile('Kraken.csv',krakenCSV([{
 type:'deposit',subtype:'',asset:symbol,feecurrency:symbol,fee:'0',balance:'1',amount:'1',
}]));

test('IMP03b: Ledger zero-fee debits accept missing IDs only on a matching binding',()=>{
 for(const symbol of ['S','MATIC']){
  const old=restore(plan([wallet(symbol)]).draft);
  assert.equal(old.positions[0].coinId,'');
  const debit=[wallet(symbol,'OUT')];
  const result=plan(debit,old);
  assert.equal(result.count,1);
  assert.equal(result.draft.positions[0].quantityExact,'4');
  assert.equal(result.draft.positions[0].coinId,'');
  const saved=restore(result.draft);
  assert.equal(plan(debit,saved).draft,saved);
  old.positions[0].coinId='unrelated';
  const rejected=plan(debit,old);
  assert.equal(rejected.draft,old);
  assert.match(rejected.reports[0].blocked,/Zielposition/);
 }
});

test('IMP03b: Ledger blocks a new ADA/DOT debit with a missing registered ID, but preserves the XRP exception',()=>{
 for(const symbol of ['ADA','DOT','XRP']){
  const model=plan([wallet(symbol)]).draft;
  model.positions[0].coinId='';
  const saved=restore(model),before=backup(saved);
  const result=plan([wallet(symbol,'OUT')],saved);
  if(symbol==='XRP'){
   assert.equal(result.draft.positions[0].quantityExact,'4');
   assert.equal(result.draft.positions[0].coinId,'');
  }else{
   assert.equal(result.draft,saved);
   assert.match(result.reports[0].blocked,/Zielposition/);
  }
  assert.equal(backup(saved),before);
 }
});

test('IMP03b: Ledger detects a conflicting SOL ID on the failed-fee path',()=>{
 const model=plan([ledger('Opening.csv',[solanaOpening])]).draft;
 const fees=[ledger('Fee.csv',[failedSolanaFee])];
 executeTransaction(model,{type:'buy',date:'2025-01-02',positionId:model.positions[0].id,quantity:'1',unitPrice:'10'});
 assert.equal(plan(fees,model).count,1);
 model.positions[0].coinId='unrelated';
 const result=plan(fees,model);
 assert.equal(result.draft,model);
 assert.match(result.reports[0].blocked,/Zielposition/);
});

test('IMP03b: old Kraken and Ledger balances replay without migration, mixed asset transfer fails atomically',()=>{
 for(const [first,second] of [[exchange,wallet],[wallet,exchange]]){
  const files=[first('ADA')],original=plan(files).draft;
  original.positions[0].coinId='';
  const saved=restore(original),before=backup(saved);
  const replay=plan(files,saved);
  assert.equal(replay.draft,saved);
  assert.equal(replay.count,0);
  assert.equal(backup(saved),before);
  const mixed=restore(plan([second('ADA')],saved).draft);
  const old=mixed.positions.find(p=>p.id===saved.positions[0].id);
  const fresh=mixed.positions.find(p=>p.id!==old.id);
  assert.deepEqual([old.coinId,fresh.coinId],['','cardano']);
  const snapshot=backup(mixed);
  assert.throws(()=>executeTransaction(mixed,{type:'transfer',date:'2025-01-03',positionId:old.id,
   targetPositionId:fresh.id,quantity:'0.3',unitPrice:'1'}),/dasselbe Asset/);
  assert.equal(backup(mixed),snapshot);
 }
});

test('IMP03b: Kraken leaves two matching ETH positions in one account unresolved',()=>{
 const files=[exchange('ETH')],model=plan(files).draft;
 model.positions.push({...model.positions[0],id:'second',quantity:0,quantityExact:'0'});
 const proposal=draftSharedImportIdentity(model,rd6Documents(files));
 assert.deepEqual(proposal.rows.map(row=>row.status),['position-open']);
});

test('IMP03b: Ledger USDT shares a pricing ID across accounts without supplying a network',()=>{
 const result=plan([wallet('USDT','IN','A'),wallet('USDT','IN','B')]);
 assert.equal(result.count,2);
 const saved=restore(result.draft);
 assert.equal(new Set(saved.positions.map(p=>p.accountId)).size,2);
 assert.deepEqual(saved.positions.map(p=>[p.coinId,p.quantityExact]),[['tether','5'],['tether','5']]);
 assert.equal(saved.positions[0].assetId,saved.positions[1].assetId);
 for(const entry of saved.journalEntries)assert.equal(entry.importTransfer.network,null);
 const [from,to]=saved.positions;
 executeTransaction(saved,{type:'transfer',date:'2025-01-03',positionId:from.id,targetPositionId:to.id,quantity:'1'});
 const moved=restore(saved);
 assert.deepEqual(moved.positions.map(p=>[p.id,p.quantityExact]),[[from.id,'4'],[to.id,'6']]);
 assert.equal(moved.bookings.filter(b=>b.type==='transfer').length,1);
});
