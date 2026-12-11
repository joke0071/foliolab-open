import {ledgerCSV} from './ledger-live-fixture.mjs';
import {csvFile} from './p0-multi-csv-fixture.mjs';

// The invented two-purchase batch from the fixed #557 review contract.
export const readingTxid='f6d5a72abaa3c124bb42387caeeee3c863126e18844eb78874cf47007ad7af98';
export const readingPurchases=csvFile('Bittr-Sammelauszahlung.csv',
 'Currency,Fiat Amount,Bittr Fee,Bitcoin Purchased,Mining Fee,Bitcoin Amount,Bitcoin Transaction ID,Timestamp\n'+
 'EUR,164.79,1.26,0.00464522,0.00000651,0.00463871,'+readingTxid+',2024-07-18 08:29:48Z\n'+
 'EUR,48.23,0.64,0.00118976,0.00000035,0.00118941,'+readingTxid.toUpperCase()+',2024-07-18 08:30:02Z');
export const readingIncoming={
 'Operation Date':'2024-07-18T08:31:00.000Z','Operation Hash':readingTxid,
 'Operation Amount':'0.00582812','Operation Fees':'0.00000031','Account xpub':'synthetic-scope-rd7-alpha',
};
export const readingOutgoing={
 ...readingIncoming,'Operation Date':'2024-07-21T15:46:01.000Z','Operation Hash':'b'.repeat(64),
 'Operation Type':'OUT','Operation Amount':'0.00121982','Operation Fees':'',
};
export const readingLedger=(rows=[readingIncoming,readingOutgoing])=>csvFile('Ledger-Sammelauszahlung.csv',ledgerCSV(rows));
