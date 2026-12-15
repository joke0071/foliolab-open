import {inspectCSVBytes} from './csv-intake.js';

self.onmessage=async({data})=>{
 const documents=[];
 for(const {file,category,profileChoice} of data.files??data){
  const options={name:file.name,category,profileChoice};
  let result;
  try{result=inspectCSVBytes(await file.arrayBuffer(),options);}
  catch{result={...options,kind:'unknown',rows:null,findings:[{line:null,message:'Datei konnte nicht gelesen werden.'}],failed:true};}
  documents.push(result);
  self.postMessage(result);
 }
 if(data.model){
  try{
   const {planBookingFileSelection}=await import('./shared-import.js');
   const plan=planBookingFileSelection(data.model,documents,{});
   self.postMessage({planned:true,plan,changed:plan.draft!==data.model});
  }catch(error){self.postMessage({planned:true,error:error.message});}
 }
};
