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

export function distributionFiles(reverse=false){
 const sale='ORDER Verkauf '+isin+' 701234568 Ausführung';
 const distributions=Array.from({length:6},(_,i)=>({
  0:'0'+(i+1)+'.04.2003',1:'0'+(i+1)+'.04.2003',4:'Dividende '+isin,5:'DIV-'+i,6:'1',
 }));
 const files=classicOrderFiles({reverse,otherDepot:[
  {1:'13.03.2003',2:'14.03.2003',3:isin,4:'Synthetischer Testfonds',5:'-1',7:sale,8:'DEP-2',9:'9'},
 ],otherCash:[
  {0:'13.03.2003',1:'14.03.2003',4:sale,5:'BANK-3',6:'9'},...distributions,
 ]});
 const previous=classicOrderFiles({otherCash:distributions})[1];
 return {files,previous};
}

export function earlySale(reverse=false){
 const sale='ORDER Verkauf '+isin+' 701234561 Ausführung';
 return classicOrderFiles({reverse,
  otherDepot:[{1:'04.03.2003',2:'05.03.2003',3:isin,4:'Synthetischer Testfonds',5:'-3',7:sale,8:'DEP-4',9:'10'}],
  otherCash:[{0:'04.03.2003',1:'05.03.2003',4:sale,5:'BANK-4',6:'30'}],
 });
}
