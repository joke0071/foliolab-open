import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync} from 'node:fs';

// CI ships the entire src and icons trees, including files outside SW ASSETS.
// Also reject byte-identical copies of the retired worker, core and language data.
const retired=new Set([
 'bc10ae45ac08aff3ea58f5df594769850fb41602a24571ad3a00d23f9761da52',
 '48a3ee8e00924cb8c7f0cc0d099b1318fea120af56b3ee8fb3a70dd2311806c2',
 '220e2e87551edccb85519796a170469f8ab2a8055216789e3b8b1ada18b7bc2b',
 'a1b72cc25753eac167edfef5af4448a8dc34973503a2265c34c84520f896eb03'
]);
const root=new URL('../',import.meta.url);
function files(dir){
 return readdirSync(new URL(dir,root),{withFileTypes:true}).flatMap(entry=>{
  const path=dir+entry.name;
  return entry.isDirectory()?files(path+'/'):[path];
 });
}
test('the shipped app contains no local OCR runtime or loader',()=>{
 const paths=['index.html','styles.css','manifest.webmanifest','sw.js',...files('src/'),...files('icons/')];
 // The release tree may also contain files already staged before the copy.
 if(existsSync(new URL('_site/',root)))paths.push(...files('_site/'));
 for(const path of paths){
  const bytes=readFileSync(new URL(path,root));
  assert.ok(!retired.has(createHash('sha256').update(bytes).digest('hex')),path);
  if(/^(?:_site\/)?src\/ocr\/(LICENSE|NOTICE\.txt|README\.md)$/.test(path))continue;
  assert.doesNotMatch(path,/(?:^|\/)ocr\/|tesseract|\.traineddata|read-image\.js/i,path);
  if(/\.(?:[cm]?js|html|css|webmanifest)$/i.test(path)){
   assert.doesNotMatch(bytes.toString(),/\bocr\/|tesseract|TessBaseAPI|\.traineddata|read-image\.js|\breadScreenshot\b|\bimageSuggestions\b/i,path);
  }
 }
});
