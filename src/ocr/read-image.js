// One isolated worker per image. Only static files from the app are read.
// The caller terminates the worker on completion, timeout and cancellation.
self.onmessage=async({data:image})=>{
 try{
  const {width,height}=image;
  if(!width||!height||width*height>16000000)throw Error();
  const canvas=new OffscreenCanvas(width,height),context=canvas.getContext('2d');
  context.fillStyle='white';context.fillRect(0,0,width,height);
  context.drawImage(image,0,0);image.close();
  const pixels=context.getImageData(0,0,width,height).data;
  const read=async name=>{
   const response=await fetch(new URL(name,self.location.href),{mode:'same-origin',redirect:'error',credentials:'same-origin'});
   if(!response.ok)throw Error();
   return new Uint8Array(await response.arrayBuffer());
  };
  importScripts('./tesseract-core-lstm.js');
  const [wasmBinary,language]=await Promise.all([read('tesseract-core-lstm.wasm'),read('deu.traineddata')]);
  const core=await TesseractCore({wasmBinary,print(){},printErr(){},TesseractProgress(){}});
  core.FS.writeFile('deu.traineddata',language);
  const api=new core.TessBaseAPI();
  if(api.Init(null,'deu',1)!==0)throw Error();
  api.SetVariable('tessedit_pageseg_mode','6');
  const ptr=core._malloc(width*height);
  if(!ptr)throw Error();
  for(let i=0;i<width*height;i++){
   const k=4*i;
   core.HEAPU8[ptr+i]=(77*pixels[k]+150*pixels[k+1]+29*pixels[k+2])>>8;
  }
  api.SetImage(ptr,width,height,1,width);
  api.SetSourceResolution(200);
  const text=api.GetUTF8Text().slice(0,30000);
  self.postMessage({text,confidence:api.MeanTextConf()});
 }catch{self.postMessage({failed:true});}
};
