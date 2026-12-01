import {replayWalletHistory} from './wallet-history-core.js';
/** UTC day checkpoints inside available evidence only; full event coverage proves unchanged quantities between movements. */
const sameStream=(a,b)=>['network','chainId','accountId','assetId','contract','mint'].every(key=>(a[key]??null)===(b[key]??null));
export function* historyDaySteps(session,{limit=365,from='0000-01-01'}={}){
 const verified=replayWalletHistory(session).balances;
 const dates=[...new Set(session.events.filter(e=>e.timestamp&&e.status!=='unconfirmed'&&e.status!=='orphaned').map(e=>e.timestamp.slice(0,10)))].sort();
 if(dates.length>15000)throw Error('Zu viele historische Tage.');
 if(!dates.length)return;
 const end=Date.parse(dates.at(-1)+'T00:00:00Z'),start=Math.max(Date.parse(dates[0]+'T00:00:00Z'),Date.parse(from+'T00:00:00Z'),end-(limit-1)*86400000);
 const calendar=[];for(let t=start;t<=end;t+=86400000)calendar.push(new Date(t).toISOString().slice(0,10));
 for(const date of calendar){
  const events=session.events.filter(e=>!e.timestamp||e.timestamp.slice(0,10)<=date);
  const eligible=session.streams.filter(stream=>verified.some(result=>result.coverage==='verified'&&sameStream(stream,result)));
  const streams=eligible.map(s=>{
   const last=events.filter(e=>e.network===s.network&&e.chainId===s.chainId&&e.status==='confirmed'&&e.blockHeight!==null&&
    BigInt(e.blockHeight)<=BigInt(s.throughBlock)).reduce((latest,event)=>!latest||BigInt(event.blockHeight)>BigInt(latest.blockHeight)?event:latest,null);
   if(!last)return null;
   return {...s,throughBlock:last.blockHeight,opening:s.opening&&BigInt(s.opening.beforeBlock)<=BigInt(last.blockHeight)?s.opening:null,coverage:{...s.coverage,toBlock:last.blockHeight,tipHash:last.blockHash}};
  }).filter(Boolean);
  const proven=replayWalletHistory({events:events.filter(event=>streams.some(stream=>sameStream(event,stream))),streams}).balances;
  yield [...proven,...verified.filter(b=>b.coverage!=='verified')].map(b=>({date,...b}));
 }
}
export function historyDays(session,options){return [...historyDaySteps(session,options)].flat();}
export function rawQuantity(value,decimals){
 if(value===null)return 'Unbekannt';const negative=value.startsWith('-'),digits=(negative?value.slice(1):value).padStart(decimals+1,'0');
 const frac=decimals?digits.slice(-decimals).replace(/0+$/,''):'';return (negative?'-':'')+(decimals?digits.slice(0,-decimals):digits)+(frac?'.'+frac:'');
}
