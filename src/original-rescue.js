import {encryptBackup,decryptBackup,isEncryptedBackup} from './crypto-backup.js';
import {LEGACY_BACKUP_DATA_CHARS,assertLocalBackupFileSize} from './backup-limits.js';

/**
 * Inactive, local disaster recovery only. No portfolio import, storage or vault.
 * 'history' and 'damaged-local' take the stored string as opaque UTF-16.
 * 'damaged-idb' takes an unverified structured-clone value, not physical DB bytes.
 * Missing records (null/undefined at the root) cannot be rescued.
 *
 * The v1 password primitive enforces 6,000,000 Base64 characters including
 * the GCM tag, hence 4,499,984 UTF-8 bytes for the ENTIRE authenticated frame.
 * No v2 vault, larger fallback, splitting, compaction or truncation.
 */
export const ORIGINAL_RESCUE_FORMAT='foliolab-open-original-rescue-v1';
const header=ORIGINAL_RESCUE_FORMAT+'\n';
const maxBytes=3*Math.floor(LEGACY_BACKUP_DATA_CHARS/4)-16;
// Fixed outer keys plus v1 format, salt and nonce fit within 256 ASCII bytes.
const maxFileChars=LEGACY_BACKUP_DATA_CHARS+256;
// Independent resource bounds for structured records, including sparse arrays.
// At most 100,000 visited values (references included), 100,000 array slots
// in aggregate, 100 nested levels, and 4,096 decimal characters per BigInt.
const maxValues=100000,maxDepth=100,maxDigits=4096;
const bigintLimit=10n**BigInt(maxDigits);

function check(ok){
 if(!ok)throw Error('Ungültige Originaldatensicherung.');
}

function checkPassword(password){
 // TextEncoder replaces lone surrogates. Never let distinct inputs collapse.
 check(typeof password==='string'&&password.length>=10&&password.trim()&&
  !/[\u0000\r\n\uD800-\uDFFF]/u.test(password));
}

// One deterministic traversal numbers containers before visiting children.
// References preserve identity, cycles, Map/Set insertion order and object keys.
// Only plain IDB properties are allowed. Never invoke a record getter or toJSON.
function encodeRecord(root){
 const seen=new Map();
 let remaining=maxBytes,count=0,slots=0;
 function charge(size){
  remaining-=size;
  check(remaining>=0);
 }
 function visit(value,depth){
  check(depth<=maxDepth&&++count<=maxValues);
  if(value===null||typeof value==='boolean')return value;
  if(typeof value==='string'){charge(value.length);return value}
  if(typeof value==='number'){
   if(Object.is(value,-0))return ['number','-0'];
   return Number.isFinite(value)?value:['number',String(value)];
  }
  if(value===undefined)return ['undefined'];
  if(typeof value==='bigint'){
   check(value<bigintLimit&&value>-bigintLimit);
   const digits=String(value);
   check(digits.length<=maxDigits);
   charge(digits.length);
   return ['bigint',digits];
  }
  check(typeof value==='object');
  if(seen.has(value))return ['ref',seen.get(value)];
  seen.set(value,seen.size);
  check(!ArrayBuffer.isView(value)&&Object.isExtensible(value));
  if(Array.isArray(value))check((slots+=value.length)<=maxValues);
  const proto=Object.getPrototypeOf(value),keys=Reflect.ownKeys(value);
  const child=item=>visit(item,depth+1);
  if(proto===Object.prototype||proto===Array.prototype){
   const array=Array.isArray(value);
   check(array===(proto===Array.prototype)&&keys.length<=maxValues);
   if(array)check(Object.getOwnPropertyDescriptor(value,'length').writable);
   const entries=[];
   for(const key of keys){
    if(array&&key==='length')continue;
    const d=Object.getOwnPropertyDescriptor(value,key);
    check(typeof key==='string'&&d.enumerable&&d.writable&&d.configurable&&Object.hasOwn(d,'value'));
    charge(key.length);
    entries.push([key,child(d.value)]);
   }
   return array?['array',value.length,entries]:['object',entries];
  }
  check(keys.length===0);
  if(proto===Map.prototype){
   const entries=[];
   for(const [key,item] of value)entries.push([child(key),child(item)]);
   return ['map',entries];
  }
  if(proto===Set.prototype)return ['set',Array.from(value,child)];
  if(proto===Date.prototype)return ['date',Number.isNaN(value.getTime())?null:value.getTime()];
  if(proto===ArrayBuffer.prototype){
   check(!value.resizable);
   charge(4*Math.ceil(value.byteLength/3));
   const bytes=new Uint8Array(value);
   let text='';
   for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
   return ['buffer',btoa(text)];
  }
  // Includes views, Blob/File, RegExp, Error, boxed primitives and unknown hosts.
  check(false);
 }
 return visit(root,0);
}

function decodeRecord(root){
 const seen=[];
 let count=0,slots=0;
 function visit(node,depth){
  check(depth<=maxDepth&&++count<=maxValues);
  if(node===null||typeof node!=='object')return node;
  check(Array.isArray(node));
  const [kind,payload,items]=node;
  if(kind==='undefined')return undefined;
  if(kind==='number'){
   check(['-0','NaN','Infinity','-Infinity'].includes(payload));
   return Number(payload);
  }
  if(kind==='bigint'){
   check(typeof payload==='string'&&payload.length<=maxDigits);
   return BigInt(payload);
  }
  if(kind==='ref'){
   check(Number.isInteger(payload)&&payload>=0&&payload<seen.length);
   return seen[payload];
  }
  const child=item=>visit(item,depth+1);
  function remember(value){seen.push(value);return value}
  if(kind==='date'){
   check(payload===null||typeof payload==='number');
   return remember(new Date(payload===null?NaN:payload));
  }
  if(kind==='buffer'){
   check(typeof payload==='string');
   return remember(Uint8Array.from(atob(payload),c=>c.charCodeAt(0)).buffer);
  }
  if(kind==='map'||kind==='set'){
   check(Array.isArray(payload));
   const value=remember(kind==='map'?new Map():new Set());
   for(const item of payload){
    if(kind==='set')value.add(child(item));
    else{
     check(Array.isArray(item));
     value.set(child(item[0]),child(item[1]));
    }
   }
   return value;
  }
  check(kind==='array'||kind==='object');
  const array=kind==='array',entries=array?items:payload;
  check(Array.isArray(entries));
  if(array)check(Number.isInteger(payload)&&payload>=0&&(slots+=payload)<=maxValues);
  const value=remember(array?[]:{});
  for(const entry of entries){
   check(Array.isArray(entry)&&typeof entry[0]==='string');
   // Define own properties even for "__proto__". Never follow inherited setters.
   Object.defineProperty(value,entry[0],{value:child(entry[1]),writable:true,enumerable:true,configurable:true});
  }
  if(array){check(value.length<=payload);value.length=payload}
  return value;
 }
 return visit(root,0);
}

// Independent of the archive encoder. Match the decoded graph directly to the
// caller's value, including references in both directions and property order.
// Read descriptors again because the caller could mutate it during Web Crypto.
function compareOriginal(original,decoded){
 const forward=new Map(),reverse=new Map();
 function compare(a,b){
  if(Object.is(a,b))return;
  check(a!==null&&b!==null&&typeof a==='object'&&typeof b==='object');
  if(forward.has(a)||reverse.has(b)){
   check(forward.get(a)===b&&reverse.get(b)===a);
   return;
  }
  forward.set(a,b);
  reverse.set(b,a);
  const proto=Object.getPrototypeOf(b);
  check(Object.getPrototypeOf(a)===proto&&Object.isExtensible(a)&&Array.isArray(a)===Array.isArray(b));
  const keys=Reflect.ownKeys(a),expected=Reflect.ownKeys(b);
  check(keys.length===expected.length);
  for(let i=0;i<keys.length;i++){
   const key=keys[i];
   check(key===expected[i]);
   const left=Object.getOwnPropertyDescriptor(a,key),right=Object.getOwnPropertyDescriptor(b,key);
   check(Object.hasOwn(left,'value')&&left.enumerable===right.enumerable&&
    left.writable===right.writable&&left.configurable===right.configurable);
   compare(left.value,right.value);
  }
  if(proto===Map.prototype||proto===Set.prototype){
   check(a.size===b.size);
   const other=b.values();
   if(proto===Set.prototype){
    for(const value of a)compare(value,other.next().value);
   }else{
    const otherKeys=b.keys();
    for(const [key,value] of a){
     compare(key,otherKeys.next().value);
     compare(value,other.next().value);
    }
   }
  }else if(proto===Date.prototype)check(Object.is(a.getTime(),b.getTime()));
  else if(proto===ArrayBuffer.prototype){
   check(!a.resizable&&a.byteLength===b.byteLength);
   const bytes=new Uint8Array(b);
   check(new Uint8Array(a).every((byte,i)=>byte===bytes[i]));
  }
 }
 compare(original,decoded);
}

// Well-formed JSON.stringify escapes isolated UTF-16 surrogates before UTF-8
// encryption. The raw original is never parsed as JSON, even for valid JSON.
function frame(source,original){
 check(original!==null&&original!==undefined);
 if(source==='damaged-idb')return header+JSON.stringify([source,encodeRecord(original)]);
 check((source==='history'||source==='damaged-local')&&typeof original==='string'&&original.length<=maxBytes);
 return header+JSON.stringify([source,original]);
}

function archive(sealed){
 check(isEncryptedBackup(sealed));
 const {format,salt,iv,data}=sealed;
 check(typeof salt==='string'&&salt.length===24&&typeof iv==='string'&&iv.length===16&&
  typeof data==='string'&&data.length<=LEGACY_BACKUP_DATA_CHARS);
 // Reject alternative Base64 spellings, padding, whitespace and ignored bits.
 for(const field of [salt,iv,data])check(btoa(atob(field))===field);
 return JSON.stringify({format:ORIGINAL_RESCUE_FORMAT,sealed:{format,salt,iv,data}});
}

async function open(text,password){
 checkPassword(password);
 check(typeof text==='string'&&text.length<=maxFileChars);
 assertLocalBackupFileSize(new TextEncoder().encode(text).byteLength);
 const {sealed}=JSON.parse(text);
 // Exact writer grammar rejects duplicate/unknown fields and ordinary backups.
 check(archive(sealed)===text);
 const plain=await decryptBackup(sealed,password);
 check(plain.startsWith(header));
 const tuple=JSON.parse(plain.slice(header.length));
 check(Array.isArray(tuple)&&tuple.length===2);
 const [source,payload]=tuple;
 const original=source==='damaged-idb'?decodeRecord(payload):payload;
 // Canonical replay catches ambiguous entries, lossy conversions and bad tags.
 check(frame(source,original)===plain);
 return {source,original,plain};
}

/** Decode for offline inspection only. Does not authorize a restore. */
export async function readOriginalRescue(text,password){
 try{
  const {source,original}=await open(text,password);
  return {source,original};
 }
 catch{throw Error('Rettungspasswort oder Originaldatensicherung ungültig.')}
}

/** Only the verified, encrypted file leaves this function. No download side effects. */
export async function createOriginalRescue(options){
 try{
  const {source,original,password,confirmation,signal}=options;
  check(!signal?.aborted&&password===confirmation);
  checkPassword(password);
  const plain=frame(source,original);
  const sealed=JSON.parse(await encryptBackup(plain,password));
  check(!signal?.aborted);
  const file=new Blob([archive(sealed)],{type:'application/json'});
  assertLocalBackupFileSize(file.size);
  const checked=await open(await file.text(),confirmation);
  check(checked.source===source&&checked.plain===plain);
  compareOriginal(original,checked.original);
  check(!signal?.aborted);
  return file;
 }catch{
  // Never expose input, parser diagnostics or provider exceptions in the UI.
  throw Error('Originaldaten konnten nicht sicher verschlüsselt und geprüft werden.');
 }
}
