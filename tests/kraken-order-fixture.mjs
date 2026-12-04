import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {captureOpenings} from '../src/transactions.js';
import {prepareKrakenSourcePlan} from '../src/kraken-source-plan.js';
import {KRAKEN_TRADES_HEADERS,KRAKEN_FX_HEADERS} from '../src/kraken-trades.js';
import {krakenCSV} from './kraken-ledger-fixture.mjs';

export const orderBalances=['500','0.5','9'];
export function krakenOrderFixture({fx=true,conflict=null}={}){
 const m=blankModel();
 m.settings.autoRefresh=false;
 const providerId='invented-kraken';
 m.providers.push(createProvider({id:providerId,name:'Kraken Synthetic'}));
 for(const [id,currency,kind,quantity] of [['usd','USD','cash','1500'],['eth','EUR','crypto','0'],['eur','EUR','cash','10']]){
  const accountId='account-'+id;
  m.accounts.push(createAccount({id:accountId,providerId,name:id.toUpperCase(),currency,type:'exchange'},m));
  m.positions.push(createPosition({id,providerId,accountId,name:id.toUpperCase(),kind,currency,symbol:id.toUpperCase(),
   ...(kind==='crypto'?{coinId:'ethereum'}:{}),quantityExact:quantity,price:1},m));
 }
 captureOpenings(m);
 const entries=[],trades=[];
 const time='2026-09-11 12:00:00';
 for(const i of [1,2]){
  const fill='INVENTED-FILL-'+i;
  const ids=['USD','ETH','EUR'].map(asset=>fill+'-'+asset);
  trades.push([fill,'INVENTED-ORDER', 'ETH/USD',time,'buy','500','0.625','0.25','0',ids.join(',')]);
  for(const [j,asset,amount,fee,balance] of [
   [0,'USD','-500','0',String(1500-i*500)],[1,'ETH','0.25','0',String(i*0.25)],[2,'EUR','0','0.50',String(10-i*0.5)]
  ]){
   entries.push({txid:ids[j],refid:conflict==='reference'&&i===2&&j===2?'WRONG-FILL':fill,time,
    type:'trade',subtype:'tradespot',aclass:'currency',subclass:asset==='ETH'?'crypto':'fiat',asset,wallet:'spot / main',
    amount,fee,balance,amountusd:'',feeusd:'',balanceusd:'',feecurrency:conflict==='fee'&&i===2&&j===2?'USD':asset});
  }
 }
 const ledger=krakenCSV(entries.reverse()),assignments=Object.fromEntries(prepareKrakenSourcePlan([ledger]).observations.map(row=>[row.streamId,row.values.asset.toLowerCase()]));
 const headers=KRAKEN_TRADES_HEADERS;
 const csv=[headers,...trades.reverse()].map(row=>row.map(cell=>'"'+cell+'"').join(',')).join('\n');
 const files=[{name:'invented-trades.csv',text:csv},{name:'invented-ledger.csv',text:ledger}];
 if(fx)files.push({name:'invented-fx.csv',text:[KRAKEN_FX_HEADERS,...trades.map(([id])=>[id,'0.80','SYNTH-FX-01'])].map(row=>row.join(',')).join('\n')});
 return {m,assignments,files};
}
