import test from 'node:test';
import assert from 'node:assert/strict';
import {registryCoin} from '../src/asset-registry.js';
import {nativeImportAsset} from '../src/import-identity.js';
import {blankModel,backup,safeImport} from '../src/model.js';
import {draftSharedImportIdentity,planBookingFileSelection} from '../src/shared-import.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {bitpandaCSV} from './bitpanda-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';
import {bitpanda,csvFile,ledger,ethIn} from './p0-multi-csv-fixture.mjs';

const providers=symbol=>rd6Documents([
 csvFile('Bitpanda.csv',bitpandaCSV([{'Transaction Type':'reward','In/Out':'incoming',
  Asset:symbol,'Product ID':'PRODUCT-'+symbol,'Amount Asset':'2',Fee:'0','Fee asset':'EUR'}])),
 csvFile('Kraken.csv',krakenCSV([{type:'deposit',subtype:'',asset:symbol,feecurrency:symbol,fee:'0'}])),
 ledger('Ledger.csv',[{...ethIn,'Currency Ticker':symbol}]),
]);

test('IMP03: registered assets use one ID without inferring a native network from a token',()=>{
 for(const [symbol,coinId,network] of [['ALGO','algorand',null],['LINK','chainlink','ethereum']]){
  assert.deepEqual(nativeImportAsset(symbol),[network,coinId]);
  assert.equal(registryCoin({symbol}).csvChain,undefined);
  const documents=providers(symbol);
  for(const doc of documents.slice(0,2)){
   const proposal=draftSharedImportIdentity(blankModel(),[doc]);
   assert.deepEqual(proposal.proposed.positions.map(p=>p.coinId),[coinId]);
  }
  const {draft,count}=planBookingFileSelection(blankModel(),documents,{});
  assert.equal(count,3);
  assert.equal(draft.positions.length,3);
  for(const p of draft.positions)assert.equal(p.coinId,coinId);
 }
});

test('IMP03: ambiguous, unknown and legacy tickers stay manual for all three providers',()=>{
 for(const symbol of ['S','SYNTHETICXYZ','MATIC','FTM']){
  const documents=providers(symbol);
  const {draft,count}=planBookingFileSelection(blankModel(),documents,{});
  assert.equal(count,3,symbol);
  const saved=safeImport(JSON.parse(backup(draft)));
  assert.equal(saved.positions.length,3);
  for(const p of saved.positions){
   assert.equal(p.coinId,'');
   assert.match(p.assetId,/^asset:crypto%3Amanual%3A/);
  }
  assert.equal(planBookingFileSelection(saved,documents,{}).draft,saved);
 }
});

test('IMP03: explicit coin evidence must agree and Sonic requires more than S',()=>{
 for(const evidence of [{name:'Ethereum Classic'},{coinId:'bitcoin'},{chain:'bitcoin'},{contract:'0x1234'}])
  assert.equal(registryCoin({symbol:'ETH',...evidence}),null);
 assert.equal(registryCoin({symbol:'S',name:'S'}),null);
 assert.equal(registryCoin({symbol:'S',name:'Sonic'}).id,'sonic-3');
 assert.deepEqual(nativeImportAsset('S'),[null,null]);
});

test('IMP03: restoring and replaying an imported Bitpanda ETH binding without coinId preserves it',()=>{
 const docs=rd6Documents([bitpanda]);
 const {draft,count}=planBookingFileSelection(blankModel(),docs,{});
 assert.equal(count,1);
 // Reproduce the pre-IMP03 position before the backup builds its asset registry.
 draft.positions[0].coinId='';
 const saved=safeImport(JSON.parse(backup(draft)));
 assert.equal(saved.positions[0].assetId,'asset:crypto%3Amanual%3Aeth%3Aeth');
 const before=backup(saved);
 const repeated=planBookingFileSelection(saved,docs,{});
 assert.equal(repeated.count,0);
 assert.equal(repeated.draft,saved);
 assert.equal(backup(saved),before);
});
