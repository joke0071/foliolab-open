import {annualFixture} from './annual-overview-fixture.mjs';
import {readSharedImportFiles,draftSharedImportIdentity} from '../src/shared-import.js';

export function annualSourceCoverageFixture(){
 const {model}=annualFixture();
 model.settings.autoRefresh=false;
 const {documents}=readSharedImportFiles([{name:'synthetic-coverage.csv',text:
  'Date,Type,ISIN,Quantity,Unit Price,Currency,Order ID\n'+
  '2025-03-20,buy,IE00SYNTH001,2.00,13.50,EUR,SYN-ORDER\n'+
  '2025-03-21,buy,IE00SYNTH001,1.00,13.50,EUR,SYN-OTHER'}]);
 const probe=draftSharedImportIdentity(model,documents);
 const draft=draftSharedImportIdentity(model,documents,{coverage:{
  [probe.views[0].key]:{from:'2024-12-15',to:'2025-09-30',complete:true},
 }});
 return {...model,version:6,csvSourceState:draft.sourceState,
  providers:model.providers.concat(draft.proposed.providers),accounts:model.accounts.concat(draft.proposed.accounts),positions:model.positions.concat(draft.proposed.positions)};
}
