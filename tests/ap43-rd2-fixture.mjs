import {bitpandaCSV} from './bitpanda-fixture.mjs';

// Independent synthetic calendar, identifiers, price and settlement amounts.
const row={
 'Asset class':'Cryptocurrency',Asset:'ETH','Product ID':'RD2-LAB-ETH',Fiat:'EUR',
 Fee:'0','Fee asset':'ETH','Fee percent':'0',Spread:'0','Spread Currency':'EUR','Tax Fiat':'0',
};
export const transfer={...row,'Transaction ID':'RD2-LAB-MOVE',Timestamp:'2018-06-14T09:17:00Z',
 'Transaction Type':'transfer','In/Out':'outgoing','Amount Fiat':'0','Amount Asset':'0.875',
 'Asset market price':'0','Asset market price currency':'',
};
export const fee={...transfer,'Transaction ID':'RD2-LAB-EARN',Timestamp:'2018-06-15T15:39:00Z',
 'Transaction Type':'transfer(stake)','Asset market price':'31.25','Asset market price currency':'EUR',
 Fee:'0.0625','Fee asset':'',
};
export const funding={...row,'Transaction ID':'RD2-LAB-FUND',Timestamp:'2018-06-16T13:42:00Z',
 'Transaction Type':'deposit','In/Out':'incoming','Asset class':'Fiat',Asset:'EUR','Product ID':'RD2-LAB-EUR',
 'Amount Fiat':'169.625','Amount Asset':'169.625','Asset market price':'1','Asset market price currency':'EUR','Fee asset':'EUR',
};
const buy={...row,'Transaction ID':'RD2-LAB-BUY',Timestamp:'2018-06-17T10:03:00Z',
 'Transaction Type':'buy','In/Out':'outgoing','Amount Fiat':'112','Amount Asset':'4.375',
 'Asset market price':'29.25','Asset market price currency':'EUR',Fee:'0.375','Fee asset':'EUR',
};
const sale={...row,'Transaction ID':'RD2-LAB-SELL',Timestamp:'2018-06-20T19:51:00Z',
 'Transaction Type':'sell','In/Out':'incoming','Amount Fiat':'43.25','Amount Asset':'1.125',
 'Asset market price':'37.7','Asset market price currency':'EUR',Fee:'0.25','Fee asset':'EUR',
};
export const rd2CSV=rows=>'\uFEFF'+bitpandaCSV(rows,{preamble:['"RD2 SYNTHETIC\r\nMULTILINE"',''],newline:'\r\n'});
export const complete=rd2CSV([funding,buy,sale]);
export const changedFunding={...funding,'Amount Fiat':'170.625','Amount Asset':'170.625'};
export const conflictingLegacy=rd2CSV([funding,changedFunding]);
