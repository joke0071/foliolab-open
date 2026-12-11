/** Documentary comparison of two local Kraken REST captures. */
import {parseKrakenHistoryCapture,krakenHistoryString} from './kraken-ledger-api.js';
import {units} from './decimal.js';

const ids=value=>typeof value==='string'&&/^[A-Za-z0-9._-]{1,80}$/.test(value);
const tradeStrings=['ordertxid','postxid','pair','type','ordertype','price','cost','fee','vol','margin','leverage',
 'misc','aclass','ext_exec_id','tradeordertype','posstatus','cprice','ccost','cfee','cvol','cmargin','net'];
const tradeFields=[...tradeStrings,'time','ledgers','trades','trade_id','maker'];
const USD=['ZUSD','USD'];
const BTC_USD=[['XXBT','XBT','BTC'],USD];
const ETH_USD=[['XETH','ETH'],USD];
const pairs=new Map([['XXBTZUSD',BTC_USD],['BTC/USD',BTC_USD],['ETH/USD',ETH_USD],['ETHUSD',ETH_USD],['XETHZUSD',ETH_USD]]);
const money=value=>{
 if(!/^\d+(?:\.\d+)?$/.test(value??'')||value.length>100)return null;
 try{return units(value);}catch{return null;}
};
const isTradeRow=row=>row.values.type==='trade';
const referenceOrder=value=>Object.entries(value).sort(([a],[b])=>a.localeCompare(b));

function track(index,id,value,signature,page){
 if(!index.has(id))index.set(id,{value,signature,pages:[],conflict:false});
 const entry=index.get(id);
 entry.pages.push(page);
 if(signature!==entry.signature)entry.conflict=true;
 return entry;
}

function tradeObservation(id,entry,page){
 const invalid=()=>Error('Kraken-API: ungültiger TradesHistory-Beleg auf Seite '+page+'.');
 if(!ids(id)||!entry||typeof entry!=='object'||Array.isArray(entry)||
   Object.keys(entry).some(key=>!tradeFields.includes(key))||
   tradeStrings.some(key=>Object.hasOwn(entry,key)&&!krakenHistoryString(entry[key]))||
   (Object.hasOwn(entry,'time')&&(!Number.isFinite(entry.time)||entry.time<0||entry.time>=253402300800))||
   (Object.hasOwn(entry,'trade_id')&&(!Number.isSafeInteger(entry.trade_id)||entry.trade_id<0))||
   (Object.hasOwn(entry,'maker')&&typeof entry.maker!=='boolean')||
   (Object.hasOwn(entry,'trades')&&(!Array.isArray(entry.trades)||!entry.trades.every(ids))))throw invalid();
 const links=entry.ledgers;
 const validLinks=Array.isArray(links)&&links.length<=100&&links.every(ids);
 const ledgerIds=Array.isArray(links)?[...new Set(links.filter(ids))].sort():[];
 const invalidLinks=Object.hasOwn(entry,'ledgers')&&(!validLinks||ledgerIds.length!==links.length);
 const signature=JSON.stringify(referenceOrder(validLinks?{...entry,ledgers:[...links].sort()}:entry));
 return {value:{id,entry,ledgerIds,invalidLinks},signature};
}

function compareFill(fill,ledger,byParent,claims,colliding){
 const {entry,ledgerIds,id,invalidLinks}=fill.value;
 const {pair,type,vol,cost,fee,margin}=entry;
 const result=(status,reason,extra={})=>({id,pair,type,vol,cost,ledgerIds,status,reason,pages:fill.pages,...extra});
 if(fill.conflict)return result('conflict','Dieselbe Fill-ID enthält unterschiedliche Quellfelder.');
 if(invalidLinks||ledgerIds.some(key=>colliding.has(key)||ledger.get(key)?.conflict))
  return result('conflict','Ledger-IDs sind ungültig, wiederholt, mehrfach beansprucht oder widersprüchlich.');
 if(!ledgerIds.length)return result('unlinked','Die TradesHistory-Antwort enthält keine Ledger-IDs für diesen Fill.');
 const rows=ledgerIds.flatMap(key=>ledger.has(key)?[ledger.get(key).value]:[]);
 if(rows.some(row=>row.values.refid&&row.values.refid!==id||!isTradeRow(row)))
  return result('conflict','Eine referenzierte Ledger-Zeile gehört laut refid oder Typ zu einem anderen Vorgang.');
 if(rows.length<ledgerIds.length)return result('incomplete','Referenzierte Ledger-IDs fehlen in den geladenen Seiten.');
 if([...(byParent.get(id)??[])].some(key=>claims.get(key)!==id))
  return result('conflict','Der Ledger-Beleg enthält weitere Zeilen derselben Fill-Referenz außerhalb der ID-Liste.');
 const quantity=money(vol),quoteCost=money(cost),quoteFee=money(fee),initialMargin=money(margin);
 if(rows.some(row=>!row.values.refid||!row.feeAsset||row.deltaExact===null||row.numbers.balance===null)||
   !ids(entry.ordertxid)||!Object.hasOwn(entry,'time')||!pair||!type||quantity===null||quoteCost===null||quoteFee===null||initialMargin===null)
  return result('incomplete','Referenz, Betrag, Gebühr, Saldo oder ein erforderliches Trades-Feld fehlt oder ist unlesbar.');
 const assets=pairs.get(pair);
 if(!assets||initialMargin!==0n||entry.aclass&&entry.aclass!=='forex'||entry.postxid||entry.posstatus||entry.trades?.length||
   entry.misc?.split(',').some(flag=>flag.trim()==='closing')||rows.some(row=>!['','tradespot'].includes(row.values.subtype)))
  return result('unlinked','Für dieses Paar oder diese Ausführungsart fehlt ein geprüfter Feldvertrag.');
 const [base,quote]=assets;
 const principal=rows.filter(row=>row.numbers.amount!=='0');
 if(principal.length<2)return result('incomplete','Ein belegtes Basis- oder Kurswährungsbein fehlt.');
 const baseLeg=principal.find(row=>base.includes(row.values.asset));
 const quoteLeg=principal.find(row=>quote.includes(row.values.asset));
 const direction=type==='buy'?1n:-1n;
 if(!['buy','sell'].includes(type)||quantity===0n||quoteCost===0n||principal.length!==2||
    !baseLeg||!quoteLeg||units(baseLeg.numbers.amount)!==direction*quantity||units(quoteLeg.numbers.amount)!==-direction*quoteCost)
  return result('conflict','Ledger-Assets, Richtung, Menge oder Gegenwert widersprechen dem Fill.');
 const feeRows=rows.filter(row=>row.numbers.fee!=='0');
 if(rows.some(row=>row.numbers.amount==='0'&&row.numbers.fee==='0')||
   feeRows.some(row=>![...base,...quote,'EUR','ZEUR'].includes(row.feeAsset)))
  return result('unlinked','Für zusätzliche Ledger-Beine fehlt ein geprüfter Gebührenvertrag.');
 const sameCurrency=feeRows.every(row=>quote.includes(row.feeAsset));
 if(sameCurrency&&feeRows.reduce((sum,row)=>sum+units(row.numbers.fee),0n)!==quoteFee)
  return result('conflict','Die Gebühr in derselben Währung weicht zwischen Trades und Ledger ab.');
 return result('matched',sameCurrency?'Ledger-IDs, Bewegungen und Gebühr stimmen exakt überein.':
  'Ledger-IDs und Bewegungen stimmen exakt überein. Die Gebührenbeträge in verschiedenen Währungen sind getrennte Belege.',
  {tradeFee:{amount:fee,asset:quoteLeg.values.asset},
   ledgerFees:feeRows.map(row=>({id:row.values.txid,amount:row.numbers.fee,asset:row.feeAsset}))});
}

export function reconcileKrakenTradesResponse(ledgerPreview,text){
 if(ledgerPreview?.kind!=='kraken-ledger-api-preview')throw Error('Kraken: lokale Ledgers-JSON-Vorschau erforderlich.');
 const {rows,pagination}=parseKrakenHistoryCapture(text,'trades');
 const ledger=new Map(),byParent=new Map(),fills=new Map(),claims=new Map(),colliding=new Set();
 for(const row of ledgerPreview.rows){
  const {txid,refid}=row.values;
  track(ledger,txid,row,JSON.stringify(referenceOrder(row.values)),row.page);
  if(!byParent.has(refid))byParent.set(refid,new Set());
  byParent.get(refid).add(txid);
 }
 for(const {id,entry,page} of rows){
  const {value,signature}=tradeObservation(id,entry,page);
  track(fills,id,value,signature,page);
  for(const key of value.ledgerIds){
   if(claims.has(key)&&claims.get(key)!==id)colliding.add(key);
   claims.set(key,id);
  }
 }
 const results=[...fills.values()].map(fill=>compareFill(fill,ledger,byParent,claims,colliding));
 const byFill=new Map(results.map(result=>[result.id,result.status]));
 const byLedger=new Map([...ledger].flatMap(([id,row])=>{
  if(row.conflict||colliding.has(id))return [[id,'conflict']];
  if(claims.has(id))return [[id,byFill.get(claims.get(id))]];
  return isTradeRow(row.value)?[[id,'unlinked']]:[];
 }));
 return {results,byLedger,pagination,repeated:rows.length-results.length};
}
