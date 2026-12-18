// The display ID is independent of the provider and the exact data series.
export const indicators = [
 {id:'usMood', primary:['fred','SP500:foliolab-mood-v1'], label:['US','F&G'], name:'US-Aktienstimmung · Fear & Greed (FolioLab)', source:'S&P Dow Jones Indices · FRED SP500', url:'https://fred.stlouisfed.org/series/SP500', description:'Kursbasierter FolioLab-Indikator. Aufwärtstrend und ruhiger Handel erhöhen den Score zu gleichen Teilen.', period:'0–100 · 2-Jahres-Perzentile (504 Handelstage)', age:7},
 {id:'pe', primary:['eco3min','SP500:pe_ratio'], label:['US','KGV'], name:'S&P 500 · Kurs-Gewinn-Verhältnis', source:'Robert Shiller · Eco3min', url:'https://eco3min.fr/en/sp500-pe-ratio-dataset/', description:'Monatlicher Indexstand geteilt durch die Gewinne der letzten zwölf Monate.', period:'10 Jahre', monthly:true, age:100},
 {id:'fed', primary:['fred','DFF'], fallback:['nyfed','EFFR'], label:['Fed','Zins'], name:'Effektiver Federal Funds Rate', source:'Federal Reserve Board · FRED', url:'https://fred.stlouisfed.org/series/DFF', description:'Effektiver Tagesgeldzins in den USA.', unit:'%', period:'10 Jahre', age:7},
 {id:'usd', primary:['fred','DTWEXBGS'], label:['USD','breit'], name:'Breiter nominaler US-Dollarindex', source:'Federal Reserve Board · FRED', url:'https://fred.stlouisfed.org/series/DTWEXBGS', description:'Handelsgewichteter US-Dollar gegenüber einem breiten Währungskorb. Januar 2006 = 100.', period:'10 Jahre', age:15},
 {id:'gold', primary:['datahub','gold:USD:monthly'], label:['Gold','USD/oz'], name:'Gold · USD je Feinunze', source:'Weltbank · DataHub', url:'https://datahub.io/core/gold-prices', description:'Monatsdurchschnitt des Goldpreises in US-Dollar je Feinunze.', unit:'USD', period:'10 Jahre', monthly:true, age:70},
 {id:'btc', primary:['coingecko','bitcoin:USD:daily'], fallback:['kraken','XBTUSD:daily'], label:['BTC','USD'], name:'Bitcoin · US-Dollar', source:'CoinGecko', url:'https://www.coingecko.com/en/coins/bitcoin', description:'Letzter UTC-Tagespunkt. Die Spanne umfasst Tageswerte, keine Intraday-Extrema.', unit:'USD', period:'52 Wochen', age:2},
 {id:'fng', primary:['alternative-me','crypto-fng'], label:['Krypto','F&G'], name:'Krypto Fear & Greed', source:'Alternative.me', url:'https://alternative.me/crypto/fear-and-greed-index/', description:'Bitcoin-geprägte Marktstimmung. 0 steht für extreme Angst, 100 für extreme Gier.', period:'Skala 0–100', age:2}
];

export function matchesMarketSeries(spec,row){
 return row?.id===spec.id&&[spec.primary,spec.fallback].some(identity=>
  identity&&row.provider===identity[0]&&row.series===identity[1]);
}

export function validMarketFailure(spec,row){
 return matchesMarketSeries(spec,row)&&row.state==='unavailable'&&row.value==null&&row.observed==null;
}

export function sameMarketSeries(a,b){
 return a.id===b.id&&a.provider===b.provider&&a.series===b.series;
}

export function compareObservations(a,b){
 return Date.parse(a.observedAt??a.observed)-Date.parse(b.observedAt??b.observed)
  || Date.parse(a.fetched)-Date.parse(b.fetched);
}

export function validObservation(row,spec=indicators.find(i=>i.id===row?.id)){
 if(!spec||!matchesMarketSeries(spec,row)||row.state==='unavailable'||!Number.isFinite(row.value))return false;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(row.observed)||!Number.isFinite(Date.parse(row.observed))||!Number.isFinite(Date.parse(row.fetched))||!Number.isFinite(row.expires))return false;
 if(row.observedAt!=null&&(!Number.isFinite(Date.parse(row.observedAt))||new Date(row.observedAt).toISOString().slice(0,10)!==row.observed))return false;
 if(row.id==='fng'&&(!Number.isInteger(row.value)||row.value<0||row.value>100))return false;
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

const climateNames={red:'Extremphase',orange:'Angespannt',blue:'Abgekühlt',mint:'Ausgewogen',gray:'Teilweise'};

function climateLevel(sentiment,valuation,macro){
 if((sentiment>80&&valuation>80)||(sentiment<15&&macro>80))return 'red';
 if(sentiment>65||(valuation>70&&macro>65))return 'orange';
 if(sentiment<30&&valuation<50)return 'blue';
 return 'mint';
}

function tenYearPercent(row){
 const range=row?.range;
 if(!range||range.short||range.high<=range.low)return null;
 return (row.value-range.low)/(range.high-range.low)*100;
}

export function marketClimate(rows){
 const valid=new Map(indicators.filter(spec=>validObservation(rows.get(spec.id),spec)).map(({id})=>[id,rows.get(id)]));
 const stock=valid.get('usMood')?.value,crypto=valid.get('fng')?.value;
 const sentiment=stock!=null&&crypto>=0&&crypto<=100?(stock+crypto)/2:null;
 const valuationPct=tenYearPercent(valid.get('pe'));
 const fed=tenYearPercent(valid.get('fed')),usd=tenYearPercent(valid.get('usd'));
 const macroPct=fed!=null&&usd!=null?(fed+usd)/2:null;
 let level='gray';
 if(valid.size>=4&&sentiment!=null){
  // For a missing component, check every threshold band. Only report a colour
  // if every possible value gives the same result, including higher-priority rules.
  const levels=new Set();
  for(const valuation of valuationPct==null?[0,50,70,80,100]:[valuationPct]){
   for(const macro of macroPct==null?[0,65,80,100]:[macroPct]){
    levels.add(climateLevel(sentiment,valuation,macro));
   }
  }
  if(levels.size===1)level=[...levels][0];
 }
 const reason={
  red:sentiment>80?'Sehr hohe Stimmung trifft auf ein US-KGV im oberen Fünftel seiner Zehnjahresspanne.':'Sehr niedrige Stimmung trifft auf hohen Makro-Druck durch US-Zins und Dollar.',
  orange:sentiment>65?'Die gemeinsame Stimmung am US-Aktien- und Kryptomarkt liegt über 65 Punkten.':'Das US-KGV liegt hoch in seiner Zehnjahresspanne. Auch der Makro-Druck ist erhöht.',
  blue:'Die gemeinsame Marktstimmung liegt unter 30 Punkten. Das US-KGV liegt in der unteren Hälfte seiner Zehnjahresspanne.',
  mint:sentiment<30?'Die Stimmung liegt unter 30 Punkten. Das US-KGV liegt in der oberen Hälfte seiner Spanne.':'Die Stimmung liegt zwischen 30 und 65 Punkten. Bewertung und Makro-Druck überschreiten ihre oberen Schwellen nicht gemeinsam.',
  gray:valid.size<4?'Für eine Einordnung werden mindestens vier der sieben Marktwerte benötigt.':'Für eine eindeutige Einordnung fehlen Stimmungswerte oder vollständige Vergleichsspannen.'
 }[level];
 return {level,label:climateNames[level],reason,sentiment,valuationPct,macroPct};
}
