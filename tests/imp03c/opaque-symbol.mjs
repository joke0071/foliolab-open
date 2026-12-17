import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {krakenCSV} from '../kraken-ledger-fixture.mjs';
import {ledgerCSV} from '../ledger-live-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const restore = model => safeImport(JSON.parse(backup(model)));
const run=(old,text)=>planBookingFileSelection(old,[inspectCSVBytes(new TextEncoder().encode(text),{name:'evidence.csv'})],{});
const ledger=(symbol,withdrawal=false)=>ledgerCSV([{
  'Currency Ticker':symbol,'Operation Type':withdrawal?'OUT':'IN','Operation Fees':'0','Operation Amount':withdrawal?'1':'5',
  'Operation Hash':(withdrawal?'b':'a').repeat(64),'Operation Date':'2025-01-0'+(withdrawal?'2':'1')+'T10:00:00Z',
}]);
const altered='U\u017fDC'; // U+017F is LATIN SMALL LETTER LONG S. JavaScript maps it to ASCII S on uppercasing.
const kraken=krakenCSV([{type:'deposit',subtype:'',asset:altered,feecurrency:altered,amount:'1',balance:'1',fee:'0'}]);
for(const [title,raw] of [['Ledger',ledger(altered)],['Kraken',kraken]]){
  test('U1 – '+title+' must not assign USDC to a different raw token code',()=>{
    const result=run(blankModel(),raw);
    const saved=restore(result.draft);
    assert.ok(!saved.positions.some(p=>p.coinId==='usd-coin'),JSON.stringify(saved.positions.map(p=>[p.symbol,p.coinId,p.quantityExact])));
  });
}
test('U2 – a zero-fee U+017F debit cannot spend the genuine USDC balance',()=>{
  const first=run(blankModel(),ledger('USDC'));
  assert.equal(first.count,1);
  const old=restore(first.draft);
  assert.equal(old.positions[0].quantityExact,'5');
  const result=run(old,ledger(altered,true)),saved=restore(result.draft);
  assert.equal(saved.positions[0].quantityExact,'5',JSON.stringify({result:result.count,balances:saved.positions.map(p=>[p.symbol,p.coinId,p.quantityExact]),issues:result.findings}));
});
