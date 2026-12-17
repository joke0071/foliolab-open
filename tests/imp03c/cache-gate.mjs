import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {register} from './register.mjs';

const test=register(import.meta.url);
const cwd=fileURLToPath(new URL('../..',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'});
const base='ec43fbe4bea38d8baf932ecf5c7055d8c08decc5';
test('PWA – cache revision gate from .github/workflows/import.yml for the full diff',()=>{
  const workflow=readFileSync(resolve(cwd,'.github/workflows/import.yml'),'utf8');
  assert.match(workflow,/Shipped app assets changed without a new PWA cache revision/);
  const shipped=git('diff','--name-only',base,'--','index.html','styles.css','manifest.webmanifest','src','icons').trim();
  if(!shipped)return;
  const previous=git('show',base+':sw.js').match(/^const CACHE=.*$/m)?.[0];
  const current=readFileSync(resolve(cwd,'sw.js'),'utf8').match(/^const CACHE=.*$/m)?.[0];
  assert.ok(previous&&current&&previous!==current,JSON.stringify({previous,current,changed:shipped.split('\n')}));
});
