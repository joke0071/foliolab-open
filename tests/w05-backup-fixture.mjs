import {blankModel,backup,safeImport} from '../src/model.js';
import {prepareHoldings,compareHoldingUpdates,prepareHoldingUpdates} from '../src/setup-holdings.js';
import {journal,proposal,token,isin,csv} from './w07-fixture.mjs';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {planBookingFileSelection} from '../src/shared-import.js';

export const password='synthetic-w05-backup';
export const plan={kind:'etf',accountId:'',targets:[{id:'security:isin:'+isin.toLowerCase(),weight:10000}]};
export function fixture(){
 const setup=prepareHoldings(blankModel(),{date:'2025-01-02',rows:[
  {...token,symbol:'ETH',name:'Ethereum'}, {...token,symbol:'BTC',name:'Bitcoin',network:'Bitcoin'}
 ]}).draft;
 const base=journal();
 for(const key of ['providers','accounts','positions','openingPositions'])base[key].push(...setup[key]);
 const walletLinks=setup.positions.map(({id:positionId,providerId,accountId,coinId,symbol},i)=>{
  const network=i?'bitcoin':'ethereum';
  return {positionId,providerId,accountId,coinId,network,instrument:JSON.stringify([symbol,network]),
   ...(i?{chain:'btc-hd',addressType:'auto',address:'xpub'+'A'.repeat(100)}:
    {chain:'evm',chainId:1,address:'0x'+'ab'.repeat(20)})};
 });
 const {view,bindings}=proposal(base,[{},{index:1,quantity:'2'}]);
 const observed=prepareHoldingUpdates(base,compareHoldingUpdates(base,view,bindings)).draft;
 const file=inspectCSVBytes(new TextEncoder().encode(csv()),{name:'synthetic.csv'});
 const before=safeImport(JSON.parse(backup(observed)));
 const {draft,count}=planBookingFileSelection(before,[file],{accounts:{},transfers:{}});
 if(count!==1)throw Error('Missing CSV booking');
 return {setup,base,before,draft,walletLinks};
}
