import test from 'node:test';
import assert from 'node:assert/strict';
import {annualSourceCoverageFixture} from './annual-source-coverage-fixture.mjs';
import {annualOverviewMarkup} from '../src/booking-insights-ui.js';
import {bookedAnnualOverview} from '../src/booking-insights.js';
import {safeImport,backup} from '../src/model.js';

test('annual view retains explicit CSV source periods through restore without deriving account completeness',()=>{
 const model=safeImport(JSON.parse(backup(annualSourceCoverageFixture())));
 const before=JSON.stringify(model),report=bookedAnnualOverview(model);
 const markup=annualOverviewMarkup(model,{year:'2024',accountId:model.csvSourceState.links[0].accountId});
 assert.match(markup,/Bestätigte CSV-Exportzeiträume \(1\)/);
 assert.match(markup,/2024-12-15 bis 2025-09-30/);
 assert.match(markup,/Quellsicht-ID/);
 assert.ok(markup.includes(model.csvSourceState.links[0].view));
 assert.match(markup,/Abdeckung des gesamten Kontos.*bleiben offen/);
 assert.match(markup,/<option value="2024" selected>/);
 assert.match(markup,/Einzelposten \(0\)/);
 assert.equal(JSON.stringify(model),before);
 assert.deepEqual(bookedAnnualOverview(model),report);
});

test('annual coverage filters by explicit span and account and keeps distinct source views',()=>{
 const model=annualSourceCoverageFixture(),link=model.csvSourceState.links[0];
 for(const filters of [{year:'2023'},{year:'2026'},{accountId:'__unknown'},{accountId:'missing-account'}])
  assert.doesNotMatch(annualOverviewMarkup(model,filters),/id="annualSourceCoverage"/);
 model.csvSourceState.links.push({...link,view:'a'.repeat(64)});
 assert.match(annualOverviewMarkup(model,{year:'2025'}),/Bestätigte CSV-Exportzeiträume \(2\)/);
 for(const candidate of [undefined,{version:1,bindings:[],links:[{...link,complete:false,coverage:undefined}]}]){
  model.csvSourceState=candidate;
  assert.doesNotMatch(annualOverviewMarkup(model),/id="annualSourceCoverage"/);
 }
});
