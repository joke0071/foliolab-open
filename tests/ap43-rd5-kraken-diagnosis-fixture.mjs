import {allocationOracle} from './kraken-allocation-fixture.mjs';
import {ledgerFile} from './ap43-rd3-fixture.mjs';

export const allocationRows=allocationOracle.rows;
const allocationTime=allocationRows[0].time;
const feeCredit={
 txid:'SYN-RD5-FEE-CREDIT',refid:allocationRows[0].refid,time:allocationTime,
 type:'trade',subtype:'tradespot',asset:'FEE',subclass:'internal',wallet:'spot / main',
 amount:'0.75',fee:'0',balance:'0.75',feecurrency:'FEE',
};

const funding=allocationOracle.expected.map(({asset,wallet,before},index)=>({
 txid:'SYN-RD5-FUND-'+index,refid:'SYN-RD5-FUND-'+index,time:'1999-02-02 10:00:00',
 type:'deposit',subtype:'',asset,wallet,amount:before,fee:'0',balance:before,feecurrency:asset,
}));

export const rewards=[
 {txid:'SYN-RD5-REWARD-A',refid:'SYN-RD5-REWARD-A',time:'1999-02-03 11:12:14',
  type:'earn',subtype:'reward',asset:'ETH',wallet:'earn / liquid',amount:'0.125',fee:'0.005',balance:'2.87',feecurrency:'ETH'},
 {txid:'SYN-RD5-REWARD-B',refid:'SYN-RD5-REWARD-B',time:'1999-02-03 11:12:15',
  type:'earn',subtype:'reward',asset:'ETH',wallet:'earn / liquid',amount:'0.04',fee:'0.01',balance:'2.9',feecurrency:'ETH'},
];
const isolated={
 txid:'SYN-RD5-ISOLATED',refid:'SYN-RD5-ISOLATED',time:allocationTime,
 type:'deposit',subtype:'',asset:'SOL',wallet:'spot / main',amount:'0.5',fee:'0.005',balance:'0.495',feecurrency:'SOL',
};

export function krakenDiagnosisFile({
 legs=allocationRows,following=rewards,includeCredit=legs.length>0,includeFunding=true,includeIsolated=true,reverse=false,
}={}){
 const rows=[...(includeFunding?funding:[]),...legs,...(includeCredit?[feeCredit]:[]),...following,...(includeIsolated?[isolated]:[])];
 return ledgerFile(reverse?'Synthetische Kraken-Diagnose umgekehrt.csv':'Synthetische Kraken-Diagnose.csv',
  reverse?[...rows].reverse():rows);
}
