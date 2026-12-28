// Local media limits from #709 (1661d452). Browser codecs decode and orient.
// Emit only opaque RGB8, Sub-filtered rows and one zlib stream.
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

function inspectPng(data){
 requireMedia(data.getUint32(0)===0x89504e47 && data.getUint32(4)===0x0d0a1a0a &&
  tag(data,12)==='IHDR' && data.getUint32(8)===13);
 const size=dimensions(data.getUint32(16),data.getUint32(20));
 const bytes=new Uint8Array(data.buffer);
 let pixels=false;
 for(let i=8;i<bytes.length;){
  const length=data.getUint32(i), kind=tag(data,i+4), end=i+12+length;
  requireMedia(end<=bytes.length && (i===8 || kind!=='IHDR') && !['acTL','fcTL','fdAT'].includes(kind));
  if(kind==='IDAT' && length)pixels=true;
  if(kind==='IEND'){
   requireMedia(pixels && !length && end===bytes.length);
   return size;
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

async function decode(file,signal,choose,image){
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
  if(choose)return await choose(bitmap,image,signal);
  const scale=Math.min(1,2048/Math.max(width,height),Math.sqrt(4_000_000/(width*height)));
  const fit=n=>Math.max(1,Math.floor(n*scale));
  const canvas=new OffscreenCanvas(fit(width),fit(height));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  return {png:pngBase64(await encode(canvas,signal))};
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

const crcTable=Uint32Array.from({length:256},(_,n)=>{
 for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
 return n;
});

function rgbPng(width,height,data){
 withinLimit(data.length+57<=maxPng);
 const bytes=new Uint8Array(data.length+57),view=new DataView(bytes.buffer);
 bytes.set([137,80,78,71,13,10,26,10]);
 function chunk(start,name,body){
  view.setUint32(start,body.length);
  for(let i=0;i<4;i++)bytes[start+4+i]=name.charCodeAt(i);
  bytes.set(body,start+8);
  let crc=0xffffffff;
  const end=start+8+body.length;
  for(let i=start+4;i<end;i++)crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
  view.setUint32(end,~crc);
 }
 const header=new Uint8Array(13),size=new DataView(header.buffer);
 size.setUint32(0,width);
 size.setUint32(4,height);
 header.set([8,2],8);
 chunk(8,'IHDR',header);
 chunk(33,'IDAT',data);
 chunk(bytes.length-12,'IEND',[]);
 return bytes;
}

function subRows(canvas){
 const {width,height}=canvas,ctx=canvas.getContext('2d');
 // Composite after the original orientation and scaling, before discarding alpha.
 ctx.globalCompositeOperation='destination-over';
 ctx.fillStyle='#fff';
 ctx.fillRect(0,0,width,height);
 const rgba=ctx.getImageData(0,0,width,height).data;
 const raw=new Uint8Array((3*width+1)*height);
 let i=0,j=0;
 for(let y=0;y<height;y++){
  raw[j++]=1;
  for(let x=0;x<width;x++,i+=4){
   requireMedia(rgba[i+3]===255);
   for(let c=0;c<3;c++)raw[j++]=rgba[i+c]-(x?rgba[i+c-4]:0);
  }
 }
 return raw;
}

async function encode(canvas,signal){
 try{
  checkAbort(signal);
  const stream=new Blob([subRows(canvas)]).stream().pipeThrough(new CompressionStream('deflate'),{signal});
  const data=new Uint8Array(await new Response(stream).arrayBuffer());
  checkAbort(signal);
  return rgbPng(canvas.width,canvas.height,data);
 }finally{canvas.width=canvas.height=0;}
}

// Local workload caps, not a prediction of remote CPU time.
export const imageBudget=Object.freeze({pixels:360_000,edge:960,bytes:96*1024});
export async function fitScreenshot(bitmap,rect,signal,show){
 checkAbort(signal);
 const {x,y,width,height}=rect, b=imageBudget;
 requireMedia([x,y,width,height].every(Number.isSafeInteger) && x>=0 && y>=0 &&
  width>0 && height>0 && x+width<=bitmap.width && y+height<=bitmap.height);
 dimensions(bitmap.width,bitmap.height);
 const cropped=width!==bitmap.width || height!==bitmap.height;
 // Isolate exact source pixels first. A scaled draw of a subrectangle
 // from the original could blend in a neighbouring row or column.
 // Clip the same oriented draw as the editor. Cropping an ImageBitmap
 // directly can take pixels from the opposite corner for EXIF 6 and 8.
 const source=cropped?new OffscreenCanvas(width,height):bitmap;
 try{
  checkAbort(signal);
  if(cropped)source.getContext('2d').drawImage(bitmap,-x,-y);
  let scale=Math.min(1,b.edge/Math.max(width,height),Math.sqrt(b.pixels/(width*height)));
  for(let pass=0;pass<5;pass++){
   const w=Math.max(1,Math.floor(width*scale)),h=Math.max(1,Math.floor(height*scale));
   const canvas=new OffscreenCanvas(w,h);
   try{
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(source,0,0,w,h);
   }catch(error){canvas.width=canvas.height=0;throw error;}
   const data=await encode(canvas,signal);
   checkAbort(signal);
   const bytes=data.byteLength;
   if(bytes<=b.bytes){
    // Avoid Base64 copies on failed passes and a round trip for the preview.
    const png=pngBase64(data);
    if(show)await show(data);
    checkAbort(signal);
    return {png,width:w,height:h,bytes,cropped};
   }
   // Re-sample from the selected pixels, never from a previous reduction.
   scale*=.94*Math.sqrt(b.bytes/bytes);
  }
  throw new TooLarge();
 }finally{if(cropped)source.width=source.height=0;}
}

async function prepare(pending,count,results,signal,choose){
 for(let image=1;image<=count;image++){
  if(image>16){results.push({image,error:'overflow'});continue;}
  try{
   const selected=await decode(pending.shift(),signal,choose,image);
   checkAbort(signal);
   results.push(selected?{image,...selected}:{image,error:'removed'});
  }catch(error){
   checkAbort(signal);
   results.push({image,error:error instanceof TooLarge?'too_large':'media'});
  }
 }
 return results;
}

// Snapshot a FileList or Blob array. Return only 1-based positions and either
// canonical PNG with optional preview dimensions or a local issue. Abort discards the entire selection.
export async function normalizeScreenshots(files,{signal,choose}={}){
 checkAbort(signal);
 const count=files.length;
 if(!Number.isSafeInteger(count) || count<1)throw RangeError('Mindestens ein Bild auswählen.');
 const pending=Array.prototype.slice.call(files,0,16), results=[];
 files=null;
 if(!signal)return prepare(pending,count,results,signal,choose);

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
 try{return await Promise.race([prepare(pending,count,results,signal,choose),cancelled]);}
 finally{signal.removeEventListener('abort',stop);}
}
