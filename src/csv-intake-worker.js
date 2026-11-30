import {inspectCSVBytes} from './csv-intake.js';

self.onmessage=async({data})=>{
 for(const {file,category} of data){
  const options={name:file.name,category};
  let result;
  try{result=inspectCSVBytes(await file.arrayBuffer(),options);}
  catch{result={...options,kind:'unknown',rows:null,findings:[{line:null,message:'Datei konnte nicht gelesen werden.'}],failed:true};}
  self.postMessage(result);
 }
};
