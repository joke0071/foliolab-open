import {fixture as shared} from './shared-import-fixture.mjs';
import {readSharedImportFiles,previewSharedImport,confirmSharedImport} from '../src/shared-import.js';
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

export function sharedFixture(){
 const {m,files,choices}=shared(),{before,walletLinks}=fixture();
 for(const key of ['providers','accounts','positions','openingPositions'])before[key].push(...m[key]);
 before.walletHistory=m.walletHistory;
 const portable=model=>JSON.parse(backup(model,{includeHistory:true}));
 const original=portable(before),model=safeImport(original);
 const sources=readSharedImportFiles([0,2,4,6,8,9].map(i=>files[i]));
 const review=previewSharedImport(model,sources,choices);
 const draft=confirmSharedImport(model,sources,choices,review,{confirmed:true,backupConfirmed:true});
 // Keep IDs and a valid journal, changing only the unrelated earlier purchase.
 function changed(quantity,unitPrice){
  const data=structuredClone(original),amountEUR=quantity*unitPrice;
  const position=data.positions[0];
  Object.assign(position,{quantity:quantity-1,quantityExact:String(quantity-1)});
  Object.assign(data.bookings.find(b=>b.type==='buy'),{quantity,quantityExact:String(quantity),
   unitPrice,amountEUR,amountExactEUR:String(amountEUR)});
  const {postings}=data.journalEntries.find(j=>j.type==='buy');
  Object.assign(postings.find(p=>p.role==='asset'),{quantityDeltaExact:String(quantity),amountBookEURExact:String(amountEUR)});
  postings.find(p=>p.role==='clearing').amountBookEURExact=String(-amountEUR-3);
  return portable(safeImport(data));
 }
 return {before:original,draft:portable(draft),walletLinks,price:changed(11,40),quantity:changed(10,30)};
}

// Same public address, four distinct holdings. The W07 updates exercise
// the exact instruments in both the current state and the import proof.
export function identityFixture(){
 const rows=[['ETH','Ethereum'],['STETH','Lido Staked Ether'],['LINK','Chainlink'],['S','Sonic']]
  .map(([symbol,name])=>({...token,symbol,name,network:symbol==='S'?'Sonic':'Ethereum'}));
 const {draft:setup}=prepareHoldings(blankModel(),{date:'2025-01-02',rows});
 const base=journal();
 for(const key of ['providers','accounts','positions','openingPositions'])base[key].push(...setup[key]);
 const {view,bindings}=proposal(base,rows.map(({network},index)=>({index:index+1,quantity:'2',fields:{network}})));
 const {draft}=prepareHoldingUpdates(base,compareHoldingUpdates(base,view,bindings));
 const links=setup.positions.map(({id:positionId,providerId,accountId,coinId,symbol},i)=>{
  const network=rows[i].network.toLowerCase();
  const contract=symbol==='LINK'?'0x514910771af9ca656af840dff83e8264ecf986ca':'0xae7ab96520de3a18e5e111b5eaab095312d7fe84';
  return {positionId,providerId,accountId,coinId,network,instrument:JSON.stringify([symbol,network]),
   address:'0x'+'aB'.repeat(20),chain:'evm',chainId:1,...(symbol==='S'?{chainId:146,freeNative:true}:
    symbol==='ETH'?{}:{chain:'erc20',contract,decimals:18})};
 });
 return {base,draft,links};
}
