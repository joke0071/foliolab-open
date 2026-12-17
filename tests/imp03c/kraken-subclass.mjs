import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {executeTransaction} from '../../src/transactions.js';
import {krakenCSV} from '../kraken-ledger-fixture.mjs';
import {ledgerCSV} from '../ledger-live-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const restore = model => safeImport(JSON.parse(backup(model)));
const file=(name,text)=>inspectCSVBytes(new TextEncoder().encode(text),{name});
const ledger=file('Ledger.csv',ledgerCSV([{'Currency Ticker':'LINK','Operation Amount':'2'}]));
const exchange=subclass=>file('Kraken.csv',krakenCSV([{
  txid:'K1',refid:'K1',type:'deposit',subtype:'',aclass:'currency',subclass,asset:'LINK',feecurrency:'LINK',
  wallet:'spot / main',amount:'1',balance:'1',fee:'0',
}]));
for(const subclass of ['internal','tokenized_equity'])test('K4 – '+subclass+' cannot establish fungibility with Ledger LINK',()=>{
  const plan=planBookingFileSelection(blankModel(),[ledger,exchange(subclass)],{});
  const saved=restore(plan.draft);
  const from=saved.positions.find(p=>p.quantityExact==='1');
  const to=saved.positions.find(p=>p.quantityExact==='2');
  assert.ok(to);
  if(!from)return assert.ok(plan.findings.length);
  const before=backup(saved);
  assert.throws(()=>executeTransaction(saved,{type:'transfer',date:'2025-01-03',positionId:from.id,
    targetPositionId:to.id,quantity:'1',unitPrice:'1'}),/dasselbe Asset/,JSON.stringify({class:subclass,coin:from.coinId,issues:plan.findings}));
  assert.equal(backup(saved),before);
});
