import {escapeHTML as e,POSITION_CURRENCIES} from './model.js';
import {localToday,normalizeCashTerms} from './cash-terms.js';
import {compareHoldingUpdates,prepareHoldingUpdates,prepareHoldings,prepareDepotAddition,prepareSavingsAddition,savingsObservationType,supplementTermDates,
 hasHoldingsHistory,holdingMatches,depotQualifier,setupTypes,possibleOverlap,reportedValue,depotEvidence} from './setup-holdings.js';
import {validCalendarDate} from './transactions.js';
import {readScreenshot,rasterImage} from './setup-images.js';

const money=new Intl.NumberFormat('de-AT',{style:'currency',currency:'EUR'});
const value=n=>n===null?'Bewertung offen':money.format(Number(n));
const action=(key,label,primary=false)=>'<button type="button" class="btn '+(primary?'primary':'tonal')+'" data-setup="'+key+'">'+e(label)+'</button>';
const input=(key,label,v='',attrs='')=>'<label class="field"><span>'+e(label)+'</span><input name="'+key+'" value="'+e(v)+'" '+attrs+'></label>';
const check=(key,label,checked=false)=>'<label class="setup-check"><input type="checkbox" name="'+key+'" '+(checked?'checked':'')+'><span>'+e(label)+'</span></label>';
const decimal='inputmode="decimal" maxlength="46"';
const warning=s=>'<p class="setup-warning">'+e(s)+'</p>';
const actions=buttons=>'<div class="setup-actions">'+buttons+'</div>';
const source=row=>row.image?'Bild '+row.image+' · Zeile '+row.line+(row.previewDate?' · '+e(row.previewDate):''):'Manuelle Eingabe';
const termFields=(row,known)=>'<div class="setup-grid">'+
 input('startDate','Anlagebeginn (optional)',row.startDate,'type="date"'+(known?.startDate?' readonly':''))+
 input('maturityDate','Fälligkeit (optional)',row.maturityDate,'type="date"'+(known?.maturityDate?' readonly':''))+'</div>';

const choices=(label,values)=>values?warning(label+' · '+values.join(' / ')+' · Bitte zuordnen.'):'';
function editRow(row,i,target){
 const [provider,,accountType,label]=setupTypes[row.type],crypto=row.type==='crypto',cash=accountType==='savings';
 const amount=(key,label)=>input(key,row.unclear?.[key]?
  label.replace(' (optional)','')+' · Bildwert '+row.unclear[key]+' ohne Tausendertrennzeichen eingeben':label,row[key],decimal);
 return '<fieldset class="setup-box" data-row="'+i+'"><legend>'+(i+1)+' · '+e(target?.provider||provider)+' · '+label+'</legend>'+
  (row.image?'<small>'+source(row)+'</small>':'')+
  choices('Konto',row.accountChoices)+choices('Stichtag',row.dateChoices)+choices('ISIN',row.isinChoices)+
  choices('Depotsumme in EUR',row.totalChoices)+
  (row.overlap?warning('Ähnliche Bildzeile vorhanden. Doppelte Zeile entfernen oder das zugehörige Konto angeben.'):'')+
  '<div class="setup-grid">'+
  (row.dateChoices?input('sourceDate','Stichtag dieser Zeile',row.sourceDate,'type="date"'):'')+
  input('account',row.type==='fixed'?'Vertragsname':'Konto oder Depot',row.account,target?'readonly':'maxlength="100"')+
  (!target&&!row.image&&row.type==='etf'?'<label class="field" data-depot-choice hidden></label>':'')+
  (cash?'':input('name','Bezeichnung',row.name,'maxlength="110"')+
   (crypto?input('symbol','Token',row.symbol,'maxlength="32"')+input('network','Netzwerk',row.network,'maxlength="60"'):
    input('isin',row.isinChoices?'ISIN':'ISIN (optional)',row.isin,'maxlength="12"')))+
  amount('quantity',cash?'Betrag (EUR)':crypto?'Menge':'Stückzahl')+
  (row.reportedCurrency?amount('reported','Gegenwert in '+row.reportedCurrency):'')+
  (cash?(target?'':amount('rate','Zinssatz am Stichtag in % (optional)')):
   amount('price','Kurs (optional)')+
   '<label class="field"><span>Kurswährung</span><select name="currency"><option value="">Bitte wählen</option>'+
   POSITION_CURRENCIES.map(c=>'<option'+(row.currency===c?' selected':'')+'>'+c+'</option>').join('')+'</select></label>'+
   '<div '+(!row.currency||row.currency==='EUR'?'hidden':'')+'>'+input('fx','EUR je Währungseinheit (optional)',row.fx,decimal)+'</div>')+
  '</div>'+(cash?'':check('rounded','Menge gerundet oder unsicher',row.rounded))+
  (row.image?actions(action('remove','Position entfernen')):'<button type="button" data-setup="remove">Position entfernen</button>')+'</fieldset>';
}

function imageCards(images,rows){
 return images.map(({id,result,error})=>'<figure class="setup-box" data-image="'+id+'"><figcaption>Bild '+id+
  (result?' · '+e(result.provider||'Anbieter offen')+(result.date?' · '+e(result.date):''):'')+'</figcaption>'+
  '<div data-thumbnail></div>'+
  (error?warning(error):!result?'<p role="status">Lokale Erkennung läuft …</p>':
   result.warnings.map(warning).join('')+result.rows.map((row,i)=>{
    const used=rows.some(r=>r.image===id&&r.line===row.line);
    const duplicate=rows.some(r=>r.image&&possibleOverlap(r,row));
    return '<div><p>Zeile '+row.line+' · '+e([row.name||setupTypes[row.type][3],row.quantity||row.unclear?.quantity,row.reported||row.unclear?.reported].filter(Boolean).join(' · '))+'</p>'+
     (used?'Im Entwurf':(duplicate?warning('Ähnliche Zeile vorhanden. Überschneidung oder eigener Vertrag?'):'')+
      action('suggest-'+i,'Vorschlag prüfen'))+'</div>';
   }).join(''))+actions(action('drop','Bild entfernen'))+'</figure>').join('');
}

// One complete comparison for the empty setup. Keep the original image/line
// even when neighbouring rows cannot be offered. Never choose a duplicate's winner.
function previewImages(view){
 if(view?.busy||view?.closed||!Array.isArray(view?.items)||!Array.isArray(view.totals)||view.totals.length||
    !view.validated||view.validated!==view.items.filter(item=>item.status==='new').length||
    !validCalendarDate(view.date)||view.date>localToday())return;
 const images=new Map(),seen=new Set(),overlaps=new Set();
 const lines=new Map();
 for(const {row} of view.items){
  if(seen.has(row.isin))overlaps.add(row.isin);
  seen.add(row.isin);
 }
 for(const item of view.items){
  const {row:r,image}=item;
  if(!Number.isInteger(image)||image<1)return;
  if(!images.has(image))images.set(image,{id:image,result:{date:view.date,rows:[],warnings:[]}});
  const {result}=images.get(image);
  const line=(lines.get(image)||0)+1;
  lines.set(image,line);
  if(item.selected!==true||item.status!=='new'||item.issues?.length!==0||overlaps.has(r.isin)||
     !Array.isArray(item.notes)||!item.notes.every(note=>typeof note==='string')||
     r.type!=='etf'||r.provider!==setupTypes.etf[0]||r.date!==view.date||r.reported||!POSITION_CURRENCIES.includes(r.currency)||
     ![r.isin,r.account,r.name,r.quantity?.exact,r.price?.exact].every(v=>typeof v==='string'&&v.trim())){
   result.warnings.push('Zeile '+line+(overlaps.has(r.isin)?' · Überschneidung klären.':' · Angaben prüfen.'));
   continue;
  }
  result.provider=r.provider;
  result.rows.push({type:r.type,account:r.account,name:r.name,isin:r.isin,currency:r.currency,
   quantity:r.quantity.exact,price:r.price.exact,line,previewDate:r.date});
  for(const note of item.notes)if(!result.warnings.includes(note))result.warnings.push(note);
 }
 const cards=[...images.values()];
 if(cards.some(image=>image.result.rows.length))return cards;
}

// #727 owns matching, chronology and exact deltas. The handoff is scoped
// to the selected depot and deliberately never creates a setup row or plan.
function depotComparison(view,target,binding,model){
 if(target?.type!=='etf'||view.items?.length!==1||view.totals?.length)return '';
 const [item]=view.items,{row,before,previousDate,previousPrice,delta,status}=item;
 if(item.image!==1||!item.selected||row.type!=='etf')return '';
 const source=e([row.provider,row.account,row.name,row.isin].join(' · '));
 const caption='<p>Bild 1 · '+source+' · '+e(row.date||'Stichtag offen')+'</p>';
 // A response label or an empty depot with the same name proves no
 // relationship to the source. Require the local binding at this revision.
 const account=model.accounts.find(a=>a.id===target.id);
 const position=binding&&model.positions.find(p=>p.id===binding.positionId);
 if(!account||!position||binding.accountId!==account.id||position.accountId!==account.id||
    binding.providerId!==account.providerId||position.providerId!==account.providerId||
    position.kind!=='etf'||!position.isin||position.isin!==row.isin||binding.isin!==position.isin||
    before!=null&&before!==position.quantityExact)
  return warning('Depotzuordnung offen. Quelle und Position prüfen.');
 const wrongSource=row.provider!==target.provider||row.account!==target.account;
 const issues=wrongSource?['Bildquelle passt nicht zum ausgewählten Depot.']:item.issues;
 if(issues.length||!['changed','price','same'].includes(status)||!previousDate||before==null||delta==null)
  return caption+warning(issues.join(' ')||'Keine eindeutige bestehende Position. Zuordnung prüfen.');
 const title={changed:'Bestandsänderung prüfen',price:'Nur Kursänderung',same:'Unverändert'}[status];
 return '<details class="setup-box"'+(status==='same'?'':' open')+'><summary>'+e(target.provider)+' · '+e(target.account)+' · '+title+'</summary>'+
  caption+'<p>Bisheriger Stichtag · '+e(previousDate)+'</p>'+
  '<p>Bisher → Neu · '+e(before)+' → '+e(row.quantity.exact)+' · Differenz '+(delta==='0'||delta.startsWith('-')?'':'+')+e(delta)+'</p>'+
  '<p>Kurs · '+e(previousPrice||'offen')+' → '+e(row.price?.exact||'offen')+' '+e(row.currency)+'</p>'+
  item.notes.map(warning).join('')+
  (view.missing.length?'<p>Nicht im Bild · '+view.missing.length+' unverändert</p>':'')+
  '<p>Nur Vergleich. Der Bestand bleibt unverändert.</p></details>';
}

export function bindHoldingsSetup(dialog,{getModel,getRevision,host,onLocal,onDrive,commit,finish},mountPreview){
 let state=null,saving=false;
 const selectedDepots=new WeakMap();
 function depotChoice(row){
  const slot=find('[data-depot-choice]');
  if(!slot)return;
  slot.replaceChildren();slot.hidden=true;
  const model=getModel(),{accounts,ambiguous}=holdingMatches(model,setupTypes.etf[0],row.account);
  const depots=accounts.filter(a=>a.type==='securities');
  if(!ambiguous||!depots.length)return;
  const select=document.createElement('select');
  select.add(new Option('Bitte wählen',''));
  const choices=new Map();
  for(const a of depots){
   const option=new Option(a.name+depotQualifier(model,a),String(choices.size+1));
   choices.set(option,a.id);
   select.add(option);option.selected=selectedDepots.get(row)===a.id;
  }
  select.addEventListener('change',()=>{
   if(!dialog.contains(select)||state.plan||state.manual!==row)return;
   selectedDepots.set(row,choices.get(select.selectedOptions[0]));
   state.dirty=true;
  });
  slot.append('Zuordnung nicht eindeutig · Depot auswählen',select);slot.hidden=false;
 }
 const find=selector=>dialog.querySelector(selector);
 const step={isDirty:()=>Boolean(state?.dirty||state?.pendingProposal),isBusy:()=>saving,clear};
 function clear(){
  if(!state)return;
  state.abort.abort();
  for(const image of state.images)if(image.canvas)image.canvas.width=0;
  state=null;dialog.replaceChildren();
 }
 function open(restore,{manualOnly=false,fromPositions=false,target=null,cashOnly=false}={}){
  if(!host.begin(step,restore))return;
  state={restore,manualOnly,fromPositions,cashOnly,manualOpen:manualOnly,target,dirty:false,rows:[],images:[],serial:0,date:target?.date||'',depotTotal:'',partial:false,
   abort:new AbortController(),revision:getRevision(),baseline:JSON.stringify(getModel())};
  state.updating=!restore&&!manualOnly&&hasHoldingsHistory(getModel());
  state.previewMounted=Boolean(mountPreview&&!restore);
  render();host.show();
  if(state.previewMounted)connectPreview(state);
 }
 // One attested selection gets one delivery, valid only
 // in this step and at its original revision. No files or transport here.
 function connectPreview(s){
  let pending,issuedComparison;
  function reset(){
   pending=null;s.pendingProposal=false;
   if(state!==s||s.plan)return;
   s.comparison='';s.update=null;
   find('#setupComparison')?.replaceChildren();
  }
  const live=()=>state===s&&host.active(step)&&!s.abort.signal.aborted&&!s.plan&&
   s.revision===getRevision()&&s.baseline===JSON.stringify(getModel());
  issuedComparison=mountPreview({
   signal:s.abort.signal,
   discard:reset,
   select(){
    if(!live())return;
    reset();
    const deliver=view=>{
     if(pending!==deliver)return false;
     // Only the adapter can attest the exact comparison for this selection.
     // A UI copy or a previous selection must not consume the real reply.
     const issued=issuedComparison?.();
     if(issued?.receive!==deliver||issued.view!==view)return false;
     pending=null;
     try{
      if(JSON.stringify(structuredClone(view))!==issued.snapshot)return false;
     }catch{return false;}
     if(!live()||s.images.length)return false;
     const checked=JSON.parse(issued.snapshot);
     if(issued.confirmedSources&&hasHoldingsHistory(getModel())&&find('#setupComparison')){
      // Snapshot the local bindings separately from the transport response.
      // No DOM attribute, caller-supplied selection or late reply can rebind them.
      const sources=JSON.stringify(issued.confirmedSources);
      try{
       const comparison=compareHoldingUpdates(getModel(),checked,JSON.parse(sources),s.target?.id);
       const snapshot=issued.snapshot;
       s.update={comparison,current:()=>issuedComparison()===issued&&issued.receive===deliver&&
        issued.view===view&&issued.snapshot===snapshot&&JSON.stringify(view)===snapshot&&
        JSON.stringify(issued.confirmedSources)===sources};
       find('#setupComparison').innerHTML=updateRows(comparison);
       return true;
      }catch(err){error(err.message);return false;}
     }
     if(s.manualOnly){
      const comparison=depotComparison(checked,s.target,issued.confirmedSource,getModel());
      if(!comparison)return false;
      s.comparison=comparison;
      find('#setupComparison').innerHTML=comparison;
      return true;
     }
     if(hasHoldingsHistory(getModel()))return false;
     const images=previewImages(checked);
     if(!images)return false;
     s.images.push(...images);
     s.dirty=true;
     find('#setupImages').innerHTML=imageCards(s.images,s.rows);
     return true;
    };
    s.pendingProposal=true;
    pending=deliver;
    return deliver;
   }
  });
 }
 const entryButton=document.getElementById('dashboardAddAsset');
 entryButton.addEventListener('click',()=>open(false));
 document.getElementById('dashboardRestore').addEventListener('click',()=>open(true));

 function totalField(){
  const {conflicts,suggested}=depotEvidence(state.images,state.date);
  if(state.target)return '';
  const funds=state.rows.filter(r=>r.type==='etf');
  const signature=JSON.stringify([Boolean(funds.length),conflicts,suggested]);
  if(state.totalSignature!==signature){
   state.totalSignature=signature;
   state.depotTotal=funds.length?suggested:'';
  }
  const message=conflicts.length?warning('Depotsumme klären · '+conflicts.map(x=>'Bild '+x.id+' · '+x.raw+' EUR').join(' / ')):'';
  const required=conflicts.length||funds.some(r=>r.totalChoices);
  return message+(funds.length?input('depotTotal',required?'Flatex · Depotsumme in EUR ohne Tausendertrennzeichen':'Flatex · Depotsumme in EUR (optional)',state.depotTotal,decimal):'');
 }
 function manualEntry(){
  const {rows,manual}=state;
  if(state.updating&&!state.target){
   const options=getModel().accounts.map(account=>{
    const offer=manualHoldings(account,account.type==='savings');
    return offer?'<option value="'+e(account.id)+'">'+e(offer.hint)+'</option>':'';
   }).join('');
   return '<details id="setupManual"><summary>Manuell ergänzen</summary>'+
    (options?'<label class="field"><span>Positionsart und Konto</span><select id="setupAccount">'+
     '<option value="" disabled selected>Bitte wählen</option>'+options+'</select></label>':
     '<p>Für eine Ergänzung brauchst du ein Wertpapierdepot oder ein leeres EUR-Sparkonto.</p>')+'</details>';
  }
  const options=Object.entries(setupTypes)
   .filter(([type,[,,kind]])=>state.target?type===state.target.type:!state.cashOnly||kind==='savings')
   .map(([type,[provider,,,label]])=>
   '<option value="'+type+'" '+(manual?.type===type?'selected':'')+'>'+label+' · '+e(state.target?.provider||provider)+'</option>');
  const others=rows.map((row,i)=>row.image||row===manual?'':
   '<button type="button" data-row="'+i+'" data-setup="edit">'+(i+1)+' · '+e(row.account)+' · '+
   e(row.name||setupTypes[row.type][3])+' bearbeiten</button>');
  return '<details id="setupManual" '+(state.manualOpen?'open':'')+'><summary>Manuell ergänzen</summary>'+
   '<div class="setup-manual-fields">'+others.join('')+
   '<label class="field"><span>Positionsart</span><select id="setupType"><option value="" disabled '+(manual?'':'selected')+'>Bitte wählen</option>'+
   options.join('')+'</select></label>'+
   (manual?editRow(manual,rows.indexOf(manual),state.target)+(state.target&&state.cashOnly?'':actions(action('another','Weitere Position'))):'')+
   '</div></details>';
 }
 function csvAvailable(){return !state.manualOnly||state.fromPositions;}
 function csvAlternative(){
  if(!csvAvailable())return '';
  const hint=state.fromPositions?'<small id="setupCSVHint">Ein Positionsfilter legt das Importziel nicht fest. Prüfe die Zuordnung in der CSV-Vorschau.</small>':'';
  return hint+'<button type="button" data-setup="csv"'+(hint?' aria-describedby="setupCSVHint"':'')+'>Alternativ CSV importieren</button>';
 }
 function updateRows({date,rows,missing},review=false){
  const cards=rows.map((r,i)=>{
   const label=[r.provider,r.account,r.name].filter(Boolean).join(' · ');
   const detail='<p>Bild '+e(r.image)+(r.partial?' · Teilbild · Nur sichtbare Positionen':'')+'</p>'+
    (r.prior?'<p>Bisheriger Stichtag · '+e(r.prior)+'</p>':'')+
    (r.before?'<p>Bisher → Neu · '+e(r.before)+' → '+e(r.quantity)+' · Differenz '+
      (r.delta==='0'||r.delta.startsWith('-')?'':'+')+e(r.delta)+'</p>':r.quantity?'<p>Neu · '+e(r.quantity)+'</p>':'')+
    (r.price?'<p>Kurs · '+e(r.previousPrice||'offen')+' → '+e(r.price)+' '+e(r.currency)+'</p>':'');
   const type={new:'Neue Position',changed:'Bestandsänderung',price:'Nur Kursänderung',same:'Unverändert'}[r.status];
   return '<details class="setup-box"'+(r.status==='same'&&!r.reason?'':' open')+'><summary>'+e(label)+
    (r.reason?'':' · '+type)+'</summary>'+detail+(r.reason?warning(r.reason):review?'':
     check('update-'+i,['same','price'].includes(r.status)?'Nur den Stichtag bestätigen':'Bestand übernehmen',r.selected))+'</details>';
  }).join('');
  return '<p>Stand '+e(date)+' · Nur gewählte Bestände werden bestätigt. Bestehende Kurse und Buchungen bleiben unverändert.</p>'+
   cards+(missing?'<p>Nicht im Bild oder nicht zugeordnet · '+missing+' unverändert</p>':'')+
   '<p>Bei Abweichungen bleiben Historie und Einstand offen. Keine Käufe, Zinsen oder Zahlungsflüsse.</p>'+
   (!review&&rows.some(r=>!r.reason)?actions(action('review','Auswahl prüfen',true)):'');
 }
 function entry(){
  if(state.updating&&!state.target)return '<div id="setupComparison" role="status">'+
   (state.update?updateRows(state.update.comparison):'')+'</div>'+manualEntry()+csvAlternative();
  const {rows,images,target}=state;
  return (state.manualOnly||state.updating?'<p>'+(target?'Bestand für '+e(target.provider)+' · '+e(target.account+target.qualifier)+'. Bereits erfasste Positionen bleiben unverändert.':
   'Erfasse den belegten Bestand ohne Käufe oder Zahlungsflüsse.')+'</p>':'<p>Erfasse Positionen von Hand oder wähle mehrere Screenshots. Die Bilder bleiben auf diesem Gerät und werden nach dem Schließen verworfen.</p>'+
   '<label class="field"><span>'+ (images.length?'Screenshot ergänzen':'Screenshots auswählen')+
   '</span><input name="images" type="file" multiple accept="image/png,image/jpeg,image/webp"></label>'+
   '<div id="setupImages">'+imageCards(images,rows)+'</div>')+
   (state.previewMounted&&target?.type==='etf'?'<div id="setupComparison" role="status">'+(state.update?updateRows(state.update.comparison):state.comparison||'')+'</div>':'')+
   input('date','Stichtag des Bestands',state.date,'type="date" max="'+localToday()+'"'+(target?.date?' readonly':''))+
   rows.map((row,i)=>row.image?editRow(row,i):'').join('')+manualEntry()+
   '<div id="setupDepotTotal">'+totalField()+'</div>'+
   (rows.some(r=>r.type==='crypto')?check('partial','Ledger · Liste ist unvollständig',state.partial):'')+
   (rows.length?actions(action('review','Bestand prüfen',true)):'')+
   csvAlternative();
 }

 function review(){
  if(state.plan.updates)return updateRows({date:state.update.comparison.date,rows:state.plan.updates},true)+
   '<p>Rückgängig über die letzte Änderung. Sicherungen benötigen FolioLab mit Datenversion 8.</p>'+
   check('approved','Ich bestätige den Stichtag und die ausgewählten Bestände.')+
   actions(action('back','Zurück')+action('depot','Auswahl übernehmen',true));
  return '<p>Stand '+e(state.date)+' · Nur der Bestand wird erfasst. Käufe und Zahlungsflüsse bleiben unverändert.</p>'+
   state.plan.groups.map(group=>'<section class="setup-box"><h3>'+e(group.name)+(state.target?' · Ergänzung':'')+' · '+value(group.total)+'</h3>'+
    (group.name==='Flatex'&&state.depotTotal?'<p>Geprüfte Depotsumme · '+e(state.depotTotal)+' EUR</p>':'')+
    group.items.map(({p,account,network,index,value:n})=>{
     const r=state.rows[index];
     return '<div class="setup-box" data-row="'+index+'"><strong>'+e(account.name+depotQualifier(state.plan.draft,account))+' · '+e(p.name)+'</strong>'+
      '<small>'+source(r)+'</small><p>'+e([p.isin,p.symbol,network].filter(Boolean).join(' · '))+'</p>'+
      '<p>'+e(p.quantityExact)+(p.kind==='cash'?' EUR':' × '+(r.price?e(p.priceExact)+' '+p.currency:'Kurs offen'))+' · '+value(n)+'</p>'+
      (r.reported?'<p>Gegenwert im Bild · '+e(reportedValue(r))+'</p>':'')+
      (r.rate?'<p>Zinssatz am Stichtag · '+e(r.rate)+' %</p>':'')+
      (r.type==='fixed'?termFields(r,state.target?.terms):'')+actions(action('edit','Position bearbeiten'))+'</div>';
    }).join('')+group.warnings.map(warning).join('')+'</section>').join('')+
   check('approved','Ich bestätige den Stichtag, die erfassten Positionen und die geprüften Hinweise.')+
   actions(action('back','Zurück'))+
   actions(action('depot','Direkt zum Depot',true)+(state.updating?'':action('sources','Weiter zu Quellen')));
 }

 function previews(){
  for(const image of state.images)if(image.canvas)find('[data-image="'+image.id+'"] [data-thumbnail]')?.append(image.canvas);
 }
 function render(focus){
  const title=state.restore?'Backup wiederherstellen':state.plan?'Bestand prüfen':state.updating?'Positionen aktualisieren':state.manualOnly?'Bestand ergänzen':'Portfolio einrichten';
  const body=state.restore?'<p>Wähle die Quelle deiner Sicherung.</p>'+actions(action('local','Lokale Datei',true)+
   action('drive','Google Drive')+action('cancel','Abbrechen')):
   (state.updating||state.plan?.updates?'':'<div class="setup-step"><strong aria-current="step">1 Bestand</strong><span>2 Quellen (optional)</span></div>')+
   (state.plan?review():entry());
  dialog.innerHTML='<div class="dialog-head"><h2 tabindex="-1" id="setupTitle">'+title+'</h2>'+
   '<button type="button" class="icon-close" '+(state.restore?'data-dialog-close aria-label="Schließen"':'data-setup="cancel" aria-label="Abbrechen"')+'>×</button></div>'+
   '<div class="setup-body">'+body+'<p tabindex="-1" class="setup-warning" role="alert"></p></div>';
  if(state.previewMounted&&state.plan&&!state.plan.updates){
   for(const el of dialog.querySelectorAll('[name=approved],[data-setup=depot],[data-setup=sources]'))el.disabled=true;
  }
  if(!state.plan&&state.manual)depotChoice(state.manual);
  previews();dialog.scrollTop=0;dialog.closest('dialog').scrollTop=0;
  if(state.reading&&find('[name=images]'))find('[name=images]').disabled=true;
  (find(focus||'#setupTitle')||find('#setupTitle')).focus();
 }
 function error(message){
  const alert=find('[role=alert]');alert.textContent=message;alert.focus();
 }
 function removeRow(index){
  const [removed]=state.rows.splice(index,1);
  if(removed===state.manual)state.manual=null;
  if(!state.rows.some(r=>r.type==='etf'))state.depotTotal='';
  if(!state.rows.some(r=>r.type==='crypto'))state.partial=false;
 }
 function add(type,values={},index=state.rows.length){
  const rows=state.rows;
  let number=1;
  while(rows.some(r=>r.account==='Festgeld '+number))number++;
  const account=state.target?.account??{fixed:'Festgeld '+number,flex:'Flexkonto',crypto:'Wallet',etf:'Depot'}[type];
  const overlap=values.image&&type!=='fixed'&&rows.some(r=>r.image&&possibleOverlap(r,values));
  const assign=values.accountChoices||overlap;
  const row={currency:'EUR',...values,type,overlap,account:assign?'':type==='fixed'?account:values.account||account};
  if(type==='fixed'&&state.target?.terms){
   row.startDate=state.target.terms.startDate||'';
   row.maturityDate=state.target.terms.maturityDate||'';
  }
  rows.splice(index,0,row);
  if(!values.image)state.manual=row;
  state.dirty=true;
  render(values.image?'[data-row="'+index+'"] input':'#setupType');
 }
 async function collect(files){
  const s=state;
  if(s.images.length+files.length>8)return error('Bis zu acht Bilder gleichzeitig auswählen.');
  for(const file of files){
   const valid=await rasterImage(file);
   if(s!==state||s.abort.signal.aborted)return;
   if(!valid){error('Bitte PNG, JPEG oder WebP bis 12 MB auswählen.');continue;}
   let bitmap;
   try{bitmap=await createImageBitmap(file);}catch{error('Bild konnte nicht geöffnet werden.');continue;}
   if(s!==state){bitmap.close();return;}
   if(bitmap.width*bitmap.height>16000000){bitmap.close();error('Bitte den Bildausschnitt verkleinern.');continue;}
   const canvas=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
   const image={id:++s.serial,canvas};
   canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Lokale Vorlage '+image.id);
   s.images.push(image);
   const refresh=()=>{
    if(s!==state||s.plan)return;
    find('#setupImages').innerHTML=imageCards(s.images,s.rows);previews();
    find('#setupDepotTotal').innerHTML=totalField();
   };
   refresh();
   try{image.result=await readScreenshot(bitmap,s.abort.signal);}
   catch{image.error='Lokale Erkennung nicht verfügbar. Werte von Hand ergänzen.';}
   finally{bitmap.close();}
   refresh();
  }
 }
 // Chromium can dispatch two native dialog cancels from a focused date field.
 // Route this key through the same discard guard exactly once.
 dialog.addEventListener('keydown',event=>{
  if(!state||state.serial||event.key!=='Escape'||event.defaultPrevented||!event.target.matches('input[type=date]'))return;
  event.preventDefault();
  if(!event.repeat)host.close();
 });
 dialog.addEventListener('input',event=>{
  const el=event.target,key=el.name;
  if(!key||key==='approved'||key==='images')return;
  if(state.update&&!state.plan&&key.startsWith('update-')){
   const row=state.update.comparison.rows[Number(key.slice(7))];
   if(row&&!row.reason)row.selected=el.checked;
   return;
  }
  const group=el.closest('[data-row]');
  if(!group&&!['date','partial','depotTotal'].includes(key))return;
  if(state.plan&&!['startDate','maturityDate'].includes(key))return;
  const target=group?state.rows[Number(group.dataset.row)]:state;
  target[key]=el.type==='checkbox'?el.checked:el.value;
  if(key==='account'&&group){
   selectedDepots.delete(target);
   if(target===state.manual)depotChoice(target);
  }
  if(key==='date')find('#setupDepotTotal').innerHTML=totalField();
  if(key==='currency')group.querySelector('[name=fx]').closest('div').hidden=!el.value||el.value==='EUR';
  if(state.plan)find('[name=approved]').checked=false;
  state.dirty=true;
 });
 dialog.addEventListener('toggle',event=>{
  if(state&&event.target===find('#setupManual'))state.manualOpen=event.target.open;
 },true);
 dialog.addEventListener('change',async event=>{
  if(event.target.id==='setupAccount'){
   if(!state.updating||state.target||state.plan||event.target!==find('#setupAccount'))return;
   const account=getModel().accounts.find(a=>a.id===event.target.value);
   const cashOnly=account?.type==='savings';
   const target=account&&manualHoldings(account,cashOnly)?.target;
   if(!target||!host.mayReplace()){event.target.value='';return;}
   // Retire the selection before handing the same step to the manual form.
   state.abort.abort();
   Object.assign(state,{target,cashOnly,date:target.date||'',manualOpen:true,previewMounted:false,update:null,pendingProposal:false});
   return add(target.type);
  }
  if(event.target.id==='setupType'){
   const {manual,rows}=state,type=event.target.value;
   if(!Object.hasOwn(setupTypes,type)||type===manual?.type)return;
   const index=manual?rows.indexOf(manual):rows.length;
   if(manual){
    if(!window.confirm('Positionsart wechseln und die Eingaben dieser Position verwerfen?')){
     event.target.value=manual.type;return;
    }
    removeRow(index);
   }
   state.manualOpen=true;
   return add(type,{},index);
  }
  if(event.target.name!=='images')return;
  const s=state,files=[...event.target.files];
  event.target.value='';
  if(mountPreview||!files.length)return;
  s.dirty=true;s.reading=true;event.target.disabled=true;
  try{await collect(files);}
  catch{if(s===state)error('Bilder konnten nicht gelesen werden.');}
  finally{if(s===state){s.reading=false;find('[name=images]').disabled=false;}}
 });
 dialog.addEventListener('click',async event=>{
  const button=event.target.closest('[data-setup]');
  if(!button||saving||!state)return;
  const key=button.dataset.setup,index=Number(button.closest('[data-row]')?.dataset.row);
  const image=state.images.find(x=>x.id===Number(button.closest('figure')?.dataset.image));
  try{
   if(key==='cancel')return host.close();
   if(key==='csv')return csvAvailable()&&host.csv(step);
   if(state.restore&&['local','drive'].includes(key)){
    if(host.close())({local:onLocal,drive:onDrive})[key]();
    return;
   }
   if(key==='another'){
    state.manual=null;
    return render('#setupType');
   }
   if(key==='remove'){
    const manual=state.rows[index]===state.manual;
    if(manual&&!window.confirm('Diese Position und ihre Eingaben entfernen?'))return;
    removeRow(index);
    return render(manual?'#setupType':'');
   }
   if(key==='drop'){
    if(image.canvas)image.canvas.width=0;
    else if(state.rows.some(r=>r.image===image.id))throw Error('Bitte zuerst die zugehörige Position entfernen.');
    state.images=state.images.filter(x=>x!==image);
    for(const row of state.rows)if(row.image===image.id){delete row.image;}
    return render();
   }
   if(key.startsWith('suggest-')){
    const result=image.result,row=result.rows[Number(key.slice(8))];
    if(mountPreview){
     if(state.revision!==getRevision()||state.baseline!==JSON.stringify(getModel()))throw Error('Datenstand geändert. Bitte erneut öffnen.');
     if(state.rows.some(r=>r.image===image.id&&r.line===row.line||r.type==='etf'&&
        (r.isin?.trim().toUpperCase()===row.isin||possibleOverlap(r,row))))
      throw Error('Mögliche Überschneidung. Bitte die vorhandene Position prüfen.');
    }
    if(result.date&&state.date&&result.date!==state.date)throw Error('Abweichender Stichtag. Nur Belege desselben Tages verwenden.');
    state.date||=result.date;
    if(row.type==='crypto')state.partial=true;
    return add(row.type,{...row,image:image.id,sourceDate:result.date});
   }
   if(key==='back'||key==='edit'){
    state.plan=null;
    if(key==='edit'&&!state.rows[index].image){
     state.manual=state.rows[index];state.manualOpen=true;
    }
    return render(key==='edit'?'[data-row="'+index+'"] input':'');
   }
   if(key==='review'){
    if(state.update){
     if(state.rows.length)throw Error('Bitte die manuelle Eingabe zuerst abschließen oder entfernen.');
     if(!state.update.current()||state.revision!==getRevision()||state.baseline!==JSON.stringify(getModel()))
      throw Error('Bildauswahl oder Datenstand geändert. Bitte erneut prüfen.');
     state.plan=prepareHoldingUpdates(getModel(),state.update.comparison);
     return render();
    }
    if(state.reading)throw Error('Die lokale Erkennung läuft noch.');
    // The two optional dates are supplied in the review itself.
    const rows=state.rows.map(row=>({...row,startDate:null,maturityDate:null}));
    const input={...state,rows};
    const prepare=state.cashOnly?prepareSavingsAddition:prepareDepotAddition;
    state.plan=state.target?prepare(getModel(),input,state.target.id):prepareHoldings(getModel(),input,state.rows.map(r=>selectedDepots.get(r)));
    return render();
   }
   if(!['depot','sources'].includes(key)||!state.plan)return;
   if(state.previewMounted&&(!state.plan.updates||key!=='depot'||!state.update?.current()))
    throw Error('Nur Vorschau. Der Bestand bleibt unverändert.');
   if(!find('[name=approved]').checked)throw Error('Bitte den geprüften Bestand ausdrücklich bestätigen.');
   const {draft,groups=[]}=state.plan;
   for(const group of groups)for(const {index,account,p} of group.items){
    const row=state.rows[index],bound=state.target?.id??selectedDepots.get(row);
    if(bound&&(account.id!==bound||p.accountId!==bound||!getModel().accounts.some(a=>
     a.id===bound&&a.providerId===p.providerId&&a.name===account.name)))
     throw Error('Depotzuordnung geändert. Bitte erneut prüfen.');
    if(row.type==='fixed'){
     try{account.cashTerms=state.target?supplementTermDates(state.target.terms,row,state.date):
      normalizeCashTerms({...account.cashTerms,startDate:row.startDate||null,maturityDate:row.maturityDate||null});}
     catch(err){throw Error(account.name+' · '+err.message);}
    }
   }
   saving=true;dialog.setAttribute('aria-busy','true');
   for(const control of dialog.querySelectorAll('button,input'))control.disabled=true;
   const undo=await commit(draft,state.baseline,state.revision,!state.serial);
   state.dirty=false;host.close({force:true});
   finish(key==='sources',undo);
  }catch(err){
   if(host.active(step)){
    if(saving)for(const control of dialog.querySelectorAll('button,input'))control.disabled=false;
    error(err.message);
   }
  }finally{saving=false;dialog.removeAttribute('aria-busy');}
 });
 // The positions wizard hands off only a real account. No inferred transfer,
 // purchase, catalog pricing or wallet data becomes a dated observation.
 function manualHoldings(account,cashOnly,{fromPositions=false}={}){
  const model=getModel();
  if(!account){
   if(hasHoldingsHistory(model)||model.accounts.length)return;
   return {hint:cashOnly?'Klarna · Flexkonto oder Festgeld':'Flatex, Ledger oder Klarna',open:()=>open(false,{manualOnly:true,fromPositions,cashOnly})};
  }
  const type=cashOnly?savingsObservationType(model,account):account.type==='securities'?'etf':null;
  if(!type)return;
  const provider=model.providers.find(p=>p.id===account.providerId);
  if(!provider)return;
  const qualifier=depotQualifier(model,account);
  const target={type,id:account.id,account:account.name,provider:provider.name,qualifier,terms:account.cashTerms,
   date:model.openingPositions.find(o=>o.setupObservation)?.asOf};
  return {target,qualifier,hint:setupTypes[type][3]+' · '+provider.name+' · '+account.name+qualifier,open:()=>open(false,{manualOnly:true,fromPositions,target,cashOnly})};
 }
 manualHoldings.syncEntry=filled=>{
  entryButton.textContent=filled?'Positionen aktualisieren':'Portfolio einrichten';
  const next=document.getElementById(filled?'dashboardReview':'dashboardRestore');
  if(entryButton.nextElementSibling!==next)next.before(entryButton);
 };
 return manualHoldings;
}
