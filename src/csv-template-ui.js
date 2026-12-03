import {CSV_FIELDS,inferMapping} from './csv-import.js';
import {csvPreviewSummary} from './csv-batch.js';
import {compareCSVTemplate,CSV_TEMPLATE_BYTES,loadCSVTemplate,makeCSVTemplate,previewCSVTemplate,validateCSVTemplates} from './csv-template.js';

const labels={date:'Datum',type:'Buchungsart',position:'Position / ISIN / Ticker',quantity:'Menge / Betrag',unitPrice:'Kurs',
 feeEUR:'Gebühren (EUR)',taxEUR:'Steuern (EUR)',fxRate:'Wechselkurs',cashPosition:'Verrechnungskonto',notes:'Notiz',externalId:'Buchungs-ID'};

export function csvTemplateUI({host,previewHost,getModel,saveTemplates,onReady,isActive,esc,options}){
 let parsed=null,active=null,manual=true,approved=null,busy=false,generation=0;
 const find=key=>host.querySelector('[data-template="'+key+'"]');
 const templates=()=>getModel().csvTemplates??[];
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const accountLabel=id=>{
  const account=getModel().accounts.find(a=>a.id===id);
  if(!account)return '';
  return [getModel().providers.find(p=>p.id===account.providerId)?.name,account.name,account.currency].filter(Boolean).join(' · ');
 };
 const accounts=()=>getModel().accounts.map(a=>[a.id,accountLabel(a.id)]);
 const select=(key,label,values,current='')=>'<label class="field"><span>'+esc(label)+'</span><select data-template="'+key+'">'+options(values,current)+'</select></label>';
 const button=(key,label)=>'<button type="button" class="btn outline" data-template="'+key+'">'+label+'</button>';
 const canInteract=()=>isActive()&&!busy;

 function refresh(){
  approved=null;onReady(0);
  const reviewApproval=find('approve');
  const saveButton=find('confirm');
  if(saveButton)saveButton.disabled=true;
  const approvalWrap=find('approval');
  if(approvalWrap)approvalWrap.hidden=true;
  previewHost.textContent='';
  if(!parsed){previewHost.textContent='CSV-Datei auswählen, um Spalten und Buchungen zu vergleichen.';return;}
  try{
   const accountId=find('account').value,cashAccountId=find('cash-account').value;
   if(active&&(accountId!==active.accountId||cashAccountId!==active.cashAccountId))
    throw Error('Das gewählte Konto weicht von der bestätigten Kontobindung ab.');
   let compared='';
   if(active){
    const comparison=compareCSVTemplate(getModel(),parsed,active);
    compared=comparison.matches?
     'Kopfzeile stimmt mit der Vorlage überein.':
     'Format geändert. Fehlende Spalten: '+(comparison.missing.join(', ')||'keine')+
      '. Neue Spalten: '+(comparison.added.join(', ')||'keine')+'. Bitte manuell zuordnen.';
    find('comparison').textContent=compared;
    if(!comparison.matches&&!manual)return;
   }
   const candidate=manual?makeCSVTemplate(getModel(),parsed,{
    name:find('name').value.trim(),accountId,cashAccountId,sourceColumn:find('source').value,
    numberFormat:find('numbers').value,mapping:Object.fromEntries(CSV_FIELDS.map(key=>[key,find(key).value]))
   },active):active;
   const model=getModel(),result=previewCSVTemplate(model,parsed,candidate,{accountId,cashAccountId});
   const summary=csvPreviewSummary(model,result);
   const names=accountLabel(accountId)+(cashAccountId?' · Verrechnung über '+accountLabel(cashAccountId):'');
   previewHost.innerHTML='<div class="csv-import-review"><h3>Buchungen und Kontobindung vergleichen</h3><p>'+
    esc(names)+' · Kontoreferenz stimmt überein.</p><p>'+result.ready+' bereit · '+result.duplicates+' bereits vorhanden · '+result.issues.length+' zu prüfen.</p>'+
    summary.impacts.map(p=>'<p class="history-sub">'+esc(p.name+': '+p.beforeExact+' → '+p.afterExact+' '+(p.kind==='cash'?p.currency:'Stück'))+'</p>').join('')+
    result.issues.slice(0,20).map(issue=>'<p>'+esc('Zeile '+issue.line+': '+issue.message)+'</p>').join('')+
    result.rows.filter(row=>row.status==='ready').slice(0,5).map(({row})=>'<p>'+esc(row.date+' · '+row.type+' · '+row.quantity)+'</p>').join('')+'</div>';
   if(result.issues.length)return;
   const stored=templates().some(t=>same(t,candidate));
   saveButton.disabled=stored;
   approvalWrap.hidden=!stored||!result.ready;
   if(stored&&reviewApproval.checked&&result.ready){
    approved={candidate,baseline:result.baseline};onReady(result.ready);
   }
   return candidate;
  }catch(error){previewHost.textContent='CSV-Vorlage: '+error.message;}
 }

 function render(){
  const columns=[['','Nicht vorhanden'],...(parsed?.headers??[]).map(h=>[h,h])];
  const mapping=active?.mapping??(parsed?inferMapping(parsed.headers):{});
  const mappingFields=CSV_FIELDS.map(key=>select(key,labels[key],columns,mapping[key]));
  const saved=templates();
  host.innerHTML='<h3>CSV-Zuordnungsvorlagen</h3>'+
   select('saved','Gespeicherte Vorlage',[['','Neue Zuordnung'],...saved.map(t=>[t.name,t.name])],saved.some(t=>same(t,active))?active.name:'')+
   '<label class="field"><span>Vorlage aus JSON laden</span><input type="file" accept=".json,application/json" data-template="load"></label>'+
   (active?(saved.some(t=>same(t,active))?button('export','Vorlage exportieren'):'')+button('discard','Vorlage verwerfen'):'')+
   '<p role="status" data-template="status"></p>'+
   (active?'<p>'+esc(active.name+' · '+accountLabel(active.accountId))+'</p>':'')+
   (parsed?'<p data-template="comparison"></p>'+
    select('account','Zielkonto',[['','Konto ausdrücklich auswählen'],...accounts()],active?.accountId)+
    select('cash-account','Verrechnungskonto für CSV-Zeilen',[['','Ohne Verrechnungskonto'],...accounts()],active?.cashAccountId)+
    (manual?'<label class="field"><span>Vorlagenname</span><input data-template="name" maxlength="80" value="'+esc(active?.name??'')+'"></label>'+
      select('source','Spalte mit stabiler Kontoreferenz',columns,active?.sourceColumn)+
      select('numbers','Zahlenformat',[['','Zahlenformat wählen'],['comma','Dezimalkomma (1.234,56)'],['point','Dezimalpunkt (1,234.56)']],active?.numberFormat)+
      '<div class="field-row">'+mappingFields.slice(0,4).join('')+'</div><details class="advanced-apis"><summary>Weitere Spalten</summary><div class="field-row">'+mappingFields.slice(4).join('')+'</div></details>':
      '<details class="advanced-apis"><summary>Zuordnung der Vorlage vergleichen</summary><ul>'+Object.entries(mapping).filter(([,h])=>h).map(([key,h])=>'<li>'+esc(labels[key]+' → '+h)+'</li>').join('')+
      '<li>'+esc('Kontoreferenz → '+active.sourceColumn)+'</li></ul></details>'+button('manual','Spalten manuell zuordnen'))+
    button('confirm','Zuordnung prüfen und Vorlage bestätigen')+
    '<label class="selection-check" data-template="approval" hidden><input type="checkbox" data-template="approve"> Kontobindung und Vorschau für diese Datei bestätigen</label>':'');
  if(parsed)refresh();else onReady(0);
 }

 async function persist(entries,confirmed){
  if(!canInteract())return;
  const token=generation,status=find('status');
  busy=true;host.inert=true;onReady(0);
  try{
   await saveTemplates(entries);
   if(token!==generation||!isActive())return;
   active=confirmed;manual=!active;render();
   find('status').textContent=active?'Vorlage lokal gespeichert.':'Vorlage verworfen.';
  }catch(error){
   if(token===generation&&isActive()){status.textContent=error.message;refresh();}
  }finally{busy=false;host.inert=false;}
 }

 host.addEventListener('change',async event=>{
  if(!canInteract())return;
  const input=event.target;
  if(input===find('saved')){
   generation++;active=templates().find(t=>t.name===input.value)??null;manual=!active;render();return;
  }
  if(input===find('load')){
   const file=input.files[0],token=++generation;
   if(!file)return;
   if(find('approve'))find('approve').checked=false;
   approved=null;onReady(0);host.inert=true;busy=true;
   try{
    if(file.size>CSV_TEMPLATE_BYTES)throw Error('Die JSON-Vorlage ist zu groß.');
    const text=await file.text();
    if(token!==generation||!isActive())return;
    const loaded=loadCSVTemplate(text,getModel());
    validateCSVTemplates(templates().filter(t=>t.name!==loaded.name).concat(loaded),getModel());
    const previous=templates().find(t=>t.name===loaded.name);
    if(previous&&(previous.accountId!==loaded.accountId||previous.cashAccountId!==loaded.cashAccountId||previous.sourceKey!==loaded.sourceKey))
     throw Error('Die geladene Vorlage weicht von der vorhandenen Kontobindung ab.');
    active=loaded;manual=false;render();
    find('status').textContent='JSON-Vorlage geladen. Mit passender CSV-Datei prüfen und bestätigen.';
   }catch(error){
    if(token===generation&&isActive()){
     active=null;manual=true;render();find('status').textContent='Vorlage gesperrt: '+error.message;
    }
   }finally{busy=false;host.inert=false;input.value='';}
   return;
  }
  if(input!==find('approve')&&find('approve'))find('approve').checked=false;
  refresh();
 });
 host.addEventListener('input',event=>{if(event.target===find('name')&&canInteract())refresh();});
 host.addEventListener('click',event=>{
  if(!canInteract())return;
  const action=event.target.closest('button')?.dataset.template;
  if(action==='manual'){manual=true;render();}
  if(action==='confirm'){
   const candidate=refresh();
   if(!candidate)return;
   const entries=templates().filter(t=>t.name!==active?.name);
   if(entries.some(t=>t.name.toLowerCase()===candidate.name.toLowerCase())){
    find('status').textContent='Dieser Vorlagenname ist bereits belegt.';return;
   }
   void persist([...entries,candidate],candidate);
  }
  if(action==='discard'){
   if(templates().some(t=>same(t,active)))void persist(templates().filter(t=>t.name!==active.name),null);
   else{active=null;manual=true;render();}
  }
  if(action==='export'&&templates().some(t=>same(t,active))){
   const href=URL.createObjectURL(new Blob([JSON.stringify(active,null,2)],{type:'application/json'}));
   const link=document.createElement('a');link.href=href;link.download='foliolab-csv-zuordnung.json';
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),500);
  }
 });

 return {
  setFile(file=null){generation++;parsed=file;approved=null;render();},
  candidate(){
   if(!canInteract()||!approved||!find('approve')?.checked)throw Error('CSV-Vorschau und Kontobindung erneut bestätigen.');
   const model=getModel();
   if(JSON.stringify(model)!==approved.baseline)throw Error('Datenstand geändert. Bitte die CSV erneut prüfen.');
   const result=previewCSVTemplate(model,parsed,approved.candidate,{accountId:find('account').value,cashAccountId:find('cash-account').value});
   if(result.issues.length||!result.ready)throw Error('CSV-Vorschau enthält keine übernehmbaren Buchungen.');
   return result;
  }
 };
}
