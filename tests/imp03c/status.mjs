import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cases} from './catalog.mjs';

// This inventory only routes failures. It never changes the assertion or its exit code.
export const open=new Map(Object.entries(JSON.parse(readFileSync(new URL('./open.json',import.meta.url)))));
for(const name of open.keys())if(!cases.has(name))throw Error('Missing open test: '+name);
export function fingerprint(e){
 if(e.code!=='ERR_ASSERTION')return null;
 const site=e.stack.split('\n').find(line=>line.includes('/tests/imp03c/'));
 if(!site)return null;
 const location=site.split('/tests/imp03c/')[1].split(')')[0];
 const digest=createHash('sha256').update(JSON.stringify([e.actual,e.expected])).digest('hex').slice(0,16);
 return [location,e.operator,digest].join('/');
}
