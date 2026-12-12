import {blankModel,createProvider,createPosition} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';
import {parseHistoricalPriceCSV} from '../src/historical-csv.js';

export const benchmarkDates=['2026-11-27','2026-11-30','2026-12-01'];
export const benchmarkOracle={portfolio:110/100*231/210*100,reference:121,lagging:120,spread:1};
export function benchmarkCsv({end=121,name='Synthetic World',symbol='VWCE',mic='XETR',isin='IE00BK5BQT80',
 currency='EUR',type='TotalReturn',gap=false,fx=true}={}){
 const listing=[name,symbol,mic,isin,currency].join(';');
 return 'Date;'+type+';Name;Ticker;MIC;ISIN;Currency'+(currency==='EUR'?'':';EURPerUnit;FXDate')+'\n'+
  benchmarkDates.flatMap((date,i)=>gap&&i===1?[]:[date+';'+[100,110,end][i]+';'+listing+
   (currency==='EUR'?'':fx||i!==1?';0.9;'+date:';;')]).join('\n');
}
export function benchmarkPortfolio({unvaluedFlow=false}={}){
 const model=blankModel();
 model.settings.autoRefresh=false;
 model.providers.push(createProvider({id:'benchmark-broker',name:'Synthetic broker',type:'broker'}));
 for(const [id,symbol] of [['existing','OLD'],['incoming','NEW']]){
  model.positions.push(createPosition({id,providerId:'benchmark-broker',name:symbol,kind:'etf',symbol,
   exchange:'Xetra',mic:'XETR',currency:'EUR',quantity:0,price:0},model));
 }
 const [start,boundary,end]=benchmarkDates;
 executeTransaction(model,{type:'deliver_in',positionId:'existing',date:start,quantity:'1',
  opening:{boundary:'start',marketValueEUR:'100'}});
 executeTransaction(model,{type:'deliver_in',positionId:'incoming',date:boundary,quantity:'1',
  ...(unvaluedFlow?{unitPrice:'100'}:{opening:{boundary:'end',marketValueEUR:'100'}})});
 model.openingPositions.find(row=>row.positionId==='incoming').asOf=start;
 model.priceHistories.existing=parseHistoricalPriceCSV('Date;Close\n'+start+';100\n'+boundary+';110\n'+end+';121',model.positions[0]);
 model.priceHistories.incoming=parseHistoricalPriceCSV('Date;Close\n'+boundary+';100\n'+end+';110',model.positions[1]);
 return model;
}

// Weekday exceptions transcribed from the Deutsche Börse calendars linked in
// Karte 6 and their archive. Independent of the app's calendar and computus.
const historicalClosures=new Set([
 '2019-10-03','2019-12-24','2019-12-25','2019-12-26','2019-12-31',
 '2020-01-01','2020-04-10','2020-04-13','2020-05-01','2020-06-01','2020-12-24','2020-12-25','2020-12-31',
 '2021-01-01','2021-04-02','2021-04-05','2021-05-24','2021-12-24','2021-12-31',
 '2022-04-15','2022-04-18','2022-12-26',
 '2023-04-07','2023-04-10','2023-05-01','2023-12-25','2023-12-26',
 '2024-01-01','2024-03-29','2024-04-01','2024-05-01','2024-12-24','2024-12-25','2024-12-26','2024-12-31',
 '2025-01-01','2025-04-18','2025-04-21','2025-05-01'
]);
export const historicalBenchmark={
 first:'2019-07-25',last:'2025-08-01',start:'2019-07-26',end:'2025-07-31',
 lastBeforeGap:'2020-05-29',gap:'2020-06-02',
 // One unit, no flows after opening. Portfolio indices are 100 × (260 / 200)
 // and 100 × (220 / 200); reference indices are 100 × (128 / 100) and 105.
 full:{portfolio:130,reference:128,spread:2},partial:{portfolio:110,reference:105,spread:5}
};
export function historicalBenchmarkFixture(){
 const {first,last,start,end,lastBeforeGap,gap}=historicalBenchmark;
 const dates=[];
 for(let time=Date.parse(first);time<=Date.parse(last);time+=864e5){
  const date=new Date(time),iso=date.toISOString().slice(0,10);
  if(date.getUTCDay()>=1&&date.getUTCDay()<=5&&!historicalClosures.has(iso))dates.push(iso);
 }
 const header='Date;AdjustedTotalReturn;Name;Ticker;MIC;ISIN;Currency';
 const rows=dates.map(date=>{
  const total=date===first?80:date===last?180:date===end?128:date<lastBeforeGap?100:105;
  return `${date};${total};Synthetic historical VWCE;VWCE;XETR;IE00BK5BQT80;EUR`;
 });
 const model=blankModel();
 model.settings.autoRefresh=false;
 model.providers.push(createProvider({id:'historical-broker',name:'Synthetic broker',type:'broker'}));
 const position=createPosition({id:'historical-position',providerId:'historical-broker',name:'Synthetic position',
  kind:'etf',symbol:'SYNTH',exchange:'Xetra',mic:'XETR',currency:'EUR',quantity:0,price:0},model);
 model.positions.push(position);
 executeTransaction(model,{type:'deliver_in',positionId:position.id,date:start,quantity:'1',
  opening:{boundary:'start',marketValueEUR:'200',costBasisEUR:'180'}});
 const prices=dates.filter(date=>date>=start&&date<=end).map(date=>`${date};${date===end?260:date<lastBeforeGap?200:220}`);
 model.priceHistories[position.id]=parseHistoricalPriceCSV(['Date;Close',...prices].join('\n'),position);
 return {model,dates,csv:[header,...rows].join('\n'),csvWithGap:[header,...rows.filter(row=>!row.startsWith(gap+';'))].join('\n')};
}

// Portfolio observations span 27 Nov–1 Dec. The first reference starts later
// and ends later. Restoring replaces that reference under the same identity.
export function benchmarkPeriodCsv(caseName,priceType){
 const points={
  offset:[['2026-11-30',200],['2026-12-01',230],['2026-12-02',320]],
  disjoint:[['2026-12-02',200],['2026-12-03',230]],
  single:[['2026-12-01',200],['2026-12-02',230]],
  gap:[['2026-11-27',150],['2026-12-01',230]],
  restored:[['2026-11-27',150],['2026-11-30',156]]
 };
 const name={disjoint:'Disjoint',single:'Single shared day',gap:'Missing session'}[caseName]??'Period bounds';
 return ['Date;'+priceType+';Name;Ticker;MIC;ISIN;Currency',
  ...points[caseName].map(([date,value])=>`${date};${value};${name};VWCE;XETR;IE00BK5BQT80;EUR`)].join('\n');
}

// The reference starts on a portfolio gap. Two later shared days still prove
// indices 110/120 and a spread of -10 percentage points.
export function benchmarkStartGapFixture(){
 const model=benchmarkPortfolio();
 model.priceHistories.existing=parseHistoricalPriceCSV(
  'Date;Close\n2026-11-27;100\n2026-12-01;121\n2026-12-02;133.1',model.positions[0]);
 model.priceHistories.incoming=parseHistoricalPriceCSV(
  'Date;Close\n2026-11-30;100\n2026-12-01;110\n2026-12-02;121',model.positions[1]);
 const csv=['Date;AdjustedTotalReturn;Name;Ticker;MIC;ISIN;Currency',
  ...[['2026-11-30',200],['2026-12-01',220],['2026-12-02',264]].map(([date,value])=>
   date+';'+value+';Synthetic start gap;VWCE;XETR;IE00BK5BQT80;EUR')].join('\n');
 return {model,csv};
}
