import {fixture} from './flatex-net-fixture.mjs';
import {nativeFlatexCSV} from './flatex-native-fixture.mjs';
import {bookingOwnership} from '../src/import-identity.js';
import {createPosition} from '../src/model.js';
import {inspectFlatexNetPairs} from '../src/flatex-net-settlement.js';
import {reviewNativeFlatexBindings} from '../src/flatex-native-ui.js';
import {planBookingFileSelection,readSharedImportFiles} from '../src/shared-import.js';

const isin='IE00SYNTH001',peerIsin='IE00SYNTH002';
const order='ORDER Kauf '+isin+' 001234567',peerOrder='ORDER Kauf '+peerIsin+' 001234568';
const file=(name,type,rows)=>({name:name+'.csv',text:nativeFlatexCSV(type,rows)});
export const execution=file('01-execution','depot',[{5:'2,3755',7:order,8:'SYN-EXECUTION',9:'8'}]);
export const settlement=(changes={})=>file('02-settlement','account',[{4:order,5:'SYN-SETTLEMENT',6:'-19',...changes}]);
export const pair=[execution,settlement()];
export const incoming=file('03-incoming','account',[{0:'03.01.1999',1:'05.01.1999',
 4:'Kauf '+isin+' 001234567',5:'SYN-INCOMING',6:'19'}]);
export const peer=[
 file('04-peer-execution','depot',[{1:'06.01.1999',2:'07.01.1999',3:peerIsin,5:'2',7:peerOrder,8:'SYN-PEER-EXECUTION',9:'9,5'}]),
 file('05-peer-settlement','account',[{0:'06.01.1999',1:'07.01.1999',4:peerOrder,5:'SYN-PEER-SETTLEMENT',6:'-19'}]),
];

export function portfolio(){
 const {model}=fixture();
 model.positions.push(createPosition({id:'peer',providerId:'p',accountId:'d',name:'Independent ETF',
  kind:'etf',isin:peerIsin,quantity:0,price:9.5,costBasisEUR:null},model));
 Object.assign(model.positions.find(p=>p.id==='cash'),{quantity:70,quantityExact:'70'});
 model.settings.autoRefresh='off';
 return model;
}

export function regular(model,files,review={}){
 return planBookingFileSelection(model,readSharedImportFiles(files).documents,review);
}

export function netInputs(model,files=pair){
 const sources=readSharedImportFiles(files);
 const inspection=inspectFlatexNetPairs(sources.flatex.map(file=>file.document));
 const assignments=Object.fromEntries(inspection.identities.rows.map(row=>[
  row.sourceId,{accountId:row.sourceType==='depot'?'d':'c'},
 ]));
 for(const context of reviewNativeFlatexBindings(model,inspection.identities,assignments).contexts)
  Object.assign(assignments[context.sourceId],{confirmed:true,accountSnapshot:context.accountSnapshot});
 const choices={flatex:{confirmed:true,assignments,options:{mode:'net',
  selectedIds:inspection.pairs.map(pair=>pair.id),openingDate:'1999-01-01',openingConfirmed:true}}};
 return {sources,choices};
}

export const cash=model=>model.positions.find(p=>p.id==='cash').quantityExact;
export const debits=model=>model.journalEntries.flatMap(j=>j.postings).filter(post=>
 post.positionId==='cash'&&post.role==='cash'&&post.quantityDeltaExact.startsWith('-')).map(post=>post.quantityDeltaExact);

// Build a portable draft shaped like the older duplicate without depending
// on a different checkout. First let the genuine unclaimed reference post.
export function oldDuplicate(net){
 const variant=regular(net,[settlement({5:'SYN-OLD-ALTERNATE'})]).draft;
 const b=variant.bookings.find(b=>b.importSource?.externalId==='SYN-OLD-ALTERNATE');
 const source=variant.bookings.find(b=>b.netSettlement).netSettlement.account;
 const payload=JSON.parse(b.importSource.sourcePayload);
 payload.sourceEvidence.payloadDigest=source.payloadDigest;
 Object.assign(b.importSource,{externalId:source.externalId,fileId:source.externalId,sourcePayload:JSON.stringify(payload)});
 b.importSource.ownedSnapshot=bookingOwnership(variant,b);
 return variant;
}
