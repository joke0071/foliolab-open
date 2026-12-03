import {CSV_FIELDS,normalizeCSVNumber,previewCSV} from './csv-import.js';
import {csvHeaderKey} from './csv-records.js';
import {sourceDigest} from './import-identity.js';

export const CSV_TEMPLATE_LIMIT=50;
export const CSV_TEMPLATE_BYTES=32768;
const kind='foliolab-csv-template';
const required=['date','type','position','quantity'];
const numeric=['quantity','unitPrice','feeEUR','taxEUR','fxRate'];
const formats={
 comma:/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/,
 point:/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/
};
const fields=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const bounded=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&
 value===value.trim()&&!/[\u0000-\u001f\u007f-\u009f]/.test(value);
const label=(value,max)=>bounded(value,max)&&!/^[=+\-@]/.test(value);
const badSchema=()=>Error('Ungültiges Schema der CSV-Vorlage oder nicht unterstützte Version.');

export function validateCSVTemplate(template,model){
 const keys=['kind','version','name','accountId','cashAccountId','sourceColumn','sourceKey','numberFormat','headers','mapping'];
 if(!fields(template,keys)||template.kind!==kind||template.version!==1||!label(template.name,80)||
    !bounded(template.accountId,200)||!(template.cashAccountId===''||bounded(template.cashAccountId,200))||
    !label(template.sourceColumn,120)||typeof template.sourceKey!=='string'||!/^[a-f0-9]{64}$/.test(template.sourceKey)||
    !Object.hasOwn(formats,template.numberFormat)||!Array.isArray(template.headers)||
    !template.headers.length||template.headers.length>100||!template.headers.every(h=>label(h,120))||
    new Set(template.headers.map(csvHeaderKey)).size!==template.headers.length||
    !fields(template.mapping,CSV_FIELDS))throw badSchema();
 const mapped=CSV_FIELDS.map(key=>template.mapping[key]);
 if(!template.headers.includes(template.sourceColumn)||mapped.some(h=>h!==''&&!template.headers.includes(h))||
    required.some(key=>!template.mapping[key])||mapped.includes(template.sourceColumn)||
    new Set(mapped.filter(Boolean)).size!==mapped.filter(Boolean).length||
    Boolean(template.mapping.cashPosition)!==Boolean(template.cashAccountId))throw badSchema();
 if(!model.accounts.some(a=>a.id===template.accountId)||
    template.cashAccountId&&!model.accounts.some(a=>a.id===template.cashAccountId))
  throw Error('Kontobindung der CSV-Vorlage fehlt in diesem Portfolio.');
 return structuredClone(template);
}

export function validateCSVTemplates(templates,model){
 if(!Array.isArray(templates)||templates.length>CSV_TEMPLATE_LIMIT)throw badSchema();
 const checked=[],names=new Set(),bindings=new Map();
 for(const entry of templates){
  const template=validateCSVTemplate(entry,model),name=template.name.toLowerCase();
  if(names.has(name))throw Error('Eine CSV-Vorlage mit diesem Namen ist bereits vorhanden.');
  if(bindings.has(template.sourceKey)&&bindings.get(template.sourceKey)!==template.accountId)
   throw Error('Die CSV-Kontoreferenz ist bereits einem anderen Zielkonto zugeordnet.');
  names.add(name);bindings.set(template.sourceKey,template.accountId);checked.push(template);
 }
 return checked;
}

function sourceKey(parsed,column){
 if(!parsed.headers.includes(column)||!parsed.rows.length)throw Error('Bitte die CSV-Spalte mit der stabilen Kontoreferenz auswählen.');
 const values=new Set(parsed.rows.map(row=>row[column]));
 const [reference]=values;
 if(values.size!==1||!bounded(reference,200))throw Error('Die Datei muss in jeder Zeile dieselbe eindeutige Kontoreferenz enthalten.');
 return sourceDigest(JSON.stringify([kind,reference]));
}
const sameHeaders=(before,after)=>before.length===after.length&&before.every(header=>after.includes(header));

export function makeCSVTemplate(model,parsed,{name,accountId,cashAccountId,sourceColumn,numberFormat,mapping},previous){
 if(previous&&(accountId!==previous.accountId||cashAccountId!==previous.cashAccountId))
  throw Error('Das gewählte Konto weicht von der bestätigten Kontobindung ab.');
 const key=sourceKey(parsed,sourceColumn);
 if(previous&&key!==previous.sourceKey)throw Error('Die Kontoreferenz in der Datei weicht von der bestätigten Kontobindung ab.');
 const template=validateCSVTemplate({kind,version:1,name,accountId,cashAccountId,sourceColumn,sourceKey:key,numberFormat,headers:parsed.headers,mapping},model);
 const stored=model.csvTemplates??[];
 if(stored.some(entry=>entry.sourceKey===key&&entry.accountId!==accountId))
  throw Error('Die CSV-Kontoreferenz ist bereits einem anderen Zielkonto zugeordnet.');
 return template;
}

export function compareCSVTemplate(model,parsed,entry){
 const template=validateCSVTemplate(entry,model);
 const matches=sameHeaders(template.headers,parsed.headers);
 return {matches,missing:template.headers.filter(h=>!parsed.headers.includes(h)),added:parsed.headers.filter(h=>!template.headers.includes(h))};
}

export function previewCSVTemplate(model,parsed,entry,{accountId=entry.accountId,cashAccountId=entry.cashAccountId}={}){
 const template=validateCSVTemplate(entry,model);
 if(accountId!==template.accountId||cashAccountId!==template.cashAccountId)
  throw Error('Das gewählte Konto weicht von der bestätigten Kontobindung ab.');
 if(!compareCSVTemplate(model,parsed,template).matches)
  throw Error('CSV-Format geändert. Bitte die Spalten manuell zuordnen und erneut bestätigen.');
 if(sourceKey(parsed,template.sourceColumn)!==template.sourceKey)
  throw Error('Die Kontoreferenz in der Datei weicht von der bestätigten Kontobindung ab.');
 if((model.csvTemplates??[]).some(t=>t.sourceKey===template.sourceKey&&t.accountId!==accountId))
  throw Error('Die CSV-Kontoreferenz ist bereits einem anderen Zielkonto zugeordnet.');
 const currencyHeader=parsed.headers.find(h=>['currency','währung','waehrung','betrag währung','amount currency'].includes(csvHeaderKey(h)));
 const rows=parsed.rows.map((row,index)=>{
  const converted={...row};
  for(const key of numeric){
   const header=template.mapping[key],value=row[header];
   if(!value)continue;
   if(value.length>64||!formats[template.numberFormat].test(value))throw Error('Zeile '+(index+2)+': Zahlenformat stimmt nicht mit der Vorlage überein.');
   const group=template.numberFormat==='comma'?'.':',',decimal=template.numberFormat==='comma'?',':'.';
   converted[header]=normalizeCSVNumber(value.replaceAll(group,'').replace(decimal,'.'));
  }
  return converted;
 });
 const preview=previewCSV(model,{...parsed,rows},template.mapping,{allowedAccountId:accountId,allowedCashAccountId:cashAccountId});
 if(currencyHeader&&preview.rows.some(item=>item.row&&
   model.positions.find(p=>p.id===item.row.positionId)?.currency!==parsed.rows[item.line-2][currencyHeader]?.toUpperCase()))
  throw Error('Betragswährung und Währung der Zielposition stimmen nicht überein.');
 return preview;
}

export function loadCSVTemplate(text,model){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>CSV_TEMPLATE_BYTES)throw badSchema();
 return validateCSVTemplate(JSON.parse(text),model);
}
