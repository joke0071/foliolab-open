/** Documentary comparison of local Kraken trade and ledger documents. */
import {parseKrakenHistoryCapture,krakenHistoryString} from './kraken-ledger-api.js';
import {indexCSVHeader,projectCSVHeader,readCSVRecords} from './csv-records.js';
import {KRAKEN_TRADES_HEADERS} from './kraken-trades.js';
import {SCALE,units} from './decimal.js';

const ids=value=>typeof value==='string'&&/^[A-Za-z0-9._-]{1,80}$/.test(value);
const tradeStrings=['ordertxid','postxid','pair','type','ordertype','price','cost','fee','vol','margin','leverage',
 'misc','aclass','ext_exec_id','tradeordertype','posstatus','cprice','ccost','cfee','cvol','cmargin','net'];
const tradeFields=[...tradeStrings,'time','ledgers','trades','trade_id','maker'];
const BTC=['XXBT','XBT','BTC'];
const ETH=['XETH','ETH'];
const USD=['ZUSD','USD'];
const EUR=['ZEUR','EUR'];
const BTC_USD=[BTC,USD];
const ETH_USD=[ETH,USD];
const BTC_EUR=[BTC,EUR];
const ETH_EUR=[ETH,EUR];
const nativeAssetClasses=new Map([['BTC','crypto'],['ETH','crypto'],['USD','fiat'],['EUR','fiat']]);
const pairs=new Map([
 ['XXBTZUSD',BTC_USD],['BTC/USD',BTC_USD],
 ['XETHZUSD',ETH_USD],['ETH/USD',ETH_USD],['ETHUSD',ETH_USD],
 ['XXBTZEUR',BTC_EUR],['XBTEUR',BTC_EUR],['XBT/EUR',BTC_EUR],['BTC/EUR',BTC_EUR],
 ['XETHZEUR',ETH_EUR],['ETHEUR',ETH_EUR],['ETH/EUR',ETH_EUR]
]);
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

function tradeObservation({id,entry,page}){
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

function compareFill(fill,ledger,byParent,claims,colliding,nativeCSV){
 const {entry,ledgerIds,id,invalidLinks}=fill.value;
 const {pair,type,vol,cost,fee,margin}=entry;
 const result=(status,reason,extra={})=>({id,pair,type,vol,cost,ledgerIds,status,reason,pages:fill.pages,...extra});
 if(fill.conflict)return result('conflict','Dieselbe Fill-ID enthält unterschiedliche Quellfelder.');
 if(invalidLinks||ledgerIds.some(key=>colliding.has(key)||ledger.get(key)?.conflict))
  return result('conflict','Ledger-IDs sind ungültig, wiederholt, mehrfach beansprucht oder widersprüchlich.');
 if(!ledgerIds.length)return result('unlinked','Der Handelsbeleg enthält keine Ledger-IDs für diesen Fill.');
 const rows=ledgerIds.flatMap(key=>ledger.has(key)?[ledger.get(key).value]:[]);
 if(rows.some(row=>row.values.refid&&row.values.refid!==id||!isTradeRow(row)))
  return result('conflict','Eine referenzierte Ledger-Zeile gehört laut refid oder Typ zu einem anderen Vorgang.');
 if(rows.length<ledgerIds.length)return result('incomplete','Referenzierte Ledger-IDs fehlen in den geladenen Seiten.');
 if([...(byParent.get(id)??[])].some(key=>claims.get(key)!==id))
  return result('conflict','Der Ledger-Beleg enthält weitere Zeilen derselben Fill-Referenz außerhalb der ID-Liste.');
 if(nativeCSV){
  const ledgerTime=fill.value.utcSecond?.slice(0,-1).replace('T',' ');
  for(const row of rows){
   const {wallet,aclass,subclass,asset,feecurrency}=row.values;
   if(wallet!=='spot / main'||aclass!=='currency'||nativeAssetClasses.get(asset)!==subclass)
    return result('unlinked','Wallet, Asset oder Assetklasse im Hauptbuch-CSV ist für diesen Spot-Abgleich ungeklärt.');
   if(ledgerTime&&row.values.time!==ledgerTime)return result('conflict','Der Ledger-Zeitpunkt weicht vom CSV-Fill ab.');
   if(!feecurrency||feecurrency!==asset||row.numbers.fee===null||units(row.numbers.fee)<0n)
    return result('incomplete','Gebühr oder Gebührenwährung im Hauptbuch-CSV ist ungeklärt.');
  }
 }
 const quantity=money(vol),quoteCost=money(cost),quoteFee=money(fee),initialMargin=money(margin);
 if(rows.some(row=>!row.values.refid||!row.feeAsset||(nativeCSV?row.numbers.amount===null:row.deltaExact===null)||row.numbers.balance===null)||
   !ids(entry.ordertxid)||!Object.hasOwn(entry,'time')||!pair||!type||quantity===null||quoteCost===null||quoteFee===null||initialMargin===null)
  return result('incomplete','Referenz, Betrag, Gebühr, Saldo oder ein erforderliches Trades-Feld fehlt oder ist unlesbar.');
 if(!nativeCSV&&fill.value.utcSecond&&rows.some(row=>row.timestampUTC!==fill.value.utcSecond||
   !(row.values.time.split('.')[1]??'').padEnd(fill.value.fraction.length,'0').startsWith(fill.value.fraction)))
  return result('conflict','Der Ledger-Zeitpunkt weicht vom CSV-Fill ab.');
 if(nativeCSV&&/[1-9]/.test(fill.value.fraction))
  return result('incomplete','Das Hauptbuch-CSV belegt den Fill-Zeitpunkt nur auf die Sekunde.');
 const assets=pairs.get(pair);
 if(!assets||initialMargin!==0n||entry['order-type']==='liquidation market'||entry.aclass&&entry.aclass!=='forex'||entry.postxid||entry.posstatus||entry.trades?.length||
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
   feeRows.some(row=>![...base,...quote,...EUR].includes(row.feeAsset)))
  return result('unlinked','Für zusätzliche Ledger-Beine fehlt ein geprüfter Gebührenvertrag.');
 const sameCurrency=feeRows.every(row=>quote.includes(row.feeAsset));
 if(sameCurrency&&feeRows.reduce((sum,row)=>sum+units(row.numbers.fee),0n)!==quoteFee)
  return result('conflict','Die Gebühr in derselben Währung weicht zwischen Trades und Ledger ab.');
 if(fill.value.utcSecond&&Object.hasOwn(entry,'price')){
  const price=money(entry.price);
  if(price===null||price*quantity!==quoteCost*SCALE)
   return result('incomplete','CSV-Preis, Menge und Gegenwert lassen sich in der ausgewiesenen Genauigkeit nicht exakt bestätigen.');
 }
 return result('matched',sameCurrency?'Ledger-IDs, Bewegungen und Gebühr stimmen exakt überein.':
  'Ledger-IDs und Bewegungen stimmen exakt überein. Die Gebührenbeträge in verschiedenen Währungen sind getrennte Belege.',
  {tradeFee:{amount:fee,asset:quoteLeg.values.asset},
   ledgerFees:feeRows.map(row=>({id:row.values.txid,amount:row.numbers.fee,asset:row.feeAsset}))});
}

export function reconcileKrakenTradesResponse(ledgerPreview,text){
 const capture=parseKrakenHistoryCapture(text,'trades');
 return reconcileTrades(ledgerPreview,capture,tradeObservation);
}

export function reconcileKrakenTradesCSV(ledgerPreview,text){
 const {records:[record,...records],delimiter}=readCSVRecords(text);
 if(!record)throw Error('Kraken Trades: CSV-Kopfzeile fehlt.');
 const {indexes}=indexCSVHeader(record.cells);
 const fields=[...KRAKEN_TRADES_HEADERS,...['price','order-type','misc'].filter(key=>indexes.has(key))];
 const parsed=projectCSVHeader({record,records,delimiter},fields,'Kraken Trades');
 const rows=parsed.rows.map((entry,i)=>({id:entry.txid,entry,page:parsed.lines[i]}));
 return reconcileTrades(ledgerPreview,{rows,pagination:null},csvObservation);
}

function csvObservation({id,entry,page}){
 if(!ids(id))throw Error('Kraken Trades: Fill-ID fehlt oder ist ungültig in CSV-Zeile '+page+'.');
 const links=entry.ledgers?entry.ledgers.split(',').map(key=>key.trim()).sort():[];
 const ledgerIds=[...new Set(links.filter(ids))];
 const invalidLinks=links.length>100||links.length!==ledgerIds.length;
 const signature=JSON.stringify({...entry,ledgers:links});
 const utc=/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.(\d{1,18}))?$/.exec(entry.time);
 const second=utc&&utc[1]+'T'+utc[2]+'Z';
 const epoch=second?Date.parse(second):NaN;
 const validTime=Number.isFinite(epoch)&&new Date(epoch).toISOString().replace('.000Z','Z')===second;
 const value={id,entry:{...entry},ledgerIds,invalidLinks};
 if(validTime){value.utcSecond=second;value.fraction=utc[3]??'';}
 else delete value.entry.time;
 return {value,signature};
}

function reconcileTrades(ledgerPreview,{rows,pagination},observe){
 const nativeCSV=observe===csvObservation&&ledgerPreview?.kind==='kraken-ledger-preview';
 if(!nativeCSV&&ledgerPreview?.kind!=='kraken-ledger-api-preview')throw Error('Kraken: lokale Ledgers-JSON-Vorschau erforderlich.');
 const ledger=new Map(),byParent=new Map(),fills=new Map(),claims=new Map(),colliding=new Set();
 for(const row of ledgerPreview.rows){
  const {txid,refid}=row.values;
  const evidence=nativeCSV?{...row,feeAsset:row.values.feecurrency}:row;
  track(ledger,txid,evidence,JSON.stringify(referenceOrder(row.values)),row.page??row.line);
  if(!byParent.has(refid))byParent.set(refid,new Set());
  byParent.get(refid).add(txid);
 }
 for(const row of rows){
  const {id,page}=row;
  const {value,signature}=observe(row);
  track(fills,id,value,signature,page);
  for(const key of value.ledgerIds){
   if(claims.has(key)&&claims.get(key)!==id)colliding.add(key);
   claims.set(key,id);
  }
 }
 const results=[...fills.values()].map(fill=>compareFill(fill,ledger,byParent,claims,colliding,nativeCSV));
 const byFill=new Map(results.map(result=>[result.id,result.status]));
 const byLedger=new Map([...ledger].flatMap(([id,row])=>{
  if(row.conflict||colliding.has(id))return [[id,'conflict']];
  if(claims.has(id))return [[id,byFill.get(claims.get(id))]];
  return isTradeRow(row.value)?[[id,'unlinked']]:[];
 }));
 return {results,byLedger,pagination,repeated:rows.length-results.length};
}
