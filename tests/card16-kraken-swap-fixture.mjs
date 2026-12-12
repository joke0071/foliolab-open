import {krakenCSV} from './kraken-ledger-fixture.mjs';

// Invented pair, dates, quantities and references. No original financial facts.
export const swapBalances={
 before:{BTC:'1.23456789',SOL:'5.987654321'},
 after:{BTC:'1.11111111',SOL:'8.753074085'},
 debit:'0.12345678',gross:'2.765432109',fee:'0.000012345',net:'2.765419764',
};
const common={subtype:'',wallet:'spot / main',fee:'0',aclass:'currency',subclass:'crypto',amountusd:'',feeusd:'',balanceusd:''};
export const swapOpeningRows=['BTC','SOL'].map(asset=>({...common,
 txid:'SYN-C16-OPEN-'+asset,refid:'SYN-C16-OPEN-'+asset,time:'1997-03-04 01:00:00',
 type:'deposit',asset,amount:swapBalances.before[asset],balance:swapBalances.before[asset],feecurrency:asset,
}));
export const swapFeeRows=[
 {...common,txid:'SYN-C16-DEBIT',refid:'SYN-C16-SWAP',time:'1997-03-05 10:00:00',
  type:'spend',asset:'BTC',amount:'-0.12345678',balance:swapBalances.after.BTC,feecurrency:'BTC'},
 {...common,txid:'SYN-C16-CREDIT',refid:'SYN-C16-SWAP',time:'1997-03-05 10:00:00',
  type:'receive',asset:'SOL',amount:swapBalances.gross,fee:swapBalances.fee,balance:swapBalances.after.SOL,feecurrency:'SOL'},
];
export const swapCSV=rows=>krakenCSV(rows);
