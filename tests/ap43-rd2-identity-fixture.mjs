import {bitpandaCSV} from './bitpanda-fixture.mjs';
import {krakenCSV} from './kraken-ledger-fixture.mjs';

export const reusedId='SYN-RD2-LEG';
export const originalRef='SYN-RD2-ORIGINAL';
export const replacementRef='SYN-RD2-REPLACEMENT';
export const quantity='0.135792468013579246';
export const fee='0.000000000000000003';
export const balance='0.135792468013579243';
const deposit={txid:reusedId,refid:originalRef,time:'2003-04-15 11:20:00',type:'deposit',subtype:'',
 asset:'S',wallet:'spot / main',amount:quantity,fee,balance,feecurrency:'S'};
const file=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
export const original=file('a-kraken.csv','\uFEFF'+krakenCSV([deposit]));
export const duplicate=file('c-kraken-copy.csv',krakenCSV([deposit]));
export const changed=file('b-kraken-changed.csv',krakenCSV([{...deposit,refid:replacementRef,
 time:'2003-04-16 11:20:00',balance:'0.271584936027158486'}]));
export const otherBranch=file('b-kraken-branches.csv',krakenCSV([
 {...deposit,refid:replacementRef,asset:'BTC',feecurrency:'BTC',amount:'0.2',fee:'0',balance:'0.2'},
 {...deposit,refid:replacementRef,txid:'SYN-RD2-SIBLING',asset:'EUR',subclass:'fiat',feecurrency:'EUR',amount:'23',fee:'0',balance:'23'},
 {...deposit,refid:'SYN-RD2-INDEPENDENT',txid:'SYN-RD2-INDEPENDENT-LEG',asset:'ETH',feecurrency:'ETH',amount:'0.75',fee:'0',balance:'0.75'}
]));
export const foreign=file('bitpanda.csv',bitpandaCSV([{
 'Transaction ID':reusedId,'Transaction Type':'reward','Asset class':'Cryptocurrency','In/Out':'incoming',
 'Amount Fiat':'0','Amount Asset':'37',Asset:'SOL','Product ID':'SYN-SOL',Fee:'0','Fee asset':'EUR','Asset market price':'0',
 'Asset market price currency':'EUR',Spread:'0'
}]));

export const bittrRepeat=file('bittr-repeat.csv',[
 'Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp',
 'EUR,59.23,0.82,0.00247019,0.00000408,0.00246611,'+'bc'.repeat(32)+',2003-04-19T11:05:00Z',
 '',
 'EUR,59.23,0.82,0.00247019,0.00000408,0.00246611,'+'bc'.repeat(32)+',2003-04-19T11:05:00Z'
].join('\n'));

export const invalidPrincipalRef='SYN-RD2-INVALID-PRINCIPAL';
export const invalidFeeRef='SYN-RD2-INVALID-FEE';
export const zeroFeeRef='SYN-RD2-ZERO-FEE';
const invalidCode={...deposit,txid:'SYN-RD2-INVALID-CODE',refid:invalidPrincipalRef,
 asset:'.',feecurrency:'.',amount:'3',fee:'0.5',balance:'2.5'};
export const invalidOnly=file('invalid-asset-only.csv',krakenCSV([invalidCode]));
export const assetSafetyRows=[
 {...invalidCode,amount:'0',balance:'0'},
 {...deposit,txid:'SYN-RD2-VALID-SIBLING',refid:invalidPrincipalRef,asset:'BTC',feecurrency:'BTC',amount:'1',fee:'0',balance:'1'},
 {...deposit,txid:'SYN-RD2-INVALID-FEE-LEG',refid:invalidFeeRef,asset:'SOL',feecurrency:'?',amount:'2',fee:'0.25',balance:'2'},
 deposit,
 {...deposit,txid:'SYN-RD2-OPTIONAL-FEE-ASSET',refid:zeroFeeRef,asset:'ETH',feecurrency:'.',amount:'0.75',fee:'0',balance:'0.75',amountusd:'',feeusd:'',balanceusd:''},
];
export const assetSafety=file('kraken-asset-roles.csv',krakenCSV(assetSafetyRows));
