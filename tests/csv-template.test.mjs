import assert from 'node:assert/strict';
import test from 'node:test';
import {blankModel,createProvider,createAccount,createPosition,backup,safeImport} from '../src/model.js';
import {prepareCSVBatch} from '../src/csv-batch.js';
import {inferMapping,importCSV} from '../src/csv-import.js';
import {makeCSVTemplate,previewCSVTemplate,compareCSVTemplate,loadCSVTemplate} from '../src/csv-template.js';
import {executeTransaction,ledgerQuantityAudit,applyJournalCostReplay} from '../src/transactions.js';
import {firstCSV,secondCSV,changedCSV,wrongCSV,expected} from './csv-template-fixture.mjs';

const parsed=(text,name='example.csv')=>prepareCSVBatch([{name,text}]).parsed;
function setup(){
 const model=blankModel();
 model.providers.push(createProvider({id:'bank',name:'Testbank',type:'bank'}));
 for(const id of ['bank-a','bank-b']){
  model.accounts.push(createAccount({id,providerId:'bank',name:id,type:'checking'},model));
  model.positions.push(createPosition({id:'cash-'+id,providerId:'bank',accountId:id,name:'Testguthaben',symbol:'CASH',kind:'cash',quantity:0,price:1},model));
 }
 executeTransaction(model,{type:'deposit',date:'2025-01-01',positionId:'cash-bank-a',quantity:expected.opening,opening:{boundary:'start'}});
 return model;
}
const confirm=(model,csv,overrides={},previous)=>makeCSVTemplate(model,csv,
 {name:'Bank-Zuordnung',accountId:'bank-a',cashAccountId:'',sourceColumn:'Kontoreferenz',numberFormat:'comma',mapping:inferMapping(csv.headers),...overrides},previous);
const cash=model=>model.positions.find(p=>p.id==='cash-bank-a').quantityExact;

test('CSV template schema is versioned, bounded, declarative and checked against the restored account',()=>{
 const model=setup(),csv=parsed(firstCSV),template=confirm(model,csv);
 model.csvTemplates=[template];
 const json=JSON.stringify(template);
 assert.deepEqual(loadCSVTemplate(json,model),template);
 for(const change of [{version:2},{name:'=1+1'},{extra:'executable'},{sourceColumn:'X'.repeat(121)},
   {accountId:'missing'},{numberFormat:'mixed'},{headers:[...template.headers,'méta','MÉTA']},
   {headers:[...template.headers,'@SUM']},{mapping:{...template.mapping,feeEUR:'Menge'}}]){
  assert.throws(()=>loadCSVTemplate(JSON.stringify({...template,...change}),model));
 }
 assert.throws(()=>loadCSVTemplate(' '.repeat(33000)+json,model));
 const raw=JSON.parse(backup(model));
 assert.deepEqual(safeImport(raw).csvTemplates,[template]);
 for(const entry of [{...template,accountId:'different'},{...template,version:0}]){
  assert.throws(()=>safeImport({...raw,csvTemplates:[entry]}));
 }
});
test('CSV template numerical format explicitly resolves group marks and rejects malformed groups or formula values',()=>{
 const model=setup();
 for(const [format,amount,quantity] of [['comma','1.234,56','1234.56'],['comma','1.234','1234'],['point','1.234','1.234']]){
  const csv=parsed(firstCSV.replace('25,50',amount).replace('10,25',format==='point'?'10.25':'10,25'));
  const preview=previewCSVTemplate(model,csv,confirm(model,csv,{numberFormat:format}));
  assert.equal(preview.rows[0].row.quantity,quantity);
 }
 for(const amount of ['=1+1','1.23,00','9'.repeat(65)]){
  const csv=parsed(firstCSV.replace('25,50',amount));
  assert.throws(()=>previewCSVTemplate(model,csv,confirm(model,csv)),/Zahlenformat/);
 }
});
test('two files retain one account through rename, format change and restore; foreign binding writes nothing',()=>{
 let model=setup();
 const first=parsed(firstCSV,'first.csv'),second=parsed(secondCSV,'second.csv'),changed=parsed(changedCSV,'second.csv');
 const template=confirm(model,first);
 model.csvTemplates=[template];
 assert.equal(importCSV(model,previewCSVTemplate(model,first,template)).imported,2);
 assert.equal(cash(model),expected.afterFirst);
 model.accounts[0].name='Umbenanntes Konto';
 model=safeImport(JSON.parse(backup(model)));
 assert.deepEqual(compareCSVTemplate(model,second,template),{matches:true,missing:[],added:[]});
 assert.deepEqual(compareCSVTemplate(model,changed,template),{matches:false,missing:['Menge','Kontoreferenz'],added:['Netto','Referenz des Kontos']});
 const before=JSON.stringify(model);
 assert.throws(()=>previewCSVTemplate(model,second,template,{accountId:'bank-b'}),/Kontobindung/);
 assert.throws(()=>previewCSVTemplate(model,parsed(wrongCSV),template),/Kontobindung/);
 assert.throws(()=>confirm(model,second,{accountId:'bank-b'}),/bereits einem anderen Zielkonto/);
 assert.throws(()=>previewCSVTemplate(model,changed,template),/Format geändert/);
 assert.equal(JSON.stringify(model),before);
 const remapped=confirm(model,changed,{sourceColumn:'Referenz des Kontos',mapping:{...inferMapping(changed.headers),quantity:'Netto'}},template);
 assert.equal(importCSV(model,previewCSVTemplate(model,changed,remapped)).imported,2);
 assert.equal(cash(model),expected.closing);
 assert.equal(model.bookings.filter(b=>b.importSource).length,4);
 assert.equal(ledgerQuantityAudit(model).ok,true);
 const replay=structuredClone(model);
 applyJournalCostReplay(replay,['cash-bank-a']);
 assert.equal(cash(replay),expected.closing);
 assert.equal(previewCSVTemplate(model,second,template).ready,0,'same economic events after format change');
 assert.equal(previewCSVTemplate(model,second,template).duplicates,2);
});
