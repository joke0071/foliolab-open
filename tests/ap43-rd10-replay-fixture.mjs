import {earlyCash,oneBuy,replayLateBuy,replayLateCash,replayLateSale} from './ap43-rd4-audit-fixture.mjs';
import {stake,swapOut,swapIn} from './ap43-rd4-fixture.mjs';

// Independent synthetic account statements at the two UTC cutoffs. Each
// opening is a witnessed empty account with no lots or earlier activity.
export const fifo={
 from:'2017-02-01T00:00:00Z',through:'2017-02-28T23:59:59Z',
 archived:[replayLateCash,replayLateBuy,replayLateSale],
 statement:[earlyCash,oneBuy,replayLateCash,replayLateBuy,replayLateSale],
 balances:[['Fiatkonto','EUR','0','220.625'],['Spot','ETH','0','1.5']],
};
const transfer={...stake,Timestamp:'2017-02-13T10:00:00Z','Amount Asset':'0.125'};
const out={...swapOut,Timestamp:'2017-02-14T10:00:00Z','Amount Asset':'0.25'};
const incoming={...swapIn,Timestamp:out.Timestamp};
const legs=[transfer,out,incoming];
export const multi={...fifo,archived:[...fifo.archived,...legs],statement:[...fifo.statement,...legs],
 balances:[['Fiatkonto','EUR','0','220.625'],['Spot','ETH','0','1.0625'],
  ['Earn','ETH','0','0.125'],['Spot','BTC','0','0.03125']]};
