import {localToday} from '../cash-terms.js';
import {amounts} from './contract.js';

const labels={provider:'Anbieter',account:'Konto oder Vertrag',name:'Bezeichnung',quantity:'Menge',price:'Kurs',currency:'Währung',
 date:'Stichtag',isin:'ISIN',network:'Netzwerk',symbol:'Token oder Kürzel',rate:'Zins in % (optional)',
 startDate:'Anlagebeginn (optional)',maturityDate:'Fälligkeit (optional)',reported:'Gegenwert',reportedCurrency:'Währung Gegenwert'};
function add(parent,tag,text){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 parent.append(node);
 return node;
}
function button(parent,text,run){
 const node=add(parent,'button',text);
 node.type='button';
 node.onclick=run;
 return node;
}
function field(parent,key,value){
 const label=add(parent,'label',labels[key]);
 const isDate=['date','startDate','maturityDate'].includes(key);
 const input=add(label,isDate?'input':'textarea');
 input.name=key;
 input.autocomplete='off';
 if(isDate)input.type='date';
 else input.rows=2;
 if(key==='date')input.max=localToday();
 if(amounts.includes(key))input.inputMode='decimal';
 input.value=value||'';
 return input;
}

// Render evidence from the controller. Only the host decides which rows can be saved.
export function showEvidence(panel,view,session,existing,accountsFor){
 const groups=new Map(),evidence=[...view.items,...view.totals];
 const key=name=>name?.trim().toLowerCase();
 for(const item of evidence){
  const name=key(item.row.provider);
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(item);
 }
 if(evidence.some(i=>!i.original.date)){
  const label=add(panel,'label','Gemeinsamer Stichtag für fehlende Datumsangaben');
  const date=add(label,'input');
  date.type='date';
  date.max=localToday();
  date.value=view.date||'';
  const error=add(panel,'p');
  error.role='alert';
  button(panel,'Stichtag prüfen',()=>{
   if(!date.isConnected)return;
   try{session.setDate(date.value);}
   catch{
    date.setAttribute('aria-invalid','true');
    error.textContent='Datum nicht übernommen. Bitte einen gültigen Stichtag bis heute wählen.'+
     (view.date?' Für die Prüfung gilt weiterhin '+view.date+'.':'');
   }
  });
 }
 for(const [provider,items] of groups){
  const section=add(panel,'section');
  const count=items.filter(i=>i.row.type!=='total'&&i.status!=='duplicate').length;
  add(section,'h3',(items[0].row.provider||'Anbieter offen')+' · '+count+(count===1?' Position':' Positionen'));
  for(const sum of view.sums.filter(s=>key(s.provider)===provider))
   add(section,'p','Bewertete Bildzeilen · '+sum.count+' von '+count+' · '+sum.value+' '+sum.currency+' · '+sum.date);
  for(const item of items){
   if(item.row.type==='total')add(section,'p','Kontrollsumme · '+(item.calculated??'offen')+' / '+
    (item.row.reported?.exact??'offen')+' '+(item.row.reportedCurrency||'')+' '+item.issues.join(' · '));
   else if(!existing||!view.date){
    if(item.status==='duplicate')add(section,'p','Überschneidung · nur einmal gezählt.');
    if(item.issues.length)add(section,'p',item.issues.join(' '));
   }
   details(section,item,session,existing,existing?accountsFor(item):null);
  }
 }
 if(view.items.length&&!view.date)add(panel,'p','Bitte für die Bildzeilen einen gemeinsamen Stichtag klären.');
 if(!existing)for(const warning of view.warnings)add(panel,'p',warning);
}

function details(parent,item,session,existing,accounts){
 const {row:r,original:o}=item;
 const line=add(parent,'details');
 add(line,'summary','Bild '+item.image+' · '+(r.provider||'Anbieter offen')+' · '+(r.account||'Konto offen')+' · '+(r.name||r.symbol||'Zuordnung prüfen'));
 add(line,'p','Fundstelle (‰) '+r.box.join(' / ')+' · '+(r.date||'Datum offen')+' · '+(r.isin||[r.symbol,r.network].filter(Boolean).join(' · ')));
 add(line,'p','Bildwerte · '+amounts.filter(k=>o[k]).map(k=>labels[k]+' '+o[k].raw+
  (o[k].state==='rounded'?' (gerundet)':o[k].state==='unclear'?' (unklar)':'')).join(' · '));
 for(const message of item.notes)add(line,'p',message);
 if(r.uncertain.length)add(line,'p','Bitte klären · '+r.uncertain.map(k=>labels[k]||'Anlageart').join(', '));
 if(!r.type || item.status==='duplicate')return;
 const keys=existing?['date']:['provider','account','date'];
 // Local source choices are never supplied by the service. A known source
 // cannot be reassigned to a different account by editing its label.
 if(existing && accounts){
  const label=add(line,'label','Lokales Konto oder Vertrag');
  const select=add(label,'select');
  select.add(new Option('Bitte wählen',''));
  const choices=new Map();
  for(const {account,caption} of accounts){
   const option=new Option(caption,String(choices.size+1));
   choices.set(option,account);
   select.add(option);
   option.selected=account.id===item.localAccountId;
  }
  select.disabled=Boolean(item.localAccountId)||!accounts.length;
  select.onchange=()=>{
   const account=choices.get(select.selectedOptions[0]);
   if(select.isConnected && account)session.bindAccount(item.id,account);
  };
 }
 if(r.type!=='total')keys.push('quantity','currency');
 if(r.type==='etf'||r.type==='crypto')keys.push('name',r.type==='etf'?'isin':'network','symbol','price');
 if(r.type==='fixed'||r.type==='flex')keys.push('rate');
 if(r.type==='fixed')keys.push('startDate','maturityDate');
 if(r.reported)keys.push('reported','reportedCurrency');
 const inputs=keys.filter(k=>!existing||!r[k]||!['isin','symbol','network','name'].includes(k)).map(k=>{
  const value=amounts.includes(k)?r[k]?.exact:r[k];
  const input=field(line,k,value);
  if(r.uncertain.includes(k)||r[k]?.state==='rounded')input.setAttribute('aria-invalid','true');
  return input;
 });
 const touched=new Set();
 for(const input of inputs)input.oninput=()=>touched.add(input);
 const message=add(line,'p');
 message.role='alert';
 button(line,'Korrektur prüfen',()=>{
  if(!line.isConnected)return;
  try{session.correct(item.id,Object.fromEntries([...touched].map(i=>[i.name,i.value])));}
  catch{message.textContent='Bitte Eingaben und Dezimalstellen prüfen.';}
 });
}
