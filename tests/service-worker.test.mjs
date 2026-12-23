import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

// The cache-first PWA can serve old modules indefinitely if a new import is
// omitted from the installation assets or the shell version is not bumped.
test('service worker precaches every first-party JS module for offline startup',()=>{
 const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
 assert.match(sw,/const CACHE='foliolab-open-v\d+';/);
 const assets=JSON.parse(sw.match(/const ASSETS=(\[[^\n]+\]);/)[1].replaceAll("'",'"'));
 const cached=assets.filter(path=>path.startsWith('./src/')&&path.endsWith('.js'));
 // Only the two legacy OCR scripts are optional, on-demand worker resources.
 const optional=new Set(['ocr/read-image.js','ocr/tesseract-core-lstm.js']);
 const modules=readdirSync(new URL('../src/',import.meta.url),{recursive:true})
  .map(name=>name.replaceAll('\\','/'))
  .filter(name=>name.endsWith('.js')&&!optional.has(name))
  .map(name=>'./src/'+name);
 assert.deepEqual(cached.sort(),modules.sort(),'Offline JS inventory must match src exactly');
 for(const required of ['index.html','styles.css','manifest.webmanifest']){
  assert.ok(assets.includes('./'+required),'Missing offline asset '+required);
 }
});
