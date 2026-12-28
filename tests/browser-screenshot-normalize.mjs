// SETUP_BINARY=/usr/bin/chromium node tests/browser-screenshot-normalize.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchScreenshotBrowser} from './screenshot-browser.mjs';

const source=readFileSync(new URL('../src/screenshot-preview/normalize.js',import.meta.url));
const browser=await launchScreenshotBrowser();
try{
 const page=await browser.newPage({serviceWorkers:'block',offline:true});
 const requests=[];
 await page.route('**/*',route=>{requests.push(route.request().method());return route.abort();});
 const evidence=await page.evaluate(async code=>{
  const {normalizeScreenshots,fitScreenshot,imageBudget}=await import('data:text/javascript;base64,'+code);
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const image=async(width,height,type='image/png')=>{
   const canvas=new OffscreenCanvas(width,height);
   const ctx=canvas.getContext('2d');
   ctx.fillStyle='red';
   ctx.fillRect(0,0,width,height);
   const blob=await canvas.convertToBlob({type});
   canvas.width=0;
   return blob;
  };
  const decode=createImageBitmap.bind(window);
  const fromBase64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  const verify=async(item,index,width,height)=>{
   check(Object.keys(item).join()==='image,png' && item.image===index,'unexpected result fields');
   const bytes=fromBase64(item.png);
   check(bytes.length<=2_097_152 && btoa(atob(item.png))===item.png,'PNG budget / canonical base64');
   const data=new DataView(bytes.buffer);
   check(bytes[24]===8 && bytes[25]===2 && !bytes[26] && !bytes[27] && !bytes[28],'RGB8 only');
   const chunks=[];
   for(let i=8;i<bytes.length;i+=12+data.getUint32(i)){
    const kind=String.fromCharCode(...bytes.slice(i+4,i+8));
    chunks.push(kind);
   }
   check(chunks.join()==='IHDR,IDAT,IEND','chunk profile');
   const stream=new Blob([bytes.slice(41,-16)]).stream().pipeThrough(new DecompressionStream('deflate'));
   const raw=new Uint8Array(await new Response(stream).arrayBuffer());
   const stride=width*3+1;
   check(raw.length===stride*height,'row length');
   for(let i=0;i<raw.length;i+=stride)check(raw[i]===1,'Sub on every row');
   const bitmap=await decode(new Blob([bytes],{type:'image/png'}));
   check(bitmap.width===width && bitmap.height===height,'wrong orientation or scale');
   const ctx=new OffscreenCanvas(1,1).getContext('2d');
   ctx.drawImage(bitmap,0,0,1,1);
   check(ctx.getImageData(0,0,1,1).data[0]>220,'missing red pixel');
   bitmap.close();
  };
  const png=await image(5,3), jpeg=await image(5,3,'image/jpeg');
  // Synthetic EXIF APP1 with orientation 6 (90 degrees clockwise).
  const exif=Uint8Array.of(255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,
   1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0);
  const rotated=new File([jpeg.slice(0,2),exif,jpeg.slice(2)],'private.jpg',{type:jpeg.type});
  // Synthetic 2x1 solid colours: lossless WebP and two-frame APNG/WebP.
  const fixture=(type,base64)=>new Blob([fromBase64(base64)],{type});
  // A fixed red 5×3 VP8X fixture keeps the malformed-dimension check independent of canvas encoders.
  const webp=fixture('image/webp','UklGRi4AAABXRUJQVlA4WAoAAAAAAAAABAAAAgAAVlA4TA8AAAAvBIAAAAcQ/Y/+ByKi/wEA');
  const lossless=fixture(webp.type,'UklGRhwAAABXRUJQVlA4TA8AAAAvAQAAAAcQ/Y/+ByKi/wEA');
  const animatedPng=fixture(png.type,'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAACAAAAAQAAAAAAAAAAAAEACgAA+Sm2eQAAAA9JREFUeJxj/M/AwMDAAAAGCAEBy0d2dQAAABpmY1RMAAAAAQAAAAIAAAABAAAAAAAAAAAAAQAKAABiWlytAAAAE2ZkQVQAAAACeJxjZGhgYGBgAAACjgCCESvdYQAAAABJRU5ErkJggg==');
  const animatedWebp=fixture(webp.type,'UklGRsYAAABXRUJQVlA4WAoAAAACAAAAAQAAAAAAQU5JTQYAAAAAAAAAAABBTk1GSgAAAAAAAAAAAAEAAAAAAGQAAAJWUDggMgAAADABAJ0BKgIAAQABQCYloAADcAD+8ut///mwP/bz/wR6Af//0uD//pcH//S4P/SkAAAAQU5NRkgAAAAAAAAAAAABAAAAAABkAAAAVlA4IDAAAAA0AQCdASoCAAEAAAAmJaAAA3AA/vNpl//5sD/yD/5B9/v//00j/+mkf/00j5TQAAA=');
  const seen=[];
  let active=0, peak=0;
  window.createImageBitmap=async(...args)=>{
   peak=Math.max(peak,++active);
   try{
    const bitmap=await decode(...args);
    seen.push(bitmap);
    return bitmap;
   }finally{active--;}
  };
  const valid=await normalizeScreenshots([png,rotated,webp,lossless]);
  check(peak===1 && seen.length===4 && seen.every(b=>!b.width),'serial bitmap release');
  await verify(valid[0],1,5,3);
  await verify(valid[1],2,3,5);
  await verify(valid[2],3,5,3);
  await verify(valid[3],4,2,1);

  const oversized=new Blob([new Uint8Array(12_000_001)],{type:png.type});
  let read=false;
  oversized.arrayBuffer=()=>{read=true;throw Error('must not read');};
  const change=async(blob,offset,value)=>{
   const data=await blob.arrayBuffer();
   new DataView(data).setUint32(offset,value);
   return new Blob([data],{type:blob.type});
  };
  const hugeJpeg=new Blob([Uint8Array.of(255,216,255,192,0,8,8,15,160,15,161,1,255,217)],{type:jpeg.type});
  const invalid=[animatedPng,animatedWebp,new Blob([png],{type:jpeg.type}),new Blob([png],{type:'image/gif'}),
   new Blob([png,'tail'],{type:png.type}),new Blob([jpeg,jpeg],{type:jpeg.type}),png.slice(0,24,png.type),
   new Blob([],{type:png.type}),null,oversized,hugeJpeg,await change(png,16,5_333_334),
   await change(lossless,21,0xffffffff),await change(webp,24,0xffffff00)];
  const mixed=await normalizeScreenshots([...invalid,png]);
  check(!read && seen.length===5,'invalid file reached decoder or oversized file read');
  invalid.forEach((_,i)=>check(JSON.stringify(mixed[i])===JSON.stringify({
   image:i+1,error:i<9?'media':'too_large'
  }),'wrong rejection '+i));
  await verify(mixed.at(-1),invalid.length+1,5,3);
  const batch=await normalizeScreenshots([...Array(16).fill(png),oversized,oversized]);
  check(batch.length===18 && !read && batch.slice(16).every(x=>x.error==='overflow' && !x.png),'overflow');
  await verify(batch[15],16,5,3);

  // Reach exactly 12 MB with valid JPEG comment segments.
  const pad=new Uint8Array(12_000_000-jpeg.size);
  for(let i=0;i<pad.length;){
   const n=Math.min(60_000,pad.length-i);
   pad.set([255,254,(n-2)>>8,n-2],i);
   i+=n;
  }
  const exact=new Blob([jpeg.slice(0,2),pad,jpeg.slice(2)],{type:jpeg.type});
  const limits=await normalizeScreenshots([exact,await image(4000,4000),await image(4096,1024)]);
  await verify(limits[0],1,5,3);
  await verify(limits[1],2,2000,2000);
  await verify(limits[2],3,2048,512);
  const noise=new OffscreenCanvas(1024,1024), ctx=noise.getContext('2d');
  const pixels=ctx.createImageData(1024,1024);
  for(let i=0;i<pixels.data.length;i+=65536)crypto.getRandomValues(pixels.data.subarray(i,i+65536));
  for(let i=3;i<pixels.data.length;i+=4)pixels.data[i]=255;
  ctx.putImageData(pixels,0,0);
  const tooBig=await noise.convertToBlob();
  noise.height=666;
  ctx.putImageData(pixels,0,0);
  const nearLimit=await noise.convertToBlob();
  const [reference]=await normalizeScreenshots([nearLimit]);
  const length=atob(reference.png).length;
  check(length>2_000_000 && length<=2_097_152,'near-limit fixture');

  // Exercise the original module with both modern methods absent, including
  // on engines where they were never installed.
  delete Uint8Array.prototype.toBase64;
  delete Uint8Array.fromBase64;
  const standard=window.btoa.bind(window), blocks=[];
  window.btoa=binary=>{blocks.push(binary.length);return standard(binary);};
  const [big]=await normalizeScreenshots([tooBig]);
  check(big.error==='too_large' && !big.png && !blocks.length,'budget before base64');
  const [legacy]=await normalizeScreenshots([nearLimit]);
  check(blocks.length===Math.ceil(length/12_288) &&
   blocks.every((n,i)=>n===Math.min(12_288,length-i*12_288)),'fallback block boundaries');
  check(legacy.png===reference.png && legacy.png===standard(atob(legacy.png)),'canonical fallback padding');
  window.btoa=undefined;
  const [missing]=await normalizeScreenshots([png]);
  check(missing.error==='media' && !('png' in missing),'missing encoders must fail closed');
  window.btoa=standard;
  const [small]=await normalizeScreenshots([png]);
  check(small.png===valid[0].png,'single-block fallback');

  // A decoder failure, excessive size or geometry mismatch must not leak pixels or raw errors.
  let calls=0;
  window.createImageBitmap=async()=>{
   if(++calls===1)throw Error('private.jpg');
   return {width:calls===2?6_000_000:6,height:3,close(){active++;}};
  };
  const failed=await normalizeScreenshots([png,png,png]);
  check(failed.map(x=>x.error).join()==='media,too_large,media' && active===2,'post-decode checks');
  const abort=async controller=>{
   try{await normalizeScreenshots([png,png],{signal:controller.signal});}
   catch(e){if(e.name==='AbortError')return;}
   throw Error('abort returned results');
  };
  const before=new AbortController();
  before.abort();
  await abort(before);
  check(calls===3,'pre-abort started decode');
  const during=new AbortController();
  const late=await decode(png);
  let finish;
  window.createImageBitmap=()=>{
   calls++;
   during.abort();
   return new Promise(resolve=>{finish=resolve;});
  };
  await abort(during);
  check(late.width===5,'did not abort while decoding');
  finish(late);
  await new Promise(resolve=>setTimeout(resolve,0));
  check(calls===4 && late.width===0,'late decode retained or next image started');
  window.createImageBitmap=decode;
  const proto=Object.getPrototypeOf(ctx),encode=window.CompressionStream,readPixels=proto.getImageData;
  const encoding=new AbortController();
  let canvas,count=0,encoded;
  const readBody=Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer=function(){
   const body=readBody.call(this);
   if(count===2)encoded=body;
   return body;
  };
  proto.getImageData=function(...args){
   canvas=this.canvas;
   return readPixels.apply(this,args);
  };
  window.CompressionStream=class extends encode{
   constructor(format){
    super(format);
    if(++count===2)encoding.abort();
   }
  };
  try{await abort(encoding);}
  finally{Response.prototype.arrayBuffer=readBody;}
  // The selection can abort before the stream read settles and encode runs its finally.
  check(encoded,'missing second stream read');
  await Promise.allSettled([encoded]);
  check(count===2 && !canvas.width && !canvas.height,'late encoding or previous result retained');
  proto.getImageData=function(...args){
   const pixels=readPixels.apply(this,args);
   pixels.data[3]=0;
   return pixels;
  };
  check((await normalizeScreenshots([png]))[0].error==='media','unflattened alpha must fail closed');
  proto.getImageData=readPixels;
  window.CompressionStream=undefined;
  check((await normalizeScreenshots([png]))[0].error==='media','missing compression');
  window.CompressionStream=encode;
  const srgb=Uint8Array.of(0,0,0,1,115,82,71,66,0,174,206,28,233);
  const tagged=new Blob([png.slice(0,33),srgb,png.slice(33)],{type:png.type});
  await verify((await normalizeScreenshots([tagged]))[0],1,5,3);
  const test=new OffscreenCanvas(320,32),g=test.getContext('2d');
  g.fillStyle='rgba(22,66,134,0.4)';
  g.fillRect(5,3,40,25);
  g.fillStyle='#233147';
  g.font='10px monospace';
  g.fillText('0,00001083 × 12.345,67  −1,09 %',10,20);
  const source=await test.convertToBlob();
  const [result]=await normalizeScreenshots([source]);
  const render=async blob=>{
   const b=await decode(blob),ctx=new OffscreenCanvas(320,32).getContext('2d');
   ctx.fillStyle='white';ctx.fillRect(0,0,320,32);
   ctx.drawImage(b,0,0);b.close();
   return ctx.getImageData(0,0,320,32).data;
  };
  const expected=await render(source),actual=await render(new Blob([fromBase64(result.png)],{type:png.type}));
  check(actual.every((v,i)=>v===expected[i]),'white background and small digits');
  // The byte cap must shrink noisy images even after the geometry cap.
  let previews=0;
  const noisy=await decode(nearLimit);
  const fitted=await fitScreenshot(noisy,{x:0,y:0,width:noisy.width,height:noisy.height},undefined,bytes=>{
   previews++;
   check(bytes.length<=imageBudget.bytes,'preview before final pass');
  });
  noisy.close();
  check(previews===1 && fitted.bytes===atob(fitted.png).length &&
   fitted.width*fitted.height<imageBudget.pixels/2,'byte-constrained reduction');
  // A solid test image cannot detect a crop from the opposite corner.
  const quadrants=new OffscreenCanvas(240,128),paint=quadrants.getContext('2d');
  for(const [i,colour] of ['red','lime','blue','yellow'].entries()){
   paint.fillStyle=colour;paint.fillRect(120*(i%2),64*Math.floor(i/2),120,64);
  }
  const jpg=await quadrants.convertToBlob({type:'image/jpeg',quality:1});
  for(const orientation of [6,8]){
   const tag=exif.slice();tag[28]=orientation;
   const file=new Blob([jpg.slice(0,2),tag,jpg.slice(2)],{type:jpg.type});
   const [item]=await normalizeScreenshots([file],{choose:bitmap=>
    fitScreenshot(bitmap,{x:107,y:229,width:21,height:11})});
   check(item.cropped && item.width===21 && item.height===11,'oriented bounds');
   const corner=await decode(new Blob([fromBase64(item.png)],{type:png.type}));
   paint.drawImage(corner,0,0);corner.close();
   const rgb=paint.getImageData(0,0,21,11).data;
   for(let i=0;i<rgb.length;i+=4)
    check(rgb[i]<10 && rgb[i+(orientation===6?1:2)]>245 && rgb[i+(orientation===6?2:1)]<10,
     'wrong bottom-right pixels for EXIF '+orientation);
  }
  const edge=new OffscreenCanvas(1004,1004),brush=edge.getContext('2d');
  brush.fillStyle='red';brush.fillRect(0,0,1004,1004);
  brush.fillStyle='lime';brush.fillRect(2,2,1000,1000);
  const bitmap=await decode(edge);
  const cropped=await fitScreenshot(bitmap,{x:2,y:2,width:1000,height:1000});
  bitmap.close();
  check(cropped.cropped && cropped.width===600 && cropped.height===600,'selected geometry');
  const part=await decode(new Blob([fromBase64(cropped.png)],{type:'image/png'}));
  brush.drawImage(part,0,0);
  part.close();
  const resultPixels=brush.getImageData(0,0,600,600).data;
  for(let i=0;i<resultPixels.length;i+=4)
   check(!resultPixels[i] && resultPixels[i+1]>250 && !resultPixels[i+2],'colour outside crop');
  check(!document.body.children.length && !performance.getEntriesByType('resource').length,'DOM or resource use');
  return {bytes:length,blocks:blocks.length,missingEncoders:missing.error};
 },source.toString('base64'));
 assert.deepEqual(requests,[]);
 console.log(browser.browserType().name()+' '+browser.version()+' · synthetic normalization, limits, rejection, cleanup and abort OK');
 console.log('Canonical btoa fallback OK',evidence);
}finally{await browser.close();}
