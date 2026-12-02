import test from 'node:test';
import assert from 'node:assert/strict';
import {retainedHistoryDraft,saveRetainedHistory} from '../src/history-evidence-cache.js';
import {grossPositionValueExact} from '../src/fx-state.js';
import {positionValueLabel,valuationEvidenceLabels} from '../src/quote-quality.js';
import {listingCompatibility} from '../src/security-discovery.js';
import {v01Cases,v01History,v01Model} from './ap46-v01-fixture.mjs';

const options={rightsConfirmed:true,replace:false};
for(const {name,overrides,conflict} of v01Cases)test('AP46/V01: '+name,async()=>{
 const model=retainedHistoryDraft(v01Model(),'usd',v01History(),options);
 const before=JSON.stringify(model);
 let writes=0;
 const attempt=()=>saveRetainedHistory(model,'usd',v01History(overrides),options,()=>{writes++;});
 if(conflict)await assert.rejects(attempt,/Abweichender EUR-Wechselkursbeleg/);
 else assert.equal(await attempt(),false);
 assert.equal(JSON.stringify(model),before);
 assert.equal(writes,0);
 if(!conflict)await assert.rejects(
  () => saveRetainedHistory(model,'usd',v01History({rate:'0.900000000000000001'}),options,()=>{writes++;}),
  /Abweichender EUR-Wechselkursbeleg/,
 );
 assert.equal(writes,0);
});
test('AP46/V01: EUR je USD, Herkunft, offener FX und widersprechende Kurswährung',()=>{
 const [position]=v01Model().positions;
 assert.equal(grossPositionValueExact(position),'18');
 const evidence=valuationEvidenceLabels(position,Date.parse('2026-12-02')).join('\n');
 assert.match(evidence,/XNYS.*Lokaler Testkatalog/);
 assert.match(evidence,/0\.9 EUR je USD · Frankfurter · 2026-11-30/);
 const missing={...position,fxRate:null,fxRateExact:'UNKNOWN'};
 assert.equal(grossPositionValueExact(missing),null);
 assert.equal(positionValueLabel(missing,null,String),'Nicht bewertet');
 assert.match(valuationEvidenceLabels(missing).join('\n'),/EUR-Wechselkurs fehlt/);
 assert.equal(listingCompatibility({...position,currency:'EUR'},position).ok,false);
});
