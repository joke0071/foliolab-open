import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,migratePortfolio,valueEUR} from '../src/model.js';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';

test('native EUR cash has its nominal value, including restored zero-priced legacy balances',()=>{
 const text=nativeFlatexCSV('account',[{4:'Einzahlung Girokonto',5:'NOMINAL',6:'107,45'}]);
 const file=inspectCSVBytes(new TextEncoder().encode(text),{name:'Kontoumsätze.csv'});
 const model=planBookingFileSelection(blankModel(),[file],{}).draft;
 const [cash]=model.positions;
 assert.equal(cash.priceExact,'1');
 assert.equal(valueEUR(cash),107.45);
 const raw=JSON.parse(backup(model)),old=raw.positions[0];
 Object.assign(old,{price:0,priceExact:'0'});
 raw.positions.push({...old,id:'manuell',name:'Manueller Altbestand'});
 const restored=migratePortfolio(raw).model;
 assert.equal(valueEUR(restored.positions[0]),107.45);
 assert.equal(restored.positions[1].priceExact,'0');
 assert.equal(raw.positions[0].priceExact,'0');
 assert.deepEqual(restored.bookings,model.bookings);
 assert.deepEqual(restored.journalEntries,model.journalEntries);
 assert.equal(planBookingFileSelection(restored,[file],{}).draft,restored);
});
