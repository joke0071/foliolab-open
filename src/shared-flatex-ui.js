/** Session controls only; all economics remain in prepareNativeFlatexPreview. */
import {escapeHTML as esc} from './model.js';
import {inspectFlatexNetPairs,inspectFlatexFundingGroups} from './flatex-net-settlement.js';
import {bindNativeFlatexSourceContext} from './flatex-native.js';
import {reviewNativeFlatexBindings,flatexNativeBindingMarkup,flatexNativeSourceContextMarkup} from './flatex-native-ui.js';
import {flatexReconciliationScope} from './flatex-net-reconciliation.js';
import {createSharedFlatexReconciliationUI} from './shared-flatex-reconciliation-ui.js';
export function createSharedFlatexUI({host,sources,getModel,onChange}){
 let assignments={},selected=new Set(),mode='',openingDate='',openingConfirmed=false,closingConfirmed=false,openingQuantities={},expectedClosing={},partialConfirmed=false,fundingRoles={},limit=20;
 const changed=()=>onChange();
 const reconciliation=createSharedFlatexReconciliationUI({host,getModel,onChange:changed});
 const scope=()=>flatexReconciliationScope(getModel(),inspectFlatexNetPairs(sources.flatex.map(f=>f.document)),assignments,[...selected]);
 const isCorporate=()=>['split','isin-change'].includes(mode);
 const options=()=>isCorporate()?{mode,openingDate,openingConfirmed,expectedClosing:{...expectedClosing},closingConfirmed}:mode==='cash'?{mode,openingDate,openingConfirmed}:mode==='net-reconcile'?{mode,selectedIds:[...selected],...reconciliation.options(scope())}:({mode,...(['net','net-backfill','net-augment','net-funding'].includes(mode)?{selectedIds:[...selected],openingDate,openingConfirmed}:{}),...(mode==='net-funding'?{fundingRoles:structuredClone(fundingRoles)}:{}),...(mode==='net-backfill'?{openingQuantities:{...openingQuantities},expectedClosing:{...expectedClosing},closingConfirmed}:{})});
 function render(){
  const documents=sources.flatex,inspection=(mode==='net-funding'?inspectFlatexFundingGroups:inspectFlatexNetPairs)(documents.map(f=>f.document)),staging=reviewNativeFlatexBindings(getModel(),inspection.identities,assignments);
  const ids=new Set();for(const pair of inspection.pairs.filter(p=>selected.has(p.id))){const d=staging.contexts.find(c=>c.sourceId===pair.depot.sourceId),a=staging.contexts.find(c=>c.sourceId===pair.account.sourceId);for(const p of getModel().positions)if(d?.confirmed&&p.accountId===d.accountId&&p.isin===pair.isin||a?.confirmed&&p.accountId===a.accountId&&p.kind==='cash'&&p.currency==='EUR')ids.add(p.id);}
  const corporatePositions=new Set();
  if(isCorporate()){
   for(const context of staging.contexts){
    if(!context.confirmed||context.sourceType!=='depot')continue;
    const sourceRows=inspection.identities.rows.filter(row=>row.sourceId===context.sourceId);
    for(const {sourceIndex,line} of sourceRows){
     const row=documents[sourceIndex].document.rows.find(row=>row.line===line);
     if(row?.kind!==mode)continue;
     for(const p of getModel().positions)if(p.accountId===context.accountId&&p.isin===row.values.isin)corporatePositions.add(p);
    }
   }
  }
  let datedScope={ids:[],sourceIds:{}},datedError='';if(mode==='net-reconcile')try{datedScope=scope();}catch(e){datedError=e.message;}
  const missing=new Set(staging.contexts.filter(c=>!c.options.length).map(c=>c.sourceType));
  host.innerHTML='<details open><summary>Flatex AT · Quellen und EUR-Paare</summary>'+
   (missing.has('depot')?'<p class="small-help">Für die Depotumsätze fehlt ein passendes Flatex-Depot im Portfolio.</p>':'')+
   (missing.has('account')?'<p class="small-help">Für die Kontoumsätze fehlt ein passendes Flatex-Konto im Portfolio.</p>':'')+
   flatexNativeSourceContextMarkup(documents)+flatexNativeBindingMarkup(staging,{limit:5000})+
   '<label class="field"><span>Importmodus</span><select data-shared-flatex="mode"><option value="">Bitte wählen</option>'+[['append','Leere Positionen ergänzen'],['backfill','Stückhistorie mit Endbestand abgleichen'],['cash','EUR-Erträge, Gebühren und Steuern'],['split','Split mit belegtem Endbestand'],['isin-change','ISIN-Wechsel mit belegtem Endbestand'],['cancellation','Storno zu gebuchter EUR-Order'],['net','EUR-Paare mit belegtem Anfangsbestand'],['net-funding','Sparplankauf mit externer Finanzierung'],['net-backfill','EUR-Paare mit beobachtetem Endbestand'],['net-augment','Bestehende Stückhistorie um Nettocash ergänzen'],['net-reconcile','Journal mit datierten Bestandsbelegen ergänzen']].map(([v,t])=>'<option value="'+v+'"'+(mode===v?' selected':'')+'>'+t+'</option>').join('')+'</select></label>'+
   (isCorporate()?'<p>Kapitalmaßnahme und Stückdifferenz werden mit dem belegten Endbestand abgeglichen.</p>':mode==='cash'?'<p>Eigenständige EUR-Bewegungen auf dem bestätigten Verrechnungskonto.</p>':mode==='cancellation'?'<p>Depot- und Kontostornobeleg zu einer bereits gebuchten EUR-Order auswählen.</p>':'<p>'+inspection.pairs.length+' eindeutige EUR-Paare · '+Math.max(0,inspection.reviewCount-(mode==='net-funding'?inspection.fundingGroups.filter(f=>selected.has(f.settlement.id)).length:0))+' ungeklärte Restgruppen. '+selected.size+' ausgewählt.</p>')+
   (mode.startsWith('net')?'<button type="button" class="btn outline" data-shared-flatex="all" '+(inspection.pairs.length>2500?'disabled':'')+'>Alle EUR-Paare auswählen</button><button type="button" class="btn outline" data-shared-flatex="none">Auswahl leeren</button>'+inspection.pairs.slice(0,limit).map(p=>'<label class="selection-check"><input type="checkbox" data-shared-pair="'+esc(p.id)+'" '+(selected.has(p.id)?'checked':'')+'> '+esc(p.date+' · '+p.isin+([2,3].includes(p.version)?' · '+p.version+' Ausführungen / 1 Cashbeleg':'')+' · Brutto '+p.grossExact+' EUR · Nettocash '+p.cashExact+' EUR · ungeklärte Differenz '+p.differenceExact+' EUR')+'</label>').join('')+(mode==='net-funding'?inspection.fundingGroups.filter(f=>selected.has(f.settlement.id)).map(f=>'<label class="selection-check"><input type="checkbox" data-shared-funding="'+esc(f.settlement.id)+'" '+(fundingRoles[f.settlement.id]?.confirmed?'checked':'')+'> '+esc(f.settlement.isin+' · Kaufbelastung '+f.settlement.date+' / Valuta '+f.settlement.valueDate+' · Finanzierung +'+f.cashExact+' EUR am '+f.date+' / Valuta '+f.valueDate)+' · Gegenkonto liegt außerhalb dieses Portfolios: externen Kapitalzufluss für diese Gruppe bestätigen.</label>').join('')+'<p>Das externe Girokonto wird nicht angelegt. Kauf und Finanzierung behalten ihre Originalbuchtage. Anfangsbestände müssen vor dem ersten betroffenen Buchtag unabhängig belegt sein. Eine spätere Gutschrift deckt keine frühere negative Cashbuchung. Einzahlungen sind kein Gewinn. Nicht angebotene Finanzierungen bleiben ungeklärt.</p>':'')+(limit<inspection.pairs.length?'<button type="button" class="btn outline" data-shared-flatex="more">Weitere Paare anzeigen</button>':'')+
   (mode==='net-reconcile'?'':'<label class="field"><span>Belegdatum der Anfangsbestände</span><input type="date" data-shared-flatex="date" value="'+esc(openingDate)+'"></label><label class="selection-check"><input type="checkbox" data-shared-flatex="opening" '+(openingConfirmed?'checked':'')+'> Anfangsbestände an diesem Datum anhand unabhängiger Belege bestätigt. Heutige Endbestände werden nicht als Anfangsbestand addiert.</label>'):'')+
   (isCorporate()?'<label class="field"><span>Belegdatum des Anfangsbestands</span><input type="date" data-shared-flatex="date" value="'+esc(openingDate)+'"></label><label class="selection-check"><input type="checkbox" data-shared-flatex="opening" '+(openingConfirmed?'checked':'')+'> Stückzahl vor der Kapitalmaßnahme unabhängig belegt.</label>'+[...corporatePositions].map(p=>'<label class="field"><span>'+esc(p.name+' · belegte Stückzahl nach der Maßnahme')+'</span><input inputmode="decimal" data-shared-end="'+esc(p.id)+'" value="'+esc(expectedClosing[p.id]??'')+'"></label>').join('')+'<label class="selection-check"><input type="checkbox" data-shared-flatex="closing" '+(closingConfirmed?'checked':'')+'> Endbestand anhand des Depotbelegs bestätigt.</label>':'')+
   (mode==='cash'?'<label class="field"><span>Belegdatum des EUR-Anfangsbestands</span><input type="date" data-shared-flatex="date" value="'+esc(openingDate)+'"></label><label class="selection-check"><input type="checkbox" data-shared-flatex="opening" '+(openingConfirmed?'checked':'')+'> Anfangsbestand anhand des Kontoauszugs geprüft.</label>':'')+
   (mode==='net-funding'?'<p>Zu prüfende vorhandene Bestände: '+[...ids].map(id=>{const p=getModel().positions.find(p=>p.id===id);return esc(p.name+' · '+(p.quantityExact??p.quantity)+' '+(p.kind==='cash'?'EUR':'Stück'));}).join(' · ')+'</p>':'')+
   (mode==='net-backfill'?[...ids].map(id=>{const p=getModel().positions.find(p=>p.id===id);return '<fieldset><legend>'+esc(p.name)+'</legend><label class="field"><span>Separat belegte Anfangsmenge</span><input inputmode="decimal" data-shared-start="'+esc(id)+'" value="'+esc(openingQuantities[id]??'')+'"></label><label class="field"><span>Unabhängig belegter Endbestand</span><input inputmode="decimal" data-shared-end="'+esc(id)+'" value="'+esc(expectedClosing[id]??'')+'"></label></fieldset>';}).join('')+'<label class="selection-check"><input type="checkbox" data-shared-flatex="closing" '+(closingConfirmed?'checked':'')+'> Anfangs- und Endbestände unabhängig belegt; bestehende Referenzstände bleiben erhalten.</label>':'')+
   (mode==='net-reconcile'?reconciliation.markup(datedScope)+(datedError?'<p class="small-help">'+esc(datedError)+'</p>':''):'')+
   '<label class="selection-check"><input type="checkbox" data-shared-flatex="partial" '+(partialConfirmed?'checked':'')+'> Nicht ausgewählte Paare und ungeklärte Restgruppen ausdrücklich offen lassen. Keine Gebühren-, Steuer- oder FX-Zuordnung aus der Differenz ableiten.</label><p data-shared-flatex="status" role="status"></p></details>';
  const el=k=>host.querySelector('[data-shared-flatex="'+k+'"]');
  host.querySelector('#flatexNativeBindings').open=true;
  const resetControls=()=>{reconciliation.reset();fundingRoles={};openingConfirmed=false;closingConfirmed=false;openingQuantities={};expectedClosing={};partialConfirmed=false;changed();render();};
  el('mode').onchange=e=>{mode=e.target.value;resetControls();};
  if(el('all'))el('all').onclick=()=>{selected=new Set(inspection.pairs.map(p=>p.id));resetControls();el('all').focus();};
  if(el('none'))el('none').onclick=()=>{selected.clear();resetControls();el('none').focus();};
  if(el('more'))el('more').onclick=()=>{limit+=20;render();};
  for(const e of host.querySelectorAll('[data-shared-pair]'))e.onchange=()=>{e.checked?selected.add(e.dataset.sharedPair):selected.delete(e.dataset.sharedPair);const id=e.dataset.sharedPair;resetControls();host.querySelector('[data-shared-pair="'+id+'"]').focus();};
  if(el('date'))el('date').onchange=e=>{openingDate=e.target.value;openingConfirmed=false;fundingRoles={};changed();render();};
  for(const e of host.querySelectorAll('[data-shared-funding]'))e.onchange=()=>{if(e.checked)fundingRoles[e.dataset.sharedFunding]={role:'external',confirmed:true};else delete fundingRoles[e.dataset.sharedFunding];changed();};
  if(el('opening'))el('opening').onchange=e=>{openingConfirmed=e.target.checked;changed();};
  if(el('closing'))el('closing').onchange=e=>{closingConfirmed=e.target.checked;changed();};
  if(mode==='net-reconcile')reconciliation.bind(datedScope);
  el('partial').onchange=e=>{partialConfirmed=e.target.checked;changed();};
  for(const [attr,obj]of [['start',openingQuantities],['end',expectedClosing]])for(const e of host.querySelectorAll('[data-shared-'+attr+']'))e.oninput=()=>{obj[e.dataset[attr==='start'?'sharedStart':'sharedEnd']]=e.value.trim().replace(',','.');closingConfirmed=false;el('closing').checked=false;changed();};
  for(const e of host.querySelectorAll('[data-flatex-binding-account]'))e.onchange=()=>{const c=staging.contexts[Number(e.dataset.flatexBindingAccount)];assignments[c.sourceId]={accountId:e.value};resetControls();host.querySelector('#'+e.id)?.focus();};
  for(const e of host.querySelectorAll('[data-flatex-binding-confirm]'))e.onchange=()=>{const c=staging.contexts[Number(e.dataset.flatexBindingConfirm)];assignments[c.sourceId]={accountId:c.accountId,accountSnapshot:c.accountSnapshot,confirmed:e.checked};resetControls();host.querySelector('#'+e.id)?.focus();};
  for(const e of host.querySelectorAll('[data-flatex-scope]'))e.onclick=()=>{const i=Number(e.dataset.flatexScope);try{sources.flatex[i]={...documents[i],document:bindNativeFlatexSourceContext(documents[i].document,{scope:host.querySelector('#flatexScope-'+i).value.trim(),confirmed:host.querySelector('#flatexScopeConfirm-'+i).checked})};assignments={};selected.clear();resetControls();}catch(error){el('status').textContent=error.message;}};
  for(const e of host.querySelectorAll('[data-flatex-scope-edit]'))e.onclick=()=>{const i=Number(e.dataset.flatexScopeEdit),{sourceContext,...document}=documents[i].document;sources.flatex[i]={...documents[i],document:Object.freeze(document)};assignments={};selected.clear();resetControls();};
 }
 render();
 return {choices(){const inspection=(mode==='net-funding'?inspectFlatexFundingGroups:inspectFlatexNetPairs)(sources.flatex.map(f=>f.document)),remaining=Math.max(0,inspection.reviewCount-(mode==='net-funding'?inspection.fundingGroups.filter(f=>selected.has(f.settlement.id)).length:0));if(mode.startsWith('net')&&(remaining||selected.size<inspection.pairs.length)&&!partialConfirmed)throw Error('Flatex: ungeklärte und nicht ausgewählte Restgruppen ausdrücklich offen lassen.');return {assignments:structuredClone(assignments),options:options(),partialConfirmed,confirmed:true};}};
}

