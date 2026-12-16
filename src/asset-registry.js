// Public reference metadata only. The position wizard and the importer share
// these directories. No portfolio list or vendor price data belongs here.
import {POPULAR_COINS} from './market.js';
import {nativeImportAsset} from './import-identity.js';
import {ETH_LST_CONTRACTS} from './ethereum-fallback.js';
import {SAVAX_CONTRACT} from './staking-discovery.js';
import {referenceSearch} from './reference-listings.js';

const tokens={
 STETH:ETH_LST_CONTRACTS.find(c=>c.symbol==='stETH').contract,
 SAVAX:SAVAX_CONTRACT
};
const extra=[
 ['STETH','Lido Staked Ether'],['SAVAX','BENQI Liquid Staked AVAX'],
 ['S','Sonic','sonic-3'],['ALGO','Algorand','algorand'],['VET','VeChain','vechain']
];
export const registryCoins=Object.freeze([...POPULAR_COINS,...extra.map(([symbol,name,id])=>({
 symbol,name,id:id??nativeImportAsset(symbol)[1]
}))].map(c=>Object.freeze({...c,chain:nativeImportAsset(c.symbol)[0]??(c.symbol==='S'?'sonic':null),
 contract:tokens[c.symbol]??null})));

// A directory cannot overrule the independently documented identifiers of a
// listing. This check does not activate another price-feed entitlement.
const xetra=[...referenceSearch('IE'),{isin:'IE00BKM4GZ66',symbol:'IS3N',wkn:'A111X9'}];
export function compatibleReference(row){
 if(row.mic!=='XETR')return true;
 const symbol=row.symbol?.toUpperCase(),wkn=row.wkn?.toUpperCase();
 return xetra.every(known=>{
  if(known.symbol!==symbol&&known.isin!==row.isin&&(!wkn||known.wkn!==wkn))return true;
  return known.symbol===symbol&&known.isin===row.isin&&(!wkn||known.wkn===wkn);
 });
}

// A short ticker is insufficient for Sonic, and an explicit network or token
// address always has to agree. No exchange rate between staking tokens and
// their principal is implied by membership in the same network.
export function registryCoin(position){
 const symbol=position.symbol?.trim().toUpperCase(),name=position.name?.trim().toUpperCase();
 const matches=registryCoins.filter(c=>c.symbol===symbol);
 if(matches.length!==1)return null;
 const [hit]=matches;
 if(symbol==='S'&&position.coinId!==hit.id&&!['SONIC','SONIC (S)','SONIC NETWORK'].includes(name))return null;
 if(position.coinId&&position.coinId!==hit.id||position.chain&&position.chain!==hit.chain||
    position.contract&&(!position.chain||position.contract.toLowerCase()!==hit.contract))return null;
 if(name&&name!==symbol&&!position.coinId&&symbol!=='S'&&
    name!==hit.name.toUpperCase()&&name!==hit.id.toUpperCase().replaceAll('-',' '))return null;
 return hit;
}

export function referenceRegistry(){
 const listings=referenceSearch('IE').map(p=>({
  assetClass:'ETF',canonicalSymbol:p.symbol,displayName:p.name,isin:p.isin,wkn:p.wkn,
  currency:p.currency,mic:p.mic,providerIds:{alpha:p.symbol+'.DEX',marketstack:p.symbol+'.DE',eodhd:p.eodhdSymbol}
 }));
 const coins=registryCoins.map(c=>({
  assetClass:'Krypto',canonicalSymbol:c.symbol,displayName:c.name,
  chain:c.chain,contract:c.contract,providerIds:{coingecko:c.id}
 }));
 return [...listings,...coins].sort((a,b)=>a.canonicalSymbol<b.canonicalSymbol?-1:a.canonicalSymbol>b.canonicalSymbol?1:0);
}
