import assert from 'node:assert/strict';
import {blankModel,backup,safeImport,createProvider,createAccount,createPosition} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection,draftSharedImportIdentity} from '../../src/shared-import.js';
import {krakenCSV} from '../kraken-ledger-fixture.mjs';
import {ledgerCSV} from '../ledger-live-fixture.mjs';
import {register} from './register.mjs';

const test=register(import.meta.url);
const file=text=>inspectCSVBytes(new TextEncoder().encode(text),{name:'records.csv'});
const restore=m=>safeImport(JSON.parse(backup(m)));
function existing(name,symbol,coinId,wallet){
  const m=blankModel(),providerId='owner',accountId='account';
  m.providers.push(createProvider({id:providerId,name}));
  m.accounts.push(createAccount({id:accountId,providerId,name:'own',type:wallet?'wallet':'exchange'},m));
  m.positions.push(createPosition({id:'manual',providerId,accountId,name:symbol,kind:'crypto',symbol,coinId,quantity:'0',wallet},m));
  return restore(m);
}
test('C1 – Kraken cannot silently adopt a manual LINK position by price ID alone',()=>{
  const model=existing('Kraken','LINK','chainlink');
  const doc=file(krakenCSV([{type:'deposit',subtype:'',asset:'LINK',feecurrency:'LINK',amount:'1',balance:'1',fee:'0'}]));
  const plan=planBookingFileSelection(model,[doc],{});
  assert.equal(plan.count,1,JSON.stringify(plan.findings));
  const saved=restore(plan.draft);
  assert.notEqual(saved.bookings[0].positionId,'manual');
  assert.equal(saved.positions.find(p=>p.id==='manual').quantityExact,'0');
});
test('C2 – original Ledger ETH CSV chain key is evm:1, independent of the transfer network name',()=>{
  const address='0x'+'a'.repeat(40);
  const model=existing('Ledger','ETH','ethereum',{enabled:true,chain:'evm',chainId:1,address});
  const doc=file(ledgerCSV([{'Currency Ticker':'ETH','Account xpub':address}]));
  const view=draftSharedImportIdentity(model,[doc]).views[0];
  const proof={[view.key]:{complete:true,from:'2025-01-01',to:'2025-01-01'}};
  const proposed=draftSharedImportIdentity(model,[doc],{coverage:proof});
  assert.equal(proposed.rows[0].status,'new');
  const [link]=proposed.sourceState.links;
  assert.deepEqual(JSON.parse(link.payload)[2],['coin','evm:1']);
  assert.equal(link.positionId,'manual');
  model.version=6;
  model.csvSourceState=proposed.sourceState;
  assert.equal(draftSharedImportIdentity(restore(model),[doc],{coverage:proof}).rows[0].status,'duplicate');
});
