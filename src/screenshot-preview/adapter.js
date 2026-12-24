import {checkISIN,holdingInstrument,observedHoldings} from '../holding-observations.js';
import {holdingMatches,depotQualifier,setupTypes,hasHoldingsHistory} from '../setup-holdings.js';
import {mountSyntheticTransport} from './transport.js';
import {details} from './view.js';
import {setupRow} from './compare.js';

const norm=s=>s?.trim().toLowerCase();
function localAccounts(model,item,targetId){
 const r=item.original,type=setupTypes[r.type];
 const {providers,accounts,ambiguous}=holdingMatches(model,r.provider,r.account);
 if(r.account&&!ambiguous&&!r.uncertain.includes('account'))return;
 const pool=r.account?accounts:model.accounts;
 return pool.filter(a=>providers.some(p=>p.id===a.providerId)&&(!targetId||targetId===a.id)&&
  (!type||a.type===type[2])&&(a.type!=='savings'||r.type==='total'||Boolean(a.cashTerms?.fixedTerm)===(r.type==='fixed'))&&
  (a.type==='securities'||!holdingMatches(model,r.provider,a.name).ambiguous))
  .map(account=>({account,caption:account.name+depotQualifier(model,account)}));
}

// Resolve identities only from the current revision. Never infer a new
// contract, wallet or depot from an amount, display order or missing label.
export function confirmedSources(model,items,targetId){
 const current=observedHoldings(model),sources=Object.create(null);
 for(const {row:r,id,localAccountId} of items){
  const type=setupTypes[r.type];
  if(!type||!r.account||!r.provider)continue;
  const {accounts,ambiguous}=holdingMatches(model,r.provider,r.account);
  const a=localAccountId?accounts.find(a=>a.id===localAccountId):!ambiguous&&accounts[0];
  if(!a||a.type!==type[2]||targetId&&targetId!==a.id)continue;
  const etf=r.type==='etf',crypto=r.type==='crypto';
  if(etf&&!checkISIN(r.isin)||crypto&&(!r.symbol||!r.network||r.network.includes('·')))continue;
  const instrument=etf?r.isin:crypto?JSON.stringify([r.symbol.trim().toUpperCase(),norm(r.network)]):r.type;
  const peers=current.positions.filter(p=>p.accountId===a.id&&
   (crypto?norm(p.symbol)===norm(r.symbol):!etf||p.isin===r.isin||!p.isin&&norm(p.name)===norm(r.name)));
  const matches=peers.filter(p=>holdingInstrument(p,a)===instrument);
  if(matches.length>1||peers.some(p=>!holdingInstrument(p,a))||!matches.length&&peers.length)continue;
  const [p]=matches;
  if(!p&&ambiguous||p&&(p.archived||p.currency!==r.currency))continue;
  sources[id]={providerId:a.providerId,accountId:a.id,positionId:p?.id??null,...(etf?{isin:r.isin}:{})};
 }
 return sources;
}

function firstRows(view){
 return view.items.filter(i=>i.selected&&i.status==='new'&&!i.issues.length)
  .map(item=>({...setupRow(item),image:item.image,selected:true,line:Number(item.id.split('-')[1])+1,
   previewDate:item.row.date,partial:item.coverage!=='complete'}));
}

// The transport knows only the normalized image. The wizard receives only
// the locally compared snapshot and a single-use receipt for this revision.
export function mountPreview({root,getModel,getRevision,signal,select,discard,canSelect,targetId},fetchMock){
 let issued;
 const reset=()=>{issued=null;discard();};
 const transport=mountSyntheticTransport(root,{
  getModel,getRevision,fetchMock,beforeSelect:canSelect,onDiscard:reset,
  onStart:()=>select(),
  onDraft(view,session,panel){
   if(signal.aborted)return;
   issued=null;
   const receive=select();
   if(!receive||view.busy||!view.locked)return;
   const model=getModel(),existing=hasHoldingsHistory(model);
   const note=text=>{
    if(!text)return;
    const p=document.createElement('p');p.textContent=text;panel.append(p);
   };
   for(const item of [...view.items,...view.totals]){
    if(item.row.type==='total')note('Kontrollsumme · '+(item.calculated??'offen')+' / '+
     (item.row.reported?.exact??'offen')+' '+(item.row.reportedCurrency||'')+' '+item.issues.join(' · '));
    else if(!existing||!view.date)note([item.status==='duplicate'?'Überschneidung · nur einmal gezählt.':'',
     ...item.issues].filter(Boolean).join(' '));
    details(panel,item,session,existing,existing?localAccounts(model,item,targetId):null);
   }
   if(!view.items.length)return;
   if(!view.date){note('Bitte für die Bildzeilen einen gemeinsamen Stichtag klären.');return;}
   if(!existing)for(const warning of view.warnings)note(warning);
   issued={receive,view,snapshot:JSON.stringify(view),
    ...(existing?{confirmedSources:confirmedSources(model,view.items,targetId)}:{firstRows:firstRows(view)})};
   if(!receive(view))issued=null;
  }
 });
 if(transport.status==='unavailable')root.textContent='Bilderkennung nicht freigeschaltet. Manuelle Eingabe, CSV und Wiederherstellung bleiben verfügbar.';
 signal.addEventListener('abort',()=>{issued=null;transport.close();},{once:true});
 return ()=>issued;
}
