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

export function closingFiles({reverse=false,nominal='1',sale='7,375',reference='TECH-PLUS',scope='SYN-DEPOT'}={}){
 const sell='ORDER Verkauf '+isin+' 701234569 Ausführung';
 const lot=(ref,amount)=>({1:'05.03.2003',2:'05.03.2003',3:isin,5:amount,7:'Thesaurierung '+isin,8:ref,9:'',10:'',11:scope});
 return classicOrderFiles({reverse,execution:{11:scope},otherDepot:[lot('TECH-MINUS','-5'),lot(reference,nominal),
  {1:'15.03.2003',2:'15.03.2003',3:isin,5:'-'+sale,7:sell,8:'CLOSE',9:'8',11:scope}],
  otherCash:[{0:'15.03.2003',1:'15.03.2003',4:sell,5:'CLOSE-CASH',6:'59'}]});
}

export function splitTranches({reverse=false,details='Split 1:3',amount='6',extra=[]}={}){
 const sale='ORDER Verkauf '+isin+' 701234568 Ausführung';
 const move=(id,n,info='Split 1:3')=>({1:'07.03.2003',2:'08.03.2003',3:isin,5:n,7:info,8:id,9:'',10:''});
 const rows=[move('OLD-A','-3',details),move('OLD-B','-2'),move('NEW-B',amount),move('NEW-A','9'),...extra,
  {1:'13.03.2003',2:'14.03.2003',3:isin,5:'-15',7:sale,8:'END',9:'9'}];
 return [{name:'split.csv',mimeType:'text/csv',buffer:Buffer.from(syntheticCP1252(nativeFlatexCSV('depot',reverse?rows.reverse():rows)))}];
}

export function mergerCorrections({reverse=false,extra=[],partial=false,change='',count=2}={}){
 const target='IE00SYNTH002',qty=Array.from({length:count},(_,i)=>String(i+1));
 const value='08.03.2003';
 const movement=(day,asset,amount,description,id)=>({1:day,2:value,3:asset,4:'Synthetisches Wertpapier',5:amount,7:description,8:id,9:'',10:''});
 const rows=[];
 for(const n of qty){
  for(const [asset,label,k] of [[isin,'Fusion im Verhältnis 1:0','OUT'],[target,'Fusion im Verhältnis 1:1','IN']]){
   const old=k==='OUT'?'-'+n:n,inverse=k==='OUT'?n:'-'+n;
   rows.push(movement('07.03.2003',asset,old,label,'A-'+k+n));
   if(!partial||n!=='1'||k!=='IN')rows.push(movement('09.03.2003',asset,inverse,'Storno '+label,'B-'+k+n));
   rows.push(movement('09.03.2003',asset,old,label+(k==='OUT'?change:''),'C-'+k+n));
  }
 }
 rows.push(...extra);
 return [{name:'merge.csv',mimeType:'text/csv',buffer:Buffer.from(syntheticCP1252(nativeFlatexCSV('depot',reverse?rows.reverse():rows)))}];
}
