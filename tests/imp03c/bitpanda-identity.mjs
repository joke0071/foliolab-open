import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../../src/model.js';
import {draftSharedImportIdentity,planBookingFileSelection} from '../../src/shared-import.js';
import {csvFile} from '../p0-multi-csv-fixture.mjs';
import {csv,reward} from '../ap43-rd4-fixture.mjs';
import {rd6Documents} from '../ap43-rd6-flatex-fixture.mjs';
import {isBitpandaAssetCode} from '../../src/bitpanda-preview.js';
import {register} from './register.mjs';

const test=register(import.meta.url);
const panda=(...rows)=>rd6Documents([csvFile('Bitpanda.csv',csv(rows))]);
const plan=(documents,model=blankModel())=>planBookingFileSelection(model,documents,{});
const restore=model=>safeImport(JSON.parse(backup(model)));
const row=(Asset,seq=1)=>({...reward,Asset,'Transaction ID':'reward'+seq,'Product ID':'P-100',Timestamp:'2017-02-0'+seq+'T09:00:00Z'});
test('BP4 | the Bitpanda source review must not map ETH and SOL to the same position if one product code is repeated',()=>{
 const rows=[row('ETH',1),row('SOL',2)];
 const variants=[rows,rows.toReversed()].map(pair=>{
  const docs=panda(...pair);
  const x=draftSharedImportIdentity(blankModel(),docs);
  const posted=restore(plan(docs).draft);
  return {proposed:x.proposed.positions.map(p=>[p.symbol,p.coinId]),newRows:x.rows.filter(r=>r.status==='new').map(r=>r.positionId),posted:posted.positions.map(p=>[p.symbol,p.coinId])};
 });
 for(const {newRows} of variants)assert.equal(new Set(newRows).size,newRows.length,JSON.stringify(variants));
});
for(const symbol of ['stETH','sAVAX'])test('BP5 | mixed case registered Bitpanda ticker '+symbol+' must reach the same destination as uppercase',()=>{
 const ticker=symbol.toUpperCase();
 assert.ok(isBitpandaAssetCode(symbol));
 const docs=panda(row(symbol));
 const control=plan(panda(row(ticker)));
 assert.equal(control.count,1);
 const x=draftSharedImportIdentity(blankModel(),docs);
 assert.deepEqual(x.proposed.positions.map(p=>[p.symbol,p.coinId]),control.draft.positions.map(p=>[p.symbol,p.coinId]));
 const result=plan(docs);
 assert.equal(result.count,1,JSON.stringify({proposed:x.proposed.positions.map(p=>[p.symbol,p.coinId]),findings:result.findings}));
 const saved=restore(result.draft);
 assert.deepEqual(saved.positions.map(p=>[p.symbol,p.coinId]),control.draft.positions.map(p=>[p.symbol,p.coinId]));
 assert.equal(plan(docs,saved).count,0);
});
