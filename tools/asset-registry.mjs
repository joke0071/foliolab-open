// This generator takes no portfolio inputs and makes no network requests.
// Only public reference metadata is emitted. Keep the output local.
import {referenceRegistry} from '../src/asset-registry.js';
import {resolveCSVInstrument} from '../src/csv-valuation.js';
import assert from 'node:assert/strict';
if(process.argv.length!==2)throw Error('Keine Dateipfade übergeben.');
const rows=referenceRegistry(),seen=new Set();
for(const row of rows){
 assert.ok(!seen.has(row.canonicalSymbol));
 seen.add(row.canonicalSymbol);
 const crypto=row.assetClass==='Krypto';
 const hit=resolveCSVInstrument({kind:crypto?'crypto':'etf',currency:'EUR',name:row.displayName,
  symbol:row.canonicalSymbol,isin:row.isin,wkn:row.wkn,chain:row.chain,contract:row.contract});
 assert.ok(hit,row.canonicalSymbol);
 if(crypto)assert.equal(hit.coinId,row.providerIds.coingecko);
 else assert.equal(hit.mic,row.mic);
}
console.log(JSON.stringify(rows,null,2));
