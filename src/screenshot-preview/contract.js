// PR #709 @ 1661d4523333c36d61b34983b0bb7b10735ccc44. No provider or Worker dependency.
import {parseUnambiguousJSON} from '../strict-json.js';
import {validCalendarDate} from '../transactions.js';
import {units,exact} from '../decimal.js';

const errors = new Map([
 [400,['invalid']], [413,['too_large']], [415,['media']], [401,['unauthorized']],
 [403,['forbidden']], [409,['duplicate']], [429,['limited']], [503,['unavailable']],
 [502,['refused','incomplete','invalid_output','upstream']], [504,['timeout']]
]);
export const canContinue = new Set(['invalid','too_large','media','refused','incomplete','invalid_output']);
const strings = {provider:60, account:100, name:110, symbol:32, network:60};
const currencies = ['currency','reportedCurrency'];
const dates = ['date','startDate','maturityDate'];
export const amounts = ['quantity','price','reported','rate'];
const fields = [...Object.keys(strings),...currencies,...dates,...amounts,'type','isin'];

function requireValid(ok){
 if(!ok)throw Error('Ungültige Bildantwort.');
}
export function hasFields(value,keys){
 return value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key=>Object.hasOwn(value,key));
}

function checkNumber(value,uncertain,manual){
 requireValid(hasFields(value,['raw','state','exact']));
 const {raw,state} = value;
 requireValid(typeof raw==='string' && raw.length<=64 && /^[0-9][0-9.,]*$/.test(raw));
 if(state==='unclear'){
  requireValid(value.exact===null && uncertain);
  return;
 }
 requireValid(state==='exact'||state==='rounded');
 requireValid(manual||!/^[1-9]\d{0,2}[.,]\d{3}$/.test(raw));
 let number = raw;
 if(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw))number=raw.replaceAll('.','');
 else if(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw))number=raw.replaceAll(',','');
 else requireValid(/^\d+([.,]\d+)?$/.test(raw));
 // 0.001 and 001.234 are decimal values, not grouped integers.
 if(/^\d+[.,]\d+$/.test(raw))number=raw;
 requireValid(typeof value.exact==='string' && /^(0|[1-9]\d{0,31})(\.\d{1,18})?$/.test(value.exact));
 requireValid(value.exact===exact(units(number.replace(/^0+(?=\d)/,''))));
}

export function checkRow(row,manual=[]){
 requireValid(hasFields(row,['box','uncertain',...fields]));
 const {box,uncertain,type} = row;
 requireValid(Array.isArray(box) && box.length===4 && box.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)
  && box[0]<box[2] && box[1]<box[3]);
 requireValid(Array.isArray(uncertain) && uncertain.length===new Set(uncertain).size &&
  uncertain.every(key=>fields.includes(key)));
 requireValid(['etf','crypto','fixed','flex','total',null].includes(type));
 for(const [key,max] of Object.entries(strings)){
  const s=row[key];
  requireValid(s===null || typeof s==='string' && s.trim() && [...s].length<=max && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(s));
 }
 for(const key of currencies)requireValid(row[key]===null || typeof row[key]==='string' && /^[A-Z]{3}$/.test(row[key]));
 for(const key of dates)requireValid(row[key]===null || validCalendarDate(row[key]));
 for(const key of amounts)if(row[key]!==null)checkNumber(row[key],uncertain.includes(key),manual.includes(key));
 requireValid(row.isin===null || type==='etf' && typeof row.isin==='string' && /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(row.isin));
 requireValid(row.symbol===null || type==='crypto'||type==='etf');
 requireValid(row.network===null || type==='crypto');
 requireValid(row.rate===null || type==='fixed'||type==='flex');
 requireValid(type==='fixed' || row.startDate===null && row.maturityDate===null);
 if(type==='total')requireValid(row.reported!==null && [row.quantity,row.name,row.price,row.currency].every(x=>x===null));
}

// The mock boundary supplies the serialized response so duplicate keys cannot disappear unnoticed.
export function readAnswer({status,text},image){
 requireValid(typeof text==='string' && text.length<=65536 && new TextEncoder().encode(text).length<=65536);
 const body=parseUnambiguousJSON(text,()=>Error('Mehrdeutige Antwort.'));
 requireValid(body?.version===1);
 if(status!==200){
  requireValid(hasFields(body,['version','error']) && errors.get(status)?.includes(body.error));
  return body;
 }
 requireValid(hasFields(body,['version','image','coverage','rows']) && Number.isInteger(image) && image>=1 && image<=16 && body.image===image &&
  ['complete','partial','unknown'].includes(body.coverage) && Array.isArray(body.rows) && body.rows.length<=32);
 body.rows.forEach(row=>checkRow(row));
 return body;
}
