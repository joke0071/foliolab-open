// Synthetic Spot receipt and two separate Earn allocation observations.
export const spot='spot / main',earn='earn / liquid';
export const events=(asset='DOT',time='2003-01-02 01:02:03')=>{
 const row={asset,time,amount:'7.125',fee:'0',balance:'7.125',feecurrency:'',wallet:spot,amountusd:'',feeusd:'',balanceusd:''};
 const principal={...row,type:'earn',subtype:'autoallocation',refid:'SYN-MOVE'};
 return [
  {...row,txid:'SYN-FUND',refid:'SYN-DEPOSIT',type:'deposit',subtype:'',time:'2003-01-02 01:02:03'},
  {...principal,txid:'SYN-OUT',amount:'-7.125',balance:'0'},
  {...principal,txid:'SYN-IN',wallet:earn},
 ];
};
