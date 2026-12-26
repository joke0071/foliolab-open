import {depotQualifier} from './setup-holdings.js';
import {openingOverlapText} from './transactions.js';
import {krakenOrderDocument} from './kraken-trades.js';
import {escapeHTML as esc} from './model.js';
import {canReviewSharedImport,reviewFundedSpot,previewInitialDeposits,approveInitialDeposits,sharedImportSources,previewSharedImport,confirmSharedImport,draftSharedImportIdentity} from './shared-import.js';
import {createKrakenImportUI} from './kraken-import-ui.js';
import {createBitpandaImportUI} from './bitpanda-import-ui.js';
import {createSharedFlatexUI} from './shared-flatex-ui.js';
import {CSV_PROFILE_NAMES} from './csv-intake.js';
import {exact,units} from './decimal.js';
import {FX_UNKNOWN} from './fx-state.js';
import {loadSecurityDirectories} from './security-catalog.js';

function bitpandaHeldRows(file){
 const reasons=new Map();
 for(const finding of file.findings){
  const text=finding.code==='optional-reference-currency-missing'?'Optionale Referenzwährung bei Marktpreis 0 fehlt. Kein Kursbeleg.':
   finding.code==='positive-fee-currency-missing'?'Positive Gebühr von '+finding.amountExact+' ohne belegte Währung oder belegtes Asset.':null;
  if(!text)continue;
  const list=reasons.get(finding.line)??[];
  list.push(text+' '+finding.currencyField+' (Spalte '+finding.currencyColumn+').');
  reasons.set(finding.line,list);
 }
 if(!file.findings.some(f=>/Betragswährung/.test(f.message))||!reasons.size)return '';
 return '<details><summary>Quellzeilen der gesperrten Datei</summary><ol>'+file.sourceRows.map(({line})=>
  '<li>'+esc('Zeile '+line+' · '+(reasons.get(line)?.join(' ')??'Durch die Dateisperre zurückgehalten.'))+'</li>').join('')+'</ol></details>';
}

export function csvIntakeMarkup(documents){
 return '<ul>'+documents.map(f=>{
  const name=CSV_PROFILE_NAMES[f.kind]+(f.kind==='flatex'&&f.document?' · '+(f.document.type==='depot'?'Depot':'Konto'):'');
  const extra=new Map();
  for(const issue of f.findings.slice(8)){
   if(!extra.has(issue.message))extra.set(issue.message,{count:0,lines:[]});
   const bucket=extra.get(issue.message);bucket.count++;
   if(issue.line&&bucket.lines.length<3)bucket.lines.push(issue.line);
  }
  const findings=f.findings.slice(0,8).map(issue=>'<li>'+esc((issue.line?'Zeile '+issue.line+' · ':'')+issue.message)+'</li>').join('');
  const remaining=[...extra].map(([message,{count,lines}])=>'<li>'+esc(count+' × '+message+
   (lines.length?' · Beispielzeilen '+lines.join(', '):''))+'</li>').join('');
  return '<li data-csv-profile="'+f.kind+'" data-csv-rows="'+(f.rows??'')+'">'+esc(f.name+' · '+name+(f.failed?' · Formatprüfung fehlgeschlagen':' · '+f.rows+' Quellzeilen'))+
   (findings?'<details '+(f.failed?'open':'')+'><summary>'+f.findings.length+' Formatbefunde</summary><ul>'+findings+'</ul>'+(remaining?'<p>Weitere Formatbefunde nach Ursache</p><ul>'+remaining+'</ul>':'')+'</details>':'')+
   (f.kind==='bitpanda'?bitpandaHeldRows(f):'')+'</li>';
 }).join('')+'</ul>';
}
export function bookingFileSelectionMarkup(reports){
 return '<ul class="booking-import-packages" aria-label="CSV-Dateipakete">'+reports.map(report=>{
  const title=report.provider+(report.accounts?.length?' · '+report.accounts.join(', '):'');
  const dates=report.from?(report.to===report.from?report.from:report.from+' bis '+report.to):'Zeitraum offen';
  const content=report.linked!==undefined?report.linked+' neu verknüpfte Transfers':report.blocked?'Ausgelassen · '+report.blocked:
   dates+' · '+report.bookings+' neue Buchung'+(report.bookings===1?'':'en')+' · '+report.positions+' neue Position'+(report.positions===1?'':'en')+
   ' · '+report.duplicates+' Duplikat'+(report.duplicates===1?'':'e')+
   (report.evidenceUpdates?' · '+report.evidenceUpdates+' Beleg'+(report.evidenceUpdates===1?'':'e')+' ergänzen':'');
  return '<li><strong>'+esc(title)+'</strong><span>'+esc(report.files.join(', '))+'</span><span>'+esc(content)+'</span>'+
   (report.excluded?.length?'<details><summary>'+report.excluded.length+' offene Gruppen</summary><ul>'+[...new Set(report.excluded)].map(message=>'<li>'+esc(message)+'</li>').join('')+'</ul></details>':'')+'</li>';
 }).join('')+'</ul>';
}
const changeKey=finding=>JSON.stringify([finding.files,finding.line,finding.id,finding.reason]);
const changedEvidence=reason=>/Altbeleg|Beleg wurde geändert|ist geändert|Gruppe ist unvollständig, geändert|geänderte Originalfelder|widersprüchliche Belege/i.test(reason);

function bitpandaOperationMarkup(reports){
 const report=reports.find(report=>report.operations);
 if(!report)return '';
 const {automatic,existing,openingIncluded,neutral,open,confirmedFiatCredit}=report.operations;
 return '<details><summary>Bitpanda-Vorgänge</summary><ul>'+
  [automatic+' automatisch zugeordnet',...(confirmedFiatCredit?[confirmedFiatCredit+' per Beleg bestätigt']:[]),existing+' bereits vorhanden',openingIncluded+' im Eröffnungsbestand enthalten',
   neutral+' ohne Bestandswirkung',open+' offene Quellvorgänge'].map(text=>'<li>'+esc(text)+'</li>').join('')+
  '</ul></details>';
}

function krakenGroupMarkup(groups){
 if(!groups.length)return '';
 const location=({file,line})=>file+' · Zeile '+line;
 const labels=new Map(groups.map(group=>[group.id,location(group.members[0].occurrences[0])]));
 const status={ready:'Buchbar',existing:'Bereits vorhanden',blocked:'Zurückgehalten',held:'Offene Zuordnung','opening-included':'Im Eröffnungsbestand enthalten',documented:'Nur im Quellenplan'};
 const lists=(title,items)=>items.length?'<p>'+esc(title)+'</p><ul>'+items.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul>':'';
 return '<details><summary>Kraken-Buchungsgruppen und Quellsalden</summary><ul>'+groups.map(group=>'<li><details data-import-group><summary>'+
  esc([status[group.status]??'Zurückgehalten',group.time,labels.get(group.id)].filter(Boolean).join(' · '))+'</summary>'+
  lists('Gruppenmitglieder',group.members.map(member=>[
   member.occurrences.map(location).join(' / '),[member.role,member.subtype].filter(Boolean).join(' / '),member.asset,member.wallet,member.subclass,
   member.exclusion==='fee-credit'?'Interner Gebührencredit · nur als Quelle dokumentiert':member.exclusion==='autoallocation'?'Spot-/Earn-Bein · nur als Quelle dokumentiert':null,
   member.amountExact!==null?'Bewegung '+member.amountExact:null,
   member.feeExact!==null?'Gebühr '+member.feeExact+(member.feeAsset?' '+member.feeAsset:''):null,
   member.balanceExact!==null?'Quellsaldo '+member.balanceExact:null,
   ...member.issues,
  ].filter(Boolean).join(' · ')))+
  lists('Vorgänger im Quellbereich',group.predecessors.map(link=>{
   const member=group.members.find(row=>row.streamId===link.streamId);
   return [labels.get(link.id),member?.asset,member?.wallet,link.linked?'Exakter Saldoanschluss':'Saldoanschluss offen'].filter(Boolean).join(' · ');
  }))+
  (group.primary?'<p data-import-primary>'+esc('Primärursache · '+group.primary.reason)+'</p>':'')+
  lists('Folgebefund zu',group.dependentOn.map(id=>labels.get(id)))+
  lists('Dokumentierter Mengenanker',group.anchors.map(anchor=>{
   const member=group.members.find(row=>row.streamId===anchor.streamId);
   return [anchor.balanceExact+' '+member.asset,member.wallet,anchor.time].join(' · ');
  }))+
  (group.anchors.length?'<p>Lotursprung offen. Kostenbasis offen. EUR-Bewertung offen.</p>':'')+'</details></li>').join('')+'</ul></details>';
}

// Presentation only. Keep every finding, but count a blocked chain once when
// its provider identifies the cause. Equal amounts, messages or dates never
// establish that two independent source groups belong together.
function reviewBreakdown(plan,documents,groups,dismissed,documentary){
 const providers=new Map(),affected=new Map(),buckets=new Map();
 function provider(name){
  if(!providers.has(name))providers.set(name,{provider:name,groups:0,findings:0,followups:0,info:0,formats:0,duplicates:0,causes:[]});
  return providers.get(name);
 }
 const owners=new Map();
 for(const report of plan.reports){
  const entry=provider(report.provider);
  entry.duplicates+=(report.duplicates??0)+(report.repeated??0);
  for(const file of report.files)owners.set(file,owners.has(file)&&owners.get(file)!==entry?null:entry);
 }
 for(const file of documents){
  const name=['bittr','ledger'].includes(file.kind)?'Bittr / Ledger Live':CSV_PROFILE_NAMES[file.kind];
  (owners.get(file.name)??provider(name??'CSV')).formats+=file.findings?.length??0;
 }
 function add(entry,key,issue,followup=false){
  entry.findings++;
  if(followup)entry.followups++;
  const id=JSON.stringify([entry.provider,key]);
  if(!affected.has(id))affected.set(id,{entry,issues:[]});
  const item=affected.get(id);
  item.issues.push(issue);
  if(!followup&&!item.primary)item.primary=issue;
 }
 for(const [index,f] of plan.findings.entries()){
  const entry=owners.get(f.files[0])??provider('CSV');
  if(documentary(f)||dismissed(f)){entry.info++;continue;}
  const group=entry.provider==='Kraken'?groups.get(f.id):null;
  // A Bitpanda leg can have its own proof issue even when an earlier
  // movement is also blocked. Bundle only purely downstream findings.
  const downstream=f.dependsOn&&(!f.code||f.code==='upstream-movement');
  const parents=group&&!group.primary?group.dependentOn:downstream?[f.dependsOn]:[];
  // A shared dependency on several causes is one linked set, never one
  // additional finding per predecessor. Keep all its references available.
  const key=parents.length>1?['linked',[...parents].sort()]:
   parents.length?['source',parents[0]]:f.reviewGroup?['group',f.reviewGroup]:
    f.id?['source',f.id]:['finding',index];
  add(entry,key,f,parents.length>0);
 }
 for(const [i,choice] of plan.decisions.entries())add(provider(CSV_PROFILE_NAMES[choice.provider]??'CSV'),['account',i],{reason:'Konto zuordnen'});
 for(const [i,proposal] of plan.transferProposals.entries())add(provider('Interne Transfers'),['pair',i],proposal);
 for(const {entry,primary,issues} of affected.values()){
  entry.groups++;
  const reason=(primary??issues[0]).reason;
  const key=JSON.stringify([entry.provider,reason]);
  if(!buckets.has(key)){
   const bucket={reason,groups:0,findings:0,examples:[]};
   buckets.set(key,bucket);entry.causes.push(bucket);
  }
  const bucket=buckets.get(key);
  bucket.groups++;bucket.findings+=issues.length;
  const source=primary??issues[0];
  if(source.line&&bucket.examples.length<3)bucket.examples.push(source.files.join(', ')+' · Zeile '+source.line);
 }
 const rows=[...providers.values()];
 const sum=field=>rows.reduce((total,row)=>total+row[field],0);
 return {groups:affected.size,findings:sum('findings'),info:sum('info'),formats:sum('formats'),duplicates:sum('duplicates'),providers:rows};
}

const reviewCount=(n,one,many)=>n+' '+(n===1?one:many);
function reviewMarkup(review){
 const counts=(g,n)=>reviewCount(g,'Prüfgruppe','Prüfgruppen')+' · '+reviewCount(n,'Einzelbefund','Einzelbefunde');
 return '<section data-review-breakdown><h4>Prüfbedarf nach Anbieter</h4>'+
  '<p class="small-help">Zusammengehörige Belege und ihre Folgefälle zählen als eine Prüfgruppe. Formatbefunde beschreiben die Quelldatei und werden nicht hinzugezählt.</p>'+
  review.providers.filter(p=>p.findings||p.info||p.formats||p.duplicates).map(p=>
   '<details data-review-provider="'+esc(p.provider)+'" data-groups="'+p.groups+'" data-findings="'+p.findings+'" data-followups="'+p.followups+
   '" data-info="'+p.info+'" data-formats="'+p.formats+'" data-duplicates="'+p.duplicates+'"><summary>'+esc(p.provider+' · '+counts(p.groups,p.findings))+'</summary>'+
   (p.followups?'<p>'+esc(reviewCount(p.followups,'Folgebefund','Folgebefunde')+' bereits enthalten. Zuerst die Vorgänger prüfen.')+'</p>':'')+
   (p.causes.length?'<ul>'+p.causes.map(c=>'<li>'+esc(counts(c.groups,c.findings)+' · '+c.reason)+(c.examples.length?'<span>'+esc('Beispiele · '+c.examples.join(' / '))+'</span>':'')+'</li>').join('')+'</ul>':'')+
   '<p>'+esc(p.duplicates+' bereits vorhanden · '+reviewCount(p.info,'Hinweis ohne Buchung','Hinweise ohne Buchung')+' · '+reviewCount(p.formats,'Formatbefund','Formatbefunde'))+'</p></details>').join('')+'</section>';
}

export function nativeImportPreview(model,plan,documents,{retained,transfers,fiatCredits={}}){
 const {draft}=plan;
 const before=new Map(model.positions.map(p=>[p.id,p]));
 const positions=new Map(draft.positions.map(p=>[p.id,p]));
 const knownAccounts=new Map(model.accounts.map(a=>[a.id,a]));
 const accounts=new Map(draft.accounts.map(a=>[a.id,a]));
 const providers=new Map(draft.providers.map(p=>[p.id,p.name]));
 const accountLabel=a=>[providers.get(a?.providerId)??model.providers.find(p=>p.id===a?.providerId)?.name,a?.name].filter(Boolean).join(' · ');
 // Candidates carry only display fields and ID. Use the wizard's original depot order even after a choice.
 const targetLabel=(a,choices=model.accounts)=>{
  const label=accountLabel(a),depot=knownAccounts.get(a?.id);
  if(depot?.type!=='securities')return label;
  const duplicate=choices.some(b=>b.id!==a.id&&knownAccounts.get(b.id)?.type==='securities'&&accountLabel(b)===label);
  return duplicate?label+depotQualifier(model,depot):label;
 };
 const idLabel=(id,lookup,owners)=>{
  const b=lookup.get(id),p=positions.get(b?.positionId);
  return b?[accountLabel(owners.get(b.accountId)),b.date,b.quantityExact,p?.symbol??b.positionName,id].filter(Boolean).join(' · '):id;
 };
 const owners=new Map([...(plan.transferAccounts??[]),...draft.accounts].map(a=>[a.id,a]));
 const lookup=new Map([...draft.bookings,...(plan.transferBookings??[])].map(b=>[b.id,b]));
 const dismissed=finding=>retained.has(changeKey(finding))&&changedEvidence(finding.reason);
 const documentary=f=>f.ignored||f.reason===openingOverlapText['opening-included']||f.reason==='Stückneutrale Depotumbuchung.'||f.reason==='Ledger Live: Operation ohne belegte Bestandswirkung.';
 const informational=plan.findings.filter(documentary);
 const groups=new Map((plan.bookingGroups??[]).map(group=>[group.id,group]));
 const review=reviewBreakdown(plan,documents,groups,dismissed,documentary);
 const {findings:open,duplicates}=review;
 const groupCount=reviewCount(review.groups,'offene Prüfgruppe','offene Prüfgruppen');
 const impacts=new Map();
 for(const p of draft.positions){
  const previous=before.get(p.id)?.quantityExact??'0';
  if(previous===p.quantityExact)continue;
  const asset=p.kind==='cash'?p.currency:p.kind==='crypto'?p.symbol:(p.isin||p.symbol||p.name)+' (Stück)';
  const book=impacts.get(p.accountId)??new Map();
  book.set(asset,(book.get(asset)??0n)+units(p.quantityExact)-units(previous));
  impacts.set(p.accountId,book);
 }
 const journalBookings=new Map(draft.bookings.map(b=>[b.journalEntryId,b]));
 const priorEntries=new Map(model.journalEntries.map(entry=>[entry.id,entry]));
 const amended=draft.journalEntries.filter(entry=>{
  const prior=priorEntries.get(entry.id);
  return prior&&(entry.transferGroupId&&entry.transferGroupId!==prior.transferGroupId||
   entry.evidenceIds?.some(id=>!prior.evidenceIds?.includes(id)));
 });
 const nativeEvidence=plan.reports.filter(report=>report.evidenceUpdates&&report.provider!=='Flatex AT')
  .reduce((sum,report)=>sum+report.evidenceUpdates,0);
 const evidence=Math.max(amended.length+nativeEvidence,plan.evidenceUpdates);
 const unknown=draft.journalEntries.filter(entry=>!priorEntries.has(entry.id)&&
  entry.postings.some(post=>post.amountBookEURExact===FX_UNKNOWN));
 const mixedAllocations=new Map();
 for(const entry of draft.journalEntries)if(entry.krakenMixedAllocation&&!priorEntries.has(entry.id)){
  const {group,fromWallet}=entry.krakenMixedAllocation;
  const allocation=mixedAllocations.get(group)??{fromWallet,amounts:[]};
  const out=entry.postings[0],p=positions.get(out.positionId);
  allocation.amounts.push(exact(-units(out.quantityDeltaExact))+' '+(p.kind==='cash'?p.currency:p.symbol));
  mixedAllocations.set(group,allocation);
 }
 const conversions=draft.journalEntries.filter(entry=>entry.krakenFiatExchange&&!priorEntries.has(entry.id));
 const newAccounts=[...accounts.values()].filter(a=>!knownAccounts.has(a.id));
 const findingCount=reviewCount(open,'offener Einzelbefund','offene Einzelbefunde');
 const summary=[
  plan.count+' neue Buchung'+(plan.count===1?'':'en'),
  evidence+(evidence===1?' ergänzter Gegenbeleg':' ergänzte Gegenbelege'),
  plan.linkedTransfers+(plan.linkedTransfers===1?' verknüpfter Transfer':' verknüpfte Transfers'),
  groupCount,findingCount,
 ];
 const filesByBooking=id=>{
  const source=lookup.get(id)?.importSource?.sourceId;
  const sources={'ledger-live-csv-v1':'ledger','bittr-csv-v1':'bittr','kraken-uh03-v1':'kraken','bitpanda-uh03-v1':'bitpanda'};
  return documents.filter(file=>file.kind===sources[source]).map(file=>file.name);
 };
 const creditFields=({id,fiatCredit:offer})=>{
  if(!offer)return '';
  const choice=fiatCredits[id]??{};
  const field=(key,label,inputMode)=>'<label class="field"><span>'+label+'</span><input type="text"'+
   (inputMode?' inputmode="decimal"':'')+' data-credit-field="'+key+'" maxlength="300" autocomplete="off" value="'+esc(choice[key]??'')+'"></label>';
  return '<fieldset data-bitpanda-credit="'+esc(id)+'" data-credit-source="'+esc(offer.source)+'" data-credit-wallet="'+esc(offer.positionId)+'">'+
   '<legend>Bitpanda-Beleg · '+esc(offer.account)+' · EUR</legend><p>Werte aus dem separaten Bitpanda-Beleg eingeben.</p>'+
   field('reference','Transaktionsreferenz')+field('gross','Brutto in EUR',true)+field('fee','Gebühr in EUR',true)+field('net','Netto in EUR',true)+
   '<label class="selection-check"><input type="checkbox" data-credit-field="external"'+(choice.external?' checked':'')+'> Externe Einzahlung auf dieses EUR-Wallet bestätigt</label>'+
   '<button type="button" class="btn outline" data-check-bitpanda-credit>Beleg prüfen</button></fieldset>';
 };
 const groupIds=new Set(plan.bookingGroups?.map(group=>group.id));
 const causes=new Map(),individual=[];
 const advice={
  chronology:'Reihenfolge anhand der Ausführungen und Salden prüfen.',
  'ambiguous-order':'Ausführungsreihenfolge mit dem Handelsbeleg abgleichen.',
  'balance-gap':'Frühere Kontobewegungen und Anfangsbestand prüfen.',
  'source-group':'Vollständige Gegenbelege der Referenz prüfen.',
  'booking-guard':'Buchungsbedingungen der einzelnen Gruppen prüfen.',
  'dependent-group':'Zuerst die offenen Vorgänger im selben Quellbereich klären.',
 };
 for(const finding of plan.findings){
  if(documentary(finding))continue;
  if(plan.findings.length<20||finding.bankKey||finding.fiatCredit||changedEvidence(finding.reason)){
   individual.push(finding);continue;
  }
  const group=groups.get(finding.id);
  const code=group?.primary?.code??(group?.dependentOn.length?'dependent-group':null);
  const provider=plan.reports.find(report=>report.files.some(file=>finding.files.includes(file)))?.provider;
  const label=group&&advice[code]?'Kraken · '+advice[code]:[provider,finding.reason].filter(Boolean).join(' · ');
  const list=causes.get(label)??[];
  list.push(finding);causes.set(label,list);
 }
 const rows=[
  ...plan.decisions.map(decision=>{
   const label=CSV_PROFILE_NAMES[decision.provider]+' · '+({depot:'Depot',fiat:'Verrechnungskonto',spot:'Spotkonto',earn:'Earn-Konto',watch:'Wallet'})[decision.role]+
    (decision.role==='fiat'&&decision.currency?' '+decision.currency:'');
   return '<details data-import-case><summary>'+esc(label+' zuordnen')+'</summary><p>'+esc(decision.files.join(', '))+'</p>'+
    (decision.accounts.length?'<label class="field"><span>'+esc(label)+'</span><select data-import-account="'+esc(decision.key)+'"><option value="">Offenlassen</option>'+
     decision.accounts.map(a=>'<option value="'+esc(a.id)+'">'+esc(targetLabel(a,decision.accounts))+'</option>').join('')+'</select></label>':'<p>Kontokennung nicht eindeutig.</p>')+'</details>';
  }),
  ...plan.transferProposals.map(proposal=>{
   const outgoing=proposal.outgoingIds[0],fileNames=[...new Set([...proposal.outgoingIds,...proposal.incomingIds].flatMap(filesByBooking))];
   return '<details data-import-case><summary>'+esc(proposal.reason)+'</summary><p>'+esc(fileNames.join(', '))+'</p><p>'+esc(proposal.outgoingIds.map(id=>idLabel(id,lookup,owners)).join(' / '))+'</p>'+
    (proposal.candidateIds.length?'<label class="field"><span>Transfer-Gegenbuchung wählen</span><select data-import-transfer="'+esc(outgoing)+'"><option value="">Offenlassen</option>'+
     proposal.candidateIds.map(id=>'<option value="'+esc(id)+'"'+(transfers[outgoing]===id?' selected':'')+'>'+esc(idLabel(id,lookup,owners))+'</option>').join('')+'</select></label>':
     '<ul>'+proposal.incomingIds.map(id=>'<li>'+esc(idLabel(id,lookup,owners))+'</li>').join('')+'</ul>')+'</details>';
  }),
  ...[...causes].map(([label,list])=>'<details data-import-case><summary>'+esc(list.length+' × '+label)+'</summary><ul>'+
   list.map(f=>'<li>'+esc([f.files.join(', '),f.line?'Zeile '+f.line:null,f.reason].filter(Boolean).join(' · '))+'</li>').join('')+'</ul></details>'),
  ...individual.map(finding=>'<details data-import-case'+(finding.fiatCredit&&fiatCredits[finding.id]?' open':'')+'><summary>'+esc(dismissed(finding)?'Gespeicherter Beleg bleibt erhalten':finding.reason)+'</summary><p>'+
   esc([...finding.files,finding.line?'Zeile '+finding.line:null,finding.fiatCredit||groupIds.has(finding.id)?null:finding.id].filter(Boolean).join(' · '))+'</p>'+
   creditFields(finding)+
   (finding.bankKey?'<label class="field"><span>Gutschrift zuordnen</span><select data-bank-credit="'+esc(finding.bankKey)+'"><option value="">Offenlassen</option>'+
    finding.bankOptions.map(b=>'<option value="'+esc(b.id)+'">'+esc(b.date+' · '+b.from+' · '+b.quantity+' EUR')+'</option>').join('')+
    '<option value="separate">Eigenständige Gutschrift buchen</option></select></label>':'')+
   (changedEvidence(finding.reason)?'<button type="button" class="btn outline" data-import-retain="'+esc(changeKey(finding))+'" aria-pressed="'+dismissed(finding)+'">Gespeicherten Beleg behalten</button>':'')+'</details>'),
 ];
 const profiles=[...new Set(documents.filter(d=>!d.failed&&['flatex','ledger','bittr','kraken','bitpanda'].includes(d.kind)).map(d=>CSV_PROFILE_NAMES[d.kind]))];
 const blocked=plan.reports.find(r=>r.blocked)?.blocked;
 const firstIssue=plan.findings.find(f=>!documentary(f)&&!dismissed(f));
 const noChanges=blocked??firstIssue?.reason??plan.transferProposals[0]?.reason??(open?'Zielkonto nicht eindeutig. Kontozuordnung in den Details prüfen.':
  informational.some(f=>f.reason===openingOverlapText['opening-included'])?openingOverlapText['opening-included']+'. Keine neuen Buchungen.':
   'Keine neuen Buchungen oder Belege. Nichts gespeichert.');
 const status=[profiles.length?'Format erkannt · '+profiles.join(', '):'Format prüfen',
  plan.count+(plan.count===1?' Buchung neu':' Buchungen neu'),duplicates+' bereits vorhanden',groupCount,findingCount];
 if(evidence)status.push(summary[1]);
 if(plan.linkedTransfers)status.push(summary[2]);
 const profileChoices=documents.map((file,index)=>file.profiles?
  '<label class="field"><span>'+esc(file.name)+' · Format wählen</span><select data-csv-profile-choice="'+index+'"><option value="">Nicht eindeutig</option>'+
   file.profiles.map(kind=>'<option value="'+kind+'">'+esc(CSV_PROFILE_NAMES[kind])+'</option>').join('')+'</select></label>':'').join('');
 const impactRows=[...impacts].map(([id,assets])=>[id,[...assets].filter(([,delta])=>delta!==0n)]).filter(([,assets])=>assets.length);
 const coverage=plan.reports.flatMap(r=>r.audit?.totals??[]);
 const gaps=plan.reports.flatMap(r=>r.inventoryGaps??[]);
 const statement=plan.reports.find(r=>r.statementOffer)?.statementOffer;
 const opening=statement?'<details data-depot-statement="'+esc(statement.scope)+'"'+(statement.marks.length?' open':'')+'><summary>Flatex · Depotauszug zum Stichtag'+
  (statement.marks.length?' bestätigt':' ergänzen')+'</summary>'+
  (statement.marks.length?'<ul>'+statement.marks.map(m=>'<li>'+esc(m.date+' · '+m.isin+' · '+m.quantity+' Stück zu '+m.price+' EUR')+'</li>').join('')+
   '</ul><p>Nur spätere Depotbewegungen ändern den Bestand. Geldkonto und Anschaffungskosten werden separat geprüft.</p>'+
   statement.rebookings.map(r=>'<label class="field"><input type="checkbox" data-confirm-rebooking="'+esc(r.id)+'"'+(r.confirmed?' checked':'')+'>'+
    esc(r.isin+' · Thesaurierung vom '+r.date+'. Ich bestätige die im Export fehlende technische Wiedereinbuchung von '+r.missing+
     ' Stück und den vollständigen Verkauf von '+r.saleQuantity+' Stück am '+r.saleDate+'. Restbestand 0. Der Einstand bleibt offen.')+'</label>').join(''):
   '<p>Optional für ein neues Depot. Nur einen vollständigen Auszug für dasselbe Depot verwenden. Frühere Depotbewegungen bis einschließlich Stichtag sind darin enthalten. Das Verrechnungskonto bleibt getrennt.</p>'+
   '<label class="field"><span>Stichtag des Depotauszugs (Tagesende)</span><input type="date" data-statement-date></label>'+
   '<label class="field"><span>Je Zeile ISIN, Stück und Bewertungskurs in EUR mit Semikolon trennen. Ohne Tausendertrennzeichen.</span>'+
   '<textarea data-statement-rows rows="4" maxlength="100000" autocomplete="off" spellcheck="false"></textarea></label>'+
   '<label><input type="checkbox" data-statement-confirm> Ich bestätige den vollständigen Auszug dieses Depots und die EUR-Kurse. Fehlende ISINs hatten am Stichtag keinen Bestand.</label>'+
   '<p role="alert"></p><button type="button" class="btn outline" data-check-statement>Auszug prüfen</button>')+
  '<button type="button" class="btn outline" data-remove-statement>Ohne Auszug fortfahren</button></details>':'';
 const cashReview=plan.reports.filter(r=>r.cashReview?.length).map(r=>{
  const currencies=[...new Set(r.cashReview.map(([id])=>positions.get(id)?.currency).filter(Boolean))].sort();
  return r.provider+' · '+(currencies.length?currencies.join('/')+'-':'')+'Kontostand offen';
 });
 const tally=g=>g.ready+' zur Übernahme · '+g.existing+' bereits vorhanden · '+g.open+' offen'+(g.covered?' · '+g.covered+' im Stichtagsbestand enthalten':'');
 const markup='<section class="native-import-preview" aria-labelledby="csvReviewHeading">'+
  '<h3 id="csvReviewHeading" tabindex="-1">Importvorschau</h3><p data-csv-summary>'+esc(status.join(' · '))+'</p>'+profileChoices+
  (gaps.length?'<p data-inventory-review>'+esc('Flatex · Depotbestand offen für '+gaps.join(', ')+'. Anfangsbestand oder Depotbewegungen prüfen. Teilmengen bleiben unbewertet.')+'</p>':'')+opening+
  (cashReview.length?'<p data-cash-review>'+esc(cashReview.join('. '))+'. Nicht alle Geldbewegungen sind zugeordnet. Journal mit dem Kontoauszug abgleichen.</p>':'')+
  (draft===model?'<p data-csv-reason>'+esc(noChanges)+'</p>':'')+
  '<details data-import-details><summary>Details</summary><ul class="native-import-summary">'+summary.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul>'+
  (coverage.length?'<h4>Quellvorgänge je Anbieter</h4><p>Ein Vorgang kann mehrere Buchungen oder Belege umfassen. Offene Vorgänge mit gemeinsamer Ursache sind unten gebündelt.</p><ul>'+
   coverage.map(row=>'<li data-source-audit>'+esc(row.provider+' · '+row.recognized+' erkannt · '+tally(row)+
    (row.info?' · '+row.info+' nur dokumentiert':''))+
    (Object.values(row.orders).some(Boolean)?'<br>'+esc('Davon Depotorders · '+tally(row.orders)):'')+'</li>').join('')+'</ul>':'')+
  (open||review.info||duplicates||review.formats?reviewMarkup(review):'')+
  (causes.size?'<ul>'+plan.reports.map(r=>'<li>'+esc(r.provider+' · '+(r.bookings??0)+' neue Buchungen'+(r.blocked?' · '+r.blocked:''))+'</li>').join('')+'</ul>':'')+
  (newAccounts.length?'<h4>Neue Konten</h4><ul>'+newAccounts.map(a=>'<li>'+esc(accountLabel(a))+'</li>').join('')+'</ul>':'')+
  '<h4>Saldoänderungen je Konto</h4>'+(impactRows.length?'<ul>'+impactRows.map(([id,assets])=>'<li><strong>'+esc(targetLabel(accounts.get(id)))+'</strong><span>'+
   esc(assets.map(([asset,delta])=>(delta>0n?'+':'')+exact(delta)+' '+asset).join(' · '))+'</span></li>').join('')+'</ul>':'<p>Keine Saldoänderung.</p>')+
  (mixedAllocations.size?'<h4>Interne Kraken-Umbuchungen</h4><ul>'+[...mixedAllocations.values()].map(({fromWallet,amounts})=>
   '<li>'+esc((fromWallet==='spot / main'?'Spot → Earn':'Earn → Spot')+' · '+amounts.join(' · '))+'</li>').join('')+'</ul>':'')+
  (conversions.length?'<h4>Interne Kraken-Währungsumtausche</h4><ul>'+conversions.map(entry=>{
   const [out,incoming]=entry.postings;
   return '<li>'+esc(exact(-units(out.quantityDeltaExact))+' '+positions.get(out.positionId).currency+' → '+
    incoming.quantityDeltaExact+' '+positions.get(incoming.positionId).currency+' · '+entry.krakenFiatExchange.fee+' FEE verbraucht')+'</li>';
  }).join('')+'</ul>':'')+
  (unknown.length?'<details><summary>'+unknown.length+' Buchung'+(unknown.length===1?'':'en')+' mit offener EUR-Bewertung (UNKNOWN)</summary><ul>'+unknown.map(entry=>{
   const booking=journalBookings.get(entry.id);
   return '<li>'+esc(booking?idLabel(booking.id,lookup,owners):entry.date)+'</li>';
  }).join('')+'</ul></details>':'')+
  plan.reports.flatMap(report=>report.bitcoinReadingHints??[]).map(hint=>
   '<details data-bitcoin-reading><summary>Lesender Belegabgleich · '+esc(hint.netSats)+' Sats netto</summary>'+
   '<p>Bittr-Käufe und bestätigter Ledger-Eingang stimmen in TXID und Netto-Summe überein. Die Importfreigabe wird separat geprüft.</p>'+
   '<p>'+esc(hint.txid)+'</p><p>'+esc('Ledger-Beleg '+hint.ledgerId+' · Quellkonto '+hint.ledgerScopeId)+'</p><ul>'+
   hint.purchases.map(p=>'<li>'+esc(p.timestamp+' · Kaufbeleg '+p.id+' · Fiat-Aufwand '+p.fiatEUR+' EUR · Servicegebühr '+p.serviceFeeEUR+
    ' EUR · '+p.grossSats+' Sats brutto − '+p.miningFeeSats+' Sats Mining-Abzug = '+p.netSats+' Sats netto')+'</li>').join('')+'</ul></details>').join('')+
  plan.reports.flatMap(report=>report.confirmedCredits??[]).map(c=>
   '<fieldset data-confirmed-credit><legend>Bitpanda · Beleg bestätigt</legend><p>'+
   esc(c.file+' · Zeile '+c.line+' · '+accountLabel(accounts.get(positions.get(c.positionId)?.accountId)))+'</p><p>'+
   esc(c.gross+' EUR brutto − '+c.fee+' EUR Gebühr = '+c.net+' EUR netto')+'</p>'+
   '<button type="button" class="btn outline" data-remove-bitpanda-credit="'+esc(c.id)+'">Belegbestätigung entfernen</button></fieldset>').join('')+
  (rows.length?'<h4>Offene Vorgänge</h4>'+rows.join(''):'')+
  (informational.length?'<details><summary>Hinweise ohne Buchungswirkung</summary><ul>'+informational.map(f=>
   '<li>'+esc([f.files.join(', '),f.line?'Zeile '+f.line:null,f.reason].filter(Boolean).join(' · '))+'</li>').join('')+'</ul></details>':'')+
  bitpandaOperationMarkup(plan.reports)+
  krakenGroupMarkup(plan.bookingGroups??[])+
  '<details><summary>Dateien und Formatdetails</summary>'+csvIntakeMarkup(documents)+'</details></details></section>';
 return {markup,open,duplicates,review,summary:summary.join(' · ')+' · '+status[2]};
}

export function onCSVFileDrop(target,read){
 target.addEventListener('dragover',event=>{if(Array.from(event.dataTransfer.types).includes('Files')){event.preventDefault();event.dataTransfer.dropEffect='copy';}});
 target.addEventListener('drop',event=>{
  const files=[...event.dataTransfer.files];
  if(!files.length)return;
  event.preventDefault();event.stopPropagation();read(files);
 });
}
export function showCSVIdentityReview(host,documents,getModel,getRevision=()=>null){
 if(!documents.some(file=>!file.failed&&['flatex','flatex-beta','kraken','bitpanda','bittr','ledger','generic'].includes(file.kind)))return;
 const panel=document.createElement('details');
 panel.className='csv-identity-review';
 panel.innerHTML='<summary>Quellen und Konten prüfen</summary><p role="status" data-csv-binding-status></p><div data-csv-binding-open></div><div data-csv-binding-accounts></div><div data-csv-binding-coverage></div>';
 host.append(panel);
 const find=key=>panel.querySelector('[data-csv-binding-'+key+']');
 const accounts=Object.create(null),coverage=Object.create(null);
 const knownDecisions=new Map();
 let catalog=null;
 async function render(){
  try{
   catalog??=(await loadSecurityDirectories().catch(()=>[])).flatMap(directory=>directory.entries.filter(entry=>entry.wkn));
   if(!panel.isConnected||!panel.open)return;
   const plan=draftSharedImportIdentity(getModel(),documents,{accounts,coverage,catalog,baseRevision:getRevision()});
   const count=status=>plan.rows.filter(row=>row.status===status).length;
   const stats={new:count('new'),duplicate:count('duplicate'),protected:count('manual')+count('removed'),
    open:plan.rows.filter(row=>!['new','duplicate','manual','removed'].includes(row.status)).length+plan.decisions.length};
   const status=find('status');
   Object.assign(status.dataset,stats);
   status.textContent=stats.new+' neue Belege · '+stats.duplicate+' bereits vorhanden · '+stats.protected+' geschützt · '+stats.open+' offen. Noch nichts gespeichert.';
   const descriptions={'source-conflict':'Quell-ID mit abweichenden Angaben','overlap-open':'Überlappung ohne vollständigen Nachweis','opening-included':'Im Eröffnungsbestand enthalten',
    'source-open':'Quellzeile ungeklärt','asset-open':'Asset nicht eindeutig','position-open':'Position nicht eindeutig'};
   const open=Object.entries(descriptions).filter(([key])=>count(key));
   find('open').innerHTML=open.length?'<ul>'+open.map(([key,label])=>'<li>'+count(key)+' · '+label+'</li>').join('')+'</ul>':'';
   for(const decision of plan.decisions)knownDecisions.set(decision.key,decision);
   const previousAccount=panel.querySelector(':focus')?.dataset.csvAccount;
   find('accounts').innerHTML=[...knownDecisions.values()].map(decision=>decision.accounts.length?
    '<label class="field"><span>'+esc(CSV_PROFILE_NAMES[decision.provider]+' · '+({depot:'Depot',fiat:'Fiatkonto',spot:'Spot',earn:'Earn',watch:'Watch-only'})[decision.role]+(decision.currency?' '+decision.currency:''))+
    '</span><select data-csv-account="'+decision.key+'"><option value="">Konto für das Paket wählen</option>'+decision.accounts.map(a=>
     '<option value="'+esc(a.id)+'"'+(accounts[decision.key]===a.id?' selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select></label>':
    '<p class="small-help">'+esc(CSV_PROFILE_NAMES[decision.provider])+ ' · Eigene Kontozuordnung offen.</p>').join('');
   if(previousAccount)panel.querySelector('[data-csv-account="'+previousAccount+'"]')?.focus();
   if(!find('coverage').childElementCount&&plan.views.length){
    find('coverage').innerHTML='<details><summary>Vollständigkeit der Auszüge</summary><p class="small-help">Nur den Zeitraum eintragen, den der Anbieter für dieses Konto vollständig exportiert hat.</p>'+
     plan.views.map(({key,fileIndex})=>'<fieldset data-csv-coverage="'+key+'"><legend>'+esc(documents[fileIndex].name)+'</legend><div class="field-row"><label class="field"><span>Von</span><input type="date" data-from></label><label class="field"><span>Bis</span><input type="date" data-to></label></div><label class="selection-check"><input type="checkbox" data-complete> Vollständiger Export für diesen Zeitraum</label></fieldset>').join('')+'</details>';
   }
  }catch(error){if(panel.isConnected)find('status').textContent='Quellenbindung konnte nicht geprüft werden: '+error.message;}
 }
 panel.ontoggle=()=>{if(panel.open)void render();};
 panel.onchange=event=>{
  const input=event.target;
  if(input.dataset.csvAccount)accounts[input.dataset.csvAccount]=input.value;
  const field=input.closest('[data-csv-coverage]');
  if(field)coverage[field.dataset.csvCoverage]={from:field.querySelector('[data-from]').value,to:field.querySelector('[data-to]').value,complete:field.querySelector('[data-complete]').checked};
  void render();
 };
}
/** Entire session is disposable; the caller alone owns the one canonical save. */
export function createSharedImportUI({host,filesStatus,onAdd,getModel,getRevision,assertCurrent,downloadBackup,onReady,isActive=()=>host.isConnected}){
 let deposits=null,spot=null;
 let sources=null,kraken=null,bitpanda=null,flatex=null,plan=null,backupKey=null,revision,generation=0,checking=false,detailLimit=50;
 host.innerHTML='<p class="dialog-intro">Originalexporte von Flatex AT, Bittr, Bitpanda, Kraken und Ledger Live gemeinsam prüfen. Noch nichts wird gespeichert. Konten, Anfangsbestände und Gegenbelege ausdrücklich zuordnen; danach den gesamten Entwurf einmal übernehmen.</p><label class="field" data-shared="add-row" hidden><span>Kraken-Gegenbeleg ergänzen</span><input type="file" multiple accept=".csv,text/csv,text/plain" data-shared="add-files"></label><section data-shared="bitcoin" hidden></section><section data-shared="kraken" hidden></section><section data-shared="bitpanda" hidden></section><section data-shared="flatex" hidden></section><div data-shared="final" hidden><button type="button" class="btn outline" data-shared="simulate">Gesamten Import prüfen</button><p data-shared="status" role="status" aria-live="polite">Quellen zuordnen und prüfen.</p><div data-shared="preview"></div><button type="button" class="btn outline" data-shared="backup" disabled>Backup vor dem gesamten Import herunterladen</button><label class="selection-check"><input type="checkbox" data-shared="approve" disabled> Backup sicher abgelegt. Den gesamten gezeigten Import einschließlich Mengen, Geldbewegungen, Gebühren und ausdrücklich offener Restbereiche einmal übernehmen.</label></div>';
 const el=k=>host.querySelector('[data-shared="'+k+'"]');
 const proposals=document.createElement('section');
 proposals.dataset.shared='proposals';proposals.hidden=true;el('bitcoin').before(proposals);
 proposals.oninput=()=>invalidate();
 function invalidate(){plan=null;backupKey=null;el('approve').checked=false;el('approve').disabled=true;el('backup').disabled=true;el('preview').innerHTML='';el('status').textContent='Auswahl geändert. Gesamten Import erneut prüfen.';onReady(false);}
 function revokeOthers(provider){if(provider!=='kraken')kraken?.revokeApproval();if(provider!=='bitpanda')bitpanda?.revokeApproval();}
 function choices(){
  if(spot)return {targets:el('targets').checked,opening:el('opening').checked,krakenExternal:el('kraken-external').checked,
   bitpandaExternal:el('bitpanda-external').checked,pandaEnd:el('closing').value.trim().replace(',','.')};
  if(deposits)return {external:el('external').checked,opening:el('opening').checked,closing:el('closing').value.trim().replace(',','.')};
  const c={};
  if(sources.files.some(f=>['bittr','ledger'].includes(f.kind)))c.bitcoin={positionId:el('bitcoin').querySelector('[data-shared-btc="wallet"]').value,externalFunding:el('bitcoin').querySelector('[data-shared-btc="funding"]').checked,bitcoinOnly:el('bitcoin').querySelector('[data-shared-btc="partial"]').checked,confirmed:true};
  if(kraken){c.kraken=kraken.approved();if(!c.kraken)throw Error('Kraken-Auswahl zuerst prüfen und bestätigen.');}
  if(bitpanda){c.bitpanda=bitpanda.approved();if(!c.bitpanda)throw Error('Bitpanda-Auswahl zuerst prüfen und bestätigen.');}
  if(flatex)c.flatex=flatex.choices();
  return c;
 }
 // The detail editor owns the picker, worker and selection lifetime.
 function reset(){
  deposits=null;spot=null;proposals.hidden=true;proposals.replaceChildren();
  generation++;invalidate();sources=null;kraken=null;bitpanda=null;flatex=null;detailLimit=50;
  el('add-row').hidden=true;el('final').hidden=true;
  for(const k of ['bitcoin','kraken','bitpanda','flatex']){el(k).innerHTML='';el(k).hidden=true;}
 }
 function review(documents){
  try{
   el('add-row').hidden=!documents.some(krakenOrderDocument);
   if(!canReviewSharedImport(documents))return;
   sources=sharedImportSources(documents);
   const funded=reviewFundedSpot(getModel(),documents);
   if(funded){
    proposals.hidden=false;
    if(funded.repeat){
     sources=null;
     filesStatus.textContent='Drei Buchungen bereits vorhanden. Keine neue Wirkung und kein Speicher-Commit.';
     proposals.innerHTML=nativeImportPreview(getModel(),funded.journal,documents,{retained:new Set(),transfers:{}}).markup;
     return;
    }
    spot={...funded,revision:getRevision(),documents};
    proposals.innerHTML='<h3>Einzahlungen und ETH-Kauf</h3>'+
     '<p>Kraken · '+esc(spot.kraken)+' · '+esc(spot.funding)+' EUR Eingang, davon '+esc(spot.spend)+' EUR für '+esc(spot.quantity)+' ETH auf '+esc(spot.spot)+'. Rest '+esc(spot.balance)+' EUR.</p>'+
     '<p>Bitpanda · '+esc(spot.bitpanda)+' · '+esc(spot.amount)+' EUR netto.</p>'+
     '<label class="selection-check"><input type="checkbox" data-shared="targets"> Die drei Konten wie angezeigt zuordnen. Neue Konten erst mit den Buchungen anlegen.</label>'+
     '<label class="selection-check"><input type="checkbox" data-shared="opening"> Belegter Anfangsbestand jeweils 0 EUR und 0 ETH.</label>'+
     '<label class="selection-check"><input type="checkbox" data-shared="kraken-external"> Kraken-Einzahlung von außerhalb der erfassten Konten und Wallets.</label>'+
     '<label class="selection-check"><input type="checkbox" data-shared="bitpanda-external"> Bitpanda-Nettoeingang von außerhalb der erfassten Konten und Wallets.</label>'+
     '<label class="field"><span>Unabhängig belegter Bitpanda-Endbestand in EUR</span><input inputmode="decimal" data-shared="closing" autocomplete="off"></label>';
    el('final').hidden=false;return;
   }
   deposits=previewInitialDeposits(getModel(),documents);
   if(deposits){
    deposits.revision=getRevision();
    const {journal,balances}=deposits;
    proposals.hidden=false;
    proposals.innerHTML=nativeImportPreview(getModel(),journal,documents,{retained:new Set(),transfers:{}}).markup;
    if(!journal.count){filesStatus.textContent='Alle gewählten Quellen bereits vorhanden. Keine neue Wirkung und kein Speicher-Commit.';return;}
    proposals.insertAdjacentHTML('beforeend','<p>Nach dem Import werden '+esc(balances.kraken)+' EUR bei Kraken und '+esc(balances.bitpanda)+' EUR bei Bitpanda erwartet. Neue Konten werden erst mit den Buchungen gespeichert.</p>'+
     '<label class="selection-check"><input type="checkbox" data-shared="opening"> Beide EUR-Konten hatten vor diesen Einzahlungen einen belegten Anfangsbestand von 0 EUR.</label>'+
     '<label class="selection-check"><input type="checkbox" data-shared="external"> Alle gezeigten Beträge sind tatsächliche Einzahlungen von außerhalb der erfassten Konten und Wallets.</label>'+
     '<label class="field"><span>Unabhängig belegter Bitpanda-Endbestand in EUR</span><input inputmode="decimal" data-shared="closing" autocomplete="off"></label>');
    el('final').hidden=false;return;
   }
   if(sources.files.some(f=>['bittr','ledger'].includes(f.kind))){
    const wallets=getModel().positions.filter(p=>p.wallet?.enabled&&['btc','btc-hd'].includes(p.wallet.chain));
    el('bitcoin').hidden=false;el('bitcoin').innerHTML='<details open><summary>Bittr / Ledger Live · Bitcoin</summary>'+
     (wallets.length?'':'<p class="small-help">Die Zuordnung bleibt offen. Im Portfolio ist keine Bitcoin-Wallet für diesen Abgleich eingerichtet.</p>')+
     '<label class="field"><span>Eigene verifizierte Bitcoin-Wallet</span><select data-shared-btc="wallet"><option value="">Ausdrücklich zuordnen</option>'+wallets.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('')+'</select></label><p class="small-help">'+(sources.bitcoin.duplicateReceipts||0)+' doppelte Bittr-Kaufbelege erkannt. Nur bereits übernommene verifizierte eigene Blockchain-Ausgänge werden verknüpft. Der beobachtete Walletbestand wird nicht erhöht. Ledger-Gegenwerte sind keine Einstandswerte.</p><label class="selection-check"><input type="checkbox" data-shared-btc="funding"> Bittr-Käufe außerhalb aller hier erfassten Konten bezahlt; diese Finanzierung noch nicht als Einzahlung erfasst.</label><label class="selection-check"><input type="checkbox" data-shared-btc="partial"> Nur diese Bitcoin-Wallet verknüpfen. Andere Ledger-Bereiche und nicht belegte Transfers ausdrücklich offen lassen.</label></details>';
   }
   if(sources.kraken.length){el('kraken').hidden=false;kraken=createKrakenImportUI({host:el('kraken'),inputs:sources.kraken,getModel,onApproval:invalidate,allowUnchanged:true});}
   if(sources.bitpanda.length){el('bitpanda').hidden=false;bitpanda=createBitpandaImportUI({host:el('bitpanda'),inputs:sources.bitpanda,getModel,onApproval:invalidate,allowUnchanged:true});}
   if(sources.flatex.length){el('flatex').hidden=false;flatex=createSharedFlatexUI({host:el('flatex'),sources,getModel,onChange:()=>{invalidate();revokeOthers('flatex');}});}
   // Selective economic withdrawals keep their existing dedicated review flow.
   for(const k of ['kraken','bitpanda'])if(el(k).querySelector('[data-'+k+'="operation"]'))for(const option of el(k).querySelectorAll('[data-'+k+'="operation"] option[value="withdraw"]'))option.remove();
   el('final').hidden=false;
  }catch(error){sources=null;filesStatus.textContent='Keine Übernahme: '+error.message;}
 }
 function renderPreview(){
  el('preview').innerHTML='<h3>Gesamter geprüfter Entwurf</h3>'+plan.reports.map(r=>'<details open><summary>'+esc(r.provider)+' · '+r.ready+' neu · '+r.duplicates+' bereits vorhanden · '+r.excluded+' ausdrücklich offen</summary><p class="small-help">'+esc(r.note)+'</p><ul>'+r.details.slice(0,detailLimit).map(d=>'<li>'+esc(({new:'Neuer Kauf',ready:'Neue Buchung',existing:'Bereits vorhanden',duplicate:'Bereits vorhanden',removed:'Zurückgenommen',blocked:'Gesperrt'}[d.status]||d.status)+' · '+d.text)+'</li>').join('')+'</ul>'+(r.details.length>detailLimit?'<p>'+r.details.length+' Gruppen insgesamt; '+detailLimit+' angezeigt.</p>':'')+'</details>').join('')+'<h3>Gemeinsame Bestandswirkung</h3>'+(plan.impacts.length?plan.impacts.map(p=>'<p>'+esc(p.name+' · '+p.before+' → '+p.after+' '+p.symbol+' · Änderung '+p.delta)+'</p>').join(''):'<p>Beobachtete Bestände unverändert. Neue Quellen- und Journalbelege siehe oben.</p>')+'<p class="small-help">Keine erfundenen Einstandswerte und keine Ausgleichsbuchungen. Unbekannte Kosten, fehlende Wallets und Staking bleiben ungeklärt. Quelle, Beobachtung, Kauf, Transfer und Gebühr werden getrennt erhalten.</p>'+(plan.reports.some(r=>r.details.length>detailLimit)?'<button type="button" class="btn outline" data-shared="more">Weitere Gruppen anzeigen</button>':'');
  if(el('more'))el('more').onclick=()=>{detailLimit+=50;renderPreview();};
 }
 el('add-files').onchange=()=>{const extra=[...el('add-files').files];el('add-files').value='';if(extra.length&&isActive())onAdd(extra);};
 host.addEventListener('input',event=>{if(event.target.matches('[data-shared-start],[data-shared-end]')||event.target.closest('[data-shared="kraken"],[data-shared="bitpanda"],[data-shared="bitcoin"]'))invalidate();});
 host.addEventListener('change',event=>{const k=event.target.closest('[data-shared="kraken"],[data-shared="bitpanda"],[data-shared="bitcoin"]')?.dataset.shared;if(k&&!event.target.matches('[data-kraken="approve"],[data-bitpanda="approve"]')){invalidate();revokeOthers(k);}});
 el('simulate').onclick=async()=>{
  if(checking||!sources)return;checking=true;invalidate();const token=generation;
  try{await assertCurrent();if(token!==generation||!isActive())return;revision=getRevision();
   if(spot){
    if(revision!==spot.revision)throw Error('Datenstand geändert. Dateien erneut auswählen.');
    const reviewed=spot.simulate(getModel(),choices());
    el('preview').innerHTML=nativeImportPreview(getModel(),reviewed.journal,spot.documents,{retained:new Set(),transfers:{}}).markup+
     '<p>Einstand für '+esc(spot.quantity)+' ETH laut Kaufbeleg beträgt '+esc(spot.spend)+' EUR. Gebühren 0 EUR.</p>';
    plan=reviewed.plan;
   }
   else if(deposits){
    if(revision!==deposits.revision)throw Error('Datenstand geändert. Dateien erneut auswählen.');
    plan=approveInitialDeposits(getModel(),sources,deposits,choices());
   }
   else{plan=previewSharedImport(getModel(),sources,choices());renderPreview();}
   el('status').textContent=plan.changed?'Gesamter Import geprüft. Noch nichts gespeichert. Backup herunterladen und ausdrücklich bestätigen.':'Alle gewählten Quellen bereits vorhanden. Keine neue Wirkung und kein Speicher-Commit.';el('backup').disabled=!plan.changed;}
  catch(error){if(token===generation&&isActive()){invalidate();el('status').textContent='Keine Übernahme: '+error.message;}}
  finally{checking=false;}
 };
 el('backup').onclick=async()=>{
  const shown=plan,token=generation;backupKey=null;el('approve').checked=false;el('approve').disabled=true;onReady(false);
  try{await assertCurrent();if(!shown||shown!==plan||token!==generation||!isActive()||revision!==getRevision()||shown.baseline!==JSON.stringify(getModel()))throw Error('Vorschau geändert. Erneut prüfen.');await downloadBackup();if(shown!==plan||token!==generation||!isActive()||revision!==getRevision()||shown.baseline!==JSON.stringify(getModel()))throw Error('Auswahl oder Datenstand geändert.');backupKey=shown.draftKey;el('approve').disabled=false;el('status').textContent='Backup-Download gestartet. Sicher ablegen und gesamten Import bestätigen.';}
  catch(error){if(token===generation&&isActive()){invalidate();el('status').textContent=error.message;}}
 };
 el('approve').onchange=()=>onReady(Boolean(el('approve').checked&&plan?.changed&&backupKey===plan.draftKey&&revision===getRevision()&&plan.baseline===JSON.stringify(getModel())));
 onReady(false);
 return {invalidate,reset,review,async candidate(){
  const shown=plan,token=generation;
  if(!el('approve').checked||!shown||backupKey!==shown.draftKey)throw Error('Gesamten Import und Backup zuerst ausdrücklich bestätigen.');
  const c=choices();
  await assertCurrent();
  if(shown!==plan||token!==generation||!isActive()||revision!==getRevision())throw Error('Auswahl geändert. Erneut prüfen.');
  return confirmSharedImport(getModel(),sources,c,shown,{confirmed:el('approve').checked,backupConfirmed:backupKey===shown.draftKey});
 }};
}
