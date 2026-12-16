import {nativeFlatexCSV,syntheticCP1252} from './flatex-native-fixture.mjs';

// Invented Classic records. Only the Xetra reference is a public identifier.
const isin='IE00BK5BQT80';
export function classicOrderFiles({security=isin,execution={},debit={},credit={},otherDepot=[],otherCash=[],reverse=false}={}){
 const order='Kauf '+security+' 701234567';
 const buy={1:'10.03.2003',2:'12.03.2003',3:security,4:'Synthetischer Testfonds',5:'2,375',7:'ORDER '+order+' Ausführung',8:'DEP-1',9:'8',...execution};
 const outgoing={0:buy[1],1:buy[2],4:'ORDER '+order+' Ausführung',5:'BANK-1',6:'-19',...debit};
 const incoming={0:'11.03.2003',1:buy[2],4:order,5:'BANK-2',6:'19',...credit};
 const files=[['depot',[buy,...otherDepot]],['account',[outgoing,...(credit===null?[]:[incoming]),...otherCash]]];
 return files.map(([type,rows])=>({name:type+'.csv',mimeType:'text/csv',
  buffer:Buffer.from(syntheticCP1252(nativeFlatexCSV(type,reverse?rows.reverse():rows)))}));
}
