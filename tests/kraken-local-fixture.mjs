import {captureLedgers,prepareLedgerFile} from '../tools/kraken-ledgers.mjs';
import {parseKrakenLedgerCSV} from '../src/kraken-ledger.js';
import {krakenLedgerResponse} from './kraken-ledger-fixture.mjs';

export const capture=post=>captureLedgers('syntheticOnly',Buffer.from('offline-only').toString('base64'),
 {post,now:()=>1800000000000,delay:async()=>{}});
export async function ledgerFixture(csv){
 const rows=parseKrakenLedgerCSV(csv).rows;
 const items=rows.map(({values:v})=>[v.txid,{refid:v.refid,type:v.type,subtype:v.subtype,
  time:Date.parse(v.time.replace(' ','T')+'Z')/1000+0.125,asset:({EUR:'ZEUR',ETH:'XETH',BTC:'XXBT'})[v.asset]??v.asset,
  amount:v.amount,fee:v.fee,balance:v.balance}]);
 const {text,areas}=await capture(async()=>JSON.stringify(krakenLedgerResponse(items,{count:null})));
 return {text,areas,prepared:prepareLedgerFile(text,areas,csv)};
}
