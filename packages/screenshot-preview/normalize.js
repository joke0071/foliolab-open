// Local media limits from #709 (1661d452). Only inspect container headers here.
// Browser codecs own pixel decoding, orientation and encoding.
const maxBytes=12_000_000, maxPixels=16_000_000, maxPng=2_097_152;
const inspectors=new Map([['image/png',inspectPng],['image/jpeg',inspectJpeg],['image/webp',inspectWebp]]);
class TooLarge extends RangeError {}

function requireMedia(ok){
 if(!ok)throw Error('media');
}
function withinLimit(ok){
 if(!ok)throw new TooLarge();
}
function dimensions(w,h){
 requireMedia(w>0 && h>0);
 withinLimit(w*h<=maxPixels);
 return [w,h];
}
function tag(data,i){
 return String.fromCharCode(...new Uint8Array(data.buffer,i,4));
}

// On the freshly encoded RGB(A) PNG retain only the essential chunks, even
// when the browser adds resolution or colour metadata. Never edit an input.
function inspectPng(data,strip=false){
 requireMedia(data.getUint32(0)===0x89504e47 && data.getUint32(4)===0x0d0a1a0a &&
  tag(data,12)==='IHDR' && data.getUint32(8)===13);
 const size=dimensions(data.getUint32(16),data.getUint32(20));
 const bytes=new Uint8Array(data.buffer);
 let written=8, pixels=false;
 for(let i=8;i<bytes.length;){
  const length=data.getUint32(i), kind=tag(data,i+4), end=i+12+length;
  requireMedia(end<=bytes.length && (i===8 || kind!=='IHDR') && !['acTL','fcTL','fdAT'].includes(kind));
  if(kind==='IDAT' && length)pixels=true;
  if(strip && ['IHDR','IDAT','IEND'].includes(kind)){
   bytes.copyWithin(written,i,end);
   written+=end-i;
  }
  if(kind==='IEND'){
   requireMedia(pixels && !length && end===bytes.length);
   return strip?bytes.subarray(0,written):size;
  }
  i=end;
 }
 throw Error('media');
}

function inspectJpeg(data){
 const bytes=new Uint8Array(data.buffer);
 requireMedia(data.getUint16(0)===0xffd8);
 let size, scan=false;
 for(let i=2;i<bytes.length;){
  if(scan)i=bytes.indexOf(0xff,i);
  requireMedia(i>=0 && bytes[i]===0xff);
  while(bytes[i]===0xff)i++;
  const marker=bytes[i++];
  if(scan && (marker===0 || (marker>=0xd0 && marker<=0xd7)))continue;
  if(marker===0xd9){
   requireMedia(scan && size && i===bytes.length);
   return size;
  }
  const length=data.getUint16(i);
  requireMedia(length>=2 && i+length<=bytes.length);
  if(marker>=0xc0 && marker<=0xcf && marker!==0xc4){
   requireMedia(!size && marker<=0xc2 && length>=8);
   size=dimensions(data.getUint16(i+5),data.getUint16(i+3));
  }else if(marker===0xda){
   requireMedia(size);
   scan=true;
  }else{
   // Tables, restart interval, comments and APP segments, excluding multi-picture JPEG.
   requireMedia([0xc4,0xdb,0xdd,0xfe].includes(marker) || (marker>=0xe0 && marker<=0xef));
   requireMedia(marker!==0xe2 || length<6 || tag(data,i+2)!=='MPF\0');
  }
  i+=length;
 }
 throw Error('media');
}

function inspectWebp(data){
 requireMedia(tag(data,0)==='RIFF' && tag(data,8)==='WEBP' && data.getUint32(4,true)===data.byteLength-8);
 let canvas, frame;
 for(let i=12;i<data.byteLength;){
  const kind=tag(data,i), length=data.getUint32(i+4,true), start=i+8, end=start+length+(length%2);
  requireMedia(end<=data.byteLength && kind!=='ANIM' && kind!=='ANMF');
  if(kind==='VP8X'){
   requireMedia(i===12 && length===10 && !(data.getUint8(start)&2));
   const u24=j=>data.getUint16(j,true)+65536*data.getUint8(j+2);
   canvas=dimensions(1+u24(start+4),1+u24(start+7));
  }else if(kind==='VP8 ' || kind==='VP8L'){
   requireMedia(!frame);
   if(kind==='VP8 '){
    requireMedia(length>=10 && (data.getUint32(start+2)&0xffffff)===0x9d012a);
    frame=dimensions(data.getUint16(start+6,true)&0x3fff,data.getUint16(start+8,true)&0x3fff);
   }else{
    requireMedia(length>=5 && data.getUint8(start)===0x2f);
    const bits=data.getUint32(start+1,true);
    frame=dimensions(1+(bits&0x3fff),1+((bits>>>14)&0x3fff));
   }
  }
  i=end;
 }
 requireMedia(frame && (!canvas || (canvas[0]===frame[0] && canvas[1]===frame[1])));
 return frame;
}

const abortError=()=>new DOMException('Abgebrochen.','AbortError');
function checkAbort(signal){
 if(signal?.aborted)throw abortError();
}

async function decode(file,signal){
 requireMedia(file instanceof Blob);
 const {type,size}=file;
 const inspect=inspectors.get(type);
 requireMedia(inspect && size);
 withinLimit(size<=maxBytes);
 const data=new DataView(await file.arrayBuffer());
 checkAbort(signal);
 requireMedia(data.byteLength===size);
 const [w,h]=inspect(data);
 // Decode exactly the bytes checked, without a filename, URL or DOM element.
 const bitmap=await createImageBitmap(new Blob([data],{type}),{imageOrientation:'from-image'});
 try{
  checkAbort(signal);
  const [width,height]=dimensions(bitmap.width,bitmap.height);
  requireMedia((width===w && height===h) || (width===h && height===w));
  const scale=Math.min(1,2048/Math.max(width,height),Math.sqrt(4_000_000/(width*height)));
  const fit=n=>Math.max(1,Math.floor(n*scale));
  const canvas=new OffscreenCanvas(fit(width),fit(height));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas;
 }finally{bitmap.close();}
}

function pngBase64(bytes){
 if(typeof bytes.toBase64==='function')return bytes.toBase64();
 requireMedia(typeof btoa==='function');
 // Full blocks are multiples of three, so only the last can need padding.
 const block=12_288;
 let encoded='';
 for(let i=0;i<bytes.length;i+=block){
  const end=Math.min(i+block,bytes.length);
  let binary='';
  for(let j=i;j<end;j++)binary+=String.fromCharCode(bytes[j]);
  encoded+=btoa(binary);
 }
 return encoded;
}

async function encode(canvas,signal){
 try{
  checkAbort(signal);
  const png=await canvas.convertToBlob({type:'image/png'});
  checkAbort(signal);
  requireMedia(png.type==='image/png' && png.size);
  withinLimit(png.size<=maxPng);
  const output=new DataView(await png.arrayBuffer());
  checkAbort(signal);
  requireMedia(output.getUint32(16)===canvas.width && output.getUint32(20)===canvas.height &&
   [2,6].includes(output.getUint8(25)));
  return pngBase64(inspectPng(output,true));
 }finally{canvas.width=canvas.height=0;}
}

async function prepare(pending,count,results,signal){
 for(let image=1;image<=count;image++){
  if(image>16){results.push({image,error:'overflow'});continue;}
  try{
   const png=await encode(await decode(pending.shift(),signal),signal);
   checkAbort(signal);
   results.push({image,png});
  }catch(error){
   checkAbort(signal);
   results.push({image,error:error instanceof TooLarge?'too_large':'media'});
  }
 }
 return results;
}

// Snapshot a FileList or Blob array. Return only 1-based positions and either
// canonical PNG base64 or a local issue. Abort discards the entire selection.
export async function normalizeScreenshots(files,{signal}={}){
 checkAbort(signal);
 const count=files.length;
 if(!Number.isSafeInteger(count) || count<1)throw RangeError('Mindestens ein Bild auswählen.');
 const pending=Array.prototype.slice.call(files,0,16), results=[];
 files=null;
 if(!signal)return prepare(pending,count,results);

 // Native codec promises cannot be cancelled. Release the queue immediately;
 // a late bitmap or canvas still goes through its own cleanup above.
 let stop;
 const cancelled=new Promise((_,reject)=>{
  stop=()=>{
   pending.length=results.length=0;
   reject(abortError());
  };
  signal.addEventListener('abort',stop,{once:true});
 });
 try{return await Promise.race([prepare(pending,count,results,signal),cancelled]);}
 finally{signal.removeEventListener('abort',stop);}
}
