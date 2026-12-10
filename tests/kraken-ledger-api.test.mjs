import test from 'node:test';
import assert from 'node:assert/strict';
import {parseKrakenLedgerResponse} from '../src/kraken-ledger-api.js';
import {parseKrakenLedgerCSV} from '../src/kraken-ledger.js';
import {krakenLedgerMarkup} from '../src/kraken-ledger-ui.js';
import {confirmKrakenImport} from '../src/kraken-import.js';
import {blankModel} from '../src/model.js';
import {krakenCSV,krakenLedgerResponse} from './kraken-ledger-fixture.mjs';

const parse=payload=>parseKrakenLedgerResponse(JSON.stringify(payload));
const cursorPage=(cursor,next,entries)=>({
 cursor,response:krakenLedgerResponse(entries,{count:null,cursor:next&&{next}})
});

test('Kraken API and its CSV use the ledger ID for a row and refid only for a group',()=>{
 const response=krakenLedgerResponse([
  ['L-SYNTHETIC-1',{type:'transfer',subtype:'spottofutures',amount:'-50.250000000000000001'}],
  ['L-SYNTHETIC-2',{type:'transfer',subtype:'spotfromfutures',amount:'50.250000000000000001',fee:'0'}]
 ]);
 const preview=parse(response),[outgoing,incoming]=preview.rows;
 const csv=parseKrakenLedgerCSV(krakenCSV([{
  ...response.result.ledger['L-SYNTHETIC-1'],txid:'L-SYNTHETIC-1',time:'2023-07-04 19:46:40',feecurrency:'ZUSD'
 }]));
 assert.equal(outgoing.values.txid,csv.rows[0].values.txid);
 assert.equal(outgoing.values.refid,csv.rows[0].values.refid);
 assert.equal(outgoing.numbers.amount,csv.rows[0].numbers.amount);
 assert.notEqual(outgoing.values.txid,incoming.values.txid);
 assert.deepEqual(preview.groups,[{refid:'SYNTHETIC-REFERENCE',lines:[1,2]}]);
 assert.equal(outgoing.values.time,'1688500000.1857');
 assert.equal(outgoing.timestampUTC,new Date(1688500000000).toISOString().replace('.000Z','Z'));
 assert.equal(outgoing.deltaExact,'-50.450000000000000001');
 assert.equal(incoming.deltaExact,'50.250000000000000001');
 assert.equal(outgoing.feeAsset,'ZUSD');
 assert.equal('feecurrency' in outgoing.values,false);
 assert.equal('wallet' in outgoing.values,false);
 assert.equal(outgoing.numbers.amountusd,null);
 assert.match(outgoing.meaning,/keine automatische externe Geldbewegung/);
 assert.match(krakenLedgerMarkup(preview),/EUR-Gegenwert unbekannt/);
 assert.equal('feeEUR' in outgoing,false);
 assert.equal(preview.writeEnabled,false);
 assert.equal(preview.ready,false);
 assert.deepEqual(parse(response),preview);
 const model=blankModel(),baseline=JSON.stringify(model);
 assert.throws(()=>confirmKrakenImport(model,[preview],{},{baseline,confirmed:true}),/nativen CSV-Ledgerexport/);
 assert.equal(JSON.stringify(model),baseline);
});

test('documented ledger balance treatment preserves positive, negative and unknown cases',()=>{
 const {rows}=parse(krakenLedgerResponse([
  ['deposit',{}],
  ['withdrawal',{type:'withdrawal',amount:'-12',fee:'0.15'}],
  ['invalid-fee',{fee:'-0.2'}],
  ['unknown-amount',{amount:'',fee:'0'}],
  ['unknown-class',{aclass:'tokenized_asset'}]
 ]));
 assert.deepEqual(rows.map(row=>row.deltaExact),['50.05','-12.15',null,null,null]);
 assert.equal(rows[2].numbers.fee,'-0.2');
 assert.equal(rows[3].numbers.amount,null);
 assert.equal(rows[4].feeAsset,null);
 assert.match(rows[4].issues.join(' '),/Gebührenwährung/);
});

test('cursor pagination retains rows on short pages, with repeat and conflict checked by ID',()=>{
 const first=[['repeated',{}],['conflict',{}]],second=[['repeated',{}],['conflict',{fee:'0.25'}]];
 const page1=cursorPage(null,'cursor1',first),page2=cursorPage('cursor1',null,second);
 const preview=parse([page1,page2]);
 assert.deepEqual(preview.pagination,{pages:2,status:'chain-end'});
 assert.equal(preview.rows.length,4);
 for(const [i,row] of preview.rows.entries()){
  assert.equal(row.page,i<2?1:2);
  assert.match(row.issues.join(' '),i%2===0?/Identische txid/:/Widersprüchliche txid/);
 }
 assert.deepEqual(parse([page1]).pagination,{pages:1,status:'has-next'});
 assert.deepEqual(parse(page1.response).pagination,{pages:1,status:'has-next'});
 assert.deepEqual(parse(krakenLedgerResponse([],{count:800})).pagination,{pages:1,status:'single-page'});
 assert.throws(()=>parse([page1,{...page2,cursor:'wrong'}]),/Cursor passt nicht/);
 assert.throws(()=>parse([page1,cursorPage('cursor1','cursor1',second)]),/wiederholter Seiten-Cursor/);
 assert.throws(()=>parse([cursorPage(null,null,first),{...page2,cursor:null}]),/Cursor passt nicht/);
 assert.throws(()=>parse([page1,{...page2,response:{error:['EGeneral:Invalid arguments']}}]),/Seite 2 enthält API-Fehlermeldungen/);
});

test('invalid and ambiguous API JSON cannot become a partial successful review',()=>{
 const valid=krakenLedgerResponse();
 for(const input of [null,{},[],{error:[],result:{ledger:[]}},{error:[],result:{ledger:{bad:{}}}},
  krakenLedgerResponse([['bad',{amount:5}]]),krakenLedgerResponse([['bad',{time:'1688500000'}]]),
  krakenLedgerResponse([['bad',{feecurrency:'EUR'}]]),krakenLedgerResponse([['bad',{}]],{cursor:{next:5}}),
  krakenLedgerResponse(Array.from({length:51},(_,i)=>[String(i),{}]))
 ])assert.throws(()=>parse(input),/Kraken-API/);
 const json=JSON.stringify(valid);
 assert.throws(()=>parseKrakenLedgerResponse(json.replace('"amount":"50.25"','"amount":"50.25","amount":"0"')),/Mehrdeutige JSON-Schlüssel/);
 assert.throws(()=>parseKrakenLedgerResponse(json.replace('"ledger":','"ledger":{},"led\\u0067er":')),/Mehrdeutige JSON-Schlüssel/);
 assert.throws(()=>parseKrakenLedgerResponse('{'),/ungültiges JSON/);
 assert.throws(()=>parseKrakenLedgerResponse(' '.repeat(2_000_001)),/2 MB/);
});
