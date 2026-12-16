import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,backup,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';
import {rd6Documents} from './ap43-rd6-flatex-fixture.mjs';
import {bitpandaCreditFile,bitpandaCreditRow,bitpandaDependentPurchase,bitpanda,kraken} from './p0-multi-csv-fixture.mjs';
import {historicalWealthView} from '../src/historical-portfolio-value.js';
import {portfolioExternalFlows} from '../src/performance.js';

const plan=files=>planBookingFileSelection(blankModel(),rd6Documents(files),{accounts:{},transfers:{}}).draft;
const deposit={...bitpandaCreditRow,'Amount Fiat':'200','Amount Asset':'200',Fee:'0','Tax Fiat':'0'};
const sale={...bitpandaDependentPurchase,'Transaction ID':'SALE',Timestamp:'2025-01-02T04:00:00Z','Transaction Type':'sell','In/Out':'incoming','Amount Asset':'0.2','Amount Fiat':'40',Fee:'1'};
const day=n=>'2025-01-0'+n;
function withQuotes(m){
 const p=m.positions.find(x=>x.kind==='crypto');
 m.priceHistories[p.id]={source:'CSV (selbst geprüft)',currency:'EUR',points:[{date:day(1),total:240},{date:day(3),total:300}]};
 return m;
}
test('daily journal view through the requested date uses actual FIFO, net external capital, and never carries forward a price',()=>{
 const rows=[deposit,bitpandaDependentPurchase,sale];
 for(const ordered of [rows,rows.toReversed()]){
  const m=withQuotes(plan([bitpandaCreditFile(ordered)])),raw=backup(m);
  const view=historicalWealthView(safeImport(JSON.parse(raw)),'auto',{today:day(4)});
  assert.deepEqual(view.projection.days.map(d=>[d.date,d.totalEURExact,d.capitalEURExact,d.investmentCostEURExact,d.bookGainEURExact]),[
   [day(1),'220','200','100','20'],[day(2),null,'200','60',null],
   [day(3),'230','200','60','30'],[day(4),null,'200','60',null]
  ]);
  assert.equal(view.samples.some(s=>s.date===day(2)),false);
  assert.equal(backup(m),raw);
 }
});

test('rewards with open cost and unsupported cash remain unknown independently of the market price',()=>{
 const m=withQuotes(plan([bitpanda]));
 assert.deepEqual(portfolioExternalFlows(m),[]);
 const first=historicalWealthView(m,'auto',{today:day(3)}).projection.days[0];
 assert.equal(first.totalEURExact,'30');
 assert.equal(first.capitalEURExact,'0');
 assert.equal(first.investmentCostEURExact,null);
 assert.equal(first.bookGainEURExact,null);
 const incomplete=plan([bitpandaCreditFile([deposit,{...bitpandaDependentPurchase,'Tax Fiat':'2'}])]);
 const last=historicalWealthView(incomplete,'auto',{today:day(2)}).projection.days.at(-1);
 assert.equal(last.totalEURExact,null);
 assert.equal(last.capitalEURExact,null);
 assert.equal(last.bookGainEURExact,null);
});

test('unknown historic conversion is not filled by a contemporary rate',()=>{
 const m=plan([kraken(true,'USD')]);
 const p=m.positions.find(p=>p.kind==='cash');p.fxRate=0.95;p.fxRateExact='0.95';
 const first=historicalWealthView(m,'auto',{today:day(1)}).projection.days[0];
 assert.equal(first.capitalEURExact,null);
 assert.equal(first.totalEURExact,null);
});

import {positionDetailMarkup} from '../src/position-detail-ui.js';
test('current CSV position details use FIFO and require a complete denominator for the share',()=>{
 const m=plan([bitpandaCreditFile([deposit,bitpandaDependentPurchase])]);
 const p=m.positions.find(p=>p.kind==='crypto');
 p.price=240;p.priceExact='240';
 const render=()=>positionDetailMarkup(p,m,{esc:String,quant:String,money:String}).replace(/\s/g,'');
 assert.match(render(),/Buchgewinnin%.*20,00%/);
 assert.match(render(),/Depotgewicht.*54,55%/);
 m.positions.find(p=>p.kind==='cash').cashOpenFrom='unknown';
 assert.match(render(),/Depotgewicht.*offen/);
 assert.match(render(),/Buchgewinnin%.*20,00%/);
 p.price=0;p.priceExact='0';
 assert.match(render(),/Buchgewinnin%.*offen/);
});

import {bittr,independentWalletFile} from './p0-multi-csv-fixture.mjs';
test('empty transfer legs are not a zero market series and internal transfers add no capital',()=>{
 const m=plan([bittr,independentWalletFile()]);
 const view=historicalWealthView(m,'auto',{today:day(3)});
 const last=view.projection.days.at(-1);
 assert.ok(last);
 assert.equal(last.partialEURExact,null);
 assert.equal(last.totalEURExact,null);
 assert.equal(last.bookGainEURExact,null);
 const external=portfolioExternalFlows(m);
 assert.deepEqual(external.map(f=>f.amountExactEUR),['300','500']);
 assert.equal(last.capitalEURExact,'800');
});
