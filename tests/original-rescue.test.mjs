import test from 'node:test';
import assert from 'node:assert/strict';
import {createOriginalRescue,readOriginalRescue,ORIGINAL_RESCUE_FORMAT} from '../src/original-rescue.js';
import {encryptBackup,isEncryptedBackup} from '../src/crypto-backup.js';
import {isPasswordBackup} from '../src/backup-vault.js';
import {LEGACY_BACKUP_DATA_CHARS} from '../src/backup-limits.js';

const password='synthetic-rescue-only',marker='LOCAL-ACCESS-SYNTHETIC',address='SYNTHETIC-WALLET-LINK';
const raw='\ufeff \r\n{"duplicate":1, "duplicate":2, "bad":"'+marker+'\u0000e\u0301|é|\ud800!\udfff|😀\n';
const options={source:'history',original:raw,password,confirmation:password};
const create=patch=>createOriginalRescue({...options,...patch});
const record=original=>create({source:'damaged-idb',original});
const denied=promise=>assert.rejects(promise,{message:'Originaldaten konnten nicht sicher verschlüsselt und geprüft werden.'});
const invalid=(text,pw=password)=>assert.rejects(readOriginalRescue(text,pw),{message:'Rettungspasswort oder Originaldatensicherung ungültig.'});

test('both opaque sources preserve every UTF-16 code unit without parsing or rewriting',async()=>{
 const original=raw+Array.from({length:65536},(_,i)=>String.fromCharCode(i)).join('|');
 for(const source of ['history','damaged-local']){
  const file=await create({source,original}),text=await file.text();
  assert.equal(file.type,'application/json');
  assert.equal(Buffer.byteLength(text),file.size);
  assert.deepEqual(await readOriginalRescue(text,password),{source,original});
  const archive=JSON.parse(text);
  assert.deepEqual(Object.keys(archive),['format','sealed']);
  assert.equal(archive.format,'foliolab-open-original-rescue-v1');
  assert.equal(isEncryptedBackup(archive)||isPasswordBackup(archive),false);
  for(const item of [password,marker,source])assert.ok(!text.includes(item));
 }
});

test('schema 3 unverified record retains local fields, arbitrary names, order, holes, graph and scalar types',async()=>{
 const key={positionId:'z'},link={address,raw};
 const sparse=new Array(9);
 sparse[2]=undefined;sparse.extra='preserve';
 const original={schemaVersion:3,revision:{sequence:42,linkCount:2},raw,
  settings:{apiKey:marker},walletLinks:new Map([['z',link],['a',{address:'SECOND-LINK'}]]),
  ['__proto__']:{untouched:true},constructor:'not a callable',toJSON:'data',
  [raw]:false,sparse,special:[null,undefined,NaN,Infinity,-Infinity,-0,3.14159,1n<<120n],
  date:new Date(-123),badDate:new Date(NaN),buffer:new Uint8Array([0,127,255]).buffer,
  refs:new Map([[key,new Set([key,link,undefined])]]),key};
 original.self=original;
 const text=await (await record(original)).text();
 for(const item of [password,address,marker,'walletLinks','apiKey','damaged-idb'])assert.ok(!text.includes(item));
 const result=await readOriginalRescue(text,password),out=result.original;
 assert.equal(result.source,'damaged-idb');
 assert.deepEqual([...out.walletLinks.keys()],['z','a']);
 assert.strictEqual(out.self,out);
 assert.deepEqual([...out.refs.get(out.key)],[key,link,undefined]);
 assert.ok(out.refs.get(out.key).has(out.walletLinks.get('z')));
 assert.ok(Object.is(out.special[5],-0)&&Number.isNaN(out.badDate.getTime()));
 assert.ok(!(0 in out.sparse)&&2 in out.sparse&&out.sparse.length===9);
 assert.strictEqual(Object.getPrototypeOf(out),Object.prototype);
 assert.ok(Object.hasOwn(out,'__proto__')&&Object.prototype.untouched===undefined);
 assert.deepEqual(Object.keys(out),Object.keys(original));
 assert.deepEqual({...out,self:null,badDate:null},{...original,self:null,badDate:null});
 assert.strictEqual(original.walletLinks.get('z'),link);
});

test('no file on cancellation, omitted/invalid passwords, mutation or failed readback',async t=>{
 for(const value of [undefined,null,'','short',' '.repeat(12),password+'\udfff',password+'\0']){
  await denied(create({password:value,confirmation:value}));
 }
 for(const confirmation of [null,undefined,'',password+' '])await denied(create({confirmation}));
 const controller=new AbortController();
 const pending=create({signal:controller.signal});
 controller.abort();
 await denied(pending);
 await denied(create({signal:controller.signal}));
 const original={walletLinks:new Map([['a',{address}]])};
 const saving=record(original);
 original.walletLinks.get('a').address='CHANGED';
 await denied(saving);
 const shared={n:1},changed={left:shared,right:shared};
 const alias=record(changed);
 changed.right={n:1};
 await denied(alias);
 let called=false;
 const replaced=record(changed);
 Object.defineProperty(changed,'right',{get(){called=true;return shared}});
 await denied(replaced);
 assert.equal(called,false);
 const decrypt=crypto.subtle.decrypt.bind(crypto.subtle);
 const spy=t.mock.method(crypto.subtle,'decrypt',async(...args)=>{
  const plain=await decrypt(...args);
  const bytes=new Uint8Array(plain);
  bytes[bytes.indexOf(76)]=77; // valid frame, different original marker
  return plain;
 });
 await denied(create());
 assert.equal(spy.mock.callCount(),1);
 spy.mock.mockImplementation(()=>{throw Error(marker)});
 await denied(create());
});

test('unsupported values and excessive depth, slots, count or digits are refused without invoking user code',async()=>{
 let called=false;
 const map=new Map();map.extra=marker;
 let deep={};
 for(let i=0;i<101;i++)deep={deep};
 for(const value of [undefined,null,deep,{get x(){called=true;return marker}},
  {toJSON(){called=true}},map,{[Symbol()]:1},new Uint8Array(1),new DataView(new ArrayBuffer(4)),
  /re/,new Blob(),new Error(marker),new WeakSet(),Object.preventExtensions({}),new (class Other{})(),
  Object.defineProperty({},'hidden',{value:marker}),new Array(100001),
  [new Array(50000),new Array(50000)],new Array(100000).fill(null),10n**4096n]){
  await denied(record(value));
 }
 for(const patch of [{source:'unknown'},{original:null},{original:{raw}},{original:undefined}])await denied(create(patch));
 assert.equal(called,false);
});

test('strict authenticated identity, fresh randomness, canonical envelope and tagged record grammar',async()=>{
 const text=await (await create()).text(),a=JSON.parse(text),b=JSON.parse(await (await create()).text());
 for(const key of ['salt','iv','data'])assert.notEqual(a.sealed[key],b.sealed[key]);
 await invalid(text,password+'x');
 await invalid(text,null);
 await invalid(text,'');
 await invalid(text.replace('{','{"format":"decoy",'));
 await invalid(JSON.stringify({...a,format:'foliolab-open-encrypted-v1'}));
 await invalid(JSON.stringify({...a,extra:marker}));
 await invalid(JSON.stringify(a.sealed));
 await invalid(JSON.stringify({...a,sealed:{...a.sealed,iv:b.sealed.iv}}));
 await invalid(JSON.stringify({...a,sealed:{...a.sealed,data:' '+a.sealed.data}}));
 const wrap=async plain=>JSON.stringify({...a,sealed:JSON.parse(await encryptBackup(plain,password))});
 await invalid(await wrap(raw));
 const prefix=ORIGINAL_RESCUE_FORMAT+'\n';
 for(const tuple of [['unknown',raw],['history',{}],['damaged-idb',['bogus']],
  ['damaged-idb',['ref',0]],['damaged-idb',['map',[[1,'x'],[1,'y']]]],
  ['damaged-idb',['object',[['x',1],['x',2]]]],['damaged-idb',['array',4e9,[]]]]){
  await invalid(await wrap(prefix+JSON.stringify(tuple)));
 }
});

test('actual v1 Base64/GCM boundary includes authenticated framing, escaping and UTF-8 bytes',async()=>{
 const overhead=Buffer.byteLength(ORIGINAL_RESCUE_FORMAT+'\n'+JSON.stringify(['history','']));
 const max=3*(LEGACY_BACKUP_DATA_CHARS/4)-16-overhead;
 const original='€\ud800'+'a'.repeat(max-9);
 const text=await (await create({original})).text();
 assert.equal(JSON.parse(text).sealed.data.length,LEGACY_BACKUP_DATA_CHARS);
 assert.ok((await readOriginalRescue(text,password)).original===original);
 await denied(create({original:original+'a'}));
 await denied(record({raw:original}));
 await invalid('a'.repeat(LEGACY_BACKUP_DATA_CHARS+257));
});
