import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,createProvider,createAccount,createPosition} from '../../src/model.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {nativeImportPreview} from '../../src/shared-import-ui.js';
import {csvFile} from '../p0-multi-csv-fixture.mjs';
import {credit,purchase,stake,csv,reward} from '../ap43-rd4-fixture.mjs';
import {rd6Documents} from '../ap43-rd6-flatex-fixture.mjs';
import {previewBitpandaImport,confirmBitpandaImport,prepareBitpandaSourcePlan} from '../../src/bitpanda-import.js';
import {registryCoin} from '../../src/asset-registry.js';
import {register} from './register.mjs';

const test=register(import.meta.url);
const panda=(...rows)=>rd6Documents([csvFile('Bitpanda.csv',csv(rows))]);
const plan=(documents,model=blankModel(),accounts={})=>planBookingFileSelection(model,documents,{accounts});
const restore=model=>safeImport(JSON.parse(backup(model)));
function manual(role,name='ETH',coinId='',symbol='ETH',m=blankModel(),id='old',acc='original'){
 if(!m.providers.length)m.providers.push(createProvider({id:'p',name:'Bitpanda',type:'exchange'}));
 if(!m.accounts.find(a=>a.id===acc))m.accounts.push(createAccount({id:acc,providerId:'p',name:role,type:'exchange',currency:'EUR'},m));
 m.positions.push(createPosition({id,providerId:'p',accountId:acc,name,symbol,kind:'crypto',coinId,currency:'EUR'},m));
 return m;
}
const eth={...reward,Asset:'ETH','Product ID':'RD4-ETH'};
const later='2017-02-06T08:38:12Z';
function priorBinding(){
 // Use the existing manual assignment API to make a valid legacy portfolio.
 // No booking or backup fields are edited after creation.
 const model=manual('Spot','Bitcoin','bitcoin','ETH');
 const inputs=[panda(eth)[0].document];
 const row=prepareBitpandaSourcePlan(inputs,model).groups[0];
 const opts={netConfirmed:true,openingConfirmed:true,expectedClosing:{old:'0.375'}},assignments={[row.streamId]:'old'};
 const p=previewBitpandaImport(model,inputs,assignments,opts);
 assert.deepEqual(p.issues,[]);
 const prior=restore(confirmBitpandaImport(model,inputs,assignments,{...opts,baseline:p.baseline,confirmed:true}));
 assert.equal(plan(panda(eth),prior).count,0);
 assert.equal(prior.positions[0].quantityExact,'0.375');
 return prior;
}
for(const [kind,row] of [['reward',{...eth,'Transaction ID':'SECOND',Timestamp:later}],['stake',{...stake,Timestamp:later,'Amount Asset':'0.3'}]]){
 test('BP1 | new ETH '+kind+' must not rely on an incompatible retained ETH → bitcoin binding',()=>{
  const prior=priorBinding();
  const next=plan(panda(row),prior);
  const saved=restore(next.draft);
  assert.equal(next.count,0,JSON.stringify({result:saved.positions.map(p=>[p.symbol,p.coinId,p.quantityExact]),findings:next.findings}));
 });
}
test('BP2 | separate manual Bitpanda choices for two registered assets must identify the asset',()=>{
 const old=manual('Spot','Ethereum Classic','','ETH');
 manual('Spot','Solana Classic','','SOL',old,'sol');
 const sol={...reward,'Transaction ID':'SOL2',Timestamp:later,'Product ID':'sol-x',Asset:'SOL'};
 const files=panda(eth,sol);
 const open=plan(files,old);
 const {markup}=nativeImportPreview(old,open,files,{retained:new Set(),transfers:{}});
 const parts=markup.match(/<details data-import-case><summary>Bitpanda .*?<\/details>/g)??[];
 const visible=parts.map(part=>part.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim());
 assert.equal(open.decisions.length,2,'Each unverified asset needs its own decision');
 assert.deepEqual(open.decisions.map(d=>d.currency).sort(),['ETH','SOL']);
 const chosen=open.decisions.map(d=>restore(plan(files,old,{[d.key]:'original'}).draft).positions.find(p=>p.kind==='crypto'&&p.quantityExact==='0.375').symbol);
 assert.deepEqual(chosen,open.decisions.map(d=>d.currency));
 assert.deepEqual([...chosen].sort(),['ETH','SOL']);
 assert.equal(new Set(visible).size,2,JSON.stringify({visible,chosen}));
});
test('BP3 | a manual Earn position named Ethereum has the same recognized identity as a manual Spot named Ethereum',()=>{
 const files=panda(credit,purchase,stake);
 const accepted=manual('Spot','Ethereum','','ETH');
 const [choice]=plan(files,accepted).decisions;
 assert.equal(choice.role,'spot');
 assert.equal(plan(files,accepted,{[choice.key]:'original'}).count,3);
 const m=manual('Earn','Ethereum','','ETH');
 assert.equal(registryCoin(m.positions[0]).id,'ethereum');
 const open=plan(files,m);
 assert.deepEqual(open.decisions.map(d=>d.role),['earn'],JSON.stringify(open.findings));
 const result=restore(plan(files,m,{[open.decisions[0].key]:'original'}).draft);
 const crypto=result.positions.filter(p=>p.kind==='crypto');
 assert.equal(crypto.length,2);
 assert.equal(crypto[0].assetId,crypto[1].assetId);
 assert.deepEqual(crypto.map(p=>[p.name,p.coinId,p.quantityExact]).sort(),[['Ethereum','','1.5'],['Ethereum','','2.5']]);
});
