// Fixed display order also gives each source a stable, portfolio-independent cache key.
export const indicators = [
 {id:'usMood', label:['US','Aktien'], name:'US-Aktienstimmung', source:'S&P Dow Jones Indices · FRED SP500', url:'https://fred.stlouisfed.org/series/SP500', description:'Kursbasierter FolioLab-Indikator. Aufwärtstrend und ruhiger Handel erhöhen den Score zu gleichen Teilen.', period:'0–100 · 2-Jahres-Perzentile (504 Handelstage)', age:7},
 {id:'pe', label:['US','KGV'], name:'S&P 500 · Kurs-Gewinn-Verhältnis', source:'Robert Shiller · Eco3min', url:'https://eco3min.fr/en/sp500-pe-ratio-dataset/', description:'Monatlicher Indexstand geteilt durch die Gewinne der letzten zwölf Monate.', period:'10 Jahre', monthly:true, age:100},
 {id:'fed', label:['Fed','Zins'], name:'Effektiver Federal Funds Rate', source:'Federal Reserve Board · FRED', url:'https://fred.stlouisfed.org/series/DFF', description:'Effektiver Tagesgeldzins in den USA.', unit:'%', period:'10 Jahre', age:7},
 {id:'usd', label:['USD','breit'], name:'Breiter nominaler US-Dollarindex', source:'Federal Reserve Board · FRED', url:'https://fred.stlouisfed.org/series/DTWEXBGS', description:'Handelsgewichteter US-Dollar gegenüber einem breiten Währungskorb. Januar 2006 = 100.', period:'10 Jahre', age:15},
 {id:'gold', label:['Gold','USD/oz'], name:'Gold · USD je Feinunze', source:'Weltbank · DataHub', url:'https://datahub.io/core/gold-prices', description:'Monatsdurchschnitt des Goldpreises in US-Dollar je Feinunze.', unit:'USD', period:'10 Jahre', monthly:true, age:70},
 {id:'btc', label:['BTC','USD'], name:'Bitcoin · US-Dollar', source:'CoinGecko', url:'https://www.coingecko.com/en/coins/bitcoin', description:'Letzter UTC-Tagespunkt. Die Spanne umfasst Tageswerte, keine Intraday-Extrema.', unit:'USD', period:'52 Wochen', age:2},
 {id:'fng', label:['Krypto','F&G'], name:'Krypto Fear & Greed', source:'Alternative.me', url:'https://alternative.me/crypto/fear-and-greed-index/', description:'Bitcoin-geprägte Marktstimmung. 0 steht für extreme Angst, 100 für extreme Gier.', period:'Skala 0–100', age:2}
];

export function validObservation(row){
 if(!row||!indicators.some(i=>i.id===row.id)||!Number.isFinite(row.value))return false;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(row.observed)||!Number.isFinite(Date.parse(row.observed))||!Number.isFinite(Date.parse(row.fetched))||!Number.isFinite(row.expires))return false;
 if(row.id==='usMood'&&(!Number.isInteger(row.value)||row.range?.low!==0||row.range?.high!==100||!Number.isFinite(row.momentum)||!Number.isFinite(row.volatility)||row.volatility<0))return false;
 if(!row.range)return true;
 for(const field of ['lowDate','highDate','from']){
  if(row.range[field]!=null&&!Number.isFinite(Date.parse(row.range[field])))return false;
 }
 return Number.isFinite(row.range.low)&&Number.isFinite(row.range.high)&&row.range.low<=row.value&&row.value<=row.range.high;
}

const decimal=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
export function displayValue(value,id,compact=false){
 if(!Number.isFinite(value))return '–';
 if(compact&&Math.abs(value)>=100000)return (value/1000).toLocaleString('de-DE',{maximumFractionDigits:1})+'k';
 if(compact&&['btc','gold'].includes(id))return Math.round(value).toLocaleString('de-DE');
 return decimal.format(value);
}
