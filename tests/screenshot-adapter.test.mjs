import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel} from '../src/model.js';
import {compareHoldingUpdates,prepareHoldingUpdates,prepareHoldings} from '../src/setup-holdings.js';
import {confirmedSources} from '../src/screenshot-preview/adapter.js';
import {readAnswer} from '../src/screenshot-preview/contract.js';
import {compare} from '../src/screenshot-preview/compare.js';
import {readFileSync} from 'node:fs';
import {amount,fund,start,token} from './w07-fixture.mjs';

const fixture=JSON.parse(readFileSync(new URL('./fixtures/screenshot-v1.json',import.meta.url))).cases.at(-1).response;
const model=rows=>prepareHoldings(blankModel(),{date:start,rows}).draft;
function preview(m,image,fields={}){
 const row={...fixture.rows[0],...fields};
 const text=JSON.stringify({...fixture,image,rows:[row]});
 const body=readAnswer({status:200,text},image);
 const view=compare(m,[{id:image+'-0',image,coverage:body.coverage,row:body.rows[0],selected:true}]);
 return compareHoldingUpdates(m,view,confirmedSources(m,view.items));
}
test('Images 9 through 16 use locally verified identities, never a remote ID or an out-of-range envelope',()=>{
 const m=model([fund]);
 for(let image=9;image<=16;image++){
  const result=preview(m,image);
  assert.equal(result.rows[0].image,image);
  assert.equal(prepareHoldingUpdates(m,result).draft.holdingObservations[0].positionId,m.positions[0].id);
 }
 for(const image of [0,17,'1',1.5])assert.throws(()=>preview(m,image),/Ungültige Bildantwort/);
 for(const key of ['accountId','positionId','providerId'])assert.throws(()=>preview(m,1,{[key]:'bogus'}),/Ungültige Bildantwort/);
 const tooMany={...fixture,rows:Array(33).fill(fixture.rows[0])};
 assert.throws(()=>readAnswer({status:200,text:JSON.stringify(tooMany)},1),/Ungültige Bildantwort/);
 const view={date:fixture.rows[0].date,items:Array.from({length:513},(_,id)=>({id})),totals:[]};
 assert.throws(()=>compareHoldingUpdates(m,view,{}),/Bildauswahl/);
});
test('An unknown account, wrong source, homonymous depot or unknown chain cannot become a new position',()=>{
 const m=model([fund,token,{...token,network:'Solana'}]);
 for(const fields of [{account:null},{account:'Depot B'},{provider:'Ledger'},{isin:'XX0000000011'}])
  assert.ok(preview(m,1,fields).rows[0].reason);
 m.accounts.push({...m.accounts[0],id:'other'});
 assert.ok(preview(m,1).rows[0].reason);
 const crypto={...token,provider:'Ledger',isin:null,quantity:amount('3')};
 assert.equal(preview(m,1,crypto).rows[0].positionId,m.positions[1].id);
 assert.equal(preview(m,1,{...crypto,network:'Solana'}).rows[0].positionId,m.positions[2].id);
 for(const network of ['ETH','Ethereum · Other',null])assert.ok(preview(m,1,{...crypto,network}).rows[0].reason);
});

test('Equal depot labels require an explicit local choice and the selection cannot migrate',async()=>{
 const {createScreenshotPreview}=await import('../src/screenshot-preview/index.js');
 const m=model([fund,{...fund,account:'Depot B',quantity:'8'}]);
 m.accounts[1].name=m.accounts[0].name;
 const session=createScreenshotPreview({getModel:()=>m,getRevision:()=>1,
  simulate:async()=>({status:200,text:JSON.stringify(fixture)})});
 const first=JSON.parse(readFileSync(new URL('./fixtures/screenshot-v1.json',import.meta.url))).cases[0];
 session.select([first.request]);
 await session.read(session.view().notice);
 const result=()=>{
  const view=session.view();
  return compareHoldingUpdates(m,view,confirmedSources(m,view.items)).rows[0];
 };
 assert.ok(result().reason);
 session.bindAccount('1-0',m.accounts[1]);
 assert.equal(result().before,'8');
 assert.equal(result().positionId,m.positions[1].id);
 session.bindAccount('1-0',m.accounts[0]);
 assert.equal(result().accountId,m.accounts[1].id);
});

test('A complete 16 × 32 selection stays bounded and an overlapping instrument is counted only once',()=>{
 const m=model([fund]),observations=[];
 for(let image=1;image<=16;image++){
  const text=JSON.stringify({...fixture,image,rows:Array(32).fill(fixture.rows[0])});
  const body=readAnswer({status:200,text},image);
  body.rows.forEach((row,index)=>observations.push({id:image+'-'+index,image,coverage:body.coverage,row,selected:true}));
 }
 const view=compare(m,observations);
 const result=compareHoldingUpdates(m,view,confirmedSources(m,view.items));
 assert.equal(result.rows.length,512);
 assert.equal(prepareHoldingUpdates(m,result).draft.holdingObservations.length,1);
});
