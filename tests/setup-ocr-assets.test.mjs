import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

test('Local OCR matches the reviewed core binaries and integer model',()=>{
 const assets=[
  ['tesseract-core-lstm.js',124747,'48a3ee8e00924cb8c7f0cc0d099b1318fea120af56b3ee8fb3a70dd2311806c2'],
  ['tesseract-core-lstm.wasm',2871085,'220e2e87551edccb85519796a170469f8ab2a8055216789e3b8b1ada18b7bc2b'],
  ['deu.traineddata',2070514,'a1b72cc25753eac167edfef5af4448a8dc34973503a2265c34c84520f896eb03']
 ];
 for(const [name,length,hash] of assets){
  const bytes=readFileSync(new URL('../src/ocr/'+name,import.meta.url));
  assert.equal(bytes.length,length,name);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash,name);
 }
});
