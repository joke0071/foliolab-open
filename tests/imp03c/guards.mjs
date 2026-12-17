import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,createProvider,createAccount,createPosition,createImportedEURCash} from '../../src/model.js';
import {draftSharedImportIdentity,planBookingFileSelection} from '../../src/shared-import.js';
import {nativeImportAsset} from '../../src/import-identity.js';
import {rd6Documents} from '../ap43-rd6-flatex-fixture.mjs';
import {csvFile,ledger} from '../p0-multi-csv-fixture.mjs';
import {csv,credit,purchase,stake,reward} from '../ap43-rd4-fixture.mjs';
import {fixture} from '../bitpanda-import-fixture.mjs';
import {bitpandaCSV} from '../bitpanda-fixture.mjs';
import {prepareBitpandaSourcePlan,previewBitpandaImport,confirmBitpandaImport,confirmBitpandaWithdrawal} from '../../src/bitpanda-import.js';
import {register} from './register.mjs';

const test=register(import.meta.url);
const plan=(files,model=blankModel(),accounts={})=>planBookingFileSelection(model,rd6Documents(files),{accounts});
const restore=m=>safeImport(JSON.parse(backup(m)));
const panda=(...rows)=>[csvFile('Bitpanda.csv',csv(rows))];
const manual=(role,name,coinId,symbol,id='manual')=>{
 const m=blankModel();
 m.providers.push(createProvider({id:'provider',name:'Bitpanda',type:'exchange'}));
 m.accounts.push(createAccount({id:'account',providerId:'provider',type:'exchange',name:role,currency:'EUR'},m));
 m.positions.push(createPosition({id,providerId:'provider',accountId:'account',name,coinId,symbol,kind:'crypto',currency:'EUR'},m));
 return m;
};
test('M01 | the generic identity preview must preserve a custom cash symbol',()=>{
 const inputs=rd6Documents([csvFile('reserve.csv','date;type;position;quantity;price;fxRate;id;currency\n2025-01-02;deposit;Reserve;23;1;1;depo;EUR')]);
 const proposal=draftSharedImportIdentity(blankModel(),inputs);
 assert.deepEqual(proposal.proposed.positions.map(p=>p.symbol),['RESERVE']);
});
test('M03 | omitted name on the exported EUR cash factory',()=>{
 const m=blankModel();
 m.providers.push(createProvider({id:'bank',name:'Bank',type:'bank'}));
 m.accounts.push(createAccount({id:'cash',providerId:'bank',name:'Girokonto',type:'checking',currency:'EUR'},m));
 let p;
 assert.doesNotThrow(()=>{p=createImportedEURCash({id:'eur',providerId:'bank',accountId:'cash'},m);},'EUR default name');
 assert.deepEqual([p.name,p.symbol,p.kind,p.priceExact],['EUR','EUR','cash','1']);
});
test('M17 | matching generated position ID with manual coin ID but no booking must not silently claim another credit',()=>{
 const files=panda({...reward,Asset:'HBAR','Product ID':'HBAR'});
 const first=plan(files);
 assert.equal(first.count,1);
 const {providers,accounts,positions}=first.draft;
 const p=positions.find(p=>p.kind==='crypto');
 const m=blankModel();
 m.providers=structuredClone(providers);
 m.accounts=structuredClone(accounts);
 m.positions.push(createPosition({id:p.id,providerId:p.providerId,accountId:p.accountId,name:'Hedera',symbol:p.symbol,coinId:'hedera-hashgraph',kind:'crypto',currency:'EUR'},m));
 const old=restore(m),review=plan(files,old);
 assert.equal(review.count,0);
 assert.equal(review.decisions.length,1);
 assert.equal(plan(files,old,{[review.decisions[0].key]:p.accountId}).count,1);
});
test('M23 | conflicting manual Earn name cannot silently qualify as a plain ETH counterpart',()=>{
 const m=manual('Earn','Ethereum Classic','','ETH');
 const x=plan(panda(credit,purchase,stake),m);
 assert.equal(x.decisions.length,0);
 assert.ok(x.findings.some(f=>f.code==='position-incompatible'));
});
test('M31 | a conflicting manual Spot selection is not an Earn fallback',()=>{
 const m=manual('Spot','ETH','ethereum','ETH');
 const x=plan(panda(credit,purchase,stake),m);
 assert.deepEqual(x.decisions.map(d=>d.role),['spot']);
 // Reserve the only Spot through an earlier row. Its account must never be offered for Earn.
 const spot=manual('Spot','ETH','','ETH');
 const foreign={...reward,'Asset class':'Stock',Asset:'ETH',Timestamp:'2017-02-02T08:38:12Z'};
 const mixed=plan(panda(foreign,stake),spot);
 assert.equal(mixed.count,0);
 assert.ok(mixed.findings.some(f=>/Assetklasse/.test(f.reason)));
 assert.deepEqual(mixed.decisions.map(d=>d.role),[]);
 assert.ok(mixed.findings.some(f=>f.code==='position-incompatible'));
});
test('M34 | a wrong symbol on a restored XRP position must block a subsequent debit even with matching price ID',()=>{
 const file=(type,date,hash,amount)=>ledger('x.csv',[{'Currency Ticker':'XRP','Account xpub':'x','Operation Type':type,'Operation Amount':amount,'Operation Fees':'0','Operation Hash':hash.repeat(64),'Operation Date':date+'T12:00:00Z'}]);
 const m=restore(plan([file('IN','2025-01-01','a','3')]).draft);
 m.positions[0].symbol='OTHER';
 const old=restore(m);
 const result=plan([file('OUT','2025-01-02','b','1')],old);
 assert.equal(result.count,0);
 assert.match(result.reports[0].blocked||'',/Zielposition/);
});
test('M35 | Avalanche staking receipt and principal must retain distinct asset IDs on the same network',()=>{
 assert.deepEqual(nativeImportAsset('SAVAX'),['avalanche','benqi-liquid-staked-avax']);
 const f=ledger('a.csv',['AVAX','sAVAX'].map((s,i)=>({'Currency Ticker':s,'Account xpub':'A','Operation Hash':String(i+1).repeat(64)})));
 const m=restore(plan([f]).draft);
 assert.equal(new Set(m.positions.map(p=>p.assetId)).size,2);
});
test('M36 | a failed Bitpanda document must not abort source review of valid files',()=>{
 const invalid={failed:true,kind:'bitpanda',name:'bad.csv',findings:[{message:'unreadable'}]};
 const good=rd6Documents(panda(reward));
 let x;
 assert.doesNotThrow(()=>{x=draftSharedImportIdentity(blankModel(),[invalid,...good]);},'Ignore failed Bitpanda document');
 assert.equal(x.rows[0].status,'new');
});
test('M30 | retired Bitpanda evidence is retained for replay but cannot reserve a live product binding',async()=>{
 const text=bitpandaCSV([{'Transaction Type':'reward','In/Out':'incoming','Amount Asset':'1',Asset:'ETH',Fee:'0.01','Fee asset':'ETH','Product ID':'SYN-ETH',omitTax:true}]);
 const f=fixture(text),id=prepareBitpandaSourcePlan([text]).groups[0].id,options={...f.options,expectedClosing:{bp0:'1'}},p=previewBitpandaImport(f.m,[text],f.assignments,options);
 const next=confirmBitpandaImport(f.m,[text],f.assignments,{...options,baseline:p.baseline,confirmed:true});
 const result=confirmBitpandaWithdrawal(next,[text],f.assignments,{...options,selectedGroups:[id],controlsConfirmed:true,expectedRestored:{bp0:'0'},baseline:JSON.stringify(next),confirmed:true});
 const saved=restore(result);
 assert.equal(saved.bookings.length,0);
 const docs=rd6Documents([csvFile('2.csv',text.replace('SYN-ETH','OTHER-ETH').replace('SYNTHETIC-BP-0','SECOND'))]);
 assert.equal(draftSharedImportIdentity(saved,docs).rows[0].status,'new');
});

test('M29 | an unsupported asset class must not solicit an ETH staking assignment',()=>{
 const m=manual('Spot','Ethereum','ethereum','ETH');
 const result=plan(panda({...stake,'Asset class':'Stock'}),m);
 assert.equal(result.count,0);
 assert.ok(result.findings.some(f=>/Assetklasse/.test(f.reason)),JSON.stringify(result.findings));
 assert.deepEqual(result.decisions.map(d=>d.role),[]);
});

test('M06 | Bitpanda native EUR account round-trips with a canonical listing',()=>{
 const files=panda(credit);
 const first=plan(files);
 assert.equal(first.count,1);
 const saved=restore(first.draft);
 const [p]=saved.positions;
 assert.deepEqual([p.kind,p.name,p.symbol,p.currency,p.priceExact,p.quantityExact,p.managementSource],
  ['cash','EUR','EUR','EUR','1','250.625','transactions']);
 assert.equal(p.listingId,'listing:fiat%3Aeur%7Cunspecified%7CEUR%7CEUR');
 assert.equal(plan(files,saved).count,0);
});

test('M32 | a retained Earn position cannot serve as the counterpart of another product',()=>{
 const initial=plan(panda(credit,purchase,stake));
 assert.equal(initial.count,3);
 const old=restore(initial.draft),before=backup(old);
 const other={...stake,'Product ID':'other','Transaction ID':'other-stake',Timestamp:'2017-02-08T08:38:12Z'};
 const blocked=plan(panda(other),old);
 assert.equal(blocked.count,0);
 assert.ok(blocked.findings.some(f=>f.code==='position-ambiguous'));
 assert.equal(backup(old),before);
 assert.equal(blocked.draft,old);
});
