import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {csvFile} from './p0-multi-csv-fixture.mjs';

const cashRow=(day,id,amount)=>({0:day,1:day,4:amount.startsWith('-')?'Auszahlung Girokonto':'Einzahlung Girokonto',5:id,6:amount});
const cashFile=(name,rows)=>csvFile(name,nativeFlatexCSV('account',rows));
export const cashA=cashFile('A.csv',[cashRow('01.01.2025','A-IN','100'),cashRow('02.01.2025','A-OUT','-20')]);
export const cashB=cashFile('B.csv',[cashRow('03.01.2025','B-IN','7')]);
export const cashC=cashFile('C.csv',[cashRow('04.01.2025','C-IN','3')]);
export const oldCash=cashFile('New-old.csv',[cashRow('01.01.2025','OTHER-OLD','100')]);
export const alteredCash=cashFile('Altered-A.csv',[cashRow('01.01.2025','A-IN','101')]);
export const usesCash=cashFile('Withdrawal.csv',[cashRow('04.01.2025','C-OUT','-75')]);
export const depotBuy=(day,id,amount)=>csvFile(id+'.csv',nativeFlatexCSV('depot',[
 {1:day,2:day,5:amount,8:id},
]));
