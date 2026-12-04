/** Documentary Trades fields plus optional, explicitly supplied FX evidence. */
import {projectCSVHeader} from './csv-records.js';
import {exact,units} from './decimal.js';

export const KRAKEN_TRADES_HEADERS=['txid','ordertxid','pair','time','type','cost','fee','vol','margin','ledgers'];
export const KRAKEN_FX_HEADERS=['fill_txid','fx_eur_per_usd','fx_reference'];
const reference=value=>/^[A-Za-z0-9._-]{1,80}$/.test(value);
function number(value){
 if(!/^\d{1,20}(?:\.\d{1,30})?$/.test(value))throw Error('Trades: Betrag oder Kurs ist nicht exakt lesbar.');
 return exact(units(value));
}
export function parseKrakenTradesCSV(bound){
 const parsed=projectCSVHeader(bound,KRAKEN_TRADES_HEADERS,'Kraken Trades');
 const rows=parsed.rows.map((v,index)=>{
  const ledgers=v.ledgers.split(',').map(id=>id.trim()).sort();
  const time=v.time.replace(/\.0+$/,'');
  const iso=time.replace(' ','T')+'.000Z';
  if(![v.txid,v.ordertxid,...ledgers].every(reference)||new Set(ledgers).size!==3||ledgers.length!==3)
   throw Error('Trades: Fill, Order und drei verschiedene Ledger-IDs müssen ausdrücklich belegt sein.');
  if(!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time)||!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString()!==iso||
   v.type!=='buy'||!['ETH/USD','ETHUSD'].includes(v.pair)||number(v.margin)!=='0')
   throw Error('Trades: Dieser Abgleich unterstützt belegte ETH/USD-Spotkäufe in Sekundengenauigkeit.');
  const cost=number(v.cost),quantity=number(v.vol),quoteFee=number(v.fee);
  if(cost==='0'||quantity==='0')throw Error('Trades: Kaufbetrag und Menge müssen positiv sein.');
  return {line:parsed.lines[index],fill:{id:v.txid,order:v.ordertxid,time,cost,quantity,quoteFee,ledgers}};
 });
 return {kind:'kraken-trades',rows};
}

export function parseKrakenFXCSV(bound){
 const parsed=projectCSVHeader(bound,KRAKEN_FX_HEADERS,'Kraken FX-Beleg');
 const rows=parsed.rows.map((v,index)=>{
  const fx=number(v.fx_eur_per_usd);
  if(fx==='0'||!reference(v.fill_txid)||!reference(v.fx_reference))
   throw Error('FX-Beleg: Fill-ID, Belegreferenz und positiver EUR-je-USD-Kurs erforderlich.');
  return {line:parsed.lines[index],id:v.fill_txid,fx,fxReference:v.fx_reference};
 });
 return {kind:'kraken-fx',rows};
}

// Ledger rows settle the three asset movements. Price and fee estimates in
// Trades, including its quote-currency fee, do not move any balance.
export function reconcileKrakenFills(documents,fxDocuments,groups){
 const fills=new Map(),claimed=new Set(),byReference=new Map(groups.map(g=>[g.rows[0].values.refid,g]));
 for(const {rows} of documents)for(const {fill} of rows){
  const prior=fills.get(fill.id);
  if(prior&&JSON.stringify(prior)!==JSON.stringify(fill))throw Error('Kraken: dieselbe Fill-ID hat widersprüchliche Handelsbelege.');
  fills.set(fill.id,fill);
 }
 const rates=new Map();
 for(const {rows} of fxDocuments)for(const {id,fx,fxReference} of rows){
  const prior=rates.get(id);
  if(!fills.has(id)||prior&&(prior.fx!==fx||prior.fxReference!==fxReference))
   throw Error('Kraken: FX-Beleg hat eine unbekannte Fill-ID oder enthält widersprüchliche Kursangaben.');
  rates.set(id,{fx,fxReference});
 }
 for(const fill of fills.values()){
  const group=byReference.get(fill.id);
  if(!group)throw Error('Kraken: Ledger-Gegenbeleg oder Fill-Referenz fehlt für '+fill.id+'.');
  const rows=group.rows;
  if(rows.length!==3||rows.some(r=>r.values.type!=='trade'||r.values.time!==fill.time||r.values.wallet!=='spot / main')||
   rows.map(r=>r.values.txid).sort().join(',')!==fill.ledgers.join(',')||fill.ledgers.some(id=>claimed.has(id)))
   throw Error('Kraken: Ledger-IDs, Referenz oder Zeitpunkt widersprechen dem Fill '+fill.id+'.');
  const eth=rows.find(r=>r.values.asset==='ETH'&&r.values.subclass==='crypto');
  const usd=rows.find(r=>r.values.asset==='USD'&&r.values.subclass==='fiat');
  const eur=rows.find(r=>r.values.asset==='EUR'&&r.values.subclass==='fiat');
  if(eth?.amountExact!==fill.quantity||eth.feeExact!=='0'||usd?.amountExact!==exact(-units(fill.cost))||usd.feeExact!=='0'||
   eur?.amountExact!=='0'||eur.values.feecurrency!=='EUR'||eur.feeExact===null||units(eur.feeExact)<=0n)
   throw Error('Kraken: Menge, Kaufbetrag oder tatsächliche Gebührenwährung widerspricht dem Fill '+fill.id+'.');
  fill.ledgers.forEach(id=>claimed.add(id));
  group.fill={...fill,...(rates.get(fill.id)??{fx:null,fxReference:null})};
 }
 // A partially selected order cannot write its remaining fills by the Ledger path.
 if(groups.some(g=>!g.fill&&needsKrakenTrades(g)))throw Error('Kraken: Für alle geladenen USD-Handelsbeine fehlen passende Trades-Fills.');
}

export const needsKrakenTrades=group=>group.rows.some(r=>r.values.type==='trade'&&r.values.asset==='USD'&&r.values.subclass==='fiat');

export const krakenOrderDocument=file=>['kraken-trades','kraken-fx'].includes(file.kind)||file.kind==='kraken'&&file.document?.rows.some(row=>row.values.type==='trade'&&row.values.asset==='USD'&&row.values.subclass==='fiat');
