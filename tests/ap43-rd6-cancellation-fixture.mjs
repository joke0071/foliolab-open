import {createHash} from 'node:crypto';
import {nativeFlatexCSV,syntheticCP1252} from './flatex-native-fixture.mjs';

export const instrument='ZZ01CANCEL01';
export const buyText='ORDER Kauf '+instrument+' 830000041';
export const originalDepot={1:'11.09.2003',2:'12.09.2003',3:instrument,4:'Synthetischer Storno-Fonds',
 5:'1,875000000000000001',7:buyText,8:'CXL-D-ORIGINAL',9:'24',12:'CXL-DEPOT'};
export const originalCash={0:'12.09.2003',1:'15.09.2003',4:buyText,5:'CXL-C-ORIGINAL',6:'-45,125',9:'CXL-KONTO'};
export const reversalDepot={...originalDepot,1:'17.09.2003',2:'18.09.2003',5:'-1,875000000000000001',
 7:'Storno '+buyText,8:'CXL-D-REVERSAL',9:''};
export const reversalCash={...originalCash,0:'18.09.2003',1:'22.09.2003',4:'Storno '+buyText,5:'CXL-C-REVERSAL',6:'45,125'};

export function statement(type,rows){
 return {name:type+'.csv',mimeType:'text/csv',buffer:Buffer.from(syntheticCP1252(nativeFlatexCSV(type,rows)))};
}

export function cancellationFixture({depot=[originalDepot,reversalDepot],cash=[originalCash,reversalCash]}={}){
 const files=[statement('depot',depot),statement('account',cash)];
 const inputs=files.map(file=>file.buffer);
 const hash=inputs.map(bytes=>createHash('sha256').update(bytes).digest('hex'));
 const links=[{
  caseId:'synthetic-cancellation',
  depotOriginal:{sha256:hash[0],line:2},cashOriginal:{sha256:hash[1],line:2},
  depotReversal:{sha256:hash[0],line:3},cashReversal:{sha256:hash[1],line:3},
 }];
 return {files,inputs,manifest:{version:1,links}};
}

export function pickerCancellationFixture(){
 const opening={...originalCash,0:'10.09.2003',1:'10.09.2003',4:'Einzahlung synthetischer Teststart',
  5:'CXL-OPENING',6:'100'};
 return cancellationFixture({depot:[originalDepot,{...reversalDepot,9:'24'}],cash:[originalCash,reversalCash,opening]});
}
