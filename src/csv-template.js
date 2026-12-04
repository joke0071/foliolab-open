import {CSV_FIELDS} from './csv-import.js';
import {csvHeaderKey} from './csv-records.js';

export const CSV_TEMPLATE_LIMIT=50;
const kind='foliolab-csv-template';
const required=['date','type','position','quantity'];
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
    !['comma','point'].includes(template.numberFormat)||!Array.isArray(template.headers)||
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
