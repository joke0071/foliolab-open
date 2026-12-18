import test from 'node:test';
import assert from 'node:assert/strict';
import {previewDepot} from '../src/flatex-depot-preview.js';
import {nativeFlatexCSV,syntheticCP1252} from './flatex-native-fixture.mjs';

const isin='IE00SYNTH001',start='1999-01-01',end='1999-01-03';
const config={method:'securities',start,end,opening:{[isin]:'1'},closing:{[isin]:{quantity:'2',price:'12'}},
 prices:{[isin]:[[start,10],['1999-01-02',11]]}};
const buy={5:'1',7:'Ausführung ORDER Kauf '+isin+' 123',8:'A',9:'10'};
const lot={5:'2',7:'Thesaurierung transparenter Fonds '+isin,8:'B'};
const counter={...lot,5:'-2',8:'C'};
const csv=(...rows)=>syntheticCP1252(nativeFlatexCSV('depot',rows));
const preview=(...rows)=>previewDepot([csv(...rows)],config);
const blocked=(report,re)=>{assert.match(report.error,re);assert.equal(report.days,undefined);};

test('Depot preview combines overlaps, counts technical groups and chains signed end-of-day flows',()=>{
 const a=csv(buy,lot),b=csv(lot,counter);
 for(const files of [[a,b],[b,a],[b,a,b]]){
  const r=previewDepot(files,config);
  assert.equal(r.error,undefined);
  assert.equal(r.audit.duplicates,files.length===2?1:3);
  assert.equal(r.audit.groups.length,1);
  assert.deepEqual(r.days.map(d=>Number(d.totalEURExact)),[10,22,24]);
  assert.deepEqual([r.flow,r.value,r.result,r.percent],['10.00','24.00','4.00','30.91']);
 }
 const sale={5:'-1',7:'Ausführung ORDER Verkauf '+isin+' 456',8:'D',9:'11'};
 const r=previewDepot([csv(sale)],{...config,closing:{},prices:{[isin]:[[start,10]]}});
 assert.deepEqual([r.flow,r.value,r.result,r.percent],['-11.00','0.00','1.00',null]);
});

test('Suspicious row count is separate from blocking evidence',()=>{
 const full=csv(...Array(500).fill(buy));
 const valid=previewDepot([full],config);
 assert.match(valid.audit.warnings[0],/500/);
 assert.equal(valid.value,'24.00');
 const bad=previewDepot([full],{...config,opening:{[isin]:'1.000001'}});
 assert.match(bad.audit.warnings[0],/500/);
 assert.equal(bad.audit.balances[0].endDiff,'0.000001');
 blocked(bad,/Bestandsabweichung/);
});

test('No fallback for missing prices, single-sided lots, bad scope, conflicts or unsupported actions',()=>{
 blocked(previewDepot([csv(buy)],{...config,prices:{}}),/Kurs fehlt.*1999-01-01/);
 blocked(preview(buy,lot),/Thesaurierung/);
 blocked(preview(buy,{...buy,9:'11'}),/TA-Nr/);
 blocked(preview(buy,{...buy,11:'Other'}),/Depot oder Nummer/);
 blocked(preview(buy,{...buy,8:'Z'}),/Teilfüllungen/);
 blocked(preview({...buy,1:'01.01.1999'}),/Starttag/);
 for(const text of ['Storno '+buy[7],'Erträgnisausschüttung '+isin])blocked(preview({...buy,7:text}),/Unklare Buchung/);
 blocked(previewDepot([Buffer.from(nativeFlatexCSV('account'))],config),/Konto-CSV/);
});
